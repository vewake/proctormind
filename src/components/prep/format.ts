import type { MasteryStatus, PlanTaskKind, RoundVerdict } from "@/lib/prep";

/** "45 min", "1 h", "1 h 30 min" */
export function formatMinutes(min: number): string {
  const m = Math.max(0, Math.round(min));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}

/** "Sep 24" from YYYY-MM-DD (no time-zone shift) */
export function shortDate(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

export const STATUS_META: Record<MasteryStatus, { label: string; tone: "neutral" | "danger" | "warning" | "success"; bar: string }> = {
  new: { label: "Not started", tone: "neutral", bar: "bg-surface-3" },
  weak: { label: "Weak spot", tone: "danger", bar: "bg-danger" },
  developing: { label: "Building", tone: "warning", bar: "bg-warning" },
  strong: { label: "Strong", tone: "success", bar: "bg-success" },
};

export const TASK_LABEL: Record<PlanTaskKind, string> = {
  practice: "Practice",
  review: "Review",
  mock: "Mock interview",
  behavioral: "Behavioral",
  stories: "Stories",
  onsite: "Onsite",
  rest: "Interview day",
};

export const VERDICT_TONE: Record<RoundVerdict, "success" | "accent" | "warning" | "danger"> = {
  strong_hire: "success",
  hire: "accent",
  lean_no: "warning",
  no_hire: "danger",
};
