import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import connection from "../../../../../../../lib/mongo";
import { getPostIfVisible } from "@lib/postAccess";
import PostComments from "@lib/models/postComments";
import CommentLikes from "@lib/models/commentLikes";
import { createNotification } from "@lib/createNotification";
import { getActorFields } from "@lib/clerkActor";

/** POST — toggle your like on a comment. Response: { liked, likeCount } */
export async function POST(_req, context) {
  try {
    await connection();
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id, commentId } = await context.params;
    if (
      !id ||
      !commentId ||
      !mongoose.Types.ObjectId.isValid(id) ||
      !mongoose.Types.ObjectId.isValid(commentId)
    ) {
      return NextResponse.json({ error: "Invalid id" }, { status: 400 });
    }

    const post = await getPostIfVisible(id, userId);
    if (!post) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const postOid = new mongoose.Types.ObjectId(id);
    const commentOid = new mongoose.Types.ObjectId(commentId);
    const comment = await PostComments.findOne({
      _id: commentOid,
      postId: postOid,
    })
      .select("authorClerkId body")
      .lean();
    if (!comment) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const existing = await CommentLikes.findOne({
      commentId: commentOid,
      clerkId: userId,
    })
      .select("_id")
      .lean();

    if (existing) {
      await CommentLikes.deleteOne({ _id: existing._id });
      const likeCount = await CommentLikes.countDocuments({
        commentId: commentOid,
      });
      return NextResponse.json({ liked: false, likeCount }, { status: 200 });
    }

    try {
      await CommentLikes.create({
        commentId: commentOid,
        postId: postOid,
        clerkId: userId,
      });
    } catch (e) {
      // Double-click race: unique index rejected the second insert. Treat as liked.
      if (e?.code !== 11000) throw e;
    }
    const likeCount = await CommentLikes.countDocuments({
      commentId: commentOid,
    });

    void (async () => {
      try {
        const actor = await getActorFields(userId);
        const text = comment.body || "";
        await createNotification({
          recipientClerkId: comment.authorClerkId,
          type: "comment_like",
          actorClerkId: userId,
          actorFullName: actor.actorFullName,
          actorUsername: actor.actorUsername,
          actorImageUrl: actor.actorImageUrl,
          postId: postOid,
          commentId: commentOid,
          snippet: text.length > 120 ? `${text.slice(0, 117)}…` : text,
        });
      } catch (err) {
        console.error("POST comment like notification", err);
      }
    })();

    return NextResponse.json({ liked: true, likeCount }, { status: 200 });
  } catch (err) {
    console.error("POST comment like", err);
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}
