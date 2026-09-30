"use client";
import * as React from "react";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Segmented } from "@/components/ui/segmented";
import { api } from "@/lib/api";
import {
  DRILL_MAX_SEC,
  DRILL_MIN_SEC,
  PITCH_PARTS,
  PITCH_PROMPT,
  formatSec,
  type DrillAttemptView,
  type DrillSubmitResponse,
} from "@/lib/coaching";
import { cn, formatRelative } from "@/lib/utils";
import { SectionTitle, scoreTone } from "../ui";
import { FeedbackView } from "./feedback";
import { RecorderStage } from "./recorder-stage";
import { useDrillRecorder, type Take } from "./use-drill-recorder";

type Target = "60" | "90";

/** "Tell me about yourself" trainer: record against a 60 / 90 s target, get feedback, compare takes. */
export function PitchTrainer({ deepgram, initialAttempts }: { deepgram: boolean; initialAttempts: DrillAttemptView[] }) {
  const [target, setTarget] = React.useState<Target>("60");
  const [attempts, setAttempts] = React.useState(initialAttempts);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const feedbackRef = React.useRef<HTMLDivElement>(null);
  const targetSec = Number(target);
  const maxSec = Math.min(DRILL_MAX_SEC, targetSec + 45);

  const submit = async (take: Take) => {
    if (take.durationSec < DRILL_MIN_SEC) {
      toast.error("That was very short. Give it a full take.");
      return;
    }
    setBusy(true);
    try {
      const { attempt } = await api<DrillSubmitResponse>("/api/drills", {
        body: { kind: "pitch", ref: target, transcript: take.transcript, durationSec: Math.min(DRILL_MAX_SEC, take.durationSec), voice: take.voice },
      });
      setAttempts((a) => [attempt, ...a.filter((x) => x.id !== attempt.id)].slice(0, 12));
      setSelectedId(attempt.id);
      requestAnimationFrame(() => feedbackRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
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

  const rec = useDrillRecorder({ deepgram, maxSec, onLimit: () => void finish() });
  const selected = attempts.find((a) => a.id === selectedId) ?? null;
  const active = rec.phase !== "idle" || busy;

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-8">
      <div className="flex min-w-0 flex-col gap-6">
        <Card className="p-5 sm:p-7">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <p className="text-caption font-medium text-fg-subtle">The prompt</p>
              <h2 className="mt-1 text-title font-semibold tracking-[-0.025em] text-fg">&ldquo;{PITCH_PROMPT}&rdquo;</h2>
            </div>
            <div className="flex flex-col gap-1.5 sm:items-end">
              <span className="text-caption font-medium text-fg-subtle" id="pitch-target-label">
                Target length
              </span>
              <div aria-labelledby="pitch-target-label" className={cn(active && "pointer-events-none opacity-60")}>
                <Segmented<Target>
                  size="sm"
                  value={target}
                  onChange={setTarget}
                  options={[
                    { value: "60", label: "60 s" },
                    { value: "90", label: "90 s" },
                  ]}
                />
              </div>
            </div>
          </div>
          <div className="mt-7">
            <RecorderStage
              rec={rec}
              targetSec={targetSec}
              maxSec={maxSec}
              busy={busy}
              onStart={() => void rec.start()}
              onStop={() => void finish()}
              onTyped={(t) => void submit(t)}
            />
          </div>
        </Card>

        <div ref={feedbackRef} className="scroll-mt-24">
          {selected?.feedback && (
            <FeedbackView
              feedback={selected.feedback}
              transcript={selected.transcript}
              title={selected.id === attempts[0]?.id ? "How that take went" : `Take from ${formatRelative(selected.createdAt)}`}
            />
          )}
        </div>
      </div>

      <aside className="flex min-w-0 flex-col gap-8">
        <section aria-labelledby="pitch-shape">
          <SectionTitle id="pitch-shape">A shape that works</SectionTitle>
          <ol className="flex flex-col gap-2">
            {PITCH_PARTS.map((p, i) => (
              <li key={p.id} className="flex items-start gap-3 rounded-xl border border-line bg-surface px-3.5 py-3">
                <span className="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-accent-soft text-caption font-semibold text-accent">
                  {i + 1}
                </span>
                <span className="min-w-0">
                  <span className="block text-small font-semibold text-fg">{p.label}</span>
                  <span className="block text-small text-fg-muted">{p.hint}</span>
                </span>
              </li>
            ))}
          </ol>
          <p className="mt-3 text-caption text-fg-subtle">
            Roughly 10 s hook, 15 s present, 25–45 s past, 10–15 s future. One highlight with a number beats three without.
          </p>
        </section>

        <section aria-labelledby="pitch-history">
          <SectionTitle id="pitch-history" aside={attempts.length ? `${attempts.length} recent` : undefined}>
            Your takes
          </SectionTitle>
          {attempts.length === 0 ? (
            <p className="rounded-xl border border-dashed border-line-strong px-4 py-6 text-center text-small text-fg-muted">
              Your takes will show up here, so you can see yourself improve.
            </p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {attempts.map((a) => {
                const fb = a.feedback;
                const target = Number(a.ref) || null;
                const isSel = a.id === selectedId;
                return (
                  <li key={a.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedId(a.id);
                        requestAnimationFrame(() => feedbackRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
                      }}
                      aria-pressed={isSel}
                      className={cn(
                        "flex w-full cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors",
                        isSel ? "border-accent/50 bg-accent-soft" : "border-line bg-surface hover:bg-surface-2",
                      )}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block text-small font-medium text-fg">{formatRelative(a.createdAt)}</span>
                        <span className="block text-caption text-fg-subtle tabular-nums">
                          {formatSec(a.durationSec)}
                          {target ? ` of ${formatSec(target)}` : ""}
                          {a.voice ? ` · ${Math.round(a.voice.wordsPerMinute)} wpm` : " · typed"}
                        </span>
                      </span>
                      {fb && (
                        <span className="flex shrink-0 gap-3 text-right">
                          <ScoreMini label="Clarity" value={fb.clarity} />
                          <ScoreMini label="Structure" value={fb.structure} />
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </aside>
    </div>
  );
}

function ScoreMini({ label, value }: { label: string; value: number }) {
  const tone = scoreTone(value);
  return (
    <span className="flex flex-col items-end">
      <span
        className={cn(
          "text-body font-semibold tabular-nums",
          tone === "good" ? "text-success-fg" : tone === "ok" ? "text-accent" : "text-warning-fg",
        )}
      >
        {value}
      </span>
      <span className="text-micro text-fg-subtle">{label}</span>
    </span>
  );
}
