"use client";
import * as React from "react";
import { Check, Lightbulb, Minus } from "@/components/icons";
import { Card } from "@/components/ui/card";
import { fillerPattern, formatSec, type DrillComparison, type DrillFeedback, type DrillTakeStats } from "@/lib/coaching";
import { cn } from "@/lib/utils";
import { ScoreBar, Stat, type Tone } from "../ui";

function paceTone(wpm: number | null | undefined): Tone {
  if (wpm == null) return "neutral";
  return wpm >= 120 && wpm <= 175 ? "good" : wpm >= 100 && wpm <= 195 ? "ok" : "warn";
}
function fillerTone(perMin: number | null | undefined): Tone {
  if (perMin == null) return "neutral";
  return perMin < 2 ? "good" : perMin < 4 ? "ok" : "warn";
}

/** The transcript with filler words marked. */
export function HighlightedTranscript({ text, fillers }: { text: string; fillers: string[] }) {
  const re = fillerPattern(fillers);
  if (!re) return <p className="text-body text-pretty text-fg">{text}</p>;
  const parts = text.split(re);
  return (
    <p className="text-body text-pretty text-fg">
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <mark key={i} className="rounded bg-warning-soft px-0.5 text-warning-fg">
            {part}
          </mark>
        ) : (
          <React.Fragment key={i}>{part}</React.Fragment>
        ),
      )}
    </p>
  );
}

