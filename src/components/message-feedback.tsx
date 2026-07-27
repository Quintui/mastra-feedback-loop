"use client";

import { useState } from "react";
import { MessageSquarePlus, ThumbsDown, ThumbsUp } from "lucide-react";
import { toast } from "sonner";

import { MessageAction, MessageActions } from "@/components/ai-elements/message";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import type { Thumbs, TraceFeedback } from "@/lib/chat";
import { cn } from "@/lib/utils";

async function postFeedback(body: {
  traceId: string;
  feedbackType: "thumbs" | "comment";
  value: number | string;
  comment?: string;
}) {
  const res = await fetch("/api/feedback", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const { error } = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(error ?? "Failed to record feedback");
  }
}

/**
 * Thumbs + comment controls for one assistant message. Everything is keyed on
 * the `traceId` the chat route stamped onto the message, so each signal lands on
 * the trace that produced this specific answer.
 *
 * `existing` seeds the controls with whatever this user already recorded, read
 * back from observability storage on load. It is only an initial value — the
 * page resolves history and feedback together, so it is settled before the
 * message this belongs to renders.
 */
export function MessageFeedback({
  existing,
  traceId,
}: {
  existing?: TraceFeedback;
  traceId?: string;
}) {
  const [thumbs, setThumbs] = useState<Thumbs | null>(existing?.thumbs ?? null);
  const [comment, setComment] = useState("");
  const [commentSent, setCommentSent] = useState(existing?.commented ?? false);
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);

  // The trace ID arrives with the first chunk of the response; until then there
  // is nothing to attach feedback to.
  if (!traceId) {
    return null;
  }

  const sendThumbs = async (next: Thumbs) => {
    const previous = thumbs;
    setThumbs(next);
    setPending(true);
    try {
      await postFeedback({
        traceId,
        feedbackType: "thumbs",
        // Numeric so it aggregates. The docs encode thumbs as 1 and -1.
        value: next === "up" ? 1 : -1,
      });
      toast.success(next === "up" ? "Thanks for the feedback" : "Thanks — noted");
    } catch (error) {
      setThumbs(previous);
      toast.error((error as Error).message);
    } finally {
      setPending(false);
    }
  };

  const sendComment = async () => {
    if (!comment.trim()) return;
    setPending(true);
    try {
      await postFeedback({
        traceId,
        feedbackType: "comment",
        value: comment.trim(),
        comment: comment.trim(),
      });
      setCommentSent(true);
      setOpen(false);
      setComment("");
      toast.success("Comment recorded");
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setPending(false);
    }
  };

  return (
    <MessageActions className="opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100 data-[active=true]:opacity-100"
      data-active={thumbs !== null || commentSent || open}
    >
      <MessageAction
        tooltip="Good response"
        disabled={pending}
        onClick={() => sendThumbs("up")}
      >
        <ThumbsUp
          className={cn("size-4", thumbs === "up" && "fill-current text-emerald-600")}
        />
      </MessageAction>

      <MessageAction
        tooltip="Bad response"
        disabled={pending}
        onClick={() => sendThumbs("down")}
      >
        <ThumbsDown
          className={cn("size-4", thumbs === "down" && "fill-current text-red-600")}
        />
      </MessageAction>

      <Popover onOpenChange={setOpen} open={open}>
        {/* base-ui uses `render` rather than `asChild` to compose the trigger. */}
        <PopoverTrigger
          render={
            <Button size="icon-sm" type="button" variant="ghost">
              <MessageSquarePlus
                className={cn("size-4", commentSent && "text-emerald-600")}
              />
              <span className="sr-only">Leave a comment</span>
            </Button>
          }
        />
        <PopoverContent align="start" className="w-80 space-y-2">
          <p className="font-medium text-sm">What could be better?</p>
          <Textarea
            autoFocus
            onChange={(event) => setComment(event.target.value)}
            placeholder="Missed the question, too long, wrong facts…"
            rows={4}
            value={comment}
          />
          <div className="flex items-center justify-between gap-2">
            <span className="truncate font-mono text-muted-foreground text-xs">
              {traceId.slice(0, 8)}…
            </span>
            <Button
              disabled={pending || !comment.trim()}
              onClick={sendComment}
              size="sm"
            >
              Send
            </Button>
          </div>
        </PopoverContent>
      </Popover>
    </MessageActions>
  );
}
