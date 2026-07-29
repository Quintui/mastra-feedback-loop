import { randomBytes } from 'node:crypto';

/**
 * Single-user demo: every thread belongs to this one resource. In a real app it
 * would come from the signed-in user. The thread, by contrast, is chosen by the
 * client — see `?thread=` on the chat page.
 */
export const RESOURCE_ID = 'demo-user';

/** A conversation in the sidebar, as returned by `memory.listThreads()`. */
export type ChatThread = {
  id: string;
  title: string | null;
  createdAt: string;
  updatedAt: string;
};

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
