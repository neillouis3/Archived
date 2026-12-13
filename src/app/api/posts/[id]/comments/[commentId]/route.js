import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import connection from "../../../../../../lib/mongo";
import { getPostIfVisible } from "@lib/postAccess";
import PostComments from "@lib/models/postComments";
import CommentLikes from "@lib/models/commentLikes";
import Notifications from "@lib/models/notifications";
import { serializeComments } from "@lib/commentSerialize";

const MAX_BODY = 2000;

async function resolve(context) {
  const params = await context.params;
  const { id, commentId } = params;
  if (
    !id ||
    !commentId ||
    !mongoose.Types.ObjectId.isValid(id) ||
    !mongoose.Types.ObjectId.isValid(commentId)
  ) {
    return { error: NextResponse.json({ error: "Invalid id" }, { status: 400 }) };
  }
  return {
    postOid: new mongoose.Types.ObjectId(id),
    commentOid: new mongoose.Types.ObjectId(commentId),
    id,
  };
}

/** PATCH — edit your own comment. Body: { body: string } */
export async function PATCH(req, context) {
  try {
    await connection();
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const r = await resolve(context);
    if (r.error) return r.error;

    const post = await getPostIfVisible(r.id, userId);
    if (!post) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const comment = await PostComments.findOne({
      _id: r.commentOid,
      postId: r.postOid,
    });
    if (!comment) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    // Only the author can edit; post owners may delete but not rewrite.
    if (comment.authorClerkId !== userId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const payload = await req.json();
    const text =
      typeof payload.body === "string"
        ? payload.body.trim().slice(0, MAX_BODY)
        : "";
    if (!text) {
      return NextResponse.json({ error: "body required" }, { status: 400 });
    }

    if (text !== comment.body) {
      comment.body = text;
      comment.editedAt = new Date();
      await comment.save();
    }

    const [serialized] = await serializeComments([comment.toObject()], userId);
    return NextResponse.json({ comment: serialized }, { status: 200 });
  } catch (err) {
    console.error("PATCH comment", err);
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}

/**
 * DELETE — remove a comment. Allowed for the comment's author and for the
 * owner of the post. Deleting a top-level comment also deletes its replies.
 *
 * Response: { ok, deletedIds: string[], commentCount }
 */
export async function DELETE(_req, context) {
  try {
    await connection();
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const r = await resolve(context);
    if (r.error) return r.error;

    const post = await getPostIfVisible(r.id, userId);
    if (!post) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const comment = await PostComments.findOne({
      _id: r.commentOid,
      postId: r.postOid,
    })
      .select("authorClerkId parentId")
      .lean();
    if (!comment) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const isCommentAuthor = comment.authorClerkId === userId;
    const isPostOwner = post.authorClerkId === userId;
    if (!isCommentAuthor && !isPostOwner) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const replyIds = comment.parentId
      ? []
      : (
          await PostComments.find({ parentId: r.commentOid })
            .select("_id")
            .lean()
        ).map((c) => c._id);
    const allIds = [r.commentOid, ...replyIds];

    await Promise.all([
      PostComments.deleteMany({ _id: { $in: allIds } }),
      CommentLikes.deleteMany({ commentId: { $in: allIds } }),
      Notifications.deleteMany({
        commentId: { $in: allIds },
        type: { $in: ["comment", "reply", "comment_like"] },
      }),
    ]);

    const commentCount = await PostComments.countDocuments({
      postId: r.postOid,
    });

    return NextResponse.json(
      { ok: true, deletedIds: allIds.map(String), commentCount },
      { status: 200 }
    );
  } catch (err) {
    console.error("DELETE comment", err);
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}
