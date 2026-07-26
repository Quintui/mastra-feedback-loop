import { NextResponse } from 'next/server';

import { mastra } from '@/mastra';
import { RESOURCE_ID } from '@/lib/chat';

export async function POST(req: Request) {
  const { traceId, feedbackType, value, comment } = await req.json();

  // `addFeedback` is optional on the observability entrypoint, so check it —
  // https://mastra.ai/docs/observability/feedback
  if (!mastra.observability.addFeedback) {
    return NextResponse.json(
      { error: 'Feedback is not supported by the active observability implementation' },
      { status: 501 },
    );
  }

  await mastra.observability.addFeedback({
    traceId,
    feedback: {
      feedbackSource: 'user',
      feedbackType,
      value,
      comment,
      feedbackUserId: RESOURCE_ID,
    },
  });

  return NextResponse.json({ ok: true });
}
