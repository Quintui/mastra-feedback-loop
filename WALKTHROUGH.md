# feedback-eval-loop — technical walkthrough

Reference notes for scripting a video about this project. Written to be read
top-to-bottom: concept, then architecture, then the specific problems that were
hard, then what to demo on screen.

Every file reference is `path:line` against the current commit. Every claim
marked **verified** was checked at runtime during the build, not taken from
documentation — several documented behaviours turned out to be wrong, which is
itself part of the story.

---

## 1. The idea in one paragraph

Teams building on LLMs usually end up with two quality signals that never meet.
Automated scorers (an LLM grading another LLM) run on all traffic but nobody
validated the grader. Human thumbs are real signal but cover 1–2% of traffic and
skew toward people who were annoyed. This project writes both to the **same trace
ID**, which turns them into one dataset. The question that unlocks is *where do
the judges and the humans disagree* — those rows tell you the eval is wrong.
Where they agree, the scorer has earned the right to be trusted on the traffic no
human ever looked at.

The name is literal: feedback closes the loop on the evals.

---

## 2. Stack

| Layer | Choice | Notes |
| --- | --- | --- |
| Framework | Next.js 16.2.12 | App Router, Turbopack |
| Agent runtime | Mastra v1 (`@mastra/core` 1.52) | agents, memory, scorers, observability |
| Model | `openrouter/anthropic/claude-sonnet-5` | via Mastra's model router |
| Streaming | AI SDK v7 + `@mastra/ai-sdk` | `handleChatStream`, `useChat` |
| UI | shadcn/ui on **base-ui** + AI Elements | not Radix — matters, see §6.7 |
| Memory | libSQL file → **Turso** | threads, messages |
| Observability | DuckDB file → **ClickHouse** | traces, spans, scores, feedback |

Roughly 1,300 lines of hand-written code across 15 files, excluding vendored UI
components.

---

## 3. What the app actually does

A multi-conversation chat app where every turn is traced, graded by four
scorers, and ratable by the user — all three landing on one trace.

**Scorers** (`src/mastra/scorers/chat-scorers.ts`, wired at
`src/mastra/agents/chat-agent.ts:25`):

| Scorer | Type | Sampling |
| --- | --- | --- |
| Answer relevancy | LLM judge | 100% |
| Prompt alignment | LLM judge | 100% |
| Completeness | code-based, free | 100% |
| Toxicity | LLM judge | 25% |

The judge model is a separate env var (`MASTRA_JUDGE_MODEL`) from the chat model,
so grading cost is tunable independently. Scorers run asynchronously after the
response — they don't add latency.

**Feedback**: thumbs (`1` / `-1`, numeric so it aggregates) and free-text
comments, posted to `/api/feedback`.

**Threads**: sidebar with conversation list, create, switch, delete. Titles are
generated automatically.

---

## 4. Architecture

### 4.1 Request path

```
Browser (useChat)
  → POST /api/chat  { threadId, messages }
      ├─ mint traceId                        src/app/api/chat/route.ts:21
      ├─ handleChatStream → Mastra agent
      │    ├─ memory: recall + save          (Turso / libSQL)
      │    ├─ tool calls
      │    └─ spans → exporter               (ClickHouse / DuckDB)
      ├─ messageMetadata stamps traceId      :75
      └─ onFinish persists traceId to memory :49
  ← SSE stream (traceId on the first chunk)

  → POST /api/feedback { traceId, ... }
      └─ mastra.observability.addFeedback()  src/app/api/feedback/route.ts:18
```

### 4.2 Storage split

`src/mastra/index.ts:30` — a `MastraCompositeStore` routes domains to different
backends:

```ts
default:  LibSQLStore     // memory: threads, messages
domains: {
  observability: CLICKHOUSE_URL ? ClickHouse : DuckDB   // traces, scores, feedback
}
```

**Why two databases.** Memory is transactional row reads on every turn.
Observability is high-volume append traffic queried with aggregations — a
different access pattern that wants an OLAP store. No single adapter is good at
both, and Mastra's composite store exists precisely to route per domain.

**Local vs hosted is one env var per domain.** `CLICKHOUSE_URL` set → ClickHouse,
unset → local DuckDB file. `TURSO_DATABASE_URL` set → Turso, unset → local
`mastra.db`. Same code either way.

