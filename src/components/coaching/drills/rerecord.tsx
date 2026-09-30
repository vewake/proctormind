"use client";
import * as React from "react";
import Link from "next/link";
import { toast } from "sonner";
import { ArrowLeft, ChevronRight, MessagesSquare, Mic } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { api } from "@/lib/api";
import {
  DRILL_MAX_SEC,
  DRILL_MIN_SEC,
  formatSec,
  type DrillAttemptView,
  type DrillListResponse,
  type DrillSubmitResponse,
  type PastAnswer,
} from "@/lib/coaching";
import { INTERVIEW_MODES, type VoiceMetrics } from "@/lib/types";
import { cn, formatRelative } from "@/lib/utils";
import { IconTile, SectionTitle } from "../ui";
import { ComparisonView, FeedbackView } from "./feedback";
import { RecorderStage } from "./recorder-stage";
import { useDrillRecorder, type Take } from "./use-drill-recorder";

const RERECORD_MAX_SEC = 180;

function voiceLine(v: VoiceMetrics | null): string {
  if (!v) return "Typed";
  const parts = [`${Math.round(v.wordsPerMinute)} wpm`];
  parts.push(v.fillerCount === 1 ? "1 filler" : `${v.fillerCount} fillers`);
  return parts.join(" · ");
}