/** Scores, numbers, beats, summary and tips for one take. */
export function FeedbackView({
  feedback,
  transcript,
  title = "Your feedback",
  showTranscript = true,
}: {
  feedback: DrillFeedback;
  transcript: string;
  title?: string;
  showTranscript?: boolean;
}) {
  const f = feedback;
  const target = f.targetSec ?? null;
  const dur = f.durationSec ?? f.metrics?.durationSec ?? null;
  const lengthTone: Tone =
    target && dur != null ? (dur >= target * 0.85 && dur <= target * 1.1 ? "good" : dur <= target * 1.25 ? "ok" : "warn") : "neutral";
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-col gap-6 p-5 sm:p-6">
        <div>
          <h2 className="text-title-sm font-semibold tracking-[-0.02em] text-fg">{title}</h2>
          <p className="mt-1.5 text-body-lg text-pretty text-fg-muted">{f.summary}</p>
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <ScoreBar label="Clarity" score={f.clarity} hint="Easy to follow: plain words, few fillers, steady pace" />
          <ScoreBar label="Structure" score={f.structure} hint="A clear shape, with the key beats in order" />
        </div>

        <div className="grid grid-cols-2 gap-x-4 gap-y-4 rounded-xl bg-surface-2 p-4 sm:grid-cols-4">
          <Stat
            label="Length"
            value={dur != null ? formatSec(dur) : "—"}
            note={target ? `target ${formatSec(target)}` : undefined}
            tone={lengthTone}
          />
          <Stat label="Pace" value={f.wpm != null ? `${f.wpm}` : "—"} note="words / min · 130–170 is easy to follow" tone={paceTone(f.wpm)} />
          <Stat
            label="Filler words"
            value={f.fillersPerMin != null ? `${f.fillersPerMin}` : "—"}
            note="per minute · under 2 is great"
            tone={fillerTone(f.fillersPerMin)}
          />
          <Stat
            label="Long pauses"
            value={f.metrics ? `${f.metrics.longPauseCount}` : "—"}
            note="over 1.2 seconds"
            tone={f.metrics ? (f.metrics.longPauseCount <= 2 ? "good" : f.metrics.longPauseCount <= 5 ? "ok" : "warn") : "neutral"}
          />
        </div>

        {f.parts && f.parts.length > 0 && (
          <div>
            <h3 className="text-small font-semibold text-fg">Beats you hit</h3>
            <ul className="mt-2.5 grid gap-2 sm:grid-cols-2">
              {f.parts.map((p) => (
                <li key={p.id} className="flex items-start gap-2.5 rounded-xl border border-line px-3 py-2.5">
                  <span
                    className={cn(
                      "mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full [&_svg]:size-3",
                      p.present ? "bg-success text-white" : "bg-surface-3 text-fg-subtle",
                    )}
                  >
                    {p.present ? <Check weight="bold" aria-hidden /> : <Minus weight="bold" aria-hidden />}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-small font-medium text-fg">
                      {p.label}
                      <span className="sr-only">{p.present ? " — present" : " — missing"}</span>
                    </span>
                    <span className="block text-caption text-fg-subtle">{p.hint}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {f.tips.length > 0 && (
          <div>
            <h3 className="text-small font-semibold text-fg">What to try next</h3>
            <ol className="mt-2.5 flex flex-col gap-2">
              {f.tips.map((tip, i) => (
                <li key={i} className="flex items-start gap-3 text-body text-fg">
                  <span className="mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-accent-soft text-micro font-semibold text-accent">
                    {i + 1}
                  </span>
                  <span className="text-pretty">{tip}</span>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
      {showTranscript && (
        <details className="group border-t border-line">
          <summary className="flex cursor-pointer list-none items-center justify-between px-5 py-3.5 text-small font-medium text-fg-muted hover:text-fg sm:px-6">
            What we heard
            <span className="text-caption text-fg-subtle group-open:hidden">
              {f.fillerWords?.length ? "Filler words are highlighted" : "Show"}
            </span>
          </summary>
          <div className="px-5 pb-5 sm:px-6">
            <HighlightedTranscript text={transcript} fillers={f.fillerWords ?? []} />
          </div>
        </details>
      )}
    </Card>
  );
}

type Better = "higher" | "lower" | "pace" | "none";

const ROWS: { key: keyof DrillTakeStats; label: string; better: Better; fmt: (v: number) => string }[] = [
  { key: "clarity", label: "Clarity", better: "higher", fmt: (v) => `${v}` },
  { key: "structure", label: "Structure", better: "higher", fmt: (v) => `${v}` },
  { key: "fillersPerMin", label: "Filler words / min", better: "lower", fmt: (v) => `${v}` },
  { key: "wpm", label: "Pace (words / min)", better: "pace", fmt: (v) => `${v}` },
  { key: "longPauses", label: "Long pauses", better: "lower", fmt: (v) => `${v}` },
  { key: "confidence", label: "Confidence", better: "higher", fmt: (v) => `${v}` },
  { key: "durationSec", label: "Length", better: "none", fmt: (v) => formatSec(v) },
];

function verdictOf(better: Better, before: number, after: number): "up" | "down" | "same" {
  if (better === "none") return "same";
  if (better === "pace") {
    const dist = (x: number) => (x < 130 ? 130 - x : x > 170 ? x - 170 : 0);
    const d = dist(before) - dist(after);
    return Math.abs(d) < 5 ? "same" : d > 0 ? "up" : "down";
  }
  const delta = after - before;
  const eps = better === "lower" ? 0.3 : 2;
  if (Math.abs(delta) < eps) return "same";
  return (better === "higher" ? delta > 0 : delta < 0) ? "up" : "down";
}

/** Original answer vs the new take, side by side. */
export function ComparisonView({ comparison }: { comparison: DrillComparison }) {
  const { before, after } = comparison;
  return (
    <Card className="overflow-hidden">
      <div className="p-5 sm:p-6">
        <h2 className="text-title-sm font-semibold tracking-[-0.02em] text-fg">Before and after</h2>
        <p className="mt-2 flex items-start gap-2.5 text-body-lg text-pretty text-fg">
          <Lightbulb className="mt-1 size-4 shrink-0 text-accent" aria-hidden />
          {comparison.verdict}
        </p>
      </div>
      <table className="w-full border-t border-line text-body">
        <caption className="sr-only">Your original answer compared with the new take</caption>
        <thead>
          <tr className="text-left text-caption text-fg-subtle">
            <th scope="col" className="px-5 py-2.5 font-medium sm:px-6">
              <span className="sr-only">Measure</span>
            </th>
            <th scope="col" className="px-3 py-2.5 text-right font-medium">
              Original
            </th>
            <th scope="col" className="px-5 py-2.5 text-right font-medium sm:px-6">
              New take
            </th>
          </tr>
        </thead>
        <tbody>
          {ROWS.map((row) => {
            const b = before[row.key];
            const a = after[row.key];
            const v = a != null && b != null ? verdictOf(row.better, b, a) : "same";
            return (
              <tr key={row.key} className="border-t border-line">
                <th scope="row" className="px-5 py-2.5 text-left font-normal text-fg-muted sm:px-6">
                  {row.label}
                </th>
                <td className="px-3 py-2.5 text-right text-fg-muted tabular-nums">{b != null ? row.fmt(b) : "—"}</td>
                <td className="px-5 py-2.5 text-right font-medium tabular-nums sm:px-6">
                  <span className={cn(v === "up" ? "text-success-fg" : v === "down" ? "text-warning-fg" : "text-fg")}>
                    {a != null ? row.fmt(a) : "—"}
                  </span>
                  {v !== "same" && (
                    <span className={cn("ml-1.5 text-caption", v === "up" ? "text-success-fg" : "text-warning-fg")}>
                      {v === "up" ? "▲" : "▼"}
                      <span className="sr-only">{v === "up" ? " better" : " worse"}</span>
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {before.wpm == null && (
        <p className="border-t border-line px-5 py-3 text-caption text-fg-subtle sm:px-6">
          Your original answer was typed, so there are no voice numbers to compare.
        </p>
      )}
    </Card>
  );
}
