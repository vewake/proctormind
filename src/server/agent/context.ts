import "server-only";
import { and, asc, desc, eq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { getProfile } from "@/server/queries";
import { resolveCodingProblem } from "@/server/problems";
import { getBankItem } from "@/server/bank";
import type { Interview, InterviewItem, Profile, TranscriptTurnRow, User } from "@/server/db/schema";
import type {
  AgentTurnRequest,
  CodingProblem,
  ConceptualQuestion,
  ItemAssist,
  ItemEvaluation,
  Language,
  McqQuestion,
  PracticeSettings,
  RunResult,
} from "@/lib/types";
import { matchRolePreset, rolePreset, type RolePreset } from "@/lib/roles";
import { firstNameOf, overlap } from "./code-facts";

/** Everything the policy, prompt builder and scripted interviewer need for one turn. */
export interface TurnContext {
  now: number;
  interview: Interview;
  user: { id: string; name: string; firstName: string };
  profile: Profile;
  items: InterviewItem[];
  item: ItemContext | null;
  /** planned number of items (practice: served so far — open-ended) */
  totalItems: number;
  /** untimed practice sessions have no clock: no time warnings, no remaining-time talk */
  timed: boolean;
  /** practice sessions: difficulty / types / topics (null otherwise) */
  practice: PracticeSettings | null;
  /** role preset of THIS interview (its roleId, else matched from its free-text target role) */
  role: RolePreset;
  elapsedSec: number;
  /** Infinity when untimed */
  remainingSec: number;
  /** chronological, most recent ~40 rows (before this turn's inserts) */
  history: TranscriptTurnRow[];
  lastInterviewer: TranscriptTurnRow | null;
  /** seconds since the interviewer last spoke (∞ when never) */
  sinceInterviewerSec: number;
  code: { language: Language; code: string } | null;
}

export interface ItemContext {
  row: InterviewItem;
  /** 1-based position in the session */
  index: number;
  title: string;
  /** full internal problem (coding) — never forwarded verbatim */
  coding: CodingProblem | null;
  conceptual: { prompt: string; rubric: string[]; followUps: string[] } | null;
  mcq: { prompt: string; options: string[]; answerIndex: number; explanation: string; category: string } | null;
  evaluation: ItemEvaluation | null;
  /** has an evaluation (practice keeps a submitted coding / conceptual item open for retries) or is closed */
  submitted: boolean;
  /** still editable / re-submittable (status "active") */
  open: boolean;
  /** evaluated with a score ≥ 0.7 */
  solved: boolean;
  secOnItem: number;
  /** interviewer turns already spoken while this item was current */
  interviewerTurns: TranscriptTurnRow[];
  candidateTurns: TranscriptTurnRow[];
  followUps: { text: string; asked: boolean }[];
  /** the hint ladder (practice: + the optimal approach as the last rung); given = spoken or revealed on screen */
  hints: { text: string; given: boolean }[];
  /** practice: hints / solution the candidate revealed on screen */
  assist: ItemAssist | null;
  /** an item_started / session_start line for this item was spoken to the end (not barged in) */
  introduced: boolean;
  /** …and the only intro there is was cut off (they may not have heard the question) */
  introCutOff: boolean;
  /** coding: submissions that didn't pass every test (practice may allow re-submitting) */
  failedSubmits: number;
  /** recent code runs for this item, newest first */
  runs: { kind: "run" | "submit"; result: RunResult; createdAt: string }[];
}

/**
 * Interviewer rows carry no "interrupted" flag. Heuristic: persistReply ends an aborted reply with "…"
 * (a reply cut mid-sentence, or right after a full stop), so a trailing ellipsis = the candidate barged in
 * before Mira finished. Replies that ended on "?" / "!" were produced in full and count as spoken.
 */
export function wasInterrupted(row: TranscriptTurnRow): boolean {
  return /(?:…|\.\.\.)\s*$/.test(row.text);
}

/** same bar as the practice engine's "solved" (engine/practice.ts SOLVED_AT) */
const SOLVED_SCORE = 0.7;

export function loadTurnContext(user: User, interview: Interview, req: AgentTurnRequest): TurnContext {
  const now = Date.now();
  const profile = getProfile(user.id);
  const items = db
    .select()
    .from(schema.interviewItems)
    .where(eq(schema.interviewItems.interviewId, interview.id))
    .orderBy(asc(schema.interviewItems.seq))
    .all();
  const history = db
    .select()
    .from(schema.transcriptTurns)
    .where(eq(schema.transcriptTurns.interviewId, interview.id))
    .orderBy(desc(schema.transcriptTurns.createdAt))
    .limit(40)
    .all()
    .reverse();

  const row =
    (req.itemId ? items.find((i) => i.id === req.itemId) : undefined) ??
    [...items].reverse().find((i) => i.status === "active") ??
    null;

  const lastInterviewer = [...history].reverse().find((t) => t.role === "interviewer") ?? null;
  const code =
    req.code ??
    (row?.kind === "coding" && row.draft?.kind === "coding" ? { language: row.draft.language, code: row.draft.code } : null);

  const elapsedSec = Math.max(0, (now - Date.parse(interview.startedAt)) / 1000);
  const timed = interview.durationMin > 0;
  const practice = interview.mode === "practice" ? (interview.settings ?? { difficulty: "adaptive", kinds: ["coding", "mcq", "conceptual"], topics: [] }) : null;
  // address the candidate by their ACCOUNT name only — never the name parsed from the resume
  const name = user.name.trim();
  return {
    now,
    interview,
    user: { id: user.id, name, firstName: name ? firstNameOf(name) : "" },
    profile,
    items,
    item: row ? buildItemContext(row, items, history, now, practice != null) : null,
    totalItems: Math.max(interview.plan.length, items.length),
    timed,
    practice,
    role: rolePreset(interview.roleId ?? matchRolePreset(interview.targetRole)),
    elapsedSec,
    remainingSec: timed ? interview.durationMin * 60 - elapsedSec : Infinity,
    history,
    lastInterviewer,
    sinceInterviewerSec: lastInterviewer ? (now - Date.parse(lastInterviewer.createdAt)) / 1000 : Infinity,
    code,
  };
}

function buildItemContext(
  row: InterviewItem,
  items: InterviewItem[],
  history: TranscriptTurnRow[],
  now: number,
  practice: boolean,
): ItemContext {
  const inst = row.instance;
  let coding: CodingProblem | null = null;
  let conceptual: ItemContext["conceptual"] = null;
  let mcq: ItemContext["mcq"] = null;

  if (inst.kind === "coding") {
    try {
      coding = resolveCodingProblem(inst);
    } catch {
      coding = null;
    }
  } else if (inst.kind === "conceptual") {
    const bank = safeBank(inst.bankId);
    const bankConceptual = bank?.kind === "conceptual" ? (bank as ConceptualQuestion) : null;
    conceptual = {
      prompt: inst.prompt,
      rubric: inst.rubric?.length ? inst.rubric : (bankConceptual?.rubric ?? []),
      followUps: inst.followUps?.length ? inst.followUps : (bankConceptual?.followUps ?? []),
    };
  } else if (inst.kind === "mcq") {
    const bank = safeBank(inst.bankId);
    const category =
      bank?.kind === "mcq" ? (bank as McqQuestion).category : row.content.kind === "mcq" ? row.content.category : "dsa";
    mcq = {
      prompt: inst.prompt,
      options: inst.options,
      answerIndex: inst.answerIndex,
      explanation: inst.explanation,
      category,
    };
  }

  const turnsForItem = history.filter((t) => t.itemId === row.id);
  const interviewerTurns = turnsForItem.filter((t) => t.role === "interviewer");
  const intros = interviewerTurns.filter((t) => t.trigger === "item_started" || t.trigger === "session_start");
  const spoken = interviewerTurns.map((t) => t.text).join(" \n ");
  const followUpSource = coding?.followUps ?? conceptual?.followUps ?? [];
  const assist = practice ? (row.assist ?? null) : null;
  // practice ladder = hints → the optimal approach (then the full solution, which only the reveal button shows)
  const hintSource = [...(coding?.hints ?? []), ...(practice && coding?.optimal.approach ? [coding.optimal.approach] : [])];
  const revealed = assist?.hints ?? [];

  const runs = db
    .select({ kind: schema.codeRuns.kind, result: schema.codeRuns.result, createdAt: schema.codeRuns.createdAt })
    .from(schema.codeRuns)
    .where(and(eq(schema.codeRuns.interviewId, row.interviewId), eq(schema.codeRuns.itemId, row.id)))
    .orderBy(desc(schema.codeRuns.createdAt))
    .limit(6)
    .all();

  return {
    row,
    index: items.findIndex((i) => i.id === row.id) + 1,
    title: row.content.title,
    coding,
    conceptual,
    mcq,
    evaluation: row.evaluation ?? null,
    submitted: row.status !== "active" || row.evaluation != null,
    open: row.status === "active",
    solved: row.evaluation != null && (itemScore(row) ?? 0) >= SOLVED_SCORE,
    secOnItem: Math.max(0, (now - Date.parse(row.startedAt)) / 1000),
    interviewerTurns,
    candidateTurns: turnsForItem.filter((t) => t.role === "candidate"),
    followUps: followUpSource.map((text) => ({ text, asked: overlap(text, spoken) >= 0.5 })),
    hints: hintSource.map((text) => ({
      text,
      given: overlap(text, spoken) >= 0.45 || revealed.some((h) => h === text || overlap(text, h) >= 0.6),
    })),
    assist,
    introduced: intros.some((t) => !wasInterrupted(t)),
    introCutOff: intros.length > 0 && intros.every(wasInterrupted),
    failedSubmits: runs.filter((r) => r.kind === "submit" && (r.result.total === 0 || r.result.passed < r.result.total)).length,
    runs,
  };
}

function safeBank(id: string) {
  try {
    return getBankItem(id) ?? null;
  } catch {
    return null;
  }
}

/** θ → a phrase the interviewer can act on. */
export function levelLabel(theta: number): { label: string; band: "above" | "at" | "below" } {
  if (theta >= 0.75) return { label: "performing above the target level — raise the bar", band: "above" };
  if (theta <= -0.75) return { label: "performing below the target level — scaffold more", band: "below" };
  return { label: "performing around the target level", band: "at" };
}

/** 0..1 score of a finished item, from its row or evaluation */
export function itemScore(item: InterviewItem): number | null {
  if (item.score != null) return item.score;
  const e = item.evaluation;
  if (!e) return null;
  if (e.kind === "coding") return e.correctness;
  if (e.kind === "mcq") return e.correct ? 1 : 0;
  return e.score;
}
