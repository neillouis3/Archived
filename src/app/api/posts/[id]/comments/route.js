import { auth, clerkClient } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import connection from "../../../../../lib/mongo";
import { getPostIfVisible } from "@lib/postAccess";
import PostComments from "@lib/models/postComments";
import { createNotification } from "@lib/createNotification";
import { getActorFields } from "@lib/clerkActor";
import { serializeComments } from "@lib/commentSerialize";

const MAX_BODY = 2000;
const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 50;

function snippetOf(text) {
  return text.length > 120 ? `${text.slice(0, 117)}…` : text;
}

/**
 * GET /api/posts/:id/comments
 *
 * Query params:
 *  - limit    page size (default 20, max 50)
 *  - cursor   comment id to continue from
 *  - parentId when set, returns replies to that top-level comment (oldest
 *             first). Otherwise returns top-level comments (newest first).
 *
 * Response: { comments, nextCursor, hasMore }
 */
export async function GET(req, context) {
  try {
    await connection();
    const { userId: viewerClerkId } = await auth();
    const params = await context.params;
    const id = params.id;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: "Invalid id" }, { status: 400 });
    }

    const post = await getPostIfVisible(id, viewerClerkId);
    if (!post) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const { searchParams } = new URL(req.url);
    const limitRaw = parseInt(searchParams.get("limit") || "", 10);
    const limit = Math.min(
      Math.max(Number.isFinite(limitRaw) ? limitRaw : DEFAULT_PAGE_SIZE, 1),
      MAX_PAGE_SIZE
    );
    const cursor = searchParams.get("cursor");
    const parentIdRaw = searchParams.get("parentId");

    if (cursor && !mongoose.Types.ObjectId.isValid(cursor)) {
      return NextResponse.json({ error: "Invalid cursor" }, { status: 400 });
    }
    if (parentIdRaw && !mongoose.Types.ObjectId.isValid(parentIdRaw)) {
      return NextResponse.json({ error: "Invalid parentId" }, { status: 400 });
    }

    const postOid = new mongoose.Types.ObjectId(id);
    const isReplies = Boolean(parentIdRaw);
    const filter = {
      postId: postOid,
      parentId: isReplies ? new mongoose.Types.ObjectId(parentIdRaw) : null,
    };
    if (cursor) {
      filter._id = isReplies
        ? { $gt: new mongoose.Types.ObjectId(cursor) }
        : { $lt: new mongoose.Types.ObjectId(cursor) };
    }

    const rows = await PostComments.find(filter)
      .sort({ _id: isReplies ? 1 : -1 })
      .limit(limit + 1)
      .lean();

    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const comments = await serializeComments(page, viewerClerkId);

    return NextResponse.json({
      comments,
      hasMore,
      nextCursor: hasMore ? String(page[page.length - 1]._id) : null,
    });
  } catch (err) {
    console.error("GET comments", err);
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}

/**
 * POST /api/posts/:id/comments
 * Body: { body: string, parentId?: string }
 *
 * `parentId` is the comment being replied to. If that comment is itself a
 * reply, the new comment is attached to the same top-level thread.
 */
export async function POST(req, context) {
  try {
    await connection();
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const params = await context.params;
    const id = params.id;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: "Invalid id" }, { status: 400 });
    }

    const post = await getPostIfVisible(id, userId);
    if (!post) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    if (post.commentsDisabled) {
      return NextResponse.json(
        { error: "Comments are turned off for this post" },
        { status: 403 }
      );
    }

    const body = await req.json();
    const text =
      typeof body.body === "string" ? body.body.trim().slice(0, MAX_BODY) : "";
    if (!text) {
      return NextResponse.json({ error: "body required" }, { status: 400 });
    }

    const postOid = new mongoose.Types.ObjectId(id);

    // Resolve the thread when this is a reply.
    let threadRootId = null;
    let repliedTo = null;
    if (body.parentId != null && body.parentId !== "") {
      if (
        typeof body.parentId !== "string" ||
        !mongoose.Types.ObjectId.isValid(body.parentId)
      ) {
        return NextResponse.json({ error: "Invalid parentId" }, { status: 400 });
      }
      repliedTo = await PostComments.findOne({
        _id: body.parentId,
        postId: postOid,
      }).lean();
      if (!repliedTo) {
        return NextResponse.json(
          { error: "Comment you are replying to no longer exists" },
          { status: 404 }
        );
      }
      threadRootId = repliedTo.parentId ?? repliedTo._id;
    }

    const client = await clerkClient();
    const u = await client.users.getUser(userId);
    const fullName =
      u.fullName ||
      [u.firstName, u.lastName].filter(Boolean).join(" ") ||
      u.username ||
      "User";
    const username = u.username
      ? `@${String(u.username).replace(/^@+/, "")}`
      : "";

    const doc = await PostComments.create({
      postId: postOid,
      parentId: threadRootId,
      replyToUsername: repliedTo
        ? repliedTo.username || repliedTo.fullName || ""
        : "",
      authorClerkId: userId,
      fullName,
      username,
      avatarUrl: u.imageUrl,
      body: text,
    });

    // Notifications never block the response.
    void (async () => {
      try {
        const actor = await getActorFields(userId);
        const base = {
          actorClerkId: userId,
          actorFullName: actor.actorFullName,
          actorUsername: actor.actorUsername,
          actorImageUrl: actor.actorImageUrl,
          postId: postOid,
          commentId: doc._id,
          snippet: snippetOf(text),
        };
        if (repliedTo) {
          await createNotification({
            ...base,
            recipientClerkId: repliedTo.authorClerkId,
            type: "reply",
          });
        }
        // Post author hears about every new comment/reply, unless they were
        // already notified as the person being replied to.
        if (!repliedTo || repliedTo.authorClerkId !== post.authorClerkId) {
          await createNotification({
            ...base,
            recipientClerkId: post.authorClerkId,
            type: "comment",
          });
        }
      } catch (err) {
        console.error("POST comment notification", err);
      }
    })();

    const [serialized] = await serializeComments(
      [doc.toObject()],
      userId
    );
    const commentCount = await PostComments.countDocuments({ postId: postOid });

    return NextResponse.json(
      { comment: serialized, commentCount },
      { status: 201 }
    );
  } catch (err) {
    console.error("POST comments", err);
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}
