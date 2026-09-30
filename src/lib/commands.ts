/**
 * The command palette's brain (⌘K): what can be run, how it is matched and how results are grouped.
 * Pure data + functions, no React state; the UI lives in src/components/command/**.
 *
 *   const commands = buildCommands({ roleId, dark, recent, now });
 *   const sections = searchCommands("graphs hard", commands);   // → Start: "Start practice: Graphs · Hard"
 */
import {
  AudioLines,
  BookmarkSimple,
  Briefcase,
  Browser,
  CalendarDays,
  ChartLineUp,
  ChatCenteredText,
  Database,
  FileUser,
  Flask,
  Gauge,
  Keyboard,
  LayoutDashboard,
  LogOut,
  Moon,
  NotebookPen,
  Plus,
  ShieldCheck,
  Sun,
  Target,
  TreeStructure,
  UserRound,
  Wrench,
  type IconType,
} from "@/components/icons";
import { MODE_META } from "@/components/interview/meta";
import { MOCK_MODES, practiceHref } from "@/components/interview/lobby/setup-params";
import { PRACTICE_TOPICS, ROLE_PRESETS, rolePreset } from "./roles";
import {
  INTERVIEW_MODES,
  PRACTICE_DIFFICULTIES,
  type InterviewSummary,
  type PracticeDifficulty,
  type RoleId,
} from "./types";

// ───────────────────────────── types ─────────────────────────────

export type CommandGroup = "goto" | "start" | "recent" | "actions" | "roles";

export const GROUP_LABELS: Record<CommandGroup, string> = {
  goto: "Go to",
  start: "Start",
  recent: "Recent",
  actions: "Actions",
  roles: "Roles",
};

/** Order of groups in the resting (empty search) view; while searching, the group with the best hit comes first. */
export const GROUP_ORDER: CommandGroup[] = ["goto", "start", "recent", "actions", "roles"];

/** Sub-lists the palette can drill into (Backspace on an empty search / Esc goes back). */
export type CommandPageId = "roles";

export const COMMAND_PAGES: Record<CommandPageId, { title: string; placeholder: string }> = {
  roles: { title: "Switch role", placeholder: "Choose a role…" },
};

export type CommandAction =
  | { type: "navigate"; href: string }
  | { type: "page"; page: CommandPageId }
  | { type: "switch-role"; roleId: RoleId }
  | { type: "toggle-theme" }
  | { type: "shortcuts" }
  | { type: "sign-out" };

export interface Command {
  /** unique and stable (also used in DOM ids) */
  id: string;
  group: CommandGroup;
  label: string;
  /** muted secondary text after the label (not searched) */
  hint?: string;
  /** extra words that find this command (matched, never highlighted) */
  keywords?: string[];
  icon: IconType;
  /** icon tile classes (defaults to a neutral tile) */
  tile?: string;
  /** small tag on the right ("Current", "In progress") */
  badge?: string;
  badgeTone?: "neutral" | "accent" | "success";
  action: CommandAction;
  /** only listed while searching (every practice topic × level, each role, each lab) */
  searchOnly?: boolean;
  /** ranking nudge while searching (e.g. topics that fit the current role) */
  boost?: number;
  /** variants of one thing (a practice topic at each level): a broad search lists one per family */
  family?: string;
}

export interface CommandContext {
  /** the profile's role; null while it loads */
  roleId: RoleId | null;
  /** current colour theme (for the theme command's label) */
  dark: boolean;
  /** the user's sessions, newest first (null while loading) */
  recent: InterviewSummary[] | null;
  /** epoch ms used for "2 days ago" (pass it in so building stays pure) */
  now: number;
  /** current path, to mark the page you're on */
  pathname?: string | null;
  /** owner account: also lists Admin */
  admin?: boolean;
}

// ───────────────────────────── fuzzy matching ─────────────────────────────

/** Half-open [start, end) character ranges to highlight in a label. */
export type Range = [number, number];

export interface MatchResult {
  score: number;
  ranges: Range[];
}

interface Prepared {
  lower: string;
  /** true where a word starts (after a non-alphanumeric char, or a lower→upper case change) */
  starts: boolean[];
  /** index of the word each char belongs to (-1 before the first word) */
  word: number[];
}

