import "server-only";
import type { HabitDay, HabitView } from "@/lib/progress";
import type { ActivityItem } from "./activity";
import { addDays, daysBetween, localDate, weekStart, weekdayShort } from "./dates";

/**
 * Streaks and the weekly goal. A day counts when the user answered at least one question (any role, any
 * mode) in their own time zone. Today not being active yet doesn't break a streak — it's still today.
 */

export const CALENDAR_WEEKS = 20;

/** questions answered per local day */
export function answeredByDay(items: ActivityItem[], tz: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const it of items) {
    if (!it.submittedAt) continue;
    const d = localDate(it.submittedAt, tz);
    out.set(d, (out.get(d) ?? 0) + 1);
  }
  return out;
}

function runLengths(active: Set<string>): { best: number } {
  const days = [...active].sort();
  let best = 0;
  let run = 0;
  let prev: string | null = null;
  for (const d of days) {
    run = prev && daysBetween(prev, d) === 1 ? run + 1 : 1;
    best = Math.max(best, run);
    prev = d;
  }
  return { best };
}

export function computeHabit(items: ActivityItem[], opts: { today: string; tz: string; weekGoal: number; weeks?: number }): HabitView {
  const { today, weekGoal } = opts;
  const counts = answeredByDay(items, opts.tz);
  const active = new Set([...counts.keys()].filter((d) => d <= today));

  // current streak: back from today (or from yesterday while today is still open)
  let current = 0;
  let cursor = active.has(today) ? today : addDays(today, -1);
  while (active.has(cursor)) {
    current++;
    cursor = addDays(cursor, -1);
  }

  const thisMonday = weekStart(today);
  const start = addDays(thisMonday, -7 * ((opts.weeks ?? CALENDAR_WEEKS) - 1));
  const days: HabitDay[] = [];
  for (let d = start; d <= addDays(thisMonday, 6); d = addDays(d, 1)) {
    days.push({ date: d, count: d <= today ? (counts.get(d) ?? 0) : 0, future: d > today });
  }

  const week = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(thisMonday, i);
    return { date, label: weekdayShort(date), active: active.has(date), isToday: date === today, future: date > today };
  });
  const thisWeek = week.filter((d) => d.active).length;

  // weeks in a row that met the goal: this week counts once met; otherwise start from last week
  const activeInWeek = (monday: string) => {
    let n = 0;
    for (let i = 0; i < 7; i++) if (active.has(addDays(monday, i))) n++;
    return n;
  };
  let weeksInARow = thisWeek >= weekGoal ? 1 : 0;
  for (let monday = addDays(thisMonday, -7); activeInWeek(monday) >= weekGoal; monday = addDays(monday, -7)) {
    weeksInARow++;
    if (weeksInARow > 520) break;
  }

  return {
    days,
    currentStreak: current,
    bestStreak: Math.max(runLengths(active).best, current),
    activeToday: active.has(today),
    totalActiveDays: active.size,
    goal: { daysPerWeek: weekGoal, thisWeek, week, weeksInARow },
  };
}
