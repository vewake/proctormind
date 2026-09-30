import * as React from "react";
import Link from "next/link";
import { ArrowDown, ArrowRight, ArrowUp } from "@/components/icons";
import { cn } from "@/lib/utils";
import type { TopicHeat } from "@/lib/progress";

/** 0..100 skill level → ramp step (0 = not tried). Matches the mastery statuses: < 45 weak, ≥ 75 strong. */
function step(t: TopicHeat): 0 | 1 | 2 | 3 | 4 {
  if (t.level == null || t.attempts === 0) return 0;
  if (t.level < 45) return 1;
  if (t.level < 60) return 2;
  if (t.level < 75) return 3;
  return 4;
}

const STATUS_LABEL: Record<TopicHeat["status"], string> = {
  new: "Not tried yet",
  weak: "Weak spot",
  developing: "Getting there",
  strong: "Strong",
};

const GROUP_ORDER = ["Algorithms", "CS fundamentals", "Web & systems", "Machine learning", "Aptitude"];

/**
 * Topic heatmap: one row per practice topic with a swatch shaded by skill level (one hue, light → dark),
 * grouped like the practice picker. Every row is a practice link at the right difficulty. The level is printed
 * in the swatch, so nothing depends on color alone.
 */
export function TopicHeatmap({ topics }: { topics: TopicHeat[] }) {
  const groups = new Map<string, TopicHeat[]>();
  for (const t of topics) {
    const list = groups.get(t.group) ?? [];
    list.push(t);
    groups.set(t.group, list);
  }
  const rank = (g: string) => (GROUP_ORDER.includes(g) ? GROUP_ORDER.indexOf(g) : GROUP_ORDER.length);
  const ordered = [...groups.entries()].sort((a, b) => rank(a[0]) - rank(b[0]));
  return (
    <div className="pm-heat flex flex-col gap-6">
      {ordered.map(([group, list]) => (
        <div key={group}>
          <h3 className="mb-2.5 text-caption font-semibold tracking-[0.06em] text-fg-subtle uppercase">{group}</h3>
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {list.map((t) => {
              const s = step(t);
              const TrendIcon = t.trend === "up" ? ArrowUp : t.trend === "down" ? ArrowDown : null;
              return (
                <li key={t.topicId}>
                  <Link
                    href={t.href}
                    aria-label={`${t.label}: ${t.level != null ? `level ${t.level} of 100, ${t.solved} of ${t.attempts} solved${t.trend === "flat" ? "" : `, trending ${t.trend}`}` : "not tried yet"}. Practice it.`}
                    className="group flex h-full items-center gap-3 rounded-xl border border-line bg-surface p-2.5 transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:border-line-strong hover:shadow-soft"
                  >
                    <span
                      data-heat={s}
                      className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-body font-semibold tracking-[-0.01em]"
                      style={{ background: `var(--heat-${s})`, color: s === 0 ? "var(--fg-subtle)" : `var(--heat-ink-${s})` }}
                      aria-hidden
                    >
                      {t.level ?? "–"}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1 text-small font-medium text-fg">
                        <span className="truncate">{t.label}</span>
                        {TrendIcon && (
                          <TrendIcon
                            weight="bold"
                            className={cn("size-3.5 shrink-0", t.trend === "up" ? "text-success-fg" : "text-warning-fg")}
                            aria-hidden
                          />
                        )}
                      </span>
                      <span className="mt-0.5 block truncate text-caption text-fg-muted">
                        {t.attempts > 0 ? `${t.solved}/${t.attempts} solved · ${STATUS_LABEL[t.status]}` : STATUS_LABEL.new}
                      </span>
                    </span>
                    <ArrowRight
                      className="size-3.5 shrink-0 text-fg-subtle opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100"
                      aria-hidden
                    />
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

export function HeatLegend() {
  return (
    <div className="pm-heat flex items-center gap-1.5 text-micro text-fg-subtle" aria-hidden>
      <span className="size-[11px] rounded-[3px] ring-1 ring-line ring-inset" style={{ background: "var(--heat-0)" }} />
      <span className="mr-2">Not tried</span>
      <span>Weak</span>
      {[1, 2, 3, 4].map((s) => (
        <span key={s} className="size-[11px] rounded-[3px]" style={{ background: `var(--heat-${s})` }} />
      ))}
      <span>Strong</span>
    </div>
  );
}
