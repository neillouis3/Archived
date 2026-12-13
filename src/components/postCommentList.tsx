"use client";

import Link from "next/link";
import { useState } from "react";
import { FavouriteIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type {
  CommentRow,
  ReplyTarget,
  ReplyThread,
} from "@/hooks/usePostComments";

type Handlers = {
  viewerId?: string | null;
  postOwnerId?: string;
  canInteract: boolean;
  formatTime: (iso?: string) => string;
  onReply: (target: ReplyTarget) => void;
  onLike: (c: CommentRow) => void;
  onEdit: (id: string, text: string) => Promise<boolean>;
  onDelete: (c: CommentRow) => Promise<boolean>;
};

function handleOf(c: CommentRow) {
  return (c.username || c.fullName || "user").replace(/^@+/, "");
}

function CommentItem({
  comment,
  isReply,
  h,
}: {
  comment: CommentRow;
  isReply?: boolean;
  h: Handlers;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(comment.body);
  const [busy, setBusy] = useState(false);

  const handle = handleOf(comment);
  const isAuthor = Boolean(h.viewerId) && comment.authorClerkId === h.viewerId;
  const isPostOwner = Boolean(h.viewerId) && h.postOwnerId === h.viewerId;
  const canDelete = isAuthor || isPostOwner;
  const profileHref = `/profile/${encodeURIComponent(comment.authorClerkId)}`;
  const replyTo = (comment.replyToUsername || "").replace(/^@+/, "");

  async function saveEdit() {
    const t = draft.trim();
    if (!t || busy) return;
    if (t === comment.body) {
      setEditing(false);
      return;
    }
    setBusy(true);
    const ok = await h.onEdit(comment._id, t);
    setBusy(false);
    if (ok) setEditing(false);
    else alert("Could not update comment.");
  }

  async function handleDelete() {
    if (busy) return;
    const msg =
      !isReply && comment.replyCount > 0
        ? "Delete this comment and its replies?"
        : "Delete this comment?";
    if (!window.confirm(msg)) return;
    setBusy(true);
    const ok = await h.onDelete(comment);
    if (!ok) {
      setBusy(false);
      alert("Could not delete comment.");
    }
  }

  const avatarSize = isReply ? "h-6 w-6" : "h-8 w-8";

  return (
    <div className={`flex gap-3 ${busy && !editing ? "opacity-50" : ""}`}>
      <Link href={profileHref} className="shrink-0">
        <img
          src={comment.avatarUrl || "https://i.pravatar.cc/150?u=placeholder"}
          alt=""
          className={`${avatarSize} rounded-full object-cover`}
        />
      </Link>

      <div className="min-w-0 flex-1">
        {editing ? (
          <div className="flex flex-col gap-2">
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void saveEdit();
                }
                if (e.key === "Escape") {
                  e.stopPropagation();
                  setEditing(false);
                  setDraft(comment.body);
                }
              }}
              rows={2}
              maxLength={2000}
              autoFocus
              className="w-full resize-none rounded-lg border border-stone-200 px-2 py-1.5 text-sm text-stone-800 outline-none focus:border-stone-400"
            />
            <div className="flex gap-3 text-xs font-semibold">
              <button
                type="button"
                disabled={busy || !draft.trim()}
                onClick={() => void saveEdit()}
                className="text-sky-500 disabled:text-sky-300"
              >
                {busy ? "Saving…" : "Save"}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setEditing(false);
                  setDraft(comment.body);
                }}
                className="text-stone-500 hover:text-stone-800"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <>
            <p className="text-sm leading-snug text-stone-800 break-words">
              <Link href={profileHref} className="font-semibold hover:underline">
                {handle}
              </Link>{" "}
              {isReply && replyTo ? (
                <span className="text-sky-600">@{replyTo} </span>
              ) : null}
              {comment.body}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-stone-400">
              <span>{h.formatTime(comment.createdAt)}</span>
              {comment.editedAt ? <span>Edited</span> : null}
              {comment.likeCount > 0 ? (
                <span className="font-semibold">
                  {comment.likeCount === 1 ? "1 like" : `${comment.likeCount} likes`}
                </span>
              ) : null}
              {h.canInteract ? (
                <button
                  type="button"
                  onClick={() => h.onReply({ id: comment._id, handle })}
                  className="font-semibold hover:text-stone-700"
                >
                  Reply
                </button>
              ) : null}
              {isAuthor ? (
                <button
                  type="button"
                  onClick={() => {
                    setDraft(comment.body);
                    setEditing(true);
                  }}
                  className="font-semibold hover:text-stone-700"
                >
                  Edit
                </button>
              ) : null}
              {canDelete ? (
                <button
                  type="button"
                  onClick={() => void handleDelete()}
                  className="font-semibold hover:text-red-600"
                >
                  Delete
                </button>
              ) : null}
            </div>
          </>
        )}
      </div>

      {!editing ? (
        <button
          type="button"
          disabled={!h.canInteract}
          onClick={() => h.onLike(comment)}
          aria-label={comment.likedByMe ? "Unlike comment" : "Like comment"}
          aria-pressed={comment.likedByMe}
          className={`mt-1 grid size-5 shrink-0 place-items-center self-start transition-colors disabled:opacity-40 ${
            comment.likedByMe ? "text-red-500" : "text-stone-400 hover:text-stone-600"
          }`}
        >
          <HugeiconsIcon
            icon={FavouriteIcon}
            size={14}
            strokeWidth={comment.likedByMe ? 0 : 1.75}
            fill={comment.likedByMe ? "currentColor" : "none"}
          />
        </button>
      ) : null}
    </div>
  );
}