### 4.3 Observability config

`src/mastra/index.ts:59` — `MastraStorageExporter` (persists spans),
`MastraPlatformExporter` (optional Mastra Cloud), `SensitiveDataFilter` (redacts
tokens/passwords from span payloads), and `logging.level: 'info'`.

---

## 5. The core mechanism — how feedback finds its trace

This is the centrepiece of the whole project and the best thing to put on screen.

### The problem

**Nothing in Mastra or the AI SDK hands the browser a trace ID.** The framework
generates one internally, and by the time you could read it off a finished run,
the response has already streamed. So there's no way for the client to say "this
answer was bad" and have it land anywhere meaningful.

### The solution, in three steps

**Step 1 — mint the ID first, then tell the framework to use it.**
`src/app/api/chat/route.ts:21`

```ts
const traceId = newTraceId();               // 16 random bytes, hex
// ...
tracingOptions: { traceId, tags: ['chat'], metadata: { threadId, resourceId } }
```

This is backwards from normal tracing: we choose the ID, Mastra adopts it. It
accepts a caller-supplied `traceId` of 1–32 hex characters.

**Step 2 — stream it to the browser on the first chunk.** `:75`

```ts
messageMetadata: ({ part }) => {
  if (part.type === 'start') {
    assistantMessageId = part.messageId;     // see step 3
    return { traceId };
  }
}
```

AI SDK merges this into the message as `message.metadata`. It arrives with the
first token, so the thumbs buttons are live before the answer finishes.

**Step 3 — persist it, because step 2 only exists in the browser.** `:49`

This is the part that's easy to miss and the reason the feature broke on reload.
`messageMetadata` decorates the browser's in-memory copy. Refresh the page,
history is re-read from memory, and every restored message comes back without a
trace ID — so the buttons vanish from all of them.

The fix hinges on a detail worth calling out on camera: **the `start` chunk's
`messageId` is the exact row ID Mastra saves the assistant message under.**

> **Verified**, not documented. Captured the SSE stream and compared:
> `start.messageId = 75ce04a1-eb95-4992-ba59-545b58b4e957`, and the
> `mastra_messages` row id was identical.

So `onFinish` can look that row up and merge the trace ID into a field memory
already persists:

```ts
const { messages } = await memory.listMessagesById({ messageIds: [assistantMessageId] });
await memory.updateMessages({
  messages: [{ id: stored.id, content: { ...stored.content,
    metadata: { ...stored.content.metadata, traceId } } }],
});
```

**The payoff:** `toAISdkMessages` surfaces `content.metadata` as
`message.metadata` — the *same shape* the live stream produces. Restored messages
and streaming messages are indistinguishable to the UI. Zero special-casing.

### Honesty note for the video

Steps 1–3 are **not in the Mastra docs**. I looked for a documented
message↔trace correlation and there isn't one. This is invented plumbing — the
minimum needed to attach feedback to a specific answer. Worth saying out loud
rather than presenting as a blessed pattern.

I also evaluated the alternative (don't store anything; look the trace up by
message ID at feedback time) and rejected it with evidence: the message ID only
appears in a nested `model_step` span's `attributes`, never on the root
`agent_run` span that `listTraces` returns. A reverse lookup would need N+1
queries scanning an internal span shape. Storing one field is cheaper and more
stable.

---

## 6. The problems worth filming

Each of these is a self-contained segment. The common theme — and it's a good
one for a video about observability — is **things silently succeeding while
doing nothing**.

### 6.1 The two-database mystery

**Symptom:** feedback endpoint returns `200 OK`. Studio shows zero traces, zero
feedback, zero logs. No errors anywhere.

**Cause:** `next dev` runs from the project root. `mastra dev` runs from
`src/mastra/public`. A relative path like `./mastra.duckdb` resolves to a
*different file in each process*.

**Verified:** `lsof -a -p <pid> -d cwd` confirmed Studio's working directory. The
app's database had 1,440 spans, 12 scores, 4 feedback rows. Studio's had 8
playground traces. Nothing was ever lost — it was in a file Studio wasn't
reading. Each process silently created its own.

