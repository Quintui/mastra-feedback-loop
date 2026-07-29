import { ThumbsDown, ThumbsUp } from "lucide-react";
import Link from "next/link";

import { CopyTraceId } from "@/components/copy-trace-id";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { mastra } from "@/mastra";

// Reads observability storage on every visit — nothing to prerender.
export const dynamic = "force-dynamic";

/** The observability queries cap `perPage` at 100. */
const PER_PAGE = 100;

/**
 * How far the judges and the human have to diverge before it is worth
 * investigating. Scores are 0–1 and the human is 0 or 1, so this is a third of
 * the full range.
 */
const GAP_THRESHOLD = 0.3;

type Row = {
  comment: string | null;
  gap: number;
  human: "up" | "down";
  judge: number;
  scores: { scorerId: string; score: number; reason: string | null }[];
  traceId: string;
};

function verdict(row: Row) {
  if (row.gap >= GAP_THRESHOLD) {
    return {
      label: "Eval missed it",
      hint: "Judges approved, the human did not. The scorer is blind to something.",
      tone: "text-red-600 border-red-600/30 bg-red-600/5",
    };
  }

  if (row.gap <= -GAP_THRESHOLD) {
    return {
      label: "Eval too harsh",
      hint: "Judges marked it down, the human was happy. The rubric may not match what users want.",
      tone: "text-amber-600 border-amber-600/30 bg-amber-600/5",
    };
  }

  return {
    label: "Agreement",
    hint: "Judges and human reached the same conclusion.",
    tone: "text-emerald-600 border-emerald-600/30 bg-emerald-600/5",
  };
}

export default async function DisagreementsPage() {
  const observability = await mastra.getStorage()?.getStore("observability");

  const [feedbackResult, scoresResult] = await Promise.all([
    observability?.listFeedback({
      filters: { feedbackType: "thumbs" },
      orderBy: { field: "timestamp", direction: "ASC" },
      pagination: { page: 0, perPage: PER_PAGE },
    }),
    observability?.listScores({
      pagination: { page: 0, perPage: PER_PAGE },
    }),
  ]);

  // Latest thumb per trace — `addFeedback` appends, so a trace the user changed
  // their mind about has more than one row. Ascending order means last wins.
  const humanByTrace = new Map<string, { value: number; comment: string | null }>();

  for (const record of feedbackResult?.feedback ?? []) {
    if (!record.traceId || typeof record.value !== "number") continue;
    humanByTrace.set(record.traceId, {
      value: record.value,
      comment: record.comment ?? null,
    });
  }

  // Latest score per scorer per trace, for the same reason: a scorer can be
  // re-run against a trace, and counting both would skew the average.
  const scoresByTrace = new Map<string, Map<string, Row["scores"][number]>>();

  for (const record of scoresResult?.scores ?? []) {
    if (!record.traceId || typeof record.score !== "number") continue;

    const perScorer = scoresByTrace.get(record.traceId) ?? new Map();
    perScorer.set(record.scorerId, {
      scorerId: record.scorerId,
      score: record.score,
      reason: record.reason ?? null,
    });
    scoresByTrace.set(record.traceId, perScorer);
  }

  // The join: only traces carrying both a machine grade and a human one can
  // disagree, so the intersection is the whole dataset.
  const rows: Row[] = [];

  for (const [traceId, human] of humanByTrace) {
    const perScorer = scoresByTrace.get(traceId);
    if (!perScorer?.size) continue;

    const scores = [...perScorer.values()];
    const judge = scores.reduce((sum, s) => sum + s.score, 0) / scores.length;
    // Thumbs are 1/-1; normalise to the scorers' 0–1 range so the gap is
    // measured in the same units.
    const humanNormalised = human.value > 0 ? 1 : 0;

    rows.push({
      comment: human.comment,
      gap: judge - humanNormalised,
      human: human.value > 0 ? "up" : "down",
      judge,
      scores,
      traceId,
    });
  }

  // Widest disagreement first — the top of this table is the work queue.
  rows.sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap));

  const disagreements = rows.filter(
    (row) => Math.abs(row.gap) >= GAP_THRESHOLD,
  ).length;

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-5xl flex-col gap-6 p-6">
      <header className="flex flex-wrap items-baseline justify-between gap-4">
        <div>
          <h1 className="font-semibold text-lg">Judge vs. human</h1>
          <p className="max-w-2xl text-muted-foreground text-sm">
            Every answer that carries both an automated score and a human thumb,
            widest disagreement first. The rows at the top are where the eval is
            wrong — the scorers run on all traffic, so this is what says whether
            they can be trusted.
          </p>
        </div>
        <div className="flex gap-2">
          <Link className={cn(buttonVariants({ variant: "outline" }))} href="/feedback">
            Raw feedback
          </Link>
          <Link className={cn(buttonVariants({ variant: "outline" }))} href="/">
            Back to chat
          </Link>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="secondary">{rows.length} rated answers</Badge>
        <Badge variant="secondary">
          {disagreements} disagreement{disagreements === 1 ? "" : "s"}
        </Badge>
        <span className="text-muted-foreground text-xs">
          threshold ±{GAP_THRESHOLD}
        </span>
      </div>

      {rows.length === 0 ? (
        <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground text-sm">
          Nothing to compare yet — a trace needs both scorer results and a thumb.
          Rate a few replies in the chat and they will show up here.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-20">Human</TableHead>
                <TableHead className="w-20">Judges</TableHead>
                <TableHead className="w-20">Gap</TableHead>
                <TableHead className="w-36">Verdict</TableHead>
                <TableHead>Scorers</TableHead>
                <TableHead>Comment</TableHead>
                <TableHead className="w-24">Trace</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => {
                const result = verdict(row);

                return (
                  <TableRow key={row.traceId}>
                    <TableCell>
                      {row.human === "up" ? (
                        <ThumbsUp className="size-4 fill-current text-emerald-600" />
                      ) : (
                        <ThumbsDown className="size-4 fill-current text-red-600" />
                      )}
                    </TableCell>

                    <TableCell className="font-mono text-sm">
                      {row.judge.toFixed(2)}
                    </TableCell>

                    <TableCell
                      className={cn(
                        "font-mono text-sm",
                        Math.abs(row.gap) >= GAP_THRESHOLD
                          ? "font-semibold"
                          : "text-muted-foreground",
                      )}
                    >
                      {row.gap > 0 ? "+" : ""}
                      {row.gap.toFixed(2)}
                    </TableCell>

                    <TableCell>
                      <span
                        className={cn(
                          "inline-block rounded-md border px-2 py-0.5 text-xs",
                          result.tone,
                        )}
                        title={result.hint}
                      >
                        {result.label}
                      </span>
                    </TableCell>

                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {row.scores.map((score) => (
                          <span
                            className="rounded bg-muted px-1.5 py-0.5 font-mono text-muted-foreground text-xs"
                            key={score.scorerId}
                            title={score.reason ?? undefined}
                          >
                            {score.scorerId.replace(/-scorer$/, "")} {score.score}
                          </span>
                        ))}
                      </div>
                    </TableCell>

                    <TableCell className="text-sm">
                      {row.comment ?? (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>

                    <TableCell>
                      <CopyTraceId traceId={row.traceId} />
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </main>
  );
}
