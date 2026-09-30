/**
 * Shared domain types — the contract between every module (server + client).
 * Client-safe: no server imports here. Anything ending in "View"/"Public" is
 * safe to send to the browser; bank/instance types may contain answers.
 */

// ───────────────────────────── Basics ─────────────────────────────

export type Language = "python" | "javascript" | "cpp" | "java";
export const LANGUAGES: Language[] = ["python", "javascript", "cpp", "java"];
export const LANGUAGE_LABELS: Record<Language, string> = {
  python: "Python 3",
  javascript: "JavaScript (Node)",
  cpp: "C++17",
  java: "Java 21",
};

export type ItemKind = "coding" | "mcq" | "conceptual";

/** 1 (easy) … 5 (hard). Mapped to IRT difficulty b = difficulty - 3. */
export type Difficulty = 1 | 2 | 3 | 4 | 5;

export type InterviewMode = "oa" | "technical" | "resume" | "behavioral" | "practice";
export const INTERVIEW_MODES: Record<
  InterviewMode,
  /** defaultDurationMin 0 = untimed */
  { label: string; tagline: string; defaultDurationMin: number }
> = {
  oa: {
    label: "Full Online Assessment",
    tagline: "Aptitude, CS fundamentals and coding — with a live interviewer.",
    defaultDurationMin: 60,
  },
  technical: {
    label: "Technical Interview",
    tagline: "Two to three coding problems. Think out loud, defend your choices.",
    defaultDurationMin: 45,
  },
  resume: {
    label: "Resume Deep-Dive",
    tagline: "Voice-only. Your projects, your decisions, your trade-offs.",
    defaultDurationMin: 25,
  },
  behavioral: {
    label: "Behavioral Interview",
    tagline: "Voice-only. Your stories — situation, what you did, and the result.",
    defaultDurationMin: 30,
  },
  practice: {
    label: "Practice",
    tagline: "Untimed. Pick a level and keep going until you're done — with hints when you need them.",
    defaultDurationMin: 0,
  },
};

// ───────────────────────────── Roles & practice ─────────────────────────────

/** Role presets (data in src/lib/roles.ts). The free-text targetRole is kept alongside for display / prompts. */
export type RoleId =
  | "swe"
  | "frontend"
  | "backend"
  | "fullstack"
  | "ml"
  | "data-scientist"
  | "data-engineer"
  | "devops"
  | "mobile"
  | "security";

export type PracticeDifficulty = "easy" | "medium" | "hard" | "adaptive";
export const PRACTICE_DIFFICULTIES: Record<PracticeDifficulty, { label: string; blurb: string }> = {
  easy: { label: "Easy", blurb: "Warm-ups and core patterns" },
  medium: { label: "Medium", blurb: "Typical assessment level" },
  hard: { label: "Hard", blurb: "Stretch problems" },
  adaptive: { label: "Adaptive", blurb: "Adjusts to how you're doing" },
};

/** Settings of an untimed practice session (interviews.settings). Changeable mid-session. */
export interface PracticeSettings {
  difficulty: PracticeDifficulty;
  /** question types to rotate through (non-empty) */
  kinds: ItemKind[];
  /** PracticeTopicId[] from src/lib/roles.ts; empty = the role's default mix */
  topics: string[];
}

export interface PracticeStats {
  attempted: number;
  /** score ≥ 0.7 without the solution revealed first */
  solved: number;
  streak: number;
  bestStreak: number;
}

export interface RevealedSolution {
  approach: string;
  time: string;
  space: string;
  code: string;
  language: Language;
}

/** Practice-mode help the candidate asked for on one item (interview_items.assist). */
export interface ItemAssist {
  /** hints revealed so far, in order */
  hints: string[];
  /** no more hints to give (next step is the solution) */
  hintsExhausted: boolean;
  solution: RevealedSolution | null;
  /** conceptual: model-answer key points, once revealed */
  keyPoints: string[] | null;
}

export type ExperienceLevel = "student" | "new_grad" | "junior" | "mid" | "senior";
export const EXPERIENCE_LEVELS: Record<ExperienceLevel, string> = {
  student: "Student",
  new_grad: "New graduate",
  junior: "Junior (1–2 yrs)",
  mid: "Mid-level (3–5 yrs)",
  senior: "Senior (5+ yrs)",
};

