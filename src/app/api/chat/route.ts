import { handleChatStream } from '@mastra/ai-sdk';
import { toAISdkMessages } from '@mastra/ai-sdk/ui';
import { createUIMessageStreamResponse } from 'ai';
import { NextResponse } from 'next/server';

import { mastra } from '@/mastra';
import { CHAT_AGENT_ID } from '@/mastra/agents/chat-agent';
import { newTraceId, RESOURCE_ID } from '@/lib/chat';

export const maxDuration = 60;

export async function POST(req: Request) {
  const { threadId, ...params } = await req.json();

  if (!threadId) {
    return NextResponse.json({ error: 'threadId is required' }, { status: 400 });
  }

  // Mint the trace ID up front and hand it to Mastra, so the same ID identifies
  // the trace in storage and travels to the client on the message.
  const traceId = newTraceId();

  // The `start` chunk carries the ID Mastra will save the assistant message
  // under, so it is the key that ties the trace to a row in memory.
  let assistantMessageId: string | undefined;

  const stream = await handleChatStream({
    mastra,
    agentId: CHAT_AGENT_ID,
    // The installed `ai` package is v7, whose UI message stream types match
    // Mastra's 'v6' output. The default ('v5') will not typecheck here.
    version: 'v6',
    params: {
      ...params,
      memory: {
        ...params.memory,
        thread: threadId,
        resource: RESOURCE_ID,
      },
      tracingOptions: {
        traceId,
        tags: ['chat'],
        metadata: { threadId, resourceId: RESOURCE_ID },
      },
      // Streamed metadata lives only in the browser's copy of the message, so
      // write the trace ID onto the stored message as well. Memory persists
      // `content.metadata` and hands it back on recall, which is what keeps
      // feedback working after a reload.
      onFinish: async () => {
        const memory = await mastra.getStorage()?.getStore('memory');
        if (!memory || !assistantMessageId) return;

        const { messages } = await memory.listMessagesById({
          messageIds: [assistantMessageId],
        });
        const stored = messages[0];
        if (!stored) return;

        await memory.updateMessages({
          messages: [
            {
              id: stored.id,
              content: {
                ...stored.content,
                metadata: { ...stored.content.metadata, traceId },
              },
            },
          ],
        });
      },
    },
    // Stamps the trace ID onto the assistant message as `metadata.traceId`.
    // `start` is enough — AI SDK merges metadata into the message as it streams,
    // so the feedback buttons are live before the answer finishes.
    messageMetadata: ({ part }) => {
      if (part.type === 'start') {
        // Present at runtime, but absent from the v6 start-part type.
        if ('messageId' in part && typeof part.messageId === 'string') {
          assistantMessageId = part.messageId;
        }
        return { traceId };
      }
    },
  });

  return createUIMessageStreamResponse({ stream });
}

export async function GET(req: Request) {
  const threadId = new URL(req.url).searchParams.get('threadId');

  if (!threadId) {
    return NextResponse.json({ error: 'threadId is required' }, { status: 400 });
  }

  const memory = await mastra.getAgentById(CHAT_AGENT_ID).getMemory();

  let response = null;
  try {
    response = await memory?.recall({ threadId, resourceId: RESOURCE_ID });
  } catch {
    // Thread does not exist yet — a new conversation before its first message.
  }

  return NextResponse.json(
    toAISdkMessages(response?.messages || [], { version: 'v6' }),
  );
}
