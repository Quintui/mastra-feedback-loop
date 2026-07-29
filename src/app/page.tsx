"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";

import { ChatThread } from "@/components/chat-thread";
import { ThreadList } from "@/components/thread-list";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { ChatThread as ChatThreadType } from "@/lib/chat";
import { cn } from "@/lib/utils";

function Chat() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const activeThreadId = searchParams.get("thread") ?? undefined;

  const [threads, setThreads] = useState<ChatThreadType[]>([]);
  const [loading, setLoading] = useState(true);

  const loadThreads = useCallback(async () => {
    const res = await fetch("/api/threads");
    const list: ChatThreadType[] = await res.json();
    setThreads(Array.isArray(list) ? list : []);
    setLoading(false);
    return list;
  }, []);

  /**
   * `generateTitle` runs asynchronously after the reply, so the thread often
   * appears in the list before it has a name. Poll a few times rather than
   * guessing a delay, and give up so an older untitled thread can't loop.
   */
  const refreshThreads = useCallback(
    async (attempt = 0) => {
      const list = await loadThreads();
      const active = list.find((thread) => thread.id === activeThreadId);

      if (active && !active.title && attempt < 5) {
        setTimeout(() => refreshThreads(attempt + 1), 2000);
      }
    },
    [activeThreadId, loadThreads],
  );

  // The thread lives in the URL, so a reload or a back button lands on the same
  // conversation. On a cold visit, open the most recent one.
  useEffect(() => {
    loadThreads().then((list) => {
      if (!activeThreadId && list?.length) {
        router.replace(`/?thread=${list[0].id}`);
      }
    });
    // Only on mount — later refreshes go through loadThreads directly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const select = (threadId: string) => router.push(`/?thread=${threadId}`);

  // Mastra creates the thread on the first message, so a new conversation is
  // just an ID the client has not used yet — nothing to persist up front.
  const startNew = () => router.push(`/?thread=${crypto.randomUUID()}`);

  const remove = async (threadId: string) => {
    await fetch(`/api/threads?threadId=${encodeURIComponent(threadId)}`, {
      method: "DELETE",
    });

    const list = await loadThreads();

    if (threadId === activeThreadId) {
      const next = list.find((thread) => thread.id !== threadId);
      router.replace(next ? `/?thread=${next.id}` : `/?thread=${crypto.randomUUID()}`);
    }
  };

  return (
    <main className="mx-auto flex h-screen w-full max-w-5xl gap-4 p-6">
      <ThreadList
        activeThreadId={activeThreadId}
        loading={loading}
        onDelete={remove}
        onNew={startNew}
        onSelect={select}
        threads={threads}
      />

      <div className="flex min-w-0 flex-1 flex-col gap-4">
        <header className="flex items-center justify-between gap-4">
          <h1 className="font-semibold text-lg">Feedback Eval Loop</h1>
          <div className="flex gap-2">
            <Link
              className={cn(buttonVariants({ size: "sm", variant: "outline" }))}
              href="/disagreements"
            >
              Judge vs. human
            </Link>
            <Link
              className={cn(buttonVariants({ size: "sm", variant: "outline" }))}
              href="/feedback"
            >
              All feedback
            </Link>
          </div>
        </header>

        {activeThreadId ? (
          <ChatThread
            key={activeThreadId}
            onActivity={refreshThreads}
            threadId={activeThreadId}
          />
        ) : (
          <Skeleton className="flex-1" />
        )}
      </div>
    </main>
  );
}

export default function ChatPage() {
  // `useSearchParams` needs a Suspense boundary so the rest of the tree can
  // still be prerendered.
  return (
    <Suspense fallback={<Skeleton className="m-6 h-screen" />}>
      <Chat />
    </Suspense>
  );
}