// ───────────────────────────── Users & profile ─────────────────────────────

export interface UserView {
  id: string;
  email: string;
  name: string;
  onboarded: boolean;
  createdAt: string;
}

export type SkillCategory =
  | "language"
  | "framework"
  | "database"
  | "cloud"
  | "tool"
  | "concept"
  | "other";

export interface ResumeSkill {
  name: string;
  category: SkillCategory;
  /** 0..1 — how strongly the resume evidences this skill */
  confidence: number;
}

export interface ResumeProject {
  name: string;
  description: string;
  tech: string[];
  /** normalized topical tags, e.g. "rest-api", "sql", "caching" */
  tags: string[];
}

export interface ResumeExperience {
  company: string;
  role: string;
  start?: string;
  end?: string;
  highlights: string[];
  tech: string[];
}

export interface ResumeEducation {
  institution: string;
  degree?: string;
  field?: string;
  year?: string;
}

/** Structured profile extracted from the resume. Everything downstream is conditioned on this. */
export interface ResumeProfile {
  name?: string;
  email?: string;
  headline?: string;
  summary?: string;
  skills: ResumeSkill[];
  projects: ResumeProject[];
  experience: ResumeExperience[];
  education: ResumeEducation[];
  /** normalized lowercase kebab-case tags used for question personalization */
  tags: string[];
  yearsOfExperience?: number;
  parsedBy: "llm" | "heuristic";
}

export interface ProfileView {
  userId: string;
  targetRole: string;
  /** preset the free-text role maps to (explicitly chosen, or matched from targetRole) */
  roleId: RoleId;
  experienceLevel: ExperienceLevel;
  preferredLanguage: Language;
  resumeFileName: string | null;
  resume: ResumeProfile | null;
  /** role/JD match: which skills to probe harder */
  focusAreas: string[];
  updatedAt: string;
}

// ───────────────────────────── Question bank (server-side, contains answers) ─────────────────────────────

export interface TestCase {
  /** exact stdin fed to the program */
  input: string;
  /** expected stdout (compared after trimming trailing whitespace per line) */
  expected: string;
  hidden: boolean;
}

export interface CodingProblem {
  id: string;
  kind: "coding";
  title: string;
  difficulty: Difficulty;
  /** algorithmic topics, e.g. "arrays", "hashing", "dp", "graphs" */
  topics: string[];
  /** resume-matching tags, e.g. "backend", "sql", "caching", "frontend" */
  tags: string[];
  /** markdown problem statement (story-free core version) */
  statement: string;
  inputFormat: string;
  outputFormat: string;
  constraints: string[];
  examples: { input: string; output: string; explanation?: string }[];
  tests: TestCase[];
  starterCode: Record<Language, string>;
  optimal: { time: string; space: string; approach: string };
  /** Generates stdin for input size n — used for empirical complexity estimation. */
  scaling?: { sizes: number[]; generate: (n: number) => string };
  /** seed follow-up questions for the interviewer */
  followUps: string[];
  hints: string[];
  timeLimitMs?: number;
  /** output comparison; default exact (per-line, trailing whitespace trimmed) */
  checker?: OutputChecker;
}

/** "float": numeric tokens compare with |a−e| ≤ absTol + relTol·|e|, other tokens exactly */
export type OutputChecker = { kind: "exact" } | { kind: "float"; absTol: number; relTol: number };

export interface McqInstance {
  prompt: string;
  options: string[];
  answerIndex: number;
  explanation: string;
}

export interface McqQuestion {
  id: string;
  kind: "mcq";
  category: McqCategory;
  title: string;
  difficulty: Difficulty;
  topics: string[];
  tags: string[];
  /** Static question… */
  static?: McqInstance;
  /** …or a parameterized template: deterministic given the seeded rng. */
  generate?: (rng: () => number) => McqInstance;
}

