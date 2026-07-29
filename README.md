# feedback-eval-loop

A Next.js chat app on [Mastra](https://mastra.ai) that closes the loop between a
response, the automated scorers that grade it, and the thumbs-up the user gives
it — all landing on the same trace.

- **Chat** — Mastra agent on `openrouter/anthropic/claude-sonnet-5`, streamed to
  the browser through AI SDK v7 and [AI Elements](https://ai-sdk.dev/elements).
  Multiple conversations, listed in a sidebar and named by `generateTitle`.
- **Observability** — every turn is traced; traces, scores and feedback go to
  ClickHouse (or local DuckDB), memory to Turso (or local libSQL).
- **Scorers** — answer relevancy, prompt alignment and completeness run on every
  response, toxicity on a 25% sample.
- **Feedback** — thumbs and comments post to `/api/feedback`, which calls
  `mastra.observability.addFeedback()` against the trace that produced that
  message. `/feedback` lists everything recorded so far.

## Setup

```bash
npm install
cp .env.example .env
```

Put an [OpenRouter key](https://openrouter.ai/keys) in `.env` as
`OPENROUTER_API_KEY`. That one key serves both the chat agent and the LLM judges
used by the scorers. Everything else in `.env.example` is optional.

## Run

```bash
npm run dev            # chat app → http://localhost:3000
npm run mastra         # Studio   → http://localhost:4111 (API on /api)
```

Studio is where the loop is visible. Feedback has no top-level page — open
**Traces**, select a trace, and the scorer results and user feedback are attached
to it there. The app's own `/feedback` page lists the raw records.

> **`npm run mastra` sources `.env` first, and that is load-bearing.** Studio's
> server runs with its working directory set to `src/mastra/public`, so it never
> finds a project-root `.env` on its own. Without the vars, `CLICKHOUSE_URL` is
> undefined, `src/mastra/index.ts` falls back to the local DuckDB file, and
> Studio looks empty while the app records normally.

### Storage

| Domain | Local default | Hosted |
| --- | --- | --- |
| memory (threads, messages) | `file:./mastra.db` | Turso — set `TURSO_DATABASE_URL` |
| observability (traces, scores, feedback) | `./mastra.duckdb` | ClickHouse — set `CLICKHOUSE_URL` |

Setting the URL is what switches each domain over; unset, both fall back to a
local file.

**Prefer the hosted stores if you want Studio to show the app's data.** A
relative file path resolves against each process's working directory, and the
app and Studio have different ones — so each silently creates its own database
and Studio's Traces view stays empty. A URL means the same thing in both
processes. It also drops DuckDB's single-writer lock, so the app and Studio can
run at the same time. (Absolute file paths fix the first problem but not the
second.)

### Logs

Log forwarding to observability storage defaults to level `warn`, so Studio's
Logs view stays empty on a healthy run. `src/mastra/index.ts` sets
`observability.configs.default.logging.level` to `'info'` so ordinary activity is
recorded. (Note the docs page states the default is `'debug'`; the installed
types say `'warn'`, and the observed behaviour matches the types.)

## How feedback finds its trace

Neither Mastra nor the AI SDK hands the client a trace ID on its own, so the
route mints one:

1. `src/app/api/chat/route.ts` generates a hex ID and passes it as
   `tracingOptions.traceId`, which fixes the ID Mastra records under.
2. The same ID is stamped onto the streaming assistant message via
   `handleChatStream`'s `messageMetadata` callback, so it reaches the browser on
   the first chunk — the feedback buttons are live before the answer finishes.
3. `onFinish` writes the ID into the *stored* message's `content.metadata`, so
   it outlives the stream (see below).
4. `MessageFeedback` posts that ID back to `/api/feedback`.

These steps are the one part of this app that the Mastra docs do not spell out.
They are what make feedback attachable to a specific answer; without them the
browser never learns which trace to rate.

### Why the ID has to be persisted

`messageMetadata` only decorates the browser's in-memory copy of the message.
Reload the page and history is re-read from Mastra memory, which knows nothing
about the stream — every restored message comes back without a trace ID, and the
feedback buttons disappear on all of them.

The fix is to store it. The `start` chunk carries the ID Mastra will save the
assistant message under, so `onFinish` can look that row up
(`listMessagesById`) and merge `traceId` into `content.metadata`
(`updateMessages`). Memory persists that field and returns it on recall, and
`toAISdkMessages` surfaces it as `message.metadata` — the same shape the live
stream produces, so the UI needs no special case for restored messages.

### Reading it back

`GET /api/feedback` runs one `listFeedback` filtered by `threadId` and
`feedbackUserId`, oldest first, and folds it into a `traceId → {thumbs,
commented}` map, so a reload restores the filled-in thumb rather than an empty
one. Oldest-first ordering is what makes a later vote win. The chat page
resolves history and feedback together, since the controls seed their state on
first render.

`addFeedback()` appends rather than replaces, so changing your mind leaves more
than one row on a trace. The UI shows the latest; the aggregate queries still
count them all.

One caveat to know about: `addFeedback()` looks the trace up in storage and
returns silently if it isn't there yet. The span exporter batches (~5s), so
feedback clicked immediately after a reply can be dropped — and the route still
answers `200`, because that is what the documented call gives you.

## Layout

```
src/mastra/index.ts                  Mastra instance: agent, scorers, storage, observability
src/mastra/agents/chat-agent.ts      the chat agent and its attached scorers
src/mastra/scorers/chat-scorers.ts   prebuilt scorer configuration
src/app/api/chat/route.ts            streaming chat + trace ID minting/persistence
src/app/api/feedback/route.ts        addFeedback()
src/app/api/threads/route.ts         thread list / delete (Memory API)
src/app/page.tsx                     shell: thread sidebar + active conversation
src/components/chat-thread.tsx       one conversation, keyed on threadId
src/components/thread-list.tsx       sidebar
src/app/feedback/page.tsx            feedback list (server component, force-dynamic)
src/components/message-feedback.tsx  thumbs + comment controls
```

## Status

Verified end to end against a live key: chat, tracing, scorers, log forwarding,
and feedback. Thumbs and comments written from the app are readable through
`listFeedback()` and visible on their trace in Studio.
