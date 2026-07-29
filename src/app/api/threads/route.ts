import { NextResponse } from 'next/server';

import { mastra } from '@/mastra';
import { CHAT_AGENT_ID } from '@/mastra/agents/chat-agent';
import { RESOURCE_ID, type ChatThread } from '@/lib/chat';

async function getMemory() {
  return mastra.getAgentById(CHAT_AGENT_ID).getMemory();
}

/** Every conversation for this user, newest first. */
export async function GET() {
  const memory = await getMemory();

  if (!memory) {
    return NextResponse.json([]);
  }

  const { threads } = await memory.listThreads({
    filter: { resourceId: RESOURCE_ID },
    orderBy: { field: 'updatedAt', direction: 'DESC' },
    perPage: false,
  });

  return NextResponse.json(
    threads.map(
      (thread): ChatThread => ({
        id: thread.id,
        // Titles are filled in asynchronously by `generateTitle`, so a brand new
        // thread has none yet. `||` because an untitled thread comes back as an
        // empty string, not null.
        title: thread.title || null,
        createdAt: new Date(thread.createdAt).toISOString(),
        updatedAt: new Date(thread.updatedAt).toISOString(),
      }),
    ),
  );
}

export async function DELETE(req: Request) {
  const threadId = new URL(req.url).searchParams.get('threadId');

  if (!threadId) {
    return NextResponse.json({ error: 'threadId is required' }, { status: 400 });
  }

  const memory = await getMemory();
  await memory?.deleteThread(threadId);

  return NextResponse.json({ ok: true });
}
