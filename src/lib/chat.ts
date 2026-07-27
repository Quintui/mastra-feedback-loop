import { randomBytes } from 'node:crypto';

/**
 * Single-user demo: one fixed thread so refreshing the page restores history.
 * In a real app these come from the signed-in user and the selected conversation.
 */
export const THREAD_ID = 'demo-thread';
export const RESOURCE_ID = 'demo-user';

/**
 * Mastra accepts a caller-supplied trace ID (1-32 hex chars) via
 * `tracingOptions.traceId`. Minting it here — rather than trying to read it back
 * off the finished run — is what lets us stream the ID to the browser while the
 * response is still generating, so feedback can be attached to the exact trace.
 */
export function newTraceId(): string {
  return randomBytes(16).toString('hex');
}

/** Metadata attached to every assistant UI message. */
export type ChatMessageMetadata = {
  traceId?: string;
};

export type Thumbs = 'up' | 'down';

/** The feedback this user has already left on one trace. */
export type TraceFeedback = {
  thumbs: Thumbs | null;
  commented: boolean;
};