/** letters (anything with case, so accented letters count) and digits */
const isAlnum = (c: string | undefined) => c !== undefined && (/[0-9]/.test(c) || c.toLowerCase() !== c.toUpperCase());

/** Labels and keyword lists repeat on every keystroke: prepare each once (bounded, it's module state). */
const preparedCache = new Map<string, Prepared>();

function prepare(text: string): Prepared {
  const cached = preparedCache.get(text);
  if (cached) return cached;
  if (preparedCache.size > 2000) preparedCache.clear();
  let lower = "";
  const starts: boolean[] = [];
  const word: number[] = [];
  let w = -1;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    // one output char per input char so match positions map straight back onto the label
    lower += ch.toLowerCase()[0] ?? ch;
    const prev = text[i - 1];
    const camel = prev !== undefined && prev !== prev.toUpperCase() && ch !== ch.toLowerCase();
    const start = isAlnum(ch) && (i === 0 || !isAlnum(prev) || camel);
    if (start) w++;
    starts.push(start);
    word.push(w);
  }
  const prepared = { lower, starts, word };
  preparedCache.set(text, prepared);
  return prepared;
}

/** Lower-case words joined by single spaces ("Start practice: Graphs · Hard" → "start practice graphs hard"). */
function words(text: string): string {
  let out = "";
  for (const ch of text.toLowerCase()) out += isAlnum(ch) ? ch : " ";
  return out.split(" ").filter(Boolean).join(" ");
}

interface TokenMatch {
  score: number;
  positions: number[];
}

/** Largest gap a fuzzy match may jump without landing on a word start. */
const MAX_INNER_GAP = 3;

/**
 * Subsequence match with fzf-style scoring: bonuses for word starts and consecutive runs, a small penalty per
 * skipped char. The first char must start a word ("grph" → Graphs, "sd" → System design, but "raph" ✗) and a
 * jump must land on a word start or skip at most a few chars, which keeps long labels from matching noise.
 */
function fuzzySubsequence(token: string, p: Prepared): TokenMatch | null {
  const n = p.lower.length;
  const m = token.length;
  if (m === 0 || m > n) return null;
  // quick reject: not even a subsequence
  for (let i = 0, j = 0; i < m; i++, j++) {
    j = p.lower.indexOf(token[i], j);
    if (j < 0) return null;
  }
  const NEG = -Infinity;
  let prevRow = new Array<number>(n).fill(NEG);
  const back: Int16Array[] = [];
  for (let i = 0; i < m; i++) {
    const row = new Array<number>(n).fill(NEG);
    const from = new Int16Array(n).fill(-1);
    let runBest = NEG; // best prevRow[k] for k ≤ j-2 (any-length jump onto a word start)
    let runArg = -1;
    for (let j = 0; j < n; j++) {
      if (i > 0 && j >= 2 && prevRow[j - 2] > runBest) {
        runBest = prevRow[j - 2];
        runArg = j - 2;
      }
      if (p.lower[j] !== token[i]) continue;
      const ws = p.starts[j];
      if (i === 0) {
        if (ws) row[j] = 10 + (j === 0 ? 6 : 0);
        continue;
      }
      let best = NEG;
      let arg = -1;
      // consecutive
      if (j >= 1 && prevRow[j - 1] > NEG) {
        best = prevRow[j - 1] + 6 + (ws ? 4 : 0);
        arg = j - 1;
      }
      // short jump anywhere
      for (let k = Math.max(0, j - 1 - MAX_INNER_GAP); k <= j - 2; k++) {
        if (prevRow[k] === NEG) continue;
        const s = prevRow[k] + (ws ? 8 : 1) - (j - k - 1);
        if (s > best) {
          best = s;
          arg = k;
        }
      }
      // long jump onto a word start
      if (ws && runArg >= 0 && runBest > NEG) {
        const s = runBest + 8 - 3;
        if (s > best) {
          best = s;
          arg = runArg;
        }
      }
      row[j] = best;
      from[j] = arg;
    }
    back.push(from);
    prevRow = row;
  }
  let end = -1;
  for (let j = 0; j < n; j++) if (prevRow[j] > NEG && (end < 0 || prevRow[j] > prevRow[end])) end = j;
  if (end < 0) return null;
  const positions: number[] = [];
  for (let i = m - 1, j = end; i >= 0 && j >= 0; i--) {
    positions.push(j);
    j = back[i][j];
  }
  positions.reverse();

  // Scattered pieces read as noise ("start" → [S]witch [t]o d[ar]k [t]heme) unless every piece starts a word,
  // i.e. an acronym ("sd" → [S]ystem [d]esign, "oa" → [O]nline [A]ssessment), which ranks just below a
  // word-start substring hit — higher when the words are next to each other.
  let segments = 1;
  let acronym = p.starts[positions[0]];
  let adjacent = true;
  for (let k = 1; k < m; k++) {
    if (positions[k] === positions[k - 1] + 1) continue;
    segments++;
    if (!p.starts[positions[k]]) acronym = false;
    else if (p.word[positions[k]] !== p.word[positions[k - 1]] + 1) adjacent = false;
  }
  if (acronym && segments > 1) {
    const lead = positions[0] === 0 ? 10 : 0;
    if (adjacent) return { score: 85 + m * 4 + lead, positions };
    // skipping words: fine for longer queries ("spgh" → Start practice: Graphs · Hard), noise for two letters
    return m > 2 ? { score: 45 + m * 3 + lead, positions } : null;
  }
  const maxSegments = m <= 2 ? 1 : m <= 5 ? 2 : Math.ceil(m / 3);
  if (segments > maxSegments) return null;
  // typo-tolerant hits always rank below a clean substring hit
  return { score: Math.min(50, prevRow[end]), positions };
}