export function PostCommentList({
  comments,
  loaded,
  hasOlder,
  loadingOlder,
  onLoadOlder,
  threads,
  onToggleReplies,
  onLoadMoreReplies,
  ...handlers
}: Handlers & {
  comments: CommentRow[];
  loaded: boolean;
  hasOlder: boolean;
  loadingOlder: boolean;
  onLoadOlder: () => void;
  threads: Record<string, ReplyThread>;
  onToggleReplies: (parentId: string) => void;
  onLoadMoreReplies: (parentId: string) => void;
}) {
  if (loaded && comments.length === 0) {
    return (
      <p className="py-6 text-center text-sm text-stone-300">No comments yet.</p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {hasOlder ? (
        <button
          type="button"
          disabled={loadingOlder}
          onClick={onLoadOlder}
          className="self-start text-xs font-semibold text-stone-500 hover:text-stone-800 disabled:opacity-50"
        >
          {loadingOlder ? "Loading…" : "View earlier comments"}
        </button>
      ) : null}

      {comments.map((c) => {
        const thread = threads[c._id];
        const showToggle = c.replyCount > 0;
        const open = Boolean(thread?.open);
        return (
          <div key={c._id} className="flex flex-col gap-3">
            <CommentItem comment={c} h={handlers} />

            {showToggle || open ? (
              <div className="ml-11 flex flex-col gap-3">
                {showToggle ? (
                  <button
                    type="button"
                    onClick={() => onToggleReplies(c._id)}
                    className="flex items-center gap-2 self-start text-xs font-semibold text-stone-400 hover:text-stone-600"
                  >
                    <span className="h-px w-6 bg-stone-300" aria-hidden />
                    {open
                      ? "Hide replies"
                      : c.replyCount === 1
                        ? "View 1 reply"
                        : `View ${c.replyCount} replies`}
                  </button>
                ) : null}

                {open ? (
                  <>
                    {thread.items.map((r) => (
                      <CommentItem key={r._id} comment={r} isReply h={handlers} />
                    ))}
                    {thread.loading ? (
                      <p className="text-xs text-stone-400">Loading…</p>
                    ) : null}
                    {thread.hasMore && !thread.loading ? (
                      <button
                        type="button"
                        onClick={() => onLoadMoreReplies(c._id)}
                        className="flex items-center gap-2 self-start text-xs font-semibold text-stone-400 hover:text-stone-600"
                      >
                        <span className="h-px w-6 bg-stone-300" aria-hidden />
                        View more replies
                      </button>
                    ) : null}
                  </>
                ) : null}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
