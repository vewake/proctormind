"use client";
import * as React from "react";
import { ChatCenteredText, CircleAlert, CircleCheck, Info, PaperPlaneRight, RotateCcw } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Markdown } from "@/components/ui/markdown";
import type { PublicReviewTask, ReviewComment, ReviewGrade, ReviewTaskSummary } from "@/lib/formats";
import type { Difficulty } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Card, CardBar, DifficultyBadge, ErrorNote, GenerateDialog, OptionPills, SourceBadge, TaskPicker, errorText, labApi } from "../sql/lab-kit";
import { DiffView, type DiffComment } from "./diff-view";

function ScoreSummary({ grade }: { grade: ReviewGrade }) {
  const pct = Math.round(grade.score * 100);
  const tone = pct >= 80 ? "text-success-fg" : pct >= 50 ? "text-accent" : "text-warning-fg";
  const bar = pct >= 80 ? "bg-success" : pct >= 50 ? "bg-accent" : "bg-warning";
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-small font-medium text-fg-muted">
          You caught {grade.found} of {grade.total} issues
        </p>
        <p className={cn("text-title font-semibold tracking-[-0.02em] tabular-nums", tone)}>
          {pct}
          <span className="text-caption font-medium text-fg-subtle">/100</span>
        </p>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-3" role="meter" aria-label="Review score" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
        <div className={cn("h-full rounded-full", bar)} style={{ width: `${pct}%` }} />
      </div>
      <p className="text-caption text-fg-subtle">Serious issues count three times as much as minor ones.</p>
    </div>
  );
}

