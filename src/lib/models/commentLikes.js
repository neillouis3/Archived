import mongoose from "mongoose";

const commentLikesSchema = new mongoose.Schema(
  {
    commentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "postComments",
      required: true,
      index: true,
    },
    postId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "posts",
      required: true,
      index: true,
    },
    clerkId: { type: String, required: true, index: true },
  },
  { timestamps: true }
);

commentLikesSchema.index({ commentId: 1, clerkId: 1 }, { unique: true });

const CommentLikes =
  mongoose.models.commentLikes ||
  mongoose.model("commentLikes", commentLikesSchema);

export default CommentLikes;
