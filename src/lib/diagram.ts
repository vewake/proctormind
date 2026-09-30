/**
 * Whiteboard diagrams and the system-design round — client-safe types and helpers shared by the whiteboard editor
 * (src/components/whiteboard), the grader (src/server/sysdesign) and, later, the interview room / report.
 *
 * A diagram is a flat list of boxes (components) and directed connections. `serializeDiagram` turns it into
 * compact text a language model (or a keyword grader) can read:
 *
 *   [client] Web app → [lb] Load balancer: HTTPS
 *   [service] API → [cache] Redis: read-through
 */
import type { RoleId } from "./types";

// ───────────────────────────── diagram model ─────────────────────────────

export const DIAGRAM_NODE_KINDS = [
  "client",
  "lb",
  "cdn",
  "service",
  "cache",
  "database",
  "queue",
  "storage",
  "external",
  "note",
] as const;

export type DiagramNodeKind = (typeof DIAGRAM_NODE_KINDS)[number];

export interface DiagramNode {
  id: string;
  kind: DiagramNodeKind;
  /** short name ("Redis", "Orders DB"); for notes, the note text */
  label: string;
  /** world coordinates of the top-left corner */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface DiagramEdge {
  id: string;
  from: string;
  to: string;
  label?: string;
}

export interface DiagramDoc {
  nodes: DiagramNode[];
  edges: DiagramEdge[];
}

/** Hard caps, enforced by the editor and again by the server. */
export const DIAGRAM_LIMITS = {
  nodes: 80,
  edges: 160,
  /** component and connection labels */
  label: 60,
  /** sticky-note text */
  note: 160,
  /** exported PNG (decoded bytes) */
  pngBytes: 600 * 1024,
  /** |x|, |y| */
  coord: 20_000,
  minSize: 48,
  maxSize: 480,
} as const;

/** Snap grid (world units). Node sizes are multiples of it. */
export const DIAGRAM_GRID = 16;

export const NODE_KIND_META: Record<DiagramNodeKind, { label: string; hint: string; w: number; h: number }> = {
  client: { label: "Client", hint: "Browser, mobile app or another caller", w: 176, h: 64 },
  lb: { label: "Load balancer", hint: "Spreads traffic across servers", w: 176, h: 64 },
  cdn: { label: "CDN", hint: "Edge cache for static files and media", w: 176, h: 64 },
  service: { label: "Service", hint: "API server, worker or microservice", w: 176, h: 64 },
  cache: { label: "Cache", hint: "In-memory store, e.g. Redis", w: 176, h: 64 },
  database: { label: "Database", hint: "SQL or NoSQL store", w: 176, h: 64 },
  queue: { label: "Queue", hint: "Message queue or event stream, e.g. Kafka", w: 176, h: 64 },
  storage: { label: "Object storage", hint: "Files and blobs, e.g. S3", w: 176, h: 64 },
  external: { label: "External", hint: "Third-party API or another team's system", w: 176, h: 64 },
  note: { label: "Note", hint: "Assumptions, numbers, trade-offs", w: 192, h: 96 },
};

export function isDiagramNodeKind(s: unknown): s is DiagramNodeKind {
  return typeof s === "string" && (DIAGRAM_NODE_KINDS as readonly string[]).includes(s);
}

export const emptyDiagram = (): DiagramDoc => ({ nodes: [], edges: [] });

const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;

/** Single-line, trimmed, capped label (notes keep line breaks). */
export function cleanLabel(text: string, kind: DiagramNodeKind | "edge"): string {
  const max = kind === "note" ? DIAGRAM_LIMITS.note : DIAGRAM_LIMITS.label;
  const s =
    kind === "note"
      ? text.replace(/\r\n?/g, "\n").replace(/[^\S\n]+/g, " ").replace(/\n{3,}/g, "\n\n").trim()
      : text.replace(/\s+/g, " ").trim();
  return s.slice(0, max);
}

const finite = (n: unknown, fallback: number) => (typeof n === "number" && Number.isFinite(n) ? n : fallback);
const clampNum = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/**
 * Coerce anything (localStorage, a request body) into a valid diagram: known kinds, finite clamped geometry,
 * capped labels, no duplicate ids, no dangling / self / duplicate connections, within the size caps.
 */
export function sanitizeDiagram(input: unknown): DiagramDoc {
  const src = (input && typeof input === "object" ? input : {}) as { nodes?: unknown; edges?: unknown };
  const nodes: DiagramNode[] = [];
  const seen = new Set<string>();
  for (const raw of Array.isArray(src.nodes) ? src.nodes : []) {
    if (nodes.length >= DIAGRAM_LIMITS.nodes) break;
    if (!raw || typeof raw !== "object") continue;
    const n = raw as Record<string, unknown>;
    if (typeof n.id !== "string" || !ID_RE.test(n.id) || seen.has(n.id) || !isDiagramNodeKind(n.kind)) continue;
    seen.add(n.id);
    const meta = NODE_KIND_META[n.kind];
    const { coord, minSize, maxSize } = DIAGRAM_LIMITS;
    nodes.push({
      id: n.id,
      kind: n.kind,
      label: cleanLabel(typeof n.label === "string" ? n.label : "", n.kind),
      x: Math.round(clampNum(finite(n.x, 0), -coord, coord)),
      y: Math.round(clampNum(finite(n.y, 0), -coord, coord)),
      w: Math.round(clampNum(finite(n.w, meta.w), minSize, maxSize)),
      h: Math.round(clampNum(finite(n.h, meta.h), minSize, maxSize)),
    });
  }
  const edges: DiagramEdge[] = [];
  const pairs = new Set<string>();
  const edgeIds = new Set<string>();
  for (const raw of Array.isArray(src.edges) ? src.edges : []) {
    if (edges.length >= DIAGRAM_LIMITS.edges) break;
    if (!raw || typeof raw !== "object") continue;
    const e = raw as Record<string, unknown>;
    if (typeof e.id !== "string" || !ID_RE.test(e.id) || edgeIds.has(e.id)) continue;
    if (typeof e.from !== "string" || typeof e.to !== "string" || e.from === e.to) continue;
    if (!seen.has(e.from) || !seen.has(e.to)) continue;
    const pair = `${e.from}>${e.to}`;
    if (pairs.has(pair)) continue;
    pairs.add(pair);
    edgeIds.add(e.id);
    const label = typeof e.label === "string" ? cleanLabel(e.label, "edge") : "";
    edges.push(label ? { id: e.id, from: e.from, to: e.to, label } : { id: e.id, from: e.from, to: e.to });
  }
  return { nodes, edges };
}

// ───────────────────────────── serialization ─────────────────────────────

/** Display names: the label, or the kind's name; duplicates get " #2", " #3" so connections stay unambiguous. */
function displayNames(nodes: DiagramNode[]): Map<string, string> {
  const base = new Map<string, string>();
  for (const n of nodes) base.set(n.id, n.label.replace(/\s+/g, " ").trim() || NODE_KIND_META[n.kind].label);
  const counts = new Map<string, number>();
  const out = new Map<string, string>();
  for (const n of nodes) {
    const name = base.get(n.id)!;
    const key = `${n.kind}:${name.toLowerCase()}`;
    const k = (counts.get(key) ?? 0) + 1;
    counts.set(key, k);
    out.set(n.id, k > 1 ? `${name} #${k}` : name);
  }
  return out;
}

/** Reading order: left-to-right columns (~2 grid cells wide), top-to-bottom inside a column. */
function readingOrder(nodes: DiagramNode[]): DiagramNode[] {
  const col = (n: DiagramNode) => Math.round((n.x + n.w / 2) / (DIAGRAM_GRID * 12));
  return [...nodes].sort((a, b) => col(a) - col(b) || a.y - b.y || a.x - b.x);
}

/**
 * Compact, model-readable text of a diagram:
 *
 *   Components (5): [client] Web app; [lb] Load balancer; [service] API; [cache] Redis; [database] Postgres
 *   Connections (4):
 *   - [client] Web app → [lb] Load balancer: HTTPS
 *   - [service] API → [cache] Redis: read-through
 *   Notes:
 *   - Shard by user id
 *   Not connected: [queue] Kafka
 */
export function serializeDiagram(doc: DiagramDoc): string {
  const nodes = readingOrder(doc.nodes);
  const names = displayNames(nodes);
  const ref = (id: string) => {
    const n = nodes.find((x) => x.id === id);
    return n ? `[${n.kind}] ${names.get(id)}` : "[?]";
  };
  const parts = nodes.filter((n) => n.kind !== "note");
  const notes = nodes.filter((n) => n.kind === "note" && n.label.trim());
  if (parts.length === 0 && notes.length === 0) return "(empty diagram)";

  const lines: string[] = [];
  lines.push(`Components (${parts.length}): ${parts.length ? parts.map((n) => ref(n.id)).join("; ") : "none"}`);
  // edges in the reading order of their source, then target
  const order = new Map(nodes.map((n, i) => [n.id, i]));
  const edges = [...doc.edges].sort(
    (a, b) => (order.get(a.from) ?? 0) - (order.get(b.from) ?? 0) || (order.get(a.to) ?? 0) - (order.get(b.to) ?? 0),
  );
  const twoWay = new Set(edges.map((e) => `${e.from}>${e.to}`));
  lines.push(`Connections (${edges.length}):${edges.length ? "" : " none"}`);
  for (const e of edges) {
    const back = twoWay.has(`${e.to}>${e.from}`);
    lines.push(`- ${ref(e.from)} → ${ref(e.to)}${e.label ? `: ${e.label}` : ""}${back ? " (two-way)" : ""}`);
  }
  if (notes.length) {
    lines.push("Notes:");
    for (const n of notes) lines.push(`- ${n.label.replace(/\s*\n\s*/g, " / ")}`);
  }
  const linked = new Set(doc.edges.flatMap((e) => [e.from, e.to]));
  const lonely = parts.filter((n) => !linked.has(n.id));
  if (lonely.length && parts.length > 1) lines.push(`Not connected: ${lonely.map((n) => ref(n.id)).join("; ")}`);
  return lines.join("\n");
}

/** Every piece of text on the board (labels, connection labels, notes), lowercased — for keyword checks. */
export function diagramText(doc: DiagramDoc): string {
  return [...doc.nodes.map((n) => `${n.label} ${NODE_KIND_META[n.kind].label}`), ...doc.edges.map((e) => e.label ?? "")]
    .join("\n")
    .toLowerCase();
}

export function diagramStats(doc: DiagramDoc): { components: number; connections: number; notes: number } {
  const notes = doc.nodes.filter((n) => n.kind === "note").length;
  return { components: doc.nodes.length - notes, connections: doc.edges.length, notes };
}

// ───────────────────────────── system-design round ─────────────────────────────

export type SysDesignStageId = "requirements" | "estimates" | "high_level" | "deep_dive" | "tradeoffs";

export const SYS_DESIGN_STAGES: { id: SysDesignStageId; label: string; blurb: string; weight: number }[] = [
  { id: "requirements", label: "Requirements", blurb: "What it must do, for whom, and how well", weight: 0.15 },
  { id: "estimates", label: "Estimates", blurb: "Rough traffic, storage and bandwidth numbers", weight: 0.15 },
  { id: "high_level", label: "High-level design", blurb: "The main components and how requests flow", weight: 0.3 },
  { id: "deep_dive", label: "Deep dive", blurb: "One or two parts in real detail", weight: 0.25 },
  { id: "tradeoffs", label: "Trade-offs", blurb: "What you chose, what you gave up, what breaks first", weight: 0.15 },
];

export const SYS_DESIGN_STAGE_IDS = SYS_DESIGN_STAGES.map((s) => s.id);

export type SysDesignLevel = "junior" | "mid" | "senior";
export const SYS_DESIGN_LEVELS: Record<SysDesignLevel, string> = {
  junior: "Junior",
  mid: "Mid-level",
  senior: "Senior",
};

/** A system-design question as the candidate sees it (the grading key stays on the server). */
export interface SysDesignPromptView {
  id: string;
  title: string;
  /** 1–3 sentences: what to build */
  brief: string;
  /** scale / constraints bullets */
  constraints: string[];
  level: SysDesignLevel;
  roleIds: RoleId[];
  source: "curated" | "generated";
  /** one guiding question per stage */
  stages: { id: SysDesignStageId; label: string; ask: string }[];
}

export interface SysDesignStageResult {
  id: SysDesignStageId;
  label: string;
  /** 0..1 */
  score: number;
  covered: string[];
  missed: string[];
  note: string;
}

export interface SysDesignFeedback {
  promptId: string;
  /** 0..1, stage scores weighted by SYS_DESIGN_STAGES[].weight */
  overall: number;
  stages: SysDesignStageResult[];
  strengths: string[];
  improvements: string[];
  /** the follow-up an interviewer would ask next */
  nextQuestion: string;
  /** "review" = full written review; "quick" = key-point check (offline / over the daily limit) */
  method: "review" | "quick";
  /** the reviewer looked at the drawing itself, not just its text */
  usedImage: boolean;
  diagram: { components: number; connections: number; notes: number };
  createdAt: string;
}

/** POST /api/labs/system-design/prompt → { prompt: SysDesignPromptView } */
export interface SysDesignPromptRequest {
  roleId?: RoleId;
  level?: SysDesignLevel;
  /** prompt ids / titles already seen (avoid repeats) */
  exclude?: string[];
}

/** POST /api/labs/system-design/grade → { feedback: SysDesignFeedback } */
export interface SysDesignGradeRequest {
  promptId: string;
  /** echoed so a generated prompt can still be graded after a server restart */
  prompt?: { title: string; brief: string };
  diagram: DiagramDoc;
  notes: string;
  /** PNG export of the board (data:image/png;base64,…), ≤ DIAGRAM_LIMITS.pngBytes */
  png?: string | null;
}

export const SYS_DESIGN_NOTES_MAX = 8000;
