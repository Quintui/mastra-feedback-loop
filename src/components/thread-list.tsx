"use client";

import { MessagesSquare, Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import type { ChatThread } from "@/lib/chat";
import { cn } from "@/lib/utils";

const formatDay = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
});

export function ThreadList({
  activeThreadId,
  loading,
  onDelete,
  onNew,
  onSelect,
  threads,
}: {
  activeThreadId?: string;
  loading: boolean;
  onDelete: (threadId: string) => void;
  onNew: () => void;
  onSelect: (threadId: string) => void;
  threads: ChatThread[];
}) {
  return (
    <aside className="flex w-64 shrink-0 flex-col gap-3 border-r pr-4">
      <Button className="justify-start" onClick={onNew} size="sm" variant="outline">
        <Plus className="size-4" />
        New conversation
      </Button>

      <ScrollArea className="min-h-0 flex-1">
        <nav className="flex flex-col gap-0.5 pr-2">
          {loading && (
            <div className="flex flex-col gap-2 p-1">
              <Skeleton className="h-7 w-full" />
              <Skeleton className="h-7 w-4/5" />
              <Skeleton className="h-7 w-3/5" />
            </div>
          )}

          {!loading && threads.length === 0 && (
            <p className="px-2 py-6 text-center text-muted-foreground text-xs">
              No conversations yet.
            </p>
          )}

          {threads.map((thread) => {
            const active = thread.id === activeThreadId;

            return (
              <div
                className={cn(
                  "group flex items-center gap-1 rounded-md pr-1",
                  active ? "bg-muted" : "hover:bg-muted/60",
                )}
                key={thread.id}
              >
                <button
                  className="flex min-w-0 flex-1 flex-col items-start gap-0.5 px-2 py-1.5 text-left"
                  onClick={() => onSelect(thread.id)}
                  type="button"
                >
                  <span
                    className={cn(
                      "w-full truncate text-sm",
                      active ? "font-medium" : "text-foreground/80",
                    )}
                  >
                    {/* `generateTitle` fills this in a moment after the first reply. */}
                    {thread.title ?? "New conversation"}
                  </span>
                  <span className="text-muted-foreground text-xs">
                    {formatDay.format(new Date(thread.updatedAt))}
                  </span>
                </button>

                <Button
                  aria-label="Delete conversation"
                  className="opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
                  onClick={() => onDelete(thread.id)}
                  size="icon-xs"
                  variant="ghost"
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            );
          })}
        </nav>
      </ScrollArea>

      <p className="flex items-center gap-1.5 text-muted-foreground text-xs">
        <MessagesSquare className="size-3.5" />
        {threads.length} {threads.length === 1 ? "thread" : "threads"}
      </p>
    </aside>
  );
}
