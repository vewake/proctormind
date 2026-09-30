import { CircleAlert, CircleCheck, Gauge, ListChecks, MessageSquareQuote, Target } from "@/components/icons";
import { Eyebrow } from "@/components/ui/misc";
import { Reveal } from "./reveal";
import { ScoreRing } from "./score-ring";
import { Container } from "./section";

const POINTS = [
  { icon: Gauge, text: "One understanding score for your code and your explanation" },
  { icon: ListChecks, text: "Per-question results with tests and complexity" },
  { icon: MessageSquareQuote, text: "Moments where your reasoning held up, or didn’t" },
  { icon: Target, text: "A practice plan for your next session" },
];

const DIMENSIONS = [
  { label: "Correctness", value: 86 },
  { label: "Explanation", value: 74 },
  { label: "Complexity reasoning", value: 63 },
  { label: "Communication", value: 81 },
  { label: "Confidence", value: 72 },
];

export function ReportPreview() {
  return (
    <section id="report" aria-labelledby="report-title" className="scroll-mt-20 py-16 md:py-24">
      <Container className="grid items-center gap-14 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-16">
        <Reveal>
          <Eyebrow>The report</Eyebrow>
          <h2
            id="report-title"
            className="mt-4 text-[2.25rem] leading-[1.05] font-semibold tracking-[-0.04em] text-balance sm:text-5xl"
          >
            A score you can learn from.
          </h2>
          <p className="mt-5 max-w-lg text-lead leading-relaxed text-fg-muted md:text-lg">
            Every session ends with a report that shows where your understanding held and where it slipped.
          </p>
          <ul className="mt-8 space-y-3.5">
            {POINTS.map((p) => (
              <li key={p.text} className="flex items-start gap-3 text-body-lg text-fg">
                <span className="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
                  <p.icon weight="bold" className="size-3.5" aria-hidden />
                </span>
                {p.text}
              </li>
            ))}
          </ul>
        </Reveal>

        <Reveal delay={0.1} y={28}>
          <ReportMock />
        </Reveal>
      </Container>
    </section>
  );
}

function ReportMock() {
  return (
    <figure
      aria-label="Example understanding report"
      className="relative overflow-hidden rounded-3xl border border-line bg-surface shadow-float"
    >
      <div aria-hidden className="absolute -top-24 -right-24 size-64 rounded-full bg-brand opacity-[0.12] blur-3xl" />

      <div className="relative flex items-center justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
        <div className="min-w-0">
          <p className="truncate text-body-lg font-semibold tracking-[-0.02em]">Understanding report</p>
          <p className="text-caption text-fg-muted">Technical Interview · 3 problems · 45 min</p>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-success-soft px-2.5 py-0.5 text-caption font-medium text-success-fg">
          <CircleCheck weight="fill" className="size-3" aria-hidden />
          Complete
        </span>
      </div>

      <div className="relative grid gap-6 px-5 py-6 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center sm:gap-8 sm:px-6">
        <div className="flex items-center gap-4 sm:flex-col sm:gap-2">
          <ScoreRing value={76} size={128} stroke={10} gradientId="pm-report-ring" label="of 100" />
          <p className="text-caption font-medium text-fg-muted">Understanding</p>
        </div>
        <dl className="space-y-3">
          {DIMENSIONS.map((d) => (
            <div key={d.label}>
              <div className="flex items-baseline justify-between text-small">
                <dt className="text-fg-muted">{d.label}</dt>
                <dd className="font-mono text-fg tabular-nums">{d.value}</dd>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-3">
                <div
                  className={d.value < 70 ? "h-full rounded-full bg-orange" : "h-full rounded-full bg-accent"}
                  style={{ width: `${d.value}%` }}
                />
              </div>
            </div>
          ))}
        </dl>
      </div>

      <div className="relative border-t border-line bg-surface-2/50 px-5 py-5 sm:px-6">
        <p className="text-micro font-semibold tracking-[0.08em] text-fg-subtle uppercase">Transcript highlights</p>
        <div className="mt-3 space-y-2.5">
          <Highlight
            at="14:32"
            quote="Sorting first makes it n log n, then the two-pointer pass is linear."
            tone="success"
            note="Matches measured O(n log n)"
          />
          <Highlight
            at="27:05"
            quote="Each lookup is constant, so the whole thing is O(n)."
            tone="warning"
            note="Measured O(n²): list.index inside the loop"
          />
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-1.5 text-caption">
          <span className="mr-1 text-fg-subtle">Practice next</span>
          {["Complexity analysis", "Sliding window", "Heaps"].map((t) => (
            <span
              key={t}
              className="rounded-full border border-line bg-surface px-2.5 py-0.5 font-medium text-fg-muted"
            >
              {t}
            </span>
          ))}
        </div>
      </div>
    </figure>
  );
}

function Highlight({
  at,
  quote,
  tone,
  note,
}: {
  at: string;
  quote: string;
  tone: "success" | "warning";
  note: string;
}) {
  const Icon = tone === "success" ? CircleCheck : CircleAlert;
  return (
    <div className="rounded-2xl bg-surface p-3.5 ring-1 ring-line">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 font-mono text-micro text-fg-subtle tabular-nums">{at}</span>
        <div className="min-w-0 flex-1">
          <p className="text-small leading-snug text-fg">&ldquo;{quote}&rdquo;</p>
          <p
            className={
              tone === "success"
                ? "mt-2 inline-flex items-center gap-1 rounded-full bg-success-soft px-2 py-0.5 text-micro font-medium text-success-fg"
                : "mt-2 inline-flex items-center gap-1 rounded-full bg-warning-soft px-2 py-0.5 text-micro font-medium text-warning-fg"
            }
          >
            <Icon weight="fill" className="size-3" aria-hidden />
            {note}
          </p>
        </div>
      </div>
    </div>
  );
}
