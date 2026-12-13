"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type CommentRow = {
  _id: string;
  parentId: string | null;
  replyToUsername?: string;
  authorClerkId: string;
  fullName: string;
  username: string;
  avatarUrl?: string;
  body: string;
  createdAt?: string;
  editedAt?: string | null;
  likeCount: number;
  likedByMe: boolean;
  replyCount: number;
};

export type ReplyThread = {
  items: CommentRow[];
  nextCursor: string | null;
  hasMore: boolean;
  loading: boolean;
  open: boolean;
};

export type ReplyTarget = { id: string; handle: string };

type CommentsPage = {
  comments: CommentRow[];
  hasMore: boolean;
  nextCursor: string | null;
};

const PAGE_SIZE = 20;
const REPLY_PAGE_SIZE = 10;

function base(postId: string) {
  return `/api/posts/${encodeURIComponent(postId)}/comments`;
}

function mergeById(existing: CommentRow[], incoming: CommentRow[]) {
  const seen = new Set(existing.map((c) => c._id));
  return [...existing, ...incoming.filter((c) => !seen.has(c._id))];
}

/**
 * Comment state for a post: cursor-paginated top-level comments, lazily loaded
 * reply threads, and create / edit / delete / like with optimistic updates.
 *
 * `comments` is in display order (oldest first); older pages are prepended.
 */