/**
 * Best match of one query token in a prepared text: word-start substring > acronym > inner substring > fuzzy.
 * `strict` (keywords): only the start of a word, two letters or more ("med" ≠ "unti[med]", "ml" ≠ "ht[ml]").
 */
function matchToken(token: string, p: Prepared, strict = false): TokenMatch | null {
  if (strict && token.length < 2) return null;
  let best: TokenMatch | null = null;
  for (let from = 0; ; ) {
    const i = p.lower.indexOf(token, from);
    if (i < 0) break;
    from = i + 1;
    const ws = p.starts[i];
    // a single letter only counts at a word start ("p" → Plan, not every label with a "p")
    if (!ws && (strict || token.length < 2)) continue;
    const end = i + token.length;
    const wholeWord = ws && !isAlnum(p.lower[end]);
    const score = (ws ? 100 : 55) + (i === 0 ? 20 : 0) + (wholeWord ? 10 : 0) + token.length * 3 - Math.min(i, 40) * 0.2;
    if (!best || score > best.score) best = { score, positions: Array.from({ length: token.length }, (_, k) => i + k) };
  }
  if (strict) return best;
  // an acronym can beat an inner substring ("oa": [O]nline [A]ssessment over Dashb[oa]rd)
  if (best && p.starts[best.positions[0]]) return best;
  const fuzzy = fuzzySubsequence(token, p);
  return fuzzy && (!best || fuzzy.score > best.score) ? fuzzy : best;
}

function toRanges(positions: Iterable<number>): Range[] {
  const sorted = [...new Set(positions)].sort((a, b) => a - b);
  const ranges: Range[] = [];
  for (const pos of sorted) {
    const last = ranges[ranges.length - 1];
    if (last && last[1] === pos) last[1] = pos + 1;
    else ranges.push([pos, pos + 1]);
  }
  return ranges;
}

/** Query → tokens: lower-case, split on whitespace, stray punctuation trimmed ("practice:" → "practice", "&" → gone). */
export function tokenize(query: string): string[] {
  const out: string[] = [];
  for (const raw of query.toLowerCase().split(/\s+/)) {
    let a = 0;
    let b = raw.length;
    while (a < b && !isAlnum(raw[a])) a++;
    while (b > a && !isAlnum(raw[b - 1])) b--;
    if (b > a) out.push(raw.slice(a, b));
  }
  return out;
}

