import mongoose from "mongoose";

const postCommentsSchema = new mongoose.Schema(
  {
    postId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "posts",
      required: true,
      index: true,
    },
    /**
     * `null` for top-level comments. Replies always point at the top-level
     * comment of their thread (threads are one level deep, Instagram-style).
     */
    parentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "postComments",
      default: null,
    },
    /** Handle of the user this reply is directed at (display only). */
    replyToUsername: { type: String, default: "" },
    authorClerkId: { type: String, required: true, index: true },
    fullName: { type: String, required: true },
    username: { type: String, default: "" },
    avatarUrl: { type: String },
    body: { type: String, required: true },
    editedAt: { type: Date },
  },
  { timestamps: true }
);

postCommentsSchema.index({ postId: 1, createdAt: -1 });
// Cursor pagination (by _id) for top-level comments and for replies.
postCommentsSchema.index({ postId: 1, parentId: 1, _id: -1 });
postCommentsSchema.index({ parentId: 1, _id: 1 });

const PostComments =
  mongoose.models.postComments ||
  mongoose.model("postComments", postCommentsSchema);

export default PostComments;
