import PostComments from "@lib/models/postComments";
import CommentLikes from "@lib/models/commentLikes";

/**
 * Shapes lean comment docs for the client and attaches per-viewer data:
 * likeCount, likedByMe, and replyCount (top-level comments only).
 */
export async function serializeComments(rows, viewerClerkId) {
  if (!rows.length) return [];
  const ids = rows.map((c) => c._id);
  const topLevelIds = rows.filter((c) => !c.parentId).map((c) => c._id);

  const [likeGroups, likedRows, replyGroups] = await Promise.all([
    CommentLikes.aggregate([
      { $match: { commentId: { $in: ids } } },
      { $group: { _id: "$commentId", n: { $sum: 1 } } },
    ]),
    viewerClerkId
      ? CommentLikes.find({ commentId: { $in: ids }, clerkId: viewerClerkId })
          .select("commentId")
          .lean()
      : [],
    topLevelIds.length
      ? PostComments.aggregate([
          { $match: { parentId: { $in: topLevelIds } } },
          { $group: { _id: "$parentId", n: { $sum: 1 } } },
        ])
      : [],
  ]);

  const likeMap = new Map(likeGroups.map((g) => [String(g._id), g.n]));
  const likedSet = new Set(likedRows.map((r) => String(r.commentId)));
  const replyMap = new Map(replyGroups.map((g) => [String(g._id), g.n]));

  return rows.map((c) => {
    const id = String(c._id);
    return {
      _id: c._id,
      parentId: c.parentId ?? null,
      replyToUsername: c.replyToUsername || "",
      authorClerkId: c.authorClerkId,
      fullName: c.fullName,
      username: c.username,
      avatarUrl: c.avatarUrl,
      body: c.body,
      createdAt: c.createdAt,
      editedAt: c.editedAt ?? null,
      likeCount: likeMap.get(id) ?? 0,
      likedByMe: likedSet.has(id),
      replyCount: c.parentId ? 0 : replyMap.get(id) ?? 0,
    };
  });
}