export type McqCategory =
  | "quantitative"
  | "logical"
  | "verbal"
  | "dbms"
  | "os"
  | "networks"
  | "oop"
  | "dsa"
  | "web"
  | "ml"
  | "statistics"
  | "system_design"
  | "devops";

export interface ConceptualQuestion {
  id: string;
  kind: "conceptual";
  title: string;
  difficulty: Difficulty;
  topics: string[];
  tags: string[];
  prompt: string;
  /** key points a strong answer covers — used for grading */
  rubric: string[];
  followUps: string[];
}

export type BankItem = CodingProblem | McqQuestion | ConceptualQuestion;

/**
 * Serializable coding problem. AI-generated problems are verified in the sandbox (expected outputs are
 * computed by running the generated reference solution) and stored inside the interview item instance.
 */
export interface StoredCodingProblem extends Omit<CodingProblem, "scaling"> {
  generated: true;
  /** Python 3 program: reads one integer n from stdin, prints one test input of size n (for complexity estimation) */
  scalingGenerator?: { sizes: number[]; python: string };
  /** Python 3 reference solution (server-only; never sent to the client or the interviewer prompt verbatim) */
  referencePython: string;
}

/**
 * A materialized item inside one interview (stored in interview_items.instance, server-only).
 * For coding items, hidden tests stay in the bank (looked up by bankId).
 */
export type ItemInstance =
  | {
      kind: "coding";
      bankId: string;
      /** present when the problem was AI-generated (bankId starts with "gen:") — the full verified problem */
      problem?: StoredCodingProblem;
    }
  | ({ kind: "mcq"; bankId: string; seed: number } & McqInstance)
  | {
      kind: "conceptual";
      bankId: string;
      prompt: string;
      rubric: string[];
      followUps: string[];
      /** set when the question was generated from the resume (resume mode) */
      generated?: boolean;
    };

// ───────────────────────────── Public item views (client-safe) ─────────────────────────────

export interface PublicCodingContent {
  kind: "coding";
  title: string;
  statement: string;
  inputFormat: string;
  outputFormat: string;
  constraints: string[];
  examples: { input: string; output: string; explanation?: string }[];
  starterCode: Record<Language, string>;
  topics: string[];
}

export interface PublicMcqContent {
  kind: "mcq";
  title: string;
  category: McqCategory;
  prompt: string;
  options: string[];
  topics: string[];
}

export interface PublicConceptualContent {
  kind: "conceptual";
  title: string;
  prompt: string;
  topics: string[];
}

export type PublicItemContent = PublicCodingContent | PublicMcqContent | PublicConceptualContent;

export interface Personalization {
  /** one short sentence shown to the candidate, e.g. "Picked because you built a Redis cache at Acme." */
  reason: string;
  matchedTags: string[];
  /** true when the statement was reframed around the candidate's own project */
  reframed: boolean;
  /** true when the whole question was AI-generated for this candidate (and verified) */
  generated?: boolean;
}

export type ItemStatus = "active" | "submitted" | "skipped";

export type ItemResponse =
  | { kind: "coding"; language: Language; code: string }
  | { kind: "mcq"; choiceIndex: number }
  | { kind: "conceptual"; text: string };

export interface InterviewItemView {
  id: string;
  seq: number;
  bankId: string;
  kind: ItemKind;
  status: ItemStatus;
  difficulty: Difficulty;
  content: PublicItemContent;
  personalization: Personalization | null;
  startedAt: string;
  submittedAt: string | null;
  /** latest draft (coding: code+language) so a reload restores the editor */
  draft: ItemResponse | null;
  evaluation: PublicEvaluation | null;
  /**
   * Where the question came from: "generated" = AI-generated for this candidate (the normal path);
   * "bank" = curated bank fallback (offline mode or generation failed). Generated bankIds start with "gen:".
   */
  source?: "generated" | "bank";
  /** practice mode: hints / solution revealed so far (null when none, always null outside practice) */
  assist?: ItemAssist | null;
}

// ───────────────────────────── Code execution ─────────────────────────────

export type TestStatus = "passed" | "failed" | "error" | "timeout";

export interface TestResult {
  index: number;
  hidden: boolean;
  status: TestStatus;
  /** input/expected/actual are omitted for hidden tests in client payloads */
  input?: string;
  expected?: string;
  actual?: string;
  stderr?: string;
  timeMs: number;
}

