import { MessageSquare, ThumbsDown, ThumbsUp } from "lucide-react";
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

// Every visit reads the observability store, so there is nothing to prerender.
// Without this, `next build` would try to render the page at build time and
// fight the app for DuckDB's single writer lock.
export const dynamic = "force-dynamic";

const PER_PAGE = 100;

const formatTimestamp = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
});

export default async function FeedbackPage() {
  const observability = await mastra.getStorage()?.getStore("observability");

  const { feedback } = (await observability?.listFeedback({
    orderBy: { field: "timestamp", direction: "DESC" },
    pagination: { page: 0, perPage: PER_PAGE },
  })) ?? { feedback: [] };

  // Counted from the rows on this page rather than `getFeedbackAggregate`, so
  // the totals always describe exactly what is in the table below.
  const thumbsUp = feedback.filter(
    (record) => record.feedbackType === "thumbs" && record.value === 1,
  ).length;
  const thumbsDown = feedback.filter(
    (record) => record.feedbackType === "thumbs" && record.value === -1,
  ).length;
  const comments = feedback.filter(
    (record) => record.feedbackType === "comment",
  ).length;

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-5xl flex-col gap-6 p-6">
      <header className="flex flex-wrap items-baseline justify-between gap-4">
        <div>
          <h1 className="font-semibold text-lg">Feedback</h1>
          <p className="text-muted-foreground text-sm">
            Every signal recorded through{" "}
            <code className="font-mono text-xs">addFeedback()</code>, newest
            first.
          </p>
        </div>
        {/* Links, not buttons — `buttonVariants` gives them the same look
            without base-ui's native-button semantics. `cn` is what resolves
            the variant's border against the base class. */}
        <div className="flex gap-2">
          <Link
            className={cn(buttonVariants({ variant: "outline" }))}
            href="/disagreements"
          >
            Judge vs. human
          </Link>
          <Link className={cn(buttonVariants({ variant: "outline" }))} href="/">
            Back to chat
          </Link>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="secondary">
          <ThumbsUp className="size-3.5 text-emerald-600" />
          {thumbsUp} good
        </Badge>
        <Badge variant="secondary">
          <ThumbsDown className="size-3.5 text-red-600" />
          {thumbsDown} bad
        </Badge>
        <Badge variant="secondary">
          <MessageSquare className="size-3.5" />
          {comments} comments
        </Badge>
      </div>

      {feedback.length === 0 ? (
        <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground text-sm">
          No feedback yet. Rate a reply in the chat and it will show up here.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-44">When</TableHead>
                <TableHead className="w-28">Signal</TableHead>
                <TableHead>Comment</TableHead>
                <TableHead className="w-36">Agent</TableHead>
                <TableHead className="w-28">Trace</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {feedback.map((record) => (
                <TableRow key={record.feedbackId ?? `${record.timestamp}`}>
                  <TableCell className="text-muted-foreground text-xs">
                    {formatTimestamp.format(new Date(record.timestamp))}
                  </TableCell>

                  <TableCell>
                    {record.feedbackType === "thumbs" ? (
                      record.value === 1 ? (
                        <span className="inline-flex items-center gap-1.5 text-emerald-600 text-sm">
                          <ThumbsUp className="size-4 fill-current" /> Good
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-red-600 text-sm">
                          <ThumbsDown className="size-4 fill-current" /> Bad
                        </span>
                      )
                    ) : (
                      <Badge variant="outline">{record.feedbackType}</Badge>
                    )}
                  </TableCell>

                  <TableCell className="text-sm">
                    {record.feedbackType === "comment"
                      ? String(record.value)
                      : (record.comment ?? (
                          <span className="text-muted-foreground">—</span>
                        ))}
                  </TableCell>

                  <TableCell className="text-muted-foreground text-sm">
                    {record.entityName ?? "—"}
                  </TableCell>

                  <TableCell>
                    {record.traceId ? (
                      <CopyTraceId traceId={record.traceId} />
                    ) : (
                      <span className="text-muted-foreground text-xs">—</span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </main>
  );
}
