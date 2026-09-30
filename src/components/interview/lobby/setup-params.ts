import { isPracticeTopicId, isRoleId, practiceTopic } from "@/lib/roles";
import {
  INTERVIEW_MODES,
  PRACTICE_DIFFICULTIES,
  type InterviewMode,
  type ItemKind,
  type PracticeDifficulty,
  type PracticeSettings,
  type RoleId,
} from "@/lib/types";
import { KIND_META, MODE_META } from "../meta";

/**
 * Deep links into the setup page (used by reports, the prep plan and "Try a similar one"):
 *   /interview/new?mode=practice&topics=dp,graphs&difficulty=medium&kinds=coding,mcq&role=ml
 *   /interview/new?mode=technical&duration=45
 * Unknown values are ignored. Client- and server-safe.
 */

export type SetupTrack = "practice" | "mock";

export const ALL_KINDS = Object.keys(KIND_META) as ItemKind[];
/** Timed formats offered under "Mock interview" (everything except untimed practice). */
export const MOCK_MODES = (Object.keys(MODE_META) as InterviewMode[]).filter((m) => MODE_META[m].timed);
export const DURATIONS = [25, 30, 45, 60] as const;

export interface SetupParams {
  track: SetupTrack | null;
  mockMode: InterviewMode | null;
  durationMin: number | null;
  practice: PracticeSettings;
  /** role for this session only (not saved to the profile) */
  roleId: RoleId | null;
}

type Search = Record<string, string | string[] | undefined>;

function first(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

function list(v: string | string[] | undefined): string[] {
  const raw = Array.isArray(v) ? v.join(",") : (v ?? "");
  return raw
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export function parseSetupParams(search: Search): SetupParams {
  const mode = first(search.mode);
  const isMode = (m: string | undefined): m is InterviewMode => !!m && m in INTERVIEW_MODES;
  const track: SetupTrack | null = isMode(mode) ? (MODE_META[mode].timed ? "mock" : "practice") : null;

  const topics = [...new Set(list(search.topics).filter(isPracticeTopicId))];
  let kinds = [...new Set(list(search.kinds).filter((k): k is ItemKind => (ALL_KINDS as string[]).includes(k)))];
  if (kinds.length === 0) {
    // topics without kinds: enable every type those topics can produce
    kinds = topics.length ? ALL_KINDS.filter((k) => topics.some((t) => practiceTopic(t)?.kinds.includes(k))) : [...ALL_KINDS];
  }
  const difficultyParam = first(search.difficulty)?.toLowerCase();
  const difficulty: PracticeDifficulty =
    difficultyParam && difficultyParam in PRACTICE_DIFFICULTIES ? (difficultyParam as PracticeDifficulty) : "adaptive";

  const durationParam = Number(first(search.duration));
  const durationMin = (DURATIONS as readonly number[]).includes(durationParam) ? durationParam : null;
  const role = first(search.role);

  return {
    track: topics.length || first(search.difficulty) || first(search.kinds) ? (track ?? "practice") : track,
    mockMode: isMode(mode) && MODE_META[mode].timed ? mode : null,
    durationMin,
    practice: {
      difficulty,
      kinds,
      topics: topics.filter((t) => practiceTopic(t)?.kinds.some((k) => kinds.includes(k))),
    },
    roleId: isRoleId(role) ? role : null,
  };
}

/** The setup link for a practice session (used by the dashboard). */
export function practiceHref(p: Partial<PracticeSettings> & { roleId?: RoleId } = {}): string {
  const q = new URLSearchParams({ mode: "practice" });
  if (p.topics?.length) q.set("topics", p.topics.join(","));
  if (p.difficulty) q.set("difficulty", p.difficulty);
  if (p.kinds?.length) q.set("kinds", p.kinds.join(","));
  if (p.roleId) q.set("role", p.roleId);
  return `/interview/new?${q.toString().replace(/%2C/g, ",")}`;
}

/** Duration option closest to `n` minutes. */
export function nearestDuration(n: number): number {
  return DURATIONS.reduce<number>((best, d) => (Math.abs(d - n) < Math.abs(best - n) ? d : best), DURATIONS[0]);
}