**Fixes, in ascending order of quality:** absolute paths (works, but pins the
repo to one machine) → a URL-addressed database (can't have this bug at all,
because a URL means the same thing in every process).

**Line for the video:** *"The data was never lost. It was in a file the dashboard
wasn't looking at."*

### 6.2 `addFeedback()` fails silently

`node_modules/@mastra/observability/dist/index.js` — `addFeedback` looks the
trace up in storage and **returns quietly if it isn't there**. The span exporter
batches on ~5 seconds. Click thumbs-up fast enough after a reply and the vote is
dropped while the endpoint reports success.

I originally added a `getTrace` pre-check returning `409`, then removed it when
the brief was "stay close to the docs." The current route reports `200` even
when the write is dropped — documented in the README as a known trade-off.

### 6.3 Feedback that didn't survive a refresh

Two bugs, same symptom, found in sequence:

1. Only the newest message had buttons at all → the persistence problem in §5.
2. Once fixed, buttons appeared but always *empty* → the vote was in storage,
   the UI simply never asked.

Fix for (2): one `listFeedback` filtered by `threadId` + `feedbackUserId`,
**oldest-first**, folded into a `traceId → {thumbs, commented}` map
(`src/app/api/feedback/route.ts:48`). Oldest-first is what makes a later vote
overwrite an earlier one — the ordering *is* the logic, no comparison code.

Subtle detail worth showing: history and feedback must be applied in the **same
React tick**, because the controls seed `useState` on first render. They're
fetched with `Promise.all` and set together.

### 6.4 The docs contradicted themselves

The ClickHouse reference says libSQL doesn't implement the observability domain.
The libSQL reference says it does. **Verified at runtime:** `getStore('observability')`
returns an `ObservabilityLibSQL` with working `listFeedback` and
`getFeedbackAggregate`.

This mattered — it meant the DuckDB composite setup may not have been necessary
at all. I had to correct myself mid-build.

**Takeaway for the video:** check the installed package, not the docs site.

### 6.5 API keys that aren't connection credentials

Hit **twice**, on two platforms, same shape of mistake:

- **ClickHouse Cloud** → "API key" (Key ID + Secret, Admin role) authenticates
  against the *Cloud management API*. Database access needs the SQL user password
  from the service's **Connect** panel.
- **Turso** → Settings → "API Tokens" manages the *organisation*. Database access
  needs `turso db tokens create <db>`.

Both produce `401` with no hint that you grabbed the wrong credential class.

**Rule worth stating on camera:** *if you found it under org Settings, it manages
infrastructure. Connection credentials live on the database itself.*

### 6.6 Studio doesn't load your `.env`

The sequel to §6.1, same root cause. Everything configured for ClickHouse, app
writing correctly, Studio still showing zero and *still writing to the old DuckDB
file*.

Because `mastra dev` runs from `src/mastra/public`, it never finds a project-root
`.env`. `CLICKHOUSE_URL` came through `undefined`, the conditional fell back to
local DuckDB, and nothing complained.

**Verified:** starting Studio with the vars exported into the shell made it
return the same traces immediately. `package.json` now does
`set -a && . ./.env && set +a && mastra dev`.

### 6.7 The small stuff that ate real time

- **Serif fonts everywhere.** Not a missing font — shadcn's init left
  `--font-sans: var(--font-sans)` in `globals.css`. A variable pointing at itself
  resolves to nothing, so `font-sans` had no family and fell back to serif.
- **Nested `<button>`s.** base-ui composes with `render={...}`, not Radix's
  `asChild`. `<TooltipTrigger>{button}</TooltipTrigger>` put a button inside a
  button — invalid HTML, hydration error on every message.
  `document.querySelectorAll('button button')` went 6 → 0 after the fix.
- **`buttonVariants()` without `cn()`.** The base class has `border-transparent`,
  the outline variant has `border-border`. Concatenated, transparent wins.
  `cn()` is where tailwind-merge resolves that — calling `buttonVariants()` raw
  skips it, and the border silently disappears.
- **`??` vs `||`, three times.** Nullish coalescing passes empty strings through.
  An empty env var became an empty database URL; an untitled thread came back as
  `""` and rendered as blank text.
