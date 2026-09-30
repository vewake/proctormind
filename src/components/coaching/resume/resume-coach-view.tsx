"use client";
import * as React from "react";
import Link from "next/link";
import { toast } from "sonner";
import { ArrowRight, Copy, FileText, Info, Question, RefreshCw, Sparkles } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/misc";
import { Tooltip } from "@/components/ui/tooltip";
import { api } from "@/lib/api";
import type { ResumeCoachResponse, ResumeReview } from "@/lib/coaching";
import { cn, formatRelative } from "@/lib/utils";
import { IconTile, PageHeader } from "../ui";

type Bullet = ResumeReview["bullets"][number];

function storyHref(b: Bullet): string {
  const short = b.original
    .replace(/\[[^\]]*\]/g, "")
    .split(/\s+/)
    .slice(0, 8)
    .join(" ")
    .replace(/[,.;:–—-]+$/, "");
  const q = new URLSearchParams({ new: "1", title: short });
  if (b.anchor) q.set("anchor", b.anchor);
  return `/stories?${q.toString()}`;
}

/** The rewrite with [placeholders] marked as things to fill in. */
function WithPlaceholders({ text }: { text: string }) {
  const parts = text.split(/(\[[^\]]+\])/g);
  return (
    <>
      {parts.map((p, i) =>
        /^\[[^\]]+\]$/.test(p) ? (
          <mark key={i} className="rounded-md bg-accent-soft px-1 py-0.5 font-medium text-accent">
            {p}
            <span className="sr-only"> (fill in your real number)</span>
          </mark>
        ) : (
          <React.Fragment key={i}>{p}</React.Fragment>
        ),
      )}
    </>
  );
}

/** /resume-coach body. Generates the review on first visit (and when the resume changed). */
export function ResumeCoachView({ initial, detailedAvailable }: { initial: ResumeCoachResponse; detailedAvailable: boolean }) {
  const [data, setData] = React.useState(initial);
  const [loading, setLoading] = React.useState(initial.hasResume && (!initial.review || initial.stale));
  const [error, setError] = React.useState<string | null>(null);
  const autoRan = React.useRef(false);

  const run = React.useCallback(async (regenerate: boolean) => {
    setLoading(true);
    setError(null);
    try {
      setData(await api<ResumeCoachResponse>("/api/resume-coach", { body: { regenerate } }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Something went wrong";
      setError(msg);
      toast.error("Couldn't review your resume", { description: msg });
    } finally {
      setLoading(false);
    }
  }, []);

  // first visit / resume changed: make the review once (the guard keeps a dev double-mount from asking twice)
  React.useEffect(() => {
    if (autoRan.current || !initial.hasResume || (initial.review && !initial.stale)) return;
    autoRan.current = true;
    api<ResumeCoachResponse>("/api/resume-coach", { body: {} })
      .then((d) => setData(d))
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Something went wrong"))
      .finally(() => setLoading(false));
  }, [initial]);

  const review = data.review;
  const header = (
    <PageHeader
      eyebrow="Resume coach"
      title="Make every line pull its weight."
      description="Sharper rewrites for each line of your resume, and the questions an interviewer is likely to ask about it."
      actions={
        data.hasResume ? (
          <>
            <Button asChild variant="ghost" size="sm">
              <Link href="/profile">
                <FileText aria-hidden />
                Edit resume
              </Link>
            </Button>
            {review && (
              <Button variant="secondary" size="sm" onClick={() => void run(true)} loading={loading}>
                {!loading && <RefreshCw aria-hidden />}
                Regenerate
              </Button>
            )}
          </>
        ) : null
      }
    />
  );

  if (!data.hasResume) {
    return (
      <div className="flex flex-col gap-8">
        {header}
        <Card className="mx-auto flex max-w-xl flex-col items-center gap-3 p-8 text-center sm:p-10">
          <IconTile>
            <FileText aria-hidden />
          </IconTile>
          <h2 className="text-title-sm font-semibold tracking-[-0.02em]">Add your resume first</h2>
          <p className="text-body text-fg-muted">
            Upload it on your profile and come back. We&apos;ll go through it line by line.
          </p>
          <Button asChild className="mt-2 bg-accent-solid hover:bg-accent-solid-hover">
            <Link href="/profile">
              Go to your profile
              <ArrowRight aria-hidden />
            </Link>
          </Button>
        </Card>
      </div>
    );
  }

  const groups = new Map<string, Bullet[]>();
  for (const b of review?.bullets ?? []) {
    const k = b.section ?? "Resume";
    groups.set(k, [...(groups.get(k) ?? []), b]);
  }
  const toImprove = review?.bullets.filter((b) => b.rewrite.trim() !== b.original.trim()).length ?? 0;

  return (
    <div className="flex flex-col gap-8">
      {header}

      {loading && !review && <ReviewSkeleton />}
      {error && !review && !loading && (
        <Card className="flex flex-col items-start gap-3 p-6">
          <p className="text-body text-fg">We couldn&apos;t review your resume just now.</p>
          <p className="text-small text-fg-muted">{error}</p>
          <Button variant="secondary" size="sm" onClick={() => void run(false)}>
            Try again
          </Button>
        </Card>
      )}

      {review && (
        <>
          {data.stale && !loading && (
            <Banner
              text="Your resume changed since this review."
              action={
                <Button size="sm" variant="secondary" onClick={() => void run(false)}>
                  Refresh the review
                </Button>
              }
            />
          )}
          {!data.stale && data.canUpgrade && detailedAvailable && !loading && (
            <Banner
              text="A more detailed review with tailored rewrites is available."
              action={
                <Button size="sm" className="bg-accent-solid hover:bg-accent-solid-hover" onClick={() => void run(true)}>
                  <Sparkles aria-hidden />
                  Get the detailed review
                </Button>
              }
            />
          )}

          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,8fr)_minmax(0,4fr)] lg:gap-8">
            <div className={cn("flex min-w-0 flex-col gap-8 transition-opacity", loading && "opacity-60")} aria-busy={loading}>
              {[...groups.entries()].map(([section, bullets]) => (
                <section key={section} aria-label={section}>
                  <h2 className="mb-3 text-small font-semibold tracking-[-0.01em] text-fg-muted">{section}</h2>
                  <div className="flex flex-col gap-4">
                    {bullets.map((b) => (
                      <BulletCard key={b.path} b={b} />
                    ))}
                  </div>
                </section>
              ))}
            </div>

            <aside className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-24">
              <Card className="p-5">
                <p className="text-caption font-semibold tracking-[0.06em] text-accent uppercase">Overall</p>
                <p className="mt-2 text-body text-pretty text-fg">{review.summary}</p>
                <div className="mt-4 flex gap-6">
                  <div>
                    <p className="text-title font-semibold tabular-nums tracking-[-0.02em]">{review.bullets.length}</p>
                    <p className="text-caption text-fg-subtle">lines reviewed</p>
                  </div>
                  <div>
                    <p className="text-title font-semibold tabular-nums tracking-[-0.02em] text-accent">{toImprove}</p>
                    <p className="text-caption text-fg-subtle">worth rewriting</p>
                  </div>
                </div>
              </Card>
              {review.tips && review.tips.length > 0 && (
                <Card className="p-5">
                  <p className="text-small font-semibold text-fg">Across your resume</p>
                  <ul className="mt-2.5 flex flex-col gap-2">
                    {review.tips.map((t, i) => (
                      <li key={i} className="flex gap-2.5 text-small text-pretty text-fg-muted">
                        <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-accent" />
                        {t}
                      </li>
                    ))}
                  </ul>
                </Card>
              )}
              <p className="flex gap-2 px-1 text-caption text-fg-subtle">
                <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                <span>
                  Numbers in <span className="font-medium text-accent">[brackets]</span> are placeholders. Only put in figures you can
                  back up: interviewers ask.
                  {data.createdAt && ` Reviewed ${formatRelative(data.createdAt)}.`}
                  {review.generatedBy === "template" && !detailedAvailable && " Detailed rewrites aren't available right now, so this is a quick checklist review."}
                </span>
              </p>
            </aside>
          </div>
        </>
      )}
    </div>
  );
}