export interface RunResult {
  status: "ok" | "compile_error" | "runtime_error" | "timeout" | "wrong_answer" | "internal_error";
  compileOutput?: string;
  tests: TestResult[];
  passed: number;
  total: number;
  maxTimeMs: number;
  sandbox: "docker" | "local";
}

export type ComplexityClass =
  | "O(1)"
  | "O(log n)"
  | "O(n)"
  | "O(n log n)"
  | "O(n^2)"
  | "O(n^3)"
  | "O(2^n)"
  | "unknown";

export interface ComplexityEstimate {
  estimated: ComplexityClass;
  /** log-log slope of runtime vs n */
  slope: number | null;
  samples: { n: number; ms: number }[];
}

export interface StaticAnalysis {
  lines: number;
  functions: number;
  maxNesting: number;
  comments: number;
  issues: string[];
  /** 0..100 */
  score: number;
}

export interface CodingEvaluation {
  kind: "coding";
  language: Language;
  run: RunResult;
  complexity: ComplexityEstimate | null;
  static: StaticAnalysis;
  /** 0..1 fraction of all tests passed */
  correctness: number;
  /** 0..1 — how close the measured complexity is to optimal */
  efficiency: number;
  optimalComplexity: string;
}

export interface McqEvaluation {
  kind: "mcq";
  correct: boolean;
  choiceIndex: number;
  answerIndex: number;
  explanation: string;
  timeSec: number;
}

export interface ConceptualEvaluation {
  kind: "conceptual";
  /** 0..1 */
  score: number;
  coveredPoints: string[];
  missedPoints: string[];
  feedback: string;
}

export type ItemEvaluation = CodingEvaluation | McqEvaluation | ConceptualEvaluation;

/** Client-safe evaluation (hidden test data stripped). Same shape. */
export type PublicEvaluation = ItemEvaluation;

// ───────────────────────────── Voice & conversation ─────────────────────────────

/** Paralinguistic features for one candidate utterance (computed client-side). */
export interface VoiceMetrics {
  durationSec: number;
  speechSec: number;
  wordCount: number;
  wordsPerMinute: number;
  fillerCount: number;
  pauseCount: number;
  /** pauses longer than 1.2s */
  longPauseCount: number;
  meanPauseSec: number;
  pitchMeanHz: number | null;
  pitchStdHz: number | null;
  /** 0..1 — heuristic model output */
  confidence: number;
  /** 0..1 — heuristic model output */
  hesitation: number;
}

export type TranscriptRole = "interviewer" | "candidate" | "system";

export interface TranscriptTurn {
  id: string;
  itemId: string | null;
  role: TranscriptRole;
  text: string;
  createdAt: string;
  voice: VoiceMetrics | null;
  /** explanation-vs-code consistency etc., filled asynchronously for candidate turns */
  analysis: TurnAnalysis | null;
}

export interface TurnAnalysis {
  /** 0..1 — does what they said match what the code does? null if not applicable */
  consistency: number | null;
  /** 0..1 — technical depth/accuracy of the explanation */
  depth: number | null;
  /** 0..1 — clarity of communication */
  clarity: number | null;
  notes: string;
  claimedComplexity?: string | null;
}

/** What caused the interviewer to speak. */
export type AgentTrigger =
  | "session_start"
  | "item_started"
  | "candidate_spoke"
  | "coding_idle"
  | "code_progress"
  | "run_result"
  | "submitted"
  | "mcq_answered"
  | "time_warning"
  | "session_end"
  /** practice: difficulty / types / topics changed (event: { settings }) */
  | "settings_changed"
  /** practice: a hint or the solution was revealed (event: { what: "hint" | "solution", index? }) */
  | "assist_revealed";

