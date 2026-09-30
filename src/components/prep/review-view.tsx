"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Markdown } from "@/components/ui/markdown";
import { Skeleton } from "@/components/ui/misc";
import { PageHeader } from "@/components/ui/page-title";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  Copy,
  Lightbulb,
  Stop,
  TriangleAlert,
  Volume2,
  X,
} from "@/components/icons";
import { api } from "@/lib/api";
import type { Explanation, ReviewItemView } from "@/lib/prep";
import { LANGUAGE_LABELS } from "@/lib/types";
import { cn } from "@/lib/utils";
import { KIND_ICON } from "./parts";
import { useSpeak } from "./speak";
import { SaveQuestionButton, SavedNote } from "@/components/saved";

const KIND_LABEL = { coding: "Coding", mcq: "Multiple choice", conceptual: "Explain out loud" } as const;
const DIFFICULTY = ["", "Warm-up", "Easy", "Medium", "Hard", "Expert"];

function CodeBlock({ code, label }: { code: string; label: string }) {
  const [copied, setCopied] = React.useState(false);
  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-[var(--editor-bg)]">
      <div className="flex items-center justify-between border-b border-line px-4 py-2">
        <span className="text-caption font-medium text-fg-muted">{label}</span>
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard?.writeText(code).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            });
          }}
          className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-caption text-fg-muted hover:bg-surface-2 hover:text-fg"
        >
          {copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="max-h-[28rem] overflow-auto p-4 font-mono text-small leading-relaxed text-fg">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function ExplanationSkeleton() {
  return (
    <Card className="flex flex-col gap-4 p-6" aria-busy="true" aria-label="Preparing the walkthrough">
      <p className="text-small text-fg-muted">Mira is putting together a walkthrough…</p>
      <Skeleton className="h-5 w-2/3" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-11/12" />
      <Skeleton className="h-4 w-4/5" />
      <Skeleton className="mt-4 h-24 w-full" />
    </Card>
  );
}

function ExplanationBody({ ex, item }: { ex: Explanation; item: ReviewItemView }) {
  const router = useRouter();
  const { speak, stop, speaking } = useSpeak();
  const [showSolution, setShowSolution] = React.useState(false);
  const [marking, setMarking] = React.useState<"knew" | "shaky" | null>(null);

  const listenText = [ex.keyIdea, ex.steps.length ? `Here's the walkthrough. ${ex.steps.join(" ")}` : ""].filter(Boolean).join(" ");

  const mark = async (outcome: "knew" | "shaky") => {
    setMarking(outcome);
    try {
      await api(`/api/prep/review/${item.itemId}`, { method: "POST", body: { outcome } });
      toast.success(outcome === "knew" ? "Nice — it'll come back in a few days to make sure it sticks." : "Okay — it'll come back tomorrow.");
      router.push("/plan#review");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't save that");
      setMarking(null);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <Card className="p-6">
        <div className="flex items-start justify-between gap-3">
          <p className="flex items-center gap-2 text-small font-semibold text-accent">
            <Lightbulb className="size-4" aria-hidden /> The key idea
          </p>
          <Button size="sm" variant="ghost" onClick={() => (speaking ? stop() : void speak(listenText))} aria-pressed={speaking}>
            {speaking ? <Stop aria-hidden /> : <Volume2 aria-hidden />}
            {speaking ? "Stop" : "Listen"}
          </Button>
        </div>
        <p className="mt-3 text-lead text-pretty text-fg">{ex.keyIdea}</p>
        {ex.whatWentWrong && (
          <div className="mt-5 flex gap-3 rounded-2xl bg-warning-soft px-4 py-3">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning-fg" aria-hidden />
            <p className="text-body text-pretty text-fg">{ex.whatWentWrong}</p>
          </div>
        )}
      </Card>

      {ex.steps.length > 0 && (
        <Card className="p-6">
          <h2 className="text-body-lg font-semibold text-fg">Walkthrough</h2>
          <ol className="mt-3 flex flex-col gap-3">
            {ex.steps.map((s, i) => (
              <li key={i} className="flex gap-3">
                <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-surface-2 text-caption font-semibold text-fg-muted tabular-nums">
                  {i + 1}
                </span>
                <p className="text-body text-pretty text-fg">{s}</p>
              </li>
            ))}
          </ol>
        </Card>
      )}

      {ex.pitfalls.length > 0 && (
        <Card className="p-6">
          <h2 className="text-body-lg font-semibold text-fg">Watch out for</h2>
          <ul className="mt-3 flex flex-col gap-2">
            {ex.pitfalls.map((p, i) => (
              <li key={i} className="flex gap-2.5 text-body text-pretty text-fg">
                <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-fg-subtle" />
                {p}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {ex.modelAnswer && ex.modelAnswer.length > 0 && (
        <Card className="p-6">
          <h2 className="text-body-lg font-semibold text-fg">{item.kind === "mcq" ? "The answer" : "A strong answer covers"}</h2>
          <ul className="mt-3 flex flex-col gap-2">
            {ex.modelAnswer.map((p, i) => (
              <li key={i} className="flex gap-2.5 text-body text-pretty text-fg">
                <Check className="mt-1 size-4 shrink-0 text-success" aria-hidden />
                {p}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {ex.solution && (
        <div>
          <button
            type="button"
            onClick={() => setShowSolution((v) => !v)}
            aria-expanded={showSolution}
            className="inline-flex cursor-pointer items-center gap-1.5 text-small font-medium text-fg-muted hover:text-fg"
          >
            <ChevronDown className={cn("size-4 transition-transform", showSolution && "rotate-180")} aria-hidden />
            {showSolution ? "Hide the solution" : "Show the solution"}
            {!showSolution && <span className="font-normal text-fg-subtle">— try it yourself first</span>}
          </button>
          {showSolution && (
            <div className="mt-3">
              <CodeBlock
                code={ex.solution.code}
                label={`${LANGUAGE_LABELS[ex.solution.language]}${ex.solution.time ? ` · ${ex.solution.time} time` : ""}${ex.solution.space ? ` · ${ex.solution.space} space` : ""}`}
              />
            </div>
          )}
        </div>
      )}

      <Card className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1">
          <p className="text-body font-medium text-fg">Lock it in</p>
          <p className="text-small text-fg-muted">A fresh question on the same idea is the best test.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" size="sm" loading={marking === "shaky"} disabled={marking != null} onClick={() => void mark("shaky")}>
            Still shaky
          </Button>
          <Button variant="secondary" size="sm" loading={marking === "knew"} disabled={marking != null} onClick={() => void mark("knew")}>
            <Check aria-hidden />
            I&rsquo;ve got it
          </Button>
          <Button asChild size="sm">
            <Link href={ex.similar.href}>
              {ex.similar.label}
              <ArrowRight aria-hidden />
            </Link>
          </Button>
        </div>
      </Card>
    </div>
  );
}

function QuestionCard({ item }: { item: ReviewItemView }) {
  return (
    <Card className="p-6">
      <h2 className="text-body-lg font-semibold text-fg">The question</h2>
      <Markdown className="mt-3 text-body">{item.prompt}</Markdown>
      {item.options && (
        <ul className="mt-4 flex flex-col gap-2">
          {item.options.map((o, i) => {
            const correct = item.answerIndex === i;
            const chosen = item.choiceIndex === i;
            return (
              <li
                key={i}
                className={cn(
                  "flex items-start gap-3 rounded-xl border px-3 py-2.5 text-body",
                  correct ? "border-success/40 bg-success-soft" : chosen ? "border-danger/40 bg-danger-soft" : "border-line",
                )}
              >
                <span className="font-mono text-caption text-fg-muted">{String.fromCharCode(65 + i)}</span>
                <span className="min-w-0 flex-1 text-fg">{o}</span>
                {correct && <Check className="mt-0.5 size-4 shrink-0 text-success" aria-label="correct answer" />}
                {chosen && !correct && <X className="mt-0.5 size-4 shrink-0 text-danger" aria-label="your answer" />}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

export function ReviewView({ item }: { item: ReviewItemView }) {
  const [ex, setEx] = React.useState<Explanation | null>(item.explanation);
  const [error, setError] = React.useState<string | null>(null);
  const [attempt, setAttempt] = React.useState(0);
  const active = item.status === "active";
  const KindIcon = KIND_ICON[item.kind];

  React.useEffect(() => {
    if (active || ex) return;
    let cancelled = false;
    api<{ explanation: Explanation }>(`/api/prep/review/${item.itemId}/explain`, { method: "POST" })
      .then((r) => !cancelled && setEx(r.explanation))
      .catch((err: unknown) => !cancelled && setError(err instanceof Error ? err.message : "Couldn't prepare the walkthrough"));
    return () => {
      cancelled = true;
    };
  }, [active, ex, item.itemId, attempt]);

  return (
    <div className="flex flex-col gap-8">
      <div>
        <Button asChild variant="ghost" size="sm" className="-ml-3 mb-3">
          <Link href="/plan#review">
            <ArrowLeft aria-hidden />
            Plan
          </Link>
        </Button>
        <PageHeader
          eyebrow="Learn from this"
          title={item.title}
          description={
            <span className="flex flex-wrap items-center gap-2">
              <Badge tone="neutral">
                <KindIcon aria-hidden />
                {KIND_LABEL[item.kind]}
              </Badge>
              <Badge tone="outline">{DIFFICULTY[item.difficulty]}</Badge>
              {item.topicLabel && <Badge tone="outline">{item.topicLabel}</Badge>}
              {item.resultLine && <Badge tone={item.status === "skipped" ? "neutral" : "warning"}>{item.resultLine}</Badge>}
            </span>
          }
          actions={active ? undefined : <SaveQuestionButton itemId={item.itemId} interviewId={item.interviewId} size="sm" />}
        />
      </div>

      {active ? (
        <Card className="p-6">
          <p className="text-body-lg font-semibold text-fg">This question is still in progress</p>
          <p className="mt-1 text-body text-fg-muted">Finish or skip it first — then come back and we&rsquo;ll walk through it together.</p>
          <Button asChild className="mt-4">
            <Link href={`/interview/${item.interviewId}`}>Back to the session</Link>
          </Button>
        </Card>
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
          <div className="min-w-0">
            {ex ? (
              <ExplanationBody ex={ex} item={item} />
            ) : error ? (
              <Card className="p-6">
                <p className="text-body font-medium text-fg">{error}</p>
                <Button
                  variant="secondary"
                  size="sm"
                  className="mt-3"
                  onClick={() => {
                    setError(null);
                    setAttempt((n) => n + 1);
                  }}
                >
                  Try again
                </Button>
              </Card>
            ) : (
              <ExplanationSkeleton />
            )}
          </div>
          <div className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-20">
            <SavedNote itemId={item.itemId} />
            <QuestionCard item={item} />
            {item.attempt && (
              <div>
                <h2 className="mb-2 text-small font-semibold text-fg-muted">Your attempt</h2>
                {item.attempt.language ? (
                  <CodeBlock code={item.attempt.text} label={LANGUAGE_LABELS[item.attempt.language]} />
                ) : (
                  <Card className="p-5">
                    <p className="text-body whitespace-pre-wrap text-pretty text-fg">{item.attempt.text}</p>
                  </Card>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