export function ReviewPanel({
  reviews: initialReviews,
  initial,
  canGenerate,
}: {
  reviews: ReviewTaskSummary[];
  initial: PublicReviewTask | null;
  canGenerate: boolean;
}) {
  const [reviews, setReviews] = React.useState(initialReviews);
  const [task, setTask] = React.useState<PublicReviewTask | null>(initial);
  const [comments, setComments] = React.useState<ReviewComment[]>([]);
  const [grade, setGrade] = React.useState<ReviewGrade | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [genDifficulty, setGenDifficulty] = React.useState<Difficulty>(3);

  const select = async (id: string) => {
    if (id === task?.id) return;
    setLoading(true);
    setError(null);
    try {
      const { review } = await labApi<{ review: PublicReviewTask }>(`/api/labs/debug?review=${encodeURIComponent(id)}`);
      setTask(review);
      setComments([]);
      setGrade(null);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  };

  const submit = async () => {
    if (!task || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const { grade: g } = await labApi<{ grade: ReviewGrade }>("/api/labs/debug/review", { id: task.id, comments });
      setGrade(g);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSubmitting(false);
    }
  };

  const generate = async (): Promise<string | null> => {
    try {
      const { review } = await labApi<{ review: ReviewTaskSummary }>("/api/labs/debug/generate", { kind: "review", difficulty: genDifficulty });
      setReviews((rs) => [review, ...rs.filter((x) => x.id !== review.id)]);
      await select(review.id);
      return null;
    } catch (err) {
      return errorText(err);
    }
  };

  const diffComments: DiffComment[] = comments.map((c, index) => ({ ...c, index }));
  const locked = grade !== null;

  return (
    <div className="flex flex-col gap-6">
      <TaskPicker
        label="Choose a change to review"
        items={reviews.map((r) => ({ ...r, detail: `${r.language} · ${r.issueCount} issues` }))}
        value={task?.id ?? null}
        onChange={select}
        generate={
          <GenerateDialog
            buttonLabel="New review for me"
            title="A new change to review"
            description="A realistic pull request in your stack, with a few problems a careful reviewer should catch."
            busyText="Writing the change… usually under half a minute."
            onGenerate={generate}
            disabled={!canGenerate}
            disabledReason="New reviews aren't available right now."
          >
            <OptionPills
              label="Level"
              value={genDifficulty}
              onChange={setGenDifficulty}
              options={[
                { value: 2, label: "Easy" },
                { value: 3, label: "Medium" },
                { value: 4, label: "Hard" },
              ]}
            />
          </GenerateDialog>
        }
      />

      {error && <ErrorNote>{error}</ErrorNote>}

      {task && (
        <div className={cn("grid items-start gap-6 lg:grid-cols-[minmax(0,8fr)_minmax(0,4fr)]", loading && "pointer-events-none opacity-60")}>
          <div className="flex min-w-0 flex-col gap-4">
            <Card className="p-5">
              <div className="flex flex-wrap items-center gap-2">
                <DifficultyBadge difficulty={task.difficulty} />
                <Badge tone="outline">{task.language}</Badge>
                <SourceBadge source={task.source} />
              </div>
              <Markdown className="mt-3 text-body">{task.context}</Markdown>
            </Card>
            {!locked && (
              <p className="flex items-start gap-2 px-1 text-small text-fg-muted">
                <Info className="mt-0.5 size-4 shrink-0 text-fg-subtle" />
                Click any line to leave a comment. Say what could go wrong and what you&apos;d change — about {task.issueCount} things need attention.
              </p>
            )}
            <DiffView
              diff={task.diff}
              comments={diffComments}
              onAddComment={locked ? undefined : (file, line, text) => setComments((cs) => [...cs, { file, line, text }])}
              onRemoveComment={locked ? undefined : (i) => setComments((cs) => cs.filter((_, j) => j !== i))}
              issues={grade?.issues}
            />
          </div>

          <div className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-20">
            <Card className="overflow-hidden">
              <CardBar>
                <ChatCenteredText className="size-4 text-fg-subtle" />
                Your review
                <span className="text-fg-subtle">· {comments.length} comment{comments.length === 1 ? "" : "s"}</span>
              </CardBar>
              <div className="flex flex-col gap-4 p-4">
                {grade ? (
                  <>
                    <ScoreSummary grade={grade} />
                    <ul className="flex flex-col gap-2">
                      {grade.issues.map((x) => (
                        <li key={x.id} className="flex items-start gap-2 text-small">
                          {x.found ? (
                            <CircleCheck weight="fill" className="mt-0.5 size-4 shrink-0 text-success-fg" />
                          ) : (
                            <CircleAlert weight="fill" className="mt-0.5 size-4 shrink-0 text-warning-fg" />
                          )}
                          <span className="text-fg">
                            {x.title}
                            <span className="text-fg-subtle"> · line {x.line}</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                    {grade.otherComments.length > 0 && (
                      <p className="text-caption text-fg-subtle">
                        {grade.otherComments.length} of your comments didn&apos;t match a planted issue — they may still be fair points.
                      </p>
                    )}
                    {grade.matchedBy === "lines" && (
                      <p className="text-caption text-fg-subtle">Comments were matched by where they sit and the words they use.</p>
                    )}
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setGrade(null);
                        setComments([]);
                      }}
                    >
                      <RotateCcw />
                      Review again
                    </Button>
                  </>
                ) : (
                  <>
                    {comments.length === 0 ? (
                      <p className="text-small text-fg-subtle">No comments yet.</p>
                    ) : (
                      <ol className="flex flex-col gap-2">
                        {comments.map((c, i) => (
                          <li key={i} className="rounded-xl bg-surface-2/60 px-3 py-2 text-small">
                            <span className="font-mono text-micro text-fg-subtle">line {c.line}</span>
                            <p className="mt-0.5 line-clamp-3 text-fg">{c.text}</p>
                          </li>
                        ))}
                      </ol>
                    )}
                    <Button className="bg-accent-solid hover:bg-accent-solid-hover" onClick={submit} loading={submitting} disabled={comments.length === 0}>
                      <PaperPlaneRight />
                      Submit review
                    </Button>
                  </>
                )}
              </div>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