export interface AgentTurnRequest {
  trigger: AgentTrigger;
  itemId: string | null;
  /** final transcript of what the candidate just said (trigger = candidate_spoke) */
  utterance?: string;
  voice?: VoiceMetrics;
  /** latest editor contents, sent with every turn during coding items */
  code?: { language: Language; code: string };
  /** small structured payload for event triggers (e.g. RunResult summary) */
  event?: Record<string, unknown>;
  /** a skip/end confirmation Mira asked for is open; this utterance is the reply to it */
  confirming?: { id: string; action: ConfirmAction };
  /** utterance salvaged from an interrupted / timed-out turn (never acted on) */
  partial?: boolean;
}

/** Destructive actions that need the candidate to confirm (by voice or button) before they happen. */
export type ConfirmAction = "skip" | "end";

/** Mira asked "want to skip this one?" — the room shows a confirm banner until `ttlMs` passes. */
export interface ConfirmOffer {
  id: string;
  action: ConfirmAction;
  itemId: string | null;
  ttlMs: number;
}

/** Server-sent events on POST /api/interviews/:id/turn (text/event-stream, `data: <json>\n\n`). */
export type AgentStreamEvent =
  | { type: "delta"; text: string }
  | {
      type: "done";
      turnId: string;
      candidateTurnId: string | null;
      text: string;
      action?: AgentAction;
      /** Mira asked the candidate to confirm a skip / end */
      confirm?: ConfirmOffer;
      /** Mira asked "ready for the next one?" — a yes on the next turn advances */
      offerNext?: boolean;
    }
  | { type: "skip"; action?: AgentAction }
  | { type: "error"; message: string };

/**
 * What the interviewer wants the room to do once her reply has been spoken:
 * "advance" = this question is done → (auto-submit a conceptual answer, then) load the next item;
 * "end" = wrap up the session now.
 */
export type AgentAction = "advance" | "end";

// ───────────────────────────── Proctoring ─────────────────────────────

export type ProctorEventType =
  | "tab_hidden"
  | "window_blur"
  | "paste"
  | "fullscreen_exit"
  | "face_missing"
  | "multiple_faces"
  | "looking_away"
  | "phone_detected";

export interface ProctorEvent {
  id: string;
  type: ProctorEventType;
  itemId: string | null;
  detail: string | null;
  createdAt: string;
}

export interface ProctorFrameResult {
  facesVisible: number;
  lookingAway: boolean;
  phoneVisible: boolean;
  notes: string;
}

// ───────────────────────────── Interview state ─────────────────────────────

export type InterviewStatus = "active" | "completed" | "abandoned";

export interface InterviewSummary {
  id: string;
  mode: InterviewMode;
  status: InterviewStatus;
  targetRole: string;
  roleId: RoleId;
  /** practice sessions only */
  practice?: { difficulty: PracticeDifficulty; solved: number; attempted: number } | null;
  startedAt: string;
  endedAt: string | null;
  itemCount: number;
  overallScore: number | null;
}

export interface InterviewStateView {
  id: string;
  mode: InterviewMode;
  status: InterviewStatus;
  targetRole: string;
  roleId: RoleId;
  /** 0 when untimed (practice) */
  durationMin: number;
  /** false for untimed practice sessions: no countdown, no time warnings */
  timed: boolean;
  startedAt: string;
  endedAt: string | null;
  /** planned number of items; 0 = open-ended (practice) */
  totalItems: number;
  /** practice sessions: current settings (null otherwise) */
  practice: PracticeSettings | null;
  practiceStats: PracticeStats | null;
  items: {
    id: string;
    seq: number;
    kind: ItemKind;
    title: string;
    status: ItemStatus;
    /** 0..1 once evaluated */
    score: number | null;
  }[];
  currentItem: InterviewItemView | null;
  transcript: TranscriptTurn[];
  /** current IRT ability estimate */
  theta: number;
  candidate: { name: string; firstName: string };
  preferredLanguage: Language;
  capabilities: Capabilities;
}

export interface Capabilities {
  llm: boolean;
  deepgram: boolean;
  runner: "docker" | "local" | "unavailable";
}

// ───────────────────────────── API payloads ─────────────────────────────

export interface CreateInterviewRequest {
  mode: InterviewMode;
  /** ignored for practice (untimed) */
  durationMin?: number;
  targetRole?: string;
  /** role preset for this session (defaults to the profile's) */
  roleId?: RoleId;
  language?: Language;
  /** required for mode "practice" */
  practice?: PracticeSettings;
}