export function usePostComments(
  postId: string,
  enabled: boolean,
  onCountChange?: (count: number) => void
) {
  const [comments, setComments] = useState<CommentRow[]>([]);
  const [hasOlder, setHasOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [threads, setThreads] = useState<Record<string, ReplyThread>>({});

  const cursorRef = useRef<string | null>(null);
  const countCb = useRef(onCountChange);
  countCb.current = onCountChange;

  // Reset + initial page whenever the post changes.
  useEffect(() => {
    setComments([]);
    setThreads({});
    setHasOlder(false);
    setLoaded(false);
    cursorRef.current = null;
    if (!enabled || !postId) return;

    const ac = new AbortController();
    void (async () => {
      try {
        const res = await fetch(`${base(postId)}?limit=${PAGE_SIZE}`, {
          credentials: "include",
          signal: ac.signal,
        });
        if (!res.ok || ac.signal.aborted) return;
        const data = (await res.json()) as CommentsPage;
        if (ac.signal.aborted) return;
        // API is newest-first; display oldest-first.
        setComments([...data.comments].reverse());
        setHasOlder(Boolean(data.hasMore));
        cursorRef.current = data.nextCursor;
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
      } finally {
        if (!ac.signal.aborted) setLoaded(true);
      }
    })();
    return () => ac.abort();
  }, [postId, enabled]);

  const loadOlder = useCallback(async () => {
    if (loadingOlder || !hasOlder || !cursorRef.current) return;
    setLoadingOlder(true);
    try {
      const res = await fetch(
        `${base(postId)}?limit=${PAGE_SIZE}&cursor=${encodeURIComponent(cursorRef.current)}`,
        { credentials: "include" }
      );
      if (!res.ok) return;
      const data = (await res.json()) as CommentsPage;
      const older = [...data.comments].reverse();
      setComments((prev) => {
        const seen = new Set(prev.map((c) => c._id));
        return [...older.filter((c) => !seen.has(c._id)), ...prev];
      });
      setHasOlder(Boolean(data.hasMore));
      cursorRef.current = data.nextCursor;
    } finally {
      setLoadingOlder(false);
    }
  }, [postId, hasOlder, loadingOlder]);

  const fetchReplies = useCallback(
    async (parentId: string, cursor: string | null) => {
      setThreads((t) => ({
        ...t,
        [parentId]: {
          items: t[parentId]?.items ?? [],
          nextCursor: t[parentId]?.nextCursor ?? null,
          hasMore: t[parentId]?.hasMore ?? false,
          open: true,
          loading: true,
        },
      }));
      try {
        const qs = new URLSearchParams({
          parentId,
          limit: String(REPLY_PAGE_SIZE),
        });
        if (cursor) qs.set("cursor", cursor);
        const res = await fetch(`${base(postId)}?${qs}`, {
          credentials: "include",
        });
        if (!res.ok) throw new Error("failed");
        const data = (await res.json()) as CommentsPage;
        setThreads((t) => ({
          ...t,
          [parentId]: {
            items: mergeById(t[parentId]?.items ?? [], data.comments),
            nextCursor: data.nextCursor,
            hasMore: Boolean(data.hasMore),
            open: true,
            loading: false,
          },
        }));
      } catch {
        setThreads((t) => ({
          ...t,
          [parentId]: { ...(t[parentId] as ReplyThread), loading: false },
        }));
      }
    },
    [postId]
  );

  const toggleReplies = useCallback(
    (parentId: string) => {
      const thread = threads[parentId];
      if (!thread) {
        void fetchReplies(parentId, null);
        return;
      }
      if (thread.open) {
        setThreads((t) => ({ ...t, [parentId]: { ...t[parentId], open: false } }));
      } else if (thread.items.length === 0) {
        void fetchReplies(parentId, null);
      } else {
        setThreads((t) => ({ ...t, [parentId]: { ...t[parentId], open: true } }));
      }
    },
    [threads, fetchReplies]
  );

  const loadMoreReplies = useCallback(
    (parentId: string) => {
      const thread = threads[parentId];
      if (!thread || thread.loading || !thread.hasMore) return;
      void fetchReplies(parentId, thread.nextCursor);
    },
    [threads, fetchReplies]
  );

  /** Returns true on success. */
  const submit = useCallback(
    async (text: string, replyTo: ReplyTarget | null): Promise<boolean> => {
      const res = await fetch(base(postId), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ body: text, parentId: replyTo?.id }),
      });
      if (!res.ok) return false;
      const data = (await res.json()) as {
        comment?: CommentRow;
        commentCount?: number;
      };
      const created = data.comment;
      if (!created) return false;

      if (created.parentId) {
        const pid = created.parentId;
        setComments((prev) =>
          prev.map((c) =>
            c._id === pid ? { ...c, replyCount: c.replyCount + 1 } : c
          )
        );
        const thread = threads[pid];
        if (!thread) {
          // Thread never opened: fetch it (the fetch includes the new reply).
          void fetchReplies(pid, null);
        } else {
          setThreads((t) => ({
            ...t,
            [pid]: {
              ...t[pid],
              open: true,
              items: mergeById(t[pid].items, [created]),
            },
          }));
        }
      } else {
        setComments((prev) => mergeById(prev, [created]));
      }
      if (typeof data.commentCount === "number") {
        countCb.current?.(data.commentCount);
      }
      return true;
    },
    [postId, threads, fetchReplies]
  );

  const patchEverywhere = useCallback(
    (id: string, fn: (c: CommentRow) => CommentRow) => {
      setComments((prev) => prev.map((c) => (c._id === id ? fn(c) : c)));
      setThreads((t) => {
        const next: Record<string, ReplyThread> = {};
        for (const [k, v] of Object.entries(t)) {
          next[k] = {
            ...v,
            items: v.items.map((c) => (c._id === id ? fn(c) : c)),
          };
        }
        return next;
      });
    },
    []
  );

  const edit = useCallback(
    async (id: string, text: string): Promise<boolean> => {
      const res = await fetch(`${base(postId)}/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ body: text }),
      });
      if (!res.ok) return false;
      const data = (await res.json()) as { comment?: CommentRow };
      if (!data.comment) return false;
      const updated = data.comment;
      patchEverywhere(id, (c) => ({
        ...c,
        body: updated.body,
        editedAt: updated.editedAt,
      }));
      return true;
    },
    [postId, patchEverywhere]
  );

  const remove = useCallback(
    async (comment: CommentRow): Promise<boolean> => {
      const res = await fetch(
        `${base(postId)}/${encodeURIComponent(comment._id)}`,
        { method: "DELETE", credentials: "include" }
      );
      if (!res.ok) return false;
      const data = (await res.json()) as {
        deletedIds?: string[];
        commentCount?: number;
      };
      const gone = new Set(data.deletedIds ?? [comment._id]);

      if (comment.parentId) {
        const pid = comment.parentId;
        setComments((prev) =>
          prev.map((c) =>
            c._id === pid
              ? { ...c, replyCount: Math.max(0, c.replyCount - 1) }
              : c
          )
        );
        setThreads((t) =>
          t[pid]
            ? {
                ...t,
                [pid]: {
                  ...t[pid],
                  items: t[pid].items.filter((c) => !gone.has(c._id)),
                },
              }
            : t
        );
      } else {
        setComments((prev) => prev.filter((c) => !gone.has(c._id)));
        setThreads((t) => {
          const { [comment._id]: _removed, ...rest } = t;
          void _removed;
          return rest;
        });
      }
      if (typeof data.commentCount === "number") {
        countCb.current?.(data.commentCount);
      }
      return true;
    },
    [postId]
  );

  const toggleLike = useCallback(
    async (comment: CommentRow) => {
      const nextLiked = !comment.likedByMe;
      const apply = (liked: boolean, count: number) =>
        patchEverywhere(comment._id, (c) => ({
          ...c,
          likedByMe: liked,
          likeCount: count,
        }));
      apply(nextLiked, Math.max(0, comment.likeCount + (nextLiked ? 1 : -1)));
      try {
        const res = await fetch(
          `${base(postId)}/${encodeURIComponent(comment._id)}/like`,
          { method: "POST", credentials: "include" }
        );
        if (!res.ok) throw new Error("failed");
        const data = (await res.json()) as { liked: boolean; likeCount: number };
        apply(Boolean(data.liked), data.likeCount);
      } catch {
        apply(comment.likedByMe, comment.likeCount);
      }
    },
    [postId, patchEverywhere]
  );

  return {
    comments,
    loaded,
    hasOlder,
    loadingOlder,
    loadOlder,
    threads,
    toggleReplies,
    loadMoreReplies,
    submit,
    edit,
    remove,
    toggleLike,
  };
}