/** "Re-record an answer": pick one of your past answers, record a new take, compare. */
export function Rerecord({ deepgram, answers }: { deepgram: boolean; answers: PastAnswer[] }) {
  const [pickedId, setPickedId] = React.useState<string | null>(null);
  const [retakes, setRetakes] = React.useState<Record<string, number>>({});
  const picked = answers.find((a) => a.turnId === pickedId) ?? null;

  if (picked) {
    return (
      <RerecordSession
        key={picked.turnId}
        deepgram={deepgram}
        answer={picked}
        onBack={() => setPickedId(null)}
        onSaved={() => setRetakes((r) => ({ ...r, [picked.turnId]: (r[picked.turnId] ?? 0) + 1 }))}
      />
    );
  }

  if (!answers.length) {
    return (
      <Card className="mx-auto flex max-w-xl flex-col items-center gap-3 p-8 text-center sm:p-10">
        <IconTile>
          <MessagesSquare aria-hidden />
        </IconTile>
        <h2 className="text-title-sm font-semibold tracking-[-0.02em]">No answers to re-record yet</h2>
        <p className="text-body text-fg-muted">
          Finish a session where you explain your thinking out loud, and your answers will show up here to practice again.
        </p>
        <Button asChild className="mt-2 bg-accent-solid hover:bg-accent-solid-hover">
          <Link href="/interview/new">Start a session</Link>
        </Button>
      </Card>
    );
  }

  return (
    <section aria-labelledby="rerecord-pick">
      <SectionTitle id="rerecord-pick" aside={`${answers.length} answer${answers.length === 1 ? "" : "s"}`}>
        Pick an answer to improve
      </SectionTitle>
      <ul className="grid gap-3 md:grid-cols-2">
        {answers.map((a) => {
          const n = a.retakes + (retakes[a.turnId] ?? 0);
          return (
            <li key={a.turnId}>
              <button
                type="button"
                onClick={() => setPickedId(a.turnId)}
                className="group flex h-full w-full cursor-pointer flex-col gap-3 rounded-2xl border border-line bg-surface p-4 text-left shadow-soft transition-[border-color,box-shadow] hover:border-line-strong hover:shadow-lift sm:p-5"
              >
                <span className="flex items-center gap-2 text-caption text-fg-subtle">
                  <span>{INTERVIEW_MODES[a.mode].label}</span>
                  <span aria-hidden>·</span>
                  <span>{formatRelative(a.createdAt)}</span>
                  {n > 0 && (
                    <Badge tone="accent" className="ml-auto">
                      {n === 1 ? "1 re-take" : `${n} re-takes`}
                    </Badge>
                  )}
                </span>
                <span className="line-clamp-2 text-small font-medium text-fg-muted">
                  {a.itemTitle ? `${a.itemTitle}: ` : ""}
                  {a.question}
                </span>
                <span className="line-clamp-3 text-body text-fg">&ldquo;{a.answer}&rdquo;</span>
                <span className="mt-auto flex items-center justify-between text-caption text-fg-subtle">
                  <span>{voiceLine(a.voice)}</span>
                  <span className="inline-flex items-center gap-1 font-medium text-accent">
                    Re-record
                    <ChevronRight className="size-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function RerecordSession({
  deepgram,
  answer,
  onBack,
  onSaved,
}: {
  deepgram: boolean;
  answer: PastAnswer;
  onBack: () => void;
  onSaved: () => void;
}) {
  const [takes, setTakes] = React.useState<DrillAttemptView[]>([]);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const resultRef = React.useRef<HTMLDivElement>(null);
  const originalSec = Math.max(20, Math.round(answer.voice?.durationSec ?? answer.answer.split(/\s+/).length / 2.5));

  React.useEffect(() => {
    let alive = true;
    api<DrillListResponse>(`/api/drills?kind=rerecord&ref=${encodeURIComponent(answer.turnId)}`)
      .then((r) => {
        if (alive) setTakes(r.attempts);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [answer.turnId]);

  const submit = async (take: Take) => {
    if (take.durationSec < DRILL_MIN_SEC) {
      toast.error("That was very short. Give it a full answer.");
      return;
    }
    setBusy(true);
    try {
      const { attempt } = await api<DrillSubmitResponse>("/api/drills", {
        body: {
          kind: "rerecord",
          ref: answer.turnId,
          transcript: take.transcript,
          durationSec: Math.min(DRILL_MAX_SEC, take.durationSec),
          voice: take.voice,
        },
      });
      setTakes((t) => [attempt, ...t]);
      setSelectedId(attempt.id);
      onSaved();
      requestAnimationFrame(() => resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    } catch (err) {
      toast.error("Couldn't score that take", { description: err instanceof Error ? err.message : undefined });
    } finally {
      setBusy(false);
    }
  };

  const finish = async () => {
    const take = await rec.stop();
    if (!take) {
      toast.error("We didn't catch anything. Check your microphone and try again.");
      return;
    }
    await submit(take);
  };
  const rec = useDrillRecorder({ deepgram, maxSec: RERECORD_MAX_SEC, onLimit: () => void finish() });
  const selected = takes.find((t) => t.id === selectedId) ?? null;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Button variant="ghost" size="sm" className="-ml-3" onClick={onBack} disabled={rec.phase !== "idle" || busy}>
          <ArrowLeft aria-hidden />
          All answers
        </Button>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,6fr)_minmax(0,6fr)] lg:gap-8">
        <Card className="flex flex-col gap-5 p-5 sm:p-6">
          <div>
            <p className="text-caption font-medium text-fg-subtle">
              {INTERVIEW_MODES[answer.mode].label} · {formatRelative(answer.createdAt)}
              {answer.itemTitle ? ` · ${answer.itemTitle}` : ""}
            </p>
            <p className="mt-2 text-caption font-semibold tracking-[0.06em] text-accent uppercase">The question</p>
            <p className="mt-1 text-body-lg text-pretty text-fg">{answer.question}</p>
          </div>
          <div className="rounded-xl bg-surface-2 p-4">
            <p className="text-caption font-semibold tracking-[0.06em] text-fg-subtle uppercase">Your original answer</p>
            <p className="mt-1.5 text-body text-pretty text-fg">&ldquo;{answer.answer}&rdquo;</p>
            <p className="mt-3 text-caption text-fg-subtle tabular-nums">
              {answer.voice ? `${formatSec(answer.voice.durationSec)} · ${voiceLine(answer.voice)}` : "Typed answer"}
            </p>
          </div>
        </Card>

        <Card className="p-5 sm:p-7">
          <p className="mb-5 flex items-center gap-2 text-small font-medium text-fg">
            <Mic className="size-4 text-accent" aria-hidden />
            Answer it again, better
          </p>
          <RecorderStage
            rec={rec}
            targetSec={originalSec}
            maxSec={RERECORD_MAX_SEC}
            caption={`original ${formatSec(originalSec)}`}
            busy={busy}
            startLabel="Record a new take"
            onStart={() => void rec.start()}
            onStop={() => void finish()}
            onTyped={(t) => void submit(t)}
          />
          <p className="mt-5 text-caption text-fg-subtle">
            Lead with the answer, say why, give one concrete example, then close the loop.
          </p>
        </Card>
      </div>

      <div ref={resultRef} className="flex scroll-mt-24 flex-col gap-6">
        {selected?.feedback?.comparison && <ComparisonView comparison={selected.feedback.comparison} />}
        {selected?.feedback && <FeedbackView feedback={selected.feedback} transcript={selected.transcript} title="Notes on the new take" />}
      </div>

      {takes.length > 0 && (
        <section aria-labelledby="rerecord-takes">
          <SectionTitle id="rerecord-takes">Your takes on this answer</SectionTitle>
          <ul className="flex flex-wrap gap-2">
            {takes.map((t) => (
              <li key={t.id}>
                <button
                  type="button"
                  onClick={() => setSelectedId(t.id)}
                  aria-pressed={t.id === selectedId}
                  className={cn(
                    "cursor-pointer rounded-full border px-3.5 py-1.5 text-small transition-colors",
                    t.id === selectedId ? "border-accent/50 bg-accent-soft text-fg" : "border-line bg-surface text-fg-muted hover:text-fg",
                  )}
                >
                  {formatRelative(t.createdAt)}
                  {t.feedback && (
                    <span className="ml-2 text-caption tabular-nums text-fg-subtle">
                      clarity {t.feedback.clarity} · structure {t.feedback.structure}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
