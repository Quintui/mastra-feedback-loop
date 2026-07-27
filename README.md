# feedback-eval-loop

A Next.js chat app on [Mastra](https://mastra.ai) that closes the loop between a
response, the automated scorers that grade it, and the thumbs-up the user gives
it — all landing on the same trace.

- **Chat** — Mastra agent on `openrouter/anthropic/claude-sonnet-5`, streamed to
  the browser through AI SDK v7 and [AI Elements](https://ai-sdk.dev/elements).
- **Observability** — every turn is traced; traces, scores and feedback go to
  DuckDB, memory to LibSQL.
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

Studio is where the loop is meant to be visible. Feedback has no top-level page
— open **Traces**, select a trace, and the scorer results and user feedback are
attached to it there. With the relative storage paths below, Studio only shows
its own playground runs; see that section for why, and how to change it.

> **DuckDB is single-writer.** Two processes cannot hold the *same* observability
> database at once — the second fails to take the file lock. That does not bite
> with relative paths, since each process opens its own file, but it does the
> moment you point them at one. (`next build` trips the same lock across its
> static-generation workers; the build still succeeds.)

### Storage paths are relative — Studio sees its own database

`src/mastra/index.ts` uses `file:./mastra.db` and `./mastra.duckdb`, which keeps
the project portable but means the two processes do **not** share storage:
`next dev` runs from the project root while `mastra dev` runs from
`src/mastra/public`, so each resolves those paths to a different file and
silently creates its own database.

The practical effect: traces, scores and feedback produced by the chat app land
in `./mastra.duckdb`, and Studio's Traces view reads
`src/mastra/public/mastra.duckdb` — which only ever contains runs started from
Studio's own playground. To inspect the app's data in Studio, make both paths
absolute (`file:/absolute/path/to/mastra.db`), as the getting-started guide and
the storage overview ("Sharing the database with Studio") prescribe.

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
src/app/page.tsx                     chat UI
src/app/feedback/page.tsx            feedback list (server component, force-dynamic)
src/components/message-feedback.tsx  thumbs + comment controls
```

## Status

Verified end to end against a live key: chat, tracing, scorers, log forwarding,
and feedback. Thumbs and comments written from the app are readable through
`listFeedback()` and visible on their trace in Studio.