/**
 * Fuzzy-match a query against a label (and optional keywords). Every token must match the label or a keyword;
 * label hits are highlighted and score higher. Returns null when something doesn't match, including a query
 * with no letters or digits at all.
 */
export function fuzzyMatch(query: string, label: string, keywords: readonly string[] = []): MatchResult | null {
  const tokens = tokenize(query);
  if (tokens.length === 0) return query.trim() ? null : { score: 0, ranges: [] };
  const pl = prepare(label);
  let pk: Prepared | null = null;
  let score = 0;
  const positions: number[] = [];
  for (const t of tokens) {
    const hit = matchToken(t, pl);
    let kwScore = -Infinity;
    if (keywords.length && (!hit || hit.score < 100)) {
      pk ??= prepare(keywords.join(" · "));
      const kw = matchToken(t, pk, true);
      if (kw) kwScore = kw.score * 0.6;
    }
    if (!hit && kwScore === -Infinity) return null;
    if (hit && hit.score >= kwScore) {
      score += hit.score;
      positions.push(...hit.positions);
    } else {
      // found through a keyword: counts, but a weak label guess isn't highlighted
      score += kwScore;
    }
  }
  // the whole phrase in order ("graphs hard" in "…Graphs · Hard") beats scattered words
  if (tokens.length > 1) {
    const phrase = tokens.join(" ");
    const w = words(label);
    if (w.startsWith(phrase)) score += 45;
    else if (w.includes(` ${phrase}`)) score += 30;
  }
  return { score, ranges: toRanges(positions) };
}

// ───────────────────────────── building ─────────────────────────────

interface NavEntry {
  id: string;
  label: string;
  href: string;
  icon: IconType;
  keywords: string[];
  searchOnly?: boolean;
  /** only for owner accounts (the server checks too) */
  adminOnly?: boolean;
}

/** Every page of the signed-in app (mirrors the header's nav + the labs index). */
const NAV: NavEntry[] = [
  { id: "dashboard", label: "Dashboard", href: "/dashboard", icon: LayoutDashboard, keywords: ["home", "overview", "sessions", "reports"] },
  { id: "plan", label: "Plan", href: "/plan", icon: CalendarDays, keywords: ["prep plan", "schedule", "review", "mistakes"] },
  { id: "progress", label: "Progress", href: "/progress", icon: ChartLineUp, keywords: ["stats", "streak", "daily challenge", "weekly"] },
  { id: "stories", label: "Stories", href: "/stories", icon: ChatCenteredText, keywords: ["star", "behavioral", "story bank"] },
  { id: "profile", label: "Profile", href: "/profile", icon: UserRound, keywords: ["resume", "role", "experience", "language"] },
  { id: "onsite", label: "Onsite loop", href: "/onsite", icon: Briefcase, keywords: ["virtual onsite", "loop", "rounds"] },
  { id: "labs", label: "Labs", href: "/labs", icon: Flask, keywords: ["formats", "new", "experiments"] },
  { id: "lab-system-design", label: "System design lab", href: "/labs/system-design", icon: TreeStructure, keywords: ["labs", "whiteboard", "architecture"], searchOnly: true },
  { id: "lab-frontend", label: "Frontend build lab", href: "/labs/frontend", icon: Browser, keywords: ["labs", "html", "css", "javascript", "ui", "component"], searchOnly: true },
  { id: "lab-sql", label: "SQL lab", href: "/labs/sql", icon: Database, keywords: ["labs", "database", "query", "queries"], searchOnly: true },
  { id: "lab-debug", label: "Debug & code review lab", href: "/labs/debug", icon: Wrench, keywords: ["labs", "bug", "fix", "review"], searchOnly: true },
  { id: "lab-notebook", label: "ML notebook lab", href: "/labs/notebook", icon: NotebookPen, keywords: ["labs", "machine learning", "notebook", "model"], searchOnly: true },
  { id: "drills", label: "Drills", href: "/drills", icon: AudioLines, keywords: ["pitch", "re-record", "speaking", "tell me about yourself"] },
  { id: "resume-coach", label: "Resume coach", href: "/resume-coach", icon: FileUser, keywords: ["cv", "resume review", "feedback"] },
  { id: "saved", label: "Saved", href: "/saved", icon: BookmarkSimple, keywords: ["bookmarks", "saved questions", "notes"] },
  { id: "account", label: "Account & privacy", href: "/account", icon: ShieldCheck, keywords: ["settings", "password", "data", "delete", "export", "download"] },
  { id: "admin", label: "Admin", href: "/admin", icon: Gauge, keywords: ["usage", "owner", "limits", "budget"], adminOnly: true },
];

