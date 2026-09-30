/**
 * Whiteboard model: pure diagram operations, undo/redo history, geometry for connections, and text layout.
 * No React here — the editor (whiteboard.tsx) and the PNG export (export.ts) both build on it.
 */
import {
  DIAGRAM_GRID,
  DIAGRAM_LIMITS,
  NODE_KIND_META,
  cleanLabel,
  type DiagramDoc,
  type DiagramEdge,
  type DiagramNode,
  type DiagramNodeKind,
} from "@/lib/diagram";

// ───────────────────────────── history ─────────────────────────────

export interface History {
  past: DiagramDoc[];
  present: DiagramDoc;
  future: DiagramDoc[];
}

export type HistoryAction =
  /** a finished change: the current doc goes on the undo stack */
  | { type: "commit"; doc: DiagramDoc }
  /** an in-progress change (dragging): replaces the present without touching history */
  | { type: "preview"; doc: DiagramDoc }
  /** the in-progress change is done: `base` (the doc before it started) goes on the undo stack */
  | { type: "settle"; base: DiagramDoc }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "reset"; doc: DiagramDoc };

const MAX_HISTORY = 100;

export function historyReducer(h: History, a: HistoryAction): History {
  switch (a.type) {
    case "commit":
      if (a.doc === h.present) return h;
      return { past: [...h.past, h.present].slice(-MAX_HISTORY), present: a.doc, future: [] };
    case "preview":
      return { ...h, present: a.doc };
    case "settle":
      if (a.base === h.present) return h;
      return { past: [...h.past, a.base].slice(-MAX_HISTORY), present: h.present, future: [] };
    case "undo": {
      if (h.past.length === 0) return h;
      return { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] };
    }
    case "redo": {
      if (h.future.length === 0) return h;
      return { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) };
    }
    case "reset":
      return { past: [], present: a.doc, future: [] };
  }
}

// ───────────────────────────── ids & snapping ─────────────────────────────

