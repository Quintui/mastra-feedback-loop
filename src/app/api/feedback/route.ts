import { NextResponse } from 'next/server';

import { mastra } from '@/mastra';
import { RESOURCE_ID, type TraceFeedback } from '@/lib/chat';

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

/**
 * What this user already said about this thread, keyed by trace, so a reload
 * restores the filled-in thumb instead of an empty one.
 */
export async function GET(req: Request) {
  const threadId = new URL(req.url).searchParams.get('threadId');

  if (!threadId) {
    return NextResponse.json({ error: 'threadId is required' }, { status: 400 });
  }

  const observability = await mastra.getStorage()?.getStore('observability');
  if (!observability) {
    return NextResponse.json({});
  }

  const { feedback } = await observability.listFeedback({
    filters: { threadId, feedbackUserId: RESOURCE_ID },
    // Oldest first, so a later vote on a trace overwrites the earlier one.
    // `addFeedback` appends rather than replaces, so a message the user
    // changed their mind about has more than one row.
    orderBy: { field: 'timestamp', direction: 'ASC' },
  });

  const byTrace: Record<string, TraceFeedback> = {};

  for (const record of feedback) {
    if (!record.traceId) continue;

    const entry = byTrace[record.traceId] ?? { thumbs: null, commented: false };
    byTrace[record.traceId] = entry;

    if (record.feedbackType === 'thumbs') {
      entry.thumbs = record.value === 1 ? 'up' : 'down';
    } else if (record.feedbackType === 'comment') {
      entry.commented = true;
    }
  }

  return NextResponse.json(byTrace);
}