const DIFFICULTY_ORDER: PracticeDifficulty[] = ["adaptive", "easy", "medium", "hard"];

const TILE_PRACTICE = MODE_META.practice.tile;

function tagWords(ids: readonly string[]): string[] {
  return ids.map((t) => t.replace(/[-_]+/g, " "));
}

/** "2 days ago" without touching the clock. */
export function ago(iso: string, now: number): string {
  const sec = Math.max(0, (now - new Date(iso).getTime()) / 1000);
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  if (sec < 60) return "just now";
  if (sec < 3600) return rtf.format(-Math.round(sec / 60), "minute");
  if (sec < 86400) return rtf.format(-Math.round(sec / 3600), "hour");
  if (sec < 86400 * 30) return rtf.format(-Math.round(sec / 86400), "day");
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

/** Where a past session opens: the room while it's still going, the report once it's over. */
export function sessionHref(s: Pick<InterviewSummary, "id" | "status">): string {
  const id = encodeURIComponent(s.id);
  return s.status === "active" ? `/interview/${id}` : `/report/${id}`;
}

function recentCommand(s: InterviewSummary, ctx: CommandContext): Command {
  const meta = MODE_META[s.mode];
  const practice = s.mode === "practice" ? s.practice : null;
  const label = practice ? `${meta.short} · ${PRACTICE_DIFFICULTIES[practice.difficulty].label}` : meta.short;
  const when = ago(s.startedAt, ctx.now);
  const bits: string[] = [];
  if (s.status === "active") bits.push(`Started ${when}`);
  else {
    if (s.status === "abandoned") bits.push("Ended early");
    if (practice) bits.push(`${practice.solved} of ${practice.attempted} solved`);
    else if (s.overallScore != null) bits.push(`${Math.round(s.overallScore)}/100`);
    bits.push(when);
  }
  const role = rolePreset(s.roleId);
  if (ctx.roleId && s.roleId !== ctx.roleId) bits.push(role.label);
  return {
    id: `recent:${s.id}`,
    group: "recent",
    label,
    hint: bits.join(" · "),
    keywords: [
      "recent",
      "session",
      s.status === "active" ? "resume continue in progress" : "report results",
      INTERVIEW_MODES[s.mode].label,
      role.label,
      s.targetRole,
    ],
    icon: meta.icon,
    tile: meta.tile,
    badge: s.status === "active" ? "In progress" : undefined,
    badgeTone: "success",
    action: { type: "navigate", href: sessionHref(s) },
    // "behavioral" / "oa" should offer to start one before listing past ones (their short labels match well)
    boost: -25,
  };
}

/** Everything the root palette can do for this user right now. */
export function buildCommands(ctx: CommandContext): Command[] {
  const out: Command[] = [];

  // ── Go to ──
  for (const n of NAV) {
    if (n.adminOnly && !ctx.admin) continue;
    out.push({
      id: `goto:${n.id}`,
      group: "goto",
      label: n.label,
      keywords: ["go to", "open", "page", ...n.keywords],
      icon: n.icon,
      badge: ctx.pathname === n.href ? "Current" : undefined,
      action: { type: "navigate", href: n.href },
      searchOnly: n.searchOnly,
      boost: 4,
    });
  }

  // ── Start ──
  out.push({
    id: "start:new",
    group: "start",
    label: "Start session",
    hint: "Practice or a mock interview",
    keywords: ["new", "begin", "interview", "session", "setup"],
    icon: Plus,
    action: { type: "navigate", href: "/interview/new" },
    boost: 2,
  });
  out.push({
    id: "start:practice",
    group: "start",
    label: "Start practice",
    hint: "Untimed · or type a topic, like “graphs hard”",
    keywords: ["practice", "untimed", "no timer", "open ended", "infinite", "adaptive"],
    icon: Target,
    tile: TILE_PRACTICE,
    action: { type: "navigate", href: practiceHref() },
    boost: 3,
  });
  for (const mode of MOCK_MODES) {
    const meta = MODE_META[mode];
    out.push({
      id: `start:mock:${mode}`,
      group: "start",
      label: `Start ${meta.short}`,
      hint: meta.expect,
      keywords: ["mock", "timed", "interview", INTERVIEW_MODES[mode].label, mode === "oa" ? "oa test assessment" : mode],
      icon: meta.icon,
      tile: meta.tile,
      action: { type: "navigate", href: `/interview/new?mode=${mode}` },
      boost: 1,
    });
  }
  // every topic × level; topics that fit the role rank first
  const roleTopics: readonly string[] = ctx.roleId ? rolePreset(ctx.roleId).practiceTopics : [];
  for (const topic of PRACTICE_TOPICS) {
    const rank = roleTopics.indexOf(topic.id);
    // a tie-breaker, kept below the plain "Start practice" (3) so "practice" still lists that first
    const boost = rank >= 0 ? Math.max(0.5, 2 - rank * 0.15) : 0;
    for (const difficulty of DIFFICULTY_ORDER) {
      out.push({
        id: `start:practice:${topic.id}:${difficulty}`,
        group: "start",
        label: `Start practice: ${topic.label} · ${PRACTICE_DIFFICULTIES[difficulty].label}`,
        hint: topic.group,
        keywords: ["practice", "untimed", "topic", topic.id.replace(/-/g, " "), ...tagWords(topic.tags), topic.group],
        icon: Target,
        tile: TILE_PRACTICE,
        action: { type: "navigate", href: practiceHref({ topics: [topic.id], difficulty }) },
        searchOnly: true,
        boost,
        family: `practice:${topic.id}`,
      });
    }
  }

  // ── Recent ──
  for (const s of (ctx.recent ?? []).slice(0, 5)) out.push(recentCommand(s, ctx));

  // ── Actions ──
  out.push({
    id: "action:switch-role",
    group: "actions",
    label: "Switch role…",
    hint: ctx.roleId ? `Now ${rolePreset(ctx.roleId).label}` : undefined,
    keywords: ["role", "change role", "job", "track", "position", ...ROLE_PRESETS.map((p) => p.label)],
    icon: Briefcase,
    action: { type: "page", page: "roles" },
  });
  for (const p of ROLE_PRESETS) {
    if (p.id === ctx.roleId) continue;
    out.push({
      id: `action:role:${p.id}`,
      group: "actions",
      label: `Switch role to ${p.label}`,
      hint: p.blurb,
      keywords: ["role", "change", ...p.keywords.slice(0, 8)],
      icon: Briefcase,
      action: { type: "switch-role", roleId: p.id },
      searchOnly: true,
    });
  }
  out.push({
    id: "action:theme",
    group: "actions",
    label: ctx.dark ? "Switch to light theme" : "Switch to dark theme",
    keywords: ["toggle theme", "theme", "appearance", "dark mode", "light mode", "colors"],
    icon: ctx.dark ? Sun : Moon,
    action: { type: "toggle-theme" },
  });
  out.push({
    id: "action:shortcuts",
    group: "actions",
    label: "Keyboard shortcuts",
    keywords: ["keys", "hotkeys", "help", "shortcuts"],
    icon: Keyboard,
    action: { type: "shortcuts" },
  });
  out.push({
    id: "action:sign-out",
    group: "actions",
    label: "Sign out",
    keywords: ["log out", "logout", "exit"],
    icon: LogOut,
    action: { type: "sign-out" },
  });

  return out;
}

/** The "Switch role" sub-list: every preset, the current one marked. */
export function buildRoleCommands(current: RoleId | null): Command[] {
  return ROLE_PRESETS.map((p) => ({
    id: `role:${p.id}`,
    group: "roles" as const,
    label: p.label,
    hint: p.blurb,
    keywords: p.keywords,
    icon: Briefcase,
    tile: p.id === current ? "bg-accent-soft text-accent" : undefined,
    badge: p.id === current ? "Current" : undefined,
    badgeTone: "accent" as const,
    action: { type: "switch-role", roleId: p.id },
  }));
}

// ───────────────────────────── searching ─────────────────────────────

export interface ResultItem {
  command: Command;
  ranges: Range[];
  score: number;
}

export interface ResultSection {
  group: CommandGroup;
  label: string;
  items: ResultItem[];
}

/** While searching, at most this many hits per group (practice topics × levels would otherwise flood the list). */
const SEARCH_LIMIT: Partial<Record<CommandGroup, number>> = { start: 8, actions: 6 };

/** How far ahead the best family must be to keep all its variants ("graph" → Graphs at every level)… */
const FAMILY_LEAD = 20;
/** …and how good its hit must be (a clean word hit, not a typo guess). */
const FAMILY_MIN_SCORE = 90;
/** While searching, hits far below the best one are dropped (a stray typo guess next to a clean hit is noise). */
const RELATIVE_FLOOR = 0.3;

/**
 * Sorted hits → one per family, except the clear winner keeps every variant: "graph" lists Graphs at each
 * level, while a broad "practice" lists one level of many topics instead of four levels of the first one.
 */
function collapseFamilies(items: ResultItem[]): ResultItem[] {
  const bestByFamily = new Map<string, number>();
  for (const it of items) {
    const f = it.command.family;
    if (f && !bestByFamily.has(f)) bestByFamily.set(f, it.score);
  }
  if (bestByFamily.size === 0) return items;
  const [first, second] = [...bestByFamily.entries()].sort((a, b) => b[1] - a[1]);
  const clear = first[1] >= FAMILY_MIN_SCORE && (second === undefined || first[1] - second[1] >= FAMILY_LEAD);
  const keepAll = clear ? first[0] : null;
  const seen = new Set<string>();
  return items.filter((it) => {
    const f = it.command.family;
    if (!f || f === keepAll) return true;
    if (seen.has(f)) return false;
    seen.add(f);
    return true;
  });
}

/**
 * Grouped results. Empty query → the resting view (no search-only commands) in GROUP_ORDER. Otherwise every
 * command that matches, best first within a group, and groups ordered by their best hit.
 */
export function searchCommands(query: string, commands: readonly Command[]): ResultSection[] {
  const q = query.trim();
  const byGroup = new Map<CommandGroup, ResultItem[]>();
  commands.forEach((command) => {
    let item: ResultItem | null = null;
    if (!q) {
      if (!command.searchOnly) item = { command, ranges: [], score: 0 };
    } else {
      const m = fuzzyMatch(q, command.label, command.keywords);
      if (m) item = { command, ranges: m.ranges, score: m.score + (command.boost ?? 0) };
    }
    if (!item) return;
    const list = byGroup.get(command.group) ?? [];
    list.push(item);
    byGroup.set(command.group, list);
  });

  if (q) {
    let top = 0;
    for (const items of byGroup.values()) for (const it of items) top = Math.max(top, it.score);
    for (const [group, items] of byGroup) byGroup.set(group, items.filter((it) => it.score >= top * RELATIVE_FLOOR));
  }

  const sections: ResultSection[] = [];
  for (const group of GROUP_ORDER) {
    let items = byGroup.get(group);
    if (!items?.length) continue;
    if (q) {
      // stable: equal scores keep build order (e.g. Adaptive, Easy, Medium, Hard)
      items = items
        .map((it, i) => ({ it, i }))
        .sort((a, b) => b.it.score - a.it.score || a.i - b.i)
        .map((x) => x.it);
      items = collapseFamilies(items).slice(0, SEARCH_LIMIT[group] ?? Infinity);
    }
    sections.push({ group, label: GROUP_LABELS[group], items });
  }
  if (q) {
    const best = (s: ResultSection) => s.items[0]?.score ?? 0;
    sections.sort((a, b) => best(b) - best(a) || GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group));
  }
  return sections;
}