let seq = 0;
export function newId(prefix: "n" | "e"): string {
  seq = (seq + 1) % 1_000_000;
  return `${prefix}${Date.now().toString(36)}${seq.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export const snap = (v: number, on = true) => (on ? Math.round(v / DIAGRAM_GRID) * DIAGRAM_GRID : Math.round(v));

const clampCoord = (v: number) => Math.min(DIAGRAM_LIMITS.coord, Math.max(-DIAGRAM_LIMITS.coord, v));

// ───────────────────────────── operations ─────────────────────────────

export function canAddNode(doc: DiagramDoc): boolean {
  return doc.nodes.length < DIAGRAM_LIMITS.nodes;
}

function overlaps(doc: DiagramDoc, x: number, y: number, w: number, h: number): boolean {
  const pad = DIAGRAM_GRID;
  return doc.nodes.some((n) => x < n.x + n.w + pad && x + w + pad > n.x && y < n.y + n.h + pad && y + h + pad > n.y);
}

/** Top-left for a w×h box centred near (cx, cy) that doesn't overlap existing nodes (spiral search on the grid). */
export function freeSpot(doc: DiagramDoc, cx: number, cy: number, w: number, h: number): { x: number; y: number } {
  const x0 = snap(cx - w / 2);
  const y0 = snap(cy - h / 2);
  if (!overlaps(doc, x0, y0, w, h)) return { x: x0, y: y0 };
  const step = DIAGRAM_GRID * 2;
  for (let r = 1; r < 40; r++) {
    for (let dx = -r; dx <= r; dx++) {
      for (const dy of [-r, r]) {
        const x = x0 + dx * step;
        const y = y0 + dy * step;
        if (!overlaps(doc, x, y, w, h)) return { x, y };
      }
    }
    for (let dy = -r + 1; dy <= r - 1; dy++) {
      for (const dx of [-r, r]) {
        const x = x0 + dx * step;
        const y = y0 + dy * step;
        if (!overlaps(doc, x, y, w, h)) return { x, y };
      }
    }
  }
  return { x: x0, y: y0 };
}

export function addNode(
  doc: DiagramDoc,
  kind: DiagramNodeKind,
  at: { x: number; y: number },
  opts: { label?: string; avoidOverlap?: boolean } = {},
): { doc: DiagramDoc; id: string } | null {
  if (!canAddNode(doc)) return null;
  const meta = NODE_KIND_META[kind];
  const pos = opts.avoidOverlap ? freeSpot(doc, at.x, at.y, meta.w, meta.h) : { x: snap(at.x - meta.w / 2), y: snap(at.y - meta.h / 2) };
  const node: DiagramNode = {
    id: newId("n"),
    kind,
    label: cleanLabel(opts.label ?? "", kind),
    x: clampCoord(pos.x),
    y: clampCoord(pos.y),
    w: meta.w,
    h: meta.h,
  };
  return { doc: { ...doc, nodes: [...doc.nodes, node] }, id: node.id };
}

/** Move `ids` by (dx, dy) world units from their positions in `base`, snapping each node's corner. */
export function moveNodes(base: DiagramDoc, ids: ReadonlySet<string>, dx: number, dy: number, snapOn: boolean): DiagramDoc {
  return {
    ...base,
    nodes: base.nodes.map((n) =>
      ids.has(n.id) ? { ...n, x: clampCoord(snap(n.x + dx, snapOn)), y: clampCoord(snap(n.y + dy, snapOn)) } : n,
    ),
  };
}

export function updateNode(doc: DiagramDoc, id: string, patch: Partial<Omit<DiagramNode, "id">>): DiagramDoc {
  return { ...doc, nodes: doc.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)) };
}

export function setNodeLabel(doc: DiagramDoc, id: string, label: string): DiagramDoc {
  const node = doc.nodes.find((n) => n.id === id);
  if (!node) return doc;
  const clean = cleanLabel(label, node.kind);
  if (clean === node.label) return doc;
  const patch: Partial<DiagramNode> = { label: clean };
  if (node.kind === "note") patch.h = noteHeight(clean, node.w);
  return updateNode(doc, id, patch);
}

export function setEdgeLabel(doc: DiagramDoc, id: string, label: string): DiagramDoc {
  const clean = cleanLabel(label, "edge");
  return {
    ...doc,
    edges: doc.edges.map((e) => {
      if (e.id !== id) return e;
      if ((e.label ?? "") === clean) return e;
      const next: DiagramEdge = { id: e.id, from: e.from, to: e.to };
      if (clean) next.label = clean;
      return next;
    }),
  };
}

export function connect(doc: DiagramDoc, from: string, to: string): { doc: DiagramDoc; id: string } | null {
  if (from === to || doc.edges.length >= DIAGRAM_LIMITS.edges) return null;
  if (!doc.nodes.some((n) => n.id === from) || !doc.nodes.some((n) => n.id === to)) return null;
  const existing = doc.edges.find((e) => e.from === from && e.to === to);
  if (existing) return { doc, id: existing.id };
  const edge: DiagramEdge = { id: newId("e"), from, to };
  return { doc: { ...doc, edges: [...doc.edges, edge] }, id: edge.id };
}

export function reverseEdge(doc: DiagramDoc, id: string): DiagramDoc {
  const e = doc.edges.find((x) => x.id === id);
  if (!e || doc.edges.some((x) => x.from === e.to && x.to === e.from)) return doc;
  return { ...doc, edges: doc.edges.map((x) => (x.id === id ? { ...x, from: x.to, to: x.from } : x)) };
}

export function removeItems(doc: DiagramDoc, nodeIds: ReadonlySet<string>, edgeIds: ReadonlySet<string>): DiagramDoc {
  if (nodeIds.size === 0 && edgeIds.size === 0) return doc;
  return {
    nodes: doc.nodes.filter((n) => !nodeIds.has(n.id)),
    edges: doc.edges.filter((e) => !edgeIds.has(e.id) && !nodeIds.has(e.from) && !nodeIds.has(e.to)),
  };
}

/** Copies of `ids` offset by two grid cells, with the connections among them. */
export function duplicate(doc: DiagramDoc, ids: ReadonlySet<string>): { doc: DiagramDoc; ids: string[] } {
  const room = DIAGRAM_LIMITS.nodes - doc.nodes.length;
  const src = doc.nodes.filter((n) => ids.has(n.id)).slice(0, Math.max(0, room));
  if (src.length === 0) return { doc, ids: [] };
  const map = new Map<string, string>();
  const offset = DIAGRAM_GRID * 2;
  const copies = src.map((n) => {
    const id = newId("n");
    map.set(n.id, id);
    return { ...n, id, x: clampCoord(n.x + offset), y: clampCoord(n.y + offset) };
  });
  const edges = doc.edges
    .filter((e) => map.has(e.from) && map.has(e.to))
    .slice(0, Math.max(0, DIAGRAM_LIMITS.edges - doc.edges.length))
    .map((e) => ({ ...e, id: newId("e"), from: map.get(e.from)!, to: map.get(e.to)! }));
  return { doc: { nodes: [...doc.nodes, ...copies], edges: [...doc.edges, ...edges] }, ids: copies.map((c) => c.id) };
}

export function bounds(doc: DiagramDoc): { x: number; y: number; w: number; h: number } | null {
  if (doc.nodes.length === 0) return null;
  let x1 = Infinity;
  let y1 = Infinity;
  let x2 = -Infinity;
  let y2 = -Infinity;
  for (const n of doc.nodes) {
    x1 = Math.min(x1, n.x);
    y1 = Math.min(y1, n.y);
    x2 = Math.max(x2, n.x + n.w);
    y2 = Math.max(y2, n.y + n.h);
  }
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

/** Display name of a node (its label, or the kind's name). */
export function nodeName(n: DiagramNode): string {
  if (n.kind === "note") return n.label.trim() ? `Note: ${n.label.split("\n")[0]}` : "Empty note";
  return n.label.trim() || NODE_KIND_META[n.kind].label;
}

// ───────────────────────────── geometry ─────────────────────────────

export type Side = "top" | "right" | "bottom" | "left";
export interface Pt {
  x: number;
  y: number;
}

const NORMAL: Record<Side, Pt> = { top: { x: 0, y: -1 }, right: { x: 1, y: 0 }, bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 } };

export const SIDES: Side[] = ["top", "right", "bottom", "left"];

export function center(n: DiagramNode): Pt {
  return { x: n.x + n.w / 2, y: n.y + n.h / 2 };
}

export function anchor(n: DiagramNode, side: Side): Pt {
  switch (side) {
    case "top":
      return { x: n.x + n.w / 2, y: n.y };
    case "bottom":
      return { x: n.x + n.w / 2, y: n.y + n.h };
    case "left":
      return { x: n.x, y: n.y + n.h / 2 };
    case "right":
      return { x: n.x + n.w, y: n.y + n.h / 2 };
  }
}

/** The side of `n` that faces point `p` (by the box's aspect). */
export function facingSide(n: DiagramNode, p: Pt): Side {
  const c = center(n);
  const dx = (p.x - c.x) / (n.w / 2);
  const dy = (p.y - c.y) / (n.h / 2);
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? "right" : "left";
  return dy >= 0 ? "bottom" : "top";
}

export interface EdgeGeometry {
  d: string;
  start: Pt;
  end: Pt;
  mid: Pt;
}

function cubic(start: Pt, c1: Pt, c2: Pt, end: Pt): EdgeGeometry {
  const mid = {
    x: 0.125 * start.x + 0.375 * c1.x + 0.375 * c2.x + 0.125 * end.x,
    y: 0.125 * start.y + 0.375 * c1.y + 0.375 * c2.y + 0.125 * end.y,
  };
  return { d: `M${start.x},${start.y} C${c1.x},${c1.y} ${c2.x},${c2.y} ${end.x},${end.y}`, start, end, mid };
}

/** Smooth curve from the side of `a` facing `b` to the side of `b` facing `a`; stops `gap` short of b. */
export function edgeGeometry(a: DiagramNode, b: DiagramNode, gap = 3): EdgeGeometry {
  const sa = facingSide(a, center(b));
  const sb = facingSide(b, center(a));
  const start = anchor(a, sa);
  const na = NORMAL[sa];
  const nb = NORMAL[sb];
  const raw = anchor(b, sb);
  const end = { x: raw.x + nb.x * gap, y: raw.y + nb.y * gap };
  const dist = Math.hypot(end.x - start.x, end.y - start.y);
  const k = Math.min(140, Math.max(28, dist * 0.42));
  return cubic(start, { x: start.x + na.x * k, y: start.y + na.y * k }, { x: end.x + nb.x * k, y: end.y + nb.y * k }, end);
}

/** Curve from a node's handle to a free point (while connecting). */
export function draftGeometry(a: DiagramNode, side: Side, p: Pt): EdgeGeometry {
  const start = anchor(a, side);
  const na = NORMAL[side];
  const dist = Math.hypot(p.x - start.x, p.y - start.y);
  const k = Math.min(120, Math.max(20, dist * 0.4));
  return cubic(start, { x: start.x + na.x * k, y: start.y + na.y * k }, p, p);
}

/** Direction (radians) of the curve arriving at `end` — for arrowheads drawn by hand (PNG export). */
export function arrivalAngle(a: DiagramNode, b: DiagramNode): number {
  const sb = facingSide(b, center(a));
  const n = NORMAL[sb];
  return Math.atan2(-n.y, -n.x);
}

// ───────────────────────────── text layout ─────────────────────────────

let measureCtx: CanvasRenderingContext2D | null | undefined;

/** Width of `text` in `font` (canvas measurement; a rough estimate on the server). */
export function measureText(text: string, font: string): number {
  if (typeof document === "undefined") return text.length * 7;
  if (measureCtx === undefined) measureCtx = document.createElement("canvas").getContext("2d");
  if (!measureCtx) return text.length * 7;
  measureCtx.font = font;
  return measureCtx.measureText(text).width;
}

/** Greedy word wrap into at most `maxLines` lines; the last line gets an ellipsis if text remains. */
export function wrapText(text: string, maxWidth: number, font: string, maxLines: number): string[] {
  const paragraphs = text.split("\n");
  const lines: string[] = [];
  let truncated = false;
  outer: for (let p = 0; p < paragraphs.length; p++) {
    const words = paragraphs[p].split(/\s+/).filter(Boolean);
    let line = "";
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (measureText(next, font) <= maxWidth) {
        line = next;
        continue;
      }
      if (line) {
        lines.push(line);
        if (lines.length >= maxLines) {
          truncated = true;
          break outer;
        }
      }
      // a single word longer than the line: hard-break it
      let rest = word;
      while (measureText(rest, font) > maxWidth && rest.length > 1) {
        let cut = rest.length - 1;
        while (cut > 1 && measureText(rest.slice(0, cut), font) > maxWidth) cut--;
        lines.push(rest.slice(0, cut));
        if (lines.length >= maxLines) {
          truncated = true;
          break outer;
        }
        rest = rest.slice(cut);
      }
      line = rest;
    }
    lines.push(line);
    if (lines.length >= maxLines) {
      truncated = p < paragraphs.length - 1;
      break;
    }
  }
  const out = lines.slice(0, maxLines);
  if (truncated && out.length) {
    let last = out[out.length - 1];
    while (last.length > 1 && measureText(`${last}…`, font) > maxWidth) last = last.slice(0, -1);
    out[out.length - 1] = `${last.trimEnd()}…`;
  }
  return out.length ? out : [""];
}

export const NOTE_FONT_SIZE = 12.5;
export const NOTE_LINE = 18;
export const NOTE_PAD = 12;

/** Note height that fits its text (between 64 and 208, on the grid). */
export function noteHeight(text: string, w: number): number {
  const font = `${NOTE_FONT_SIZE}px sans-serif`;
  const lines = text.trim() ? wrapText(text, w - NOTE_PAD * 2, font, 10).length : 2;
  const h = NOTE_PAD * 2 + lines * NOTE_LINE;
  return Math.min(208, Math.max(64, Math.ceil(h / DIAGRAM_GRID) * DIAGRAM_GRID));
}