/** PATCH /api/interviews/:id/settings (practice only) → { settings: PracticeSettings } */
export type UpdatePracticeSettingsRequest = Partial<PracticeSettings>;

/** POST /api/interviews/:id/reveal (practice only) */
export interface RevealRequest {
  itemId: string;
  what: "hint" | "solution";
}
export interface RevealResponse {
  assist: ItemAssist;
}

export interface RunRequest {
  itemId: string;
  language: Language;
  code: string;
  /** optional custom stdin; when present, runs only that input */
  customInput?: string;
}

export interface SubmitRequest {
  itemId: string;
  response: ItemResponse;
}

export interface SubmitResponse {
  evaluation: PublicEvaluation;
  theta: number;
  /** true when the plan has no more items (never in practice) */
  isLast: boolean;
  practiceStats?: PracticeStats;
}

export interface NextResponse {
  done: boolean;
  item: InterviewItemView | null;
  practiceStats?: PracticeStats;
}

// ───────────────────────────── Report ─────────────────────────────

export type ReportDimensionKey =
  | "correctness"
  | "efficiency"
  | "code_quality"
  | "understanding"
  | "communication"
  | "confidence"
  | "aptitude"
  | "fundamentals";

export interface ReportDimension {
  key: ReportDimensionKey;
  label: string;
  /** 0..100, null when not measured in this session */
  score: number | null;
  detail: string;
}

export type Readiness = "ready" | "almost" | "developing" | "not_yet";

export interface ReportItem {
  itemId: string;
  seq: number;
  kind: ItemKind;
  title: string;
  difficulty: Difficulty;
  /** 0..100 */
  score: number;
  status: ItemStatus;
  summary: string;
  evaluation: PublicEvaluation | null;
  /** 0..100 mean explanation-vs-code consistency on this item */
  consistency: number | null;
  measuredComplexity: string | null;
  optimalComplexity: string | null;
  personalization: Personalization | null;
  /** practice: help used on this item */
  assist?: ItemAssist | null;
  /** seconds from start to submit/skip */
  timeSec?: number | null;
}

/** Extra report section for untimed practice sessions (no pass/fail). */
export interface PracticeReport {
  settings: PracticeSettings;
  attempted: number;
  solved: number;
  /** 0..100 */
  accuracy: number;
  bestStreak: number;
  activeSec: number;
  hintsUsed: number;
  solutionsViewed: number;
  byTopic: { topic: string; attempted: number; solved: number; avgSec: number | null }[];
  byKind: { kind: ItemKind; attempted: number; solved: number }[];
  byDifficulty: { difficulty: Difficulty; attempted: number; solved: number }[];
  /** where they are now and what to pick next time */
  level: { label: string; suggested: PracticeDifficulty; note: string };
  /** deep links, e.g. /interview/new?mode=practice&topics=dp,graphs&difficulty=medium */
  nextSteps: { label: string; href: string }[];
}

export interface InterviewReport {
  interviewId: string;
  generatedAt: string;
  mode: InterviewMode;
  targetRole: string;
  roleId?: RoleId;
  practice?: PracticeReport;
  durationSec: number;
  /** 0..100 */
  overall: number;
  readiness: Readiness;
  /** the combined "genuine understanding" signal (C2): code × explanation × voice */
  understanding: {
    score: number;
    components: { code: number | null; explanation: number | null; voice: number | null };
    explanation: string;
  };
  dimensions: ReportDimension[];
  topics: { topic: string; accuracy: number; attempts: number }[];
  items: ReportItem[];
  abilityTrajectory: { seq: number; theta: number }[];
  voice: {
    samples: number;
    avgWpm: number | null;
    fillerPerMin: number | null;
    avgConfidence: number | null;
    avgHesitation: number | null;
  };
  integrity: {
    score: number;
    events: { type: ProctorEventType; count: number }[];
    notes: string[];
  };
  strengths: string[];
  weaknesses: string[];
  recommendations: string[];
  narrative: string;
  highlights: { role: TranscriptRole; text: string; note: string }[];
}