- **Log level.** Log forwarding defaults to `warn`, not `debug` as the docs page
  claims, so Studio's Logs view stays empty on a healthy run. Setting
  `logging.level: 'info'` took it from 0 → 5 logs.

---

## 7. Multi-conversation support

Added last, strictly on the documented Memory API — no invention:

| Feature | Call |
| --- | --- |
| Sidebar list | `memory.listThreads({ filter: { resourceId }, orderBy, perPage: false })` |
| History | `memory.recall({ threadId, resourceId })` |
| Delete | `memory.deleteThread(threadId)` |
| Titles | `generateTitle: true` on the agent's `Memory` |

**There is no create endpoint, deliberately.** Mastra creates a thread on first
message, so "New conversation" is just a `crypto.randomUUID()` the client hasn't
used yet. Good detail for a video — the absence of code is the design.

The thread ID lives in the URL (`/?thread=<id>`), so reload and back/forward
work. `<ChatThread>` is keyed on it, so switching remounts and no state leaks
between conversations.

**The title race.** `generateTitle` runs *after* the reply, so a thread appears
in the sidebar before it has a name. A fixed 2.5s delay lost the race — caught it
in the browser, sidebar still saying "New conversation" while the API already had
the title. Replaced with a bounded poll (`src/app/page.tsx`): refresh after each
reply, and while the *active* thread is untitled, retry up to 5 times at 2s.
Bounded so an older untitled thread can't loop forever.

---

## 8. What to demo on camera

A sequence that shows the loop working, in about three minutes:

1. **Send a message.** Show the reply streaming, and the thumbs buttons appearing
   *before* it finishes — that's the streamed trace ID.
2. **Open Studio → Traces.** Show the trace: agent run, model generation, memory
   recall/save, tool call. Then the scorer results attached to it.
3. **Click thumbs-down + a comment.** Refresh Studio, show the feedback on the
   same trace, next to the automated scores. **This is the money shot** — machine
   grade and human grade on one record.
4. **Reload the app.** Thumbs-down is still filled in. That's §5 step 3 working.
5. **Open `/feedback`.** Every signal in one table.
6. **New conversation, switch back and forth.** Each thread keeps its own history
   and its own feedback state.

Optional dramatic beat: temporarily switch `src/mastra/index.ts` back to a
relative DuckDB path, restart both, and show Studio go empty while the app keeps
working perfectly. That's §6.1 reproduced live in about 30 seconds.

---

## 9. What this is *not* — say it on camera

Presenting this as production-ready would be wrong, and someone will notice:

- **`/api/feedback` has no auth.** Anyone can POST any `traceId` with any value.
  It also trusts `feedbackType` and `value` straight from the request body.
- **`RESOURCE_ID` is a hardcoded constant**, not a session. Threads work; users
  don't.
- **`addFeedback` appends.** Up → down → up writes three rows. The UI shows the
  latest, but `getFeedbackAggregate` counts all three. Left open deliberately.
- **The trace ID plumbing is invented** (§5).
- **DuckDB is dev-only** by the docs' own warning — in-process, single file,
  breaks on ephemeral filesystems.

---

## 10. Where this goes next — the actual payoff

Worth ending the video on, because it's *why* any of this matters:

**Calibrate the judges.** Join scorer results against feedback on the same trace.
Judges high + human bad = your eval is missing something. Judges low + human good
= you're optimising for a rubric users don't care about. These are the
highest-value rows you have.

**Build regression suites.** `mastra.datasets` is versioned. Every thumbs-down
becomes a test case. Before shipping a prompt change you stop asking "does this
feel better?" and start asking "does this fix the 40 cases users complained
about without breaking the 200 that worked?"

**Score history retroactively.** `scoreTraces` runs a *new* scorer over old
traces, so a scorer written to catch a reported failure can be validated against
known-bad examples before you trust it.

**Monitor per deployment.** `getFeedbackBreakdown` grouped by `entityVersionId`
turns a prompt change into something you can roll back on evidence, not vibes.
`getFeedbackAggregate` with `comparePeriod: 'previous_day'` for alerting.

The one-line thesis: **automated evals tell you what your graders think; human
feedback tells you where your graders are wrong.**