function Banner({ text, action }: { text: string; action: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-accent/30 bg-accent-soft px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
      <p className="text-small font-medium text-fg">{text}</p>
      {action}
    </div>
  );
}

function BulletCard({ b }: { b: Bullet }) {
  const changed = b.rewrite.trim() !== b.original.trim();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(b.rewrite);
      toast.success("Copied", { description: "Paste it into your resume and fill in the brackets." });
    } catch {
      toast.error("Couldn't copy. Select the text and copy it instead.");
    }
  };
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-col gap-4 p-4 sm:p-5">
        {changed ? (
          <>
            <div>
              <p className="text-caption font-medium text-fg-subtle">Now</p>
              <p className="mt-1 text-body text-pretty text-fg-muted">{b.original}</p>
              {b.issues && b.issues.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {b.issues.map((i) => (
                    <Badge key={i} tone="warning">
                      {i}
                    </Badge>
                  ))}
                </div>
              )}
            </div>
            <div className="rounded-xl border border-accent/25 bg-accent-soft/40 p-3.5">
              <p className="text-caption font-medium text-accent">Stronger</p>
              <p className="mt-1 text-body-lg text-pretty text-fg">
                <WithPlaceholders text={b.rewrite} />
              </p>
              <p className="mt-2 text-small text-pretty text-fg-muted">{b.why}</p>
            </div>
          </>
        ) : (
          <div>
            <div className="flex items-center gap-2">
              <Badge tone="success">Already strong</Badge>
            </div>
            <p className="mt-2 text-body-lg text-pretty text-fg">{b.original}</p>
            <p className="mt-1.5 text-small text-fg-muted">{b.why}</p>
          </div>
        )}

        {b.likelyQuestions.length > 0 && (
          <div>
            <p className="flex items-center gap-1.5 text-caption font-semibold text-fg">
              <Question className="size-3.5 text-fg-subtle" aria-hidden />
              An interviewer will likely ask
            </p>
            <ul className="mt-1.5 flex flex-col gap-1">
              {b.likelyQuestions.map((q, i) => (
                <li key={i} className="text-small text-pretty text-fg-muted">
                  {q}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-line bg-surface-2/50 px-4 py-2.5 sm:px-5">
        {changed && (
          <Tooltip content="Copies the rewrite. Your profile isn't changed.">
            <Button variant="ghost" size="sm" onClick={() => void copy()}>
              <Copy aria-hidden />
              Copy rewrite
            </Button>
          </Tooltip>
        )}
        <Button asChild variant="ghost" size="sm" className="ml-auto text-accent hover:text-accent">
          <Link href={storyHref(b)}>
            Turn into a story
            <ArrowRight aria-hidden />
          </Link>
        </Button>
      </div>
    </Card>
  );
}

function ReviewSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy aria-label="Reviewing your resume">
      <p className="text-small text-fg-muted">Reading your resume line by line. This can take up to half a minute.</p>
      {[0, 1, 2].map((i) => (
        <Card key={i} className="flex flex-col gap-3 p-5">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-4/5" />
          <Skeleton className="mt-2 h-16 w-full rounded-xl" />
        </Card>
      ))}
    </div>
  );
}
