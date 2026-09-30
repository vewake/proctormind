"use client";
import * as React from "react";
import { toast } from "sonner";
import {
  ArrowUUpLeft,
  Hash,
  ImageIcon,
  Keyboard,
  Maximize,
  Minus,
  Plus,
  Trash2,
  ArrowsLeftRight,
  Copy,
  NotebookPen,
  ArrowRight,
} from "@/components/icons";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Dropdown, DropdownContent, DropdownItem, DropdownLabel, DropdownTrigger } from "@/components/ui/dropdown";
import { Kbd } from "@/components/ui/misc";
import { Tooltip } from "@/components/ui/tooltip";
import {
  DIAGRAM_LIMITS,
  DIAGRAM_NODE_KINDS,
  NODE_KIND_META,
  emptyDiagram,
  sanitizeDiagram,
  type DiagramDoc,
  type DiagramEdge,
  type DiagramNode,
  type DiagramNodeKind,
} from "@/lib/diagram";
import { cn } from "@/lib/utils";
import { diagramPng } from "./export";
import { KIND_STYLE, TONE_VARS } from "./kinds";
import * as M from "./model";

/**
 * A calm, lightweight diagram editor: SVG + pointer events, no dependencies.
 * - Palette: drag a component onto the board (or click / press Enter to add it in view).
 * - Drag boxes to move (snaps to the grid; hold Alt to place freely); drag a side handle onto another box to
 *   connect — or onto empty space to create a connected service. Double-click to rename; double-click empty space
 *   to add a service.
 * - Pan: drag empty space, hold Space and drag, or scroll / two-finger swipe (once the board has focus).
 *   Zoom: ⌘/Ctrl + scroll, pinch, or the toolbar.
 * - Undo / redo (⌘Z / ⇧⌘Z), select all, duplicate, delete, arrow keys to nudge, Tab through components.
 * - Autosaves to localStorage per `storageKey`; exports a PNG for the reviewer.
 */

export interface WhiteboardHandle {
  getDoc(): DiagramDoc;
  /** PNG data URL (≤ 600 KB) of the board, null when empty */
  exportPng(): Promise<string | null>;
  clear(): void;
  fit(): void;
}

export interface WhiteboardProps {
  /** autosave key (localStorage "pm-wb:<key>"); the board remounts when it changes */
  storageKey?: string | null;
  initialDoc?: DiagramDoc;
  onChange?: (doc: DiagramDoc) => void;
  handleRef?: React.Ref<WhiteboardHandle>;
  className?: string;
  /** accessible name */
  label?: string;
}

const STORAGE_PREFIX = "pm-wb:";
const MIN_ZOOM = 0.3;
const MAX_ZOOM = 2.5;
const DOT_SPACING = 24;

type View = { x: number; y: number; k: number };
type Selection = { nodes: string[]; edge: string | null };
const NO_SELECTION: Selection = { nodes: [], edge: null };

type Gesture =
  | { type: "pan"; pointerId: number; sx: number; sy: number; view: View; moved: boolean; clearOnClick: boolean }
  | {
      type: "move";
      pointerId: number;
      sx: number;
      sy: number;
      base: DiagramDoc;
      ids: Set<string>;
      moved: boolean;
      clickId: string;
      additive: boolean;
    }
  | { type: "connect"; pointerId: number; from: string; side: M.Side; sx: number; sy: number }
  | { type: "pinch"; a: number; b: number; startDist: number; startMid: M.Pt; view: View };

type Editing = { type: "node" | "edge"; id: string; value: string } | null;
type Draft = { from: string; side: M.Side; x: number; y: number; target: string | null } | null;

const clampZoom = (k: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, k));
/** `v` zoomed to `k` around the screen point `p` (which stays put). */
function zoomed(v: View, p: M.Pt, k: number): View {
  const nk = clampZoom(k);
  const wx = (p.x - v.x) / v.k;
  const wy = (p.y - v.y) / v.k;
  return { k: nk, x: p.x - wx * nk, y: p.y - wy * nk };
}

const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

function loadDoc(key: string | null | undefined, fallback?: DiagramDoc): DiagramDoc {
  if (key) {
    try {
      const raw = localStorage.getItem(STORAGE_PREFIX + key);
      if (raw) {
        const parsed = JSON.parse(raw) as { doc?: unknown };
        return sanitizeDiagram(parsed?.doc ?? parsed);
      }
    } catch {
      // unreadable storage → start from the fallback
    }
  }
  return fallback ? sanitizeDiagram(fallback) : emptyDiagram();
}

/** Forget a saved board (e.g. "start over"). */
export function clearSavedBoard(key: string): void {
  try {
    localStorage.removeItem(STORAGE_PREFIX + key);
  } catch {
    // storage unavailable
  }
}

function fitView(doc: DiagramDoc, w: number, h: number): View {
  const b = M.bounds(doc);
  if (!b) return { x: Math.round(w / 2), y: Math.round(h / 2), k: 1 };
  const pad = 56;
  const k = Math.min(1, Math.max(0.4, Math.min((w - pad * 2) / Math.max(b.w, 1), (h - pad * 2) / Math.max(b.h, 1))));
  return { x: Math.round(w / 2 - (b.x + b.w / 2) * k), y: Math.round(h / 2 - (b.y + b.h / 2) * k), k };
}

let cachedFamily: string | null = null;
function fontFamily(): string {
  if (cachedFamily) return cachedFamily;
  if (typeof document === "undefined") return "sans-serif";
  cachedFamily = getComputedStyle(document.body).fontFamily || "sans-serif";
  return cachedFamily;
}

const noopSubscribe = () => () => {};

/** The board only renders in the browser (it reads localStorage and measures text). */
export function Whiteboard(props: WhiteboardProps) {
  const client = React.useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
  if (!client) return <BoardSkeleton className={props.className} />;
  return <Board key={props.storageKey ?? "board"} {...props} />;
}

function BoardSkeleton({ className }: { className?: string }) {
  return (
    <div className={cn("relative overflow-hidden rounded-2xl border border-line bg-canvas", className)} aria-busy="true">
      <div className="bg-dots absolute inset-0 opacity-60" />
    </div>
  );
}

function Board({ storageKey, initialDoc, onChange, handleRef, className, label }: WhiteboardProps) {
  const [hist, dispatch] = React.useReducer(M.historyReducer, null, () => ({
    past: [],
    present: loadDoc(storageKey, initialDoc),
    future: [],
  }));
  const doc = hist.present;
  const [view, setView] = React.useState<View>({ x: 0, y: 0, k: 1 });
  const [ready, setReady] = React.useState(false);
  const [sel, setSel] = React.useState<Selection>(NO_SELECTION);
  const [editing, setEditing] = React.useState<Editing>(null);
  const [hover, setHover] = React.useState<string | null>(null);
  const [draft, setDraft] = React.useState<Draft>(null);
  const [ghost, setGhost] = React.useState<{ kind: DiagramNodeKind; x: number; y: number } | null>(null);
  const [space, setSpace] = React.useState(false);
  const [panning, setPanning] = React.useState(false);
  const [snapOn, setSnapOn] = React.useState(true);
  const [announce, setAnnounce] = React.useState("");
  const [helpOpen, setHelpOpen] = React.useState(false);

  const containerRef = React.useRef<HTMLDivElement>(null);
  const svgRef = React.useRef<SVGSVGElement>(null);
  const gesture = React.useRef<Gesture | null>(null);
  const pointers = React.useRef(new Map<number, M.Pt>());
  const latest = React.useRef({ doc, view, snapOn, size: { w: 0, h: 0 }, onChange });
  const fitted = React.useRef(false);
  const suppressClick = React.useRef(false);
  /** set once an edit is finished, so the blur that follows Enter / Escape can't finish it again */
  const editFinished = React.useRef(false);
  const uid = React.useId().replace(/:/g, "");
  const ids = { dots: `wb-dots-${uid}`, arrow: `wb-arrow-${uid}`, arrowOn: `wb-arrow-on-${uid}` };

  React.useLayoutEffect(() => {
    latest.current.doc = doc;
    latest.current.view = view;
    latest.current.snapOn = snapOn;
    latest.current.onChange = onChange;
  });

  const nodeById = React.useMemo(() => new Map(doc.nodes.map((n) => [n.id, n])), [doc.nodes]);
  const selectedNodes = React.useMemo(() => new Set(sel.nodes.filter((id) => nodeById.has(id))), [sel.nodes, nodeById]);
  const selectedEdge = sel.edge && doc.edges.some((e) => e.id === sel.edge) ? sel.edge : null;
  const family = fontFamily();

  const say = React.useCallback((msg: string) => setAnnounce(msg), []);
  const commit = React.useCallback((next: DiagramDoc) => dispatch({ type: "commit", doc: next }), []);

  // ── size / first fit ──
  React.useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const { width, height } = entries[0].contentRect;
      latest.current.size = { w: width, h: height };
      if (!fitted.current && width > 0 && height > 0) {
        fitted.current = true;
        setView(fitView(latest.current.doc, width, height));
        setReady(true);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ── autosave + change callback ──
  React.useEffect(() => {
    latest.current.onChange?.(doc);
    if (!storageKey) return;
    const t = setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_PREFIX + storageKey, JSON.stringify({ v: 1, doc }));
      } catch {
        // storage full or unavailable: the board still works, it just isn't saved
      }
    }, 300);
    return () => clearTimeout(t);
  }, [doc, storageKey]);

  // ── zoom / pan with the wheel (non-passive so ⌘/Ctrl-scroll doesn't zoom the page) ──
  React.useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      const focused = containerRef.current?.contains(document.activeElement) ?? false;
      if (!e.ctrlKey && !e.metaKey && !focused) return; // let the page scroll past an unfocused board
      e.preventDefault();
      const r = svg.getBoundingClientRect();
      const p = { x: e.clientX - r.left, y: e.clientY - r.top };
      if (e.ctrlKey || e.metaKey) {
        const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0025));
        setView((v) => zoomed(v, p, v.k * factor));
      } else {
        setView((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }));
      }
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, []);

  // ── space-to-pan release even when focus has left the board ──
  React.useEffect(() => {
    const up = (e: KeyboardEvent) => {
      if (e.code === "Space") setSpace(false);
    };
    const blur = () => setSpace(false);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, []);

  const zoomBy = (factor: number) => {
    const { w, h } = latest.current.size;
    setView((v) => zoomed(v, { x: w / 2, y: h / 2 }, v.k * factor));
  };

  const fitNow = React.useCallback(() => {
    const { w, h } = latest.current.size;
    if (w > 0) setView(fitView(latest.current.doc, w, h));
  }, []);

  React.useImperativeHandle(
    handleRef,
    () => ({
      getDoc: () => latest.current.doc,
      exportPng: () => diagramPng(latest.current.doc),
      clear: () => dispatch({ type: "commit", doc: emptyDiagram() }),
      fit: fitNow,
    }),
    [fitNow],
  );

  // ── coordinates ──
  const localPoint = (e: { clientX: number; clientY: number }): M.Pt => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const toWorld = (p: M.Pt, v: View = view): M.Pt => ({ x: (p.x - v.x) / v.k, y: (p.y - v.y) / v.k });
  /** What's under the pointer (by position: with pointer capture, event targets can be the svg itself). */
  const hitAt = (clientX: number, clientY: number) => {
    const el = document.elementFromPoint(clientX, clientY);
    const inside = el && svgRef.current?.contains(el) ? el : null;
    return {
      handle: inside?.closest("[data-handle]")?.getAttribute("data-handle") ?? null,
      nodeId: inside?.closest("[data-node-id]")?.getAttribute("data-node-id") ?? null,
      edgeId: inside?.closest("[data-edge-id]")?.getAttribute("data-edge-id") ?? null,
    };
  };
  const viewCenterWorld = (): M.Pt => {
    const { w, h } = latest.current.size;
    return toWorld({ x: w / 2, y: h / 2 }, latest.current.view);
  };

  // ── editing labels ──
  const startEditing = (type: "node" | "edge", id: string, d: DiagramDoc = doc) => {
    const value = type === "node" ? (d.nodes.find((n) => n.id === id)?.label ?? "") : (d.edges.find((e) => e.id === id)?.label ?? "");
    editFinished.current = false;
    setEditing({ type, id, value });
  };
  const finishEditing = (save: boolean) => {
    if (!editing || editFinished.current) return;
    editFinished.current = true;
    if (save) {
      const next = editing.type === "node" ? M.setNodeLabel(doc, editing.id, editing.value) : M.setEdgeLabel(doc, editing.id, editing.value);
      if (next !== doc) commit(next);
    }
    setEditing(null);
    containerRef.current?.focus({ preventScroll: true });
  };

  // ── adding ──
  const addAt = (kind: DiagramNodeKind, at: M.Pt, opts: { avoidOverlap?: boolean; edit?: boolean } = {}) => {
    const res = M.addNode(latest.current.doc, kind, at, { avoidOverlap: opts.avoidOverlap });
    if (!res) {
      toast.error(`The board holds up to ${DIAGRAM_LIMITS.nodes} components.`);
      return null;
    }
    commit(res.doc);
    setSel({ nodes: [res.id], edge: null });
    say(`Added ${NODE_KIND_META[kind].label}.`);
    if (opts.edit) startEditing("node", res.id, res.doc);
    return res.id;
  };

  // ── pointer gestures (delegated from the svg) ──
  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button === 2) return;
    const p = localPoint(e);
    pointers.current.set(e.pointerId, p);
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.entries()];
      if (gesture.current?.type === "move" && gesture.current.moved) dispatch({ type: "settle", base: gesture.current.base });
      setDraft(null);
      gesture.current = {
        type: "pinch",
        a: a[0],
        b: b[0],
        startDist: Math.max(1, Math.hypot(a[1].x - b[1].x, a[1].y - b[1].y)),
        startMid: { x: (a[1].x + b[1].x) / 2, y: (a[1].y + b[1].y) / 2 },
        view,
      };
      return;
    }
    const target = e.target as Element;
    const handle = target.closest("[data-handle]")?.getAttribute("data-handle");
    const nodeId = target.closest("[data-node-id]")?.getAttribute("data-node-id") ?? null;
    const edgeId = target.closest("[data-edge-id]")?.getAttribute("data-edge-id") ?? null;
    // no native focus / text selection from pointer presses: the board itself takes focus for shortcuts
    e.preventDefault();
    containerRef.current?.focus({ preventScroll: true });
    svgRef.current?.setPointerCapture(e.pointerId);

    if (e.button === 1 || space || (!nodeId && !edgeId && !handle)) {
      gesture.current = { type: "pan", pointerId: e.pointerId, sx: p.x, sy: p.y, view, moved: false, clearOnClick: e.button === 0 && !space };
      return;
    }
    if (handle) {
      const [from, side] = handle.split(":") as [string, M.Side];
      const w = toWorld(p);
      gesture.current = { type: "connect", pointerId: e.pointerId, from, side, sx: p.x, sy: p.y };
      setDraft({ from, side, x: w.x, y: w.y, target: null });
      return;
    }
    if (nodeId) {
      const additive = e.shiftKey || e.metaKey || e.ctrlKey;
      let ids: Set<string>;
      if (additive) {
        const next = new Set(selectedNodes);
        if (next.has(nodeId)) next.delete(nodeId);
        else next.add(nodeId);
        setSel({ nodes: [...next], edge: null });
        ids = next.has(nodeId) ? next : new Set();
      } else if (selectedNodes.has(nodeId)) {
        ids = new Set(selectedNodes);
      } else {
        setSel({ nodes: [nodeId], edge: null });
        ids = new Set([nodeId]);
      }
      gesture.current = { type: "move", pointerId: e.pointerId, sx: p.x, sy: p.y, base: doc, ids, moved: false, clickId: nodeId, additive };
      return;
    }
    if (edgeId) {
      setSel({ nodes: [], edge: edgeId });
      gesture.current = null;
    }
  };

  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const p = localPoint(e);
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, p);
    const g = gesture.current;
    if (!g) return;
    if (g.type === "pinch") {
      const a = pointers.current.get(g.a);
      const b = pointers.current.get(g.b);
      if (!a || !b) return;
      const dist = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const k = clampZoom((g.view.k * dist) / g.startDist);
      const wx = (g.startMid.x - g.view.x) / g.view.k;
      const wy = (g.startMid.y - g.view.y) / g.view.k;
      setView({ k, x: mid.x - wx * k, y: mid.y - wy * k });
      return;
    }
    if (g.pointerId !== e.pointerId) return;
    const dx = p.x - g.sx;
    const dy = p.y - g.sy;
    if (g.type === "pan") {
      if (!g.moved && Math.hypot(dx, dy) > 3) {
        g.moved = true;
        setPanning(true);
      }
      if (g.moved) setView({ ...g.view, x: g.view.x + dx, y: g.view.y + dy });
    } else if (g.type === "move") {
      if (g.ids.size === 0) return;
      if (!g.moved && Math.hypot(dx, dy) > 3) g.moved = true;
      if (g.moved) dispatch({ type: "preview", doc: M.moveNodes(g.base, g.ids, dx / view.k, dy / view.k, snapOn && !e.altKey) });
    } else if (g.type === "connect") {
      const w = toWorld(p);
      const over = hitAt(e.clientX, e.clientY).nodeId;
      setDraft((d) => (d ? { ...d, x: w.x, y: w.y, target: over && over !== g.from ? over : null } : d));
    }
  };

  const onPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (!g) return;
    if (g.type === "pinch") {
      if (pointers.current.size < 2) gesture.current = null;
      return;
    }
    if (g.pointerId !== e.pointerId) return;
    gesture.current = null;
    const cancelled = e.type === "pointercancel";
    if (g.type === "pan") {
      setPanning(false);
      if (!g.moved && g.clearOnClick && !cancelled) setSel(NO_SELECTION);
    } else if (g.type === "move") {
      if (g.moved) dispatch({ type: "settle", base: g.base });
      else if (!g.additive && !cancelled) setSel({ nodes: [g.clickId], edge: null });
    } else if (g.type === "connect") {
      const d = draft;
      setDraft(null);
      if (!d || cancelled) return;
      if (d.target) {
        const res = M.connect(doc, g.from, d.target);
        if (res) {
          commit(res.doc);
          setSel({ nodes: [], edge: res.id });
          say(`Connected ${M.nodeName(nodeById.get(g.from)!)} to ${M.nodeName(nodeById.get(d.target)!)}.`);
        } else if (doc.edges.length >= DIAGRAM_LIMITS.edges) {
          toast.error(`The board holds up to ${DIAGRAM_LIMITS.edges} connections.`);
        }
        return;
      }
      const p = localPoint(e);
      if (Math.hypot(p.x - g.sx, p.y - g.sy) < 40) return; // a tap on a handle, not a drag
      const added = M.addNode(doc, "service", { x: d.x, y: d.y });
      if (!added) {
        toast.error(`The board holds up to ${DIAGRAM_LIMITS.nodes} components.`);
        return;
      }
      const linked = M.connect(added.doc, g.from, added.id);
      const next = linked?.doc ?? added.doc;
      commit(next);
      setSel({ nodes: [added.id], edge: null });
      say("Added a connected service.");
      startEditing("node", added.id, next);
    }
  };

  const onPointerOver = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.pointerType !== "mouse") return;
    const id = (e.target as Element).closest("[data-node-id]")?.getAttribute("data-node-id") ?? null;
    if (id !== hover) setHover(id);
  };

  const onDoubleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const { handle, nodeId, edgeId } = hitAt(e.clientX, e.clientY);
    if (handle) return;
    if (nodeId) {
      setSel({ nodes: [nodeId], edge: null });
      startEditing("node", nodeId);
    } else if (edgeId) {
      setSel({ nodes: [], edge: edgeId });
      startEditing("edge", edgeId);
    } else {
      addAt("service", toWorld(localPoint(e)), { edit: true });
    }
  };

  // ── keyboard ──
  const deleteSelection = () => {
    if (selectedNodes.size === 0 && !selectedEdge) return;
    const n = selectedNodes.size;
    commit(M.removeItems(doc, selectedNodes, new Set(selectedEdge ? [selectedEdge] : [])));
    setSel(NO_SELECTION);
    say(n ? `Deleted ${n} component${n === 1 ? "" : "s"}.` : "Deleted the connection.");
    containerRef.current?.focus({ preventScroll: true });
  };

  const duplicateSelection = () => {
    if (selectedNodes.size === 0) return;
    const res = M.duplicate(doc, selectedNodes);
    if (res.ids.length === 0) {
      toast.error(`The board holds up to ${DIAGRAM_LIMITS.nodes} components.`);
      return;
    }
    commit(res.doc);
    setSel({ nodes: res.ids, edge: null });
    say(`Duplicated ${res.ids.length} component${res.ids.length === 1 ? "" : "s"}.`);
  };

  const undo = () => {
    dispatch({ type: "undo" });
    say("Undone.");
  };
  const redo = () => {
    dispatch({ type: "redo" });
    say("Redone.");
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const t = e.target as HTMLElement;
    if (t.closest("input, textarea, [contenteditable=true]")) return;
    const onControl = Boolean(t.closest("button, [role=menuitem]"));
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key.toLowerCase();
    if (mod && key === "z") {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
    } else if (mod && key === "y") {
      e.preventDefault();
      redo();
    } else if (mod && key === "a") {
      e.preventDefault();
      setSel({ nodes: doc.nodes.map((n) => n.id), edge: null });
    } else if (mod && key === "d") {
      e.preventDefault();
      duplicateSelection();
    } else if ((e.key === "Delete" || e.key === "Backspace") && !onControl) {
      e.preventDefault();
      deleteSelection();
    } else if (e.key === "Escape") {
      if (draft) {
        gesture.current = null;
        setDraft(null);
      } else setSel(NO_SELECTION);
    } else if (e.key === "Enter" && !onControl) {
      if (selectedNodes.size === 1) {
        e.preventDefault();
        startEditing("node", [...selectedNodes][0]);
      } else if (selectedEdge) {
        e.preventDefault();
        startEditing("edge", selectedEdge);
      }
    } else if (e.key.startsWith("Arrow") && selectedNodes.size > 0 && !mod) {
      e.preventDefault();
      const step = e.shiftKey ? 64 : 16;
      const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
      const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
      commit(M.moveNodes(doc, selectedNodes, dx, dy, snapOn));
    } else if ((e.key === "+" || e.key === "=") && !mod) {
      zoomBy(1.2);
    } else if (e.key === "-" && !mod) {
      zoomBy(1 / 1.2);
    } else if (e.key === "0" && !mod) {
      fitNow();
    } else if (e.code === "Space" && !onControl && !e.repeat) {
      e.preventDefault();
      setSpace(true);
    }
  };

  const onFocusCapture = (e: React.FocusEvent<HTMLDivElement>) => {
    const id = (e.target as Element).closest?.("[data-node-id]")?.getAttribute("data-node-id");
    if (id && !selectedNodes.has(id)) setSel({ nodes: [id], edge: null });
  };

  // ── palette drag & drop ──
  const startPaletteDrag = (kind: DiagramNodeKind, e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 || e.pointerType === "touch") return;
    const sx = e.clientX;
    const sy = e.clientY;
    let dragging = false;
    const move = (ev: PointerEvent) => {
      if (!dragging && Math.hypot(ev.clientX - sx, ev.clientY - sy) > 5) dragging = true;
      if (dragging) setGhost({ kind, x: ev.clientX, y: ev.clientY });
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      setGhost(null);
      if (!dragging || ev.type === "pointercancel") return;
      // the click that may follow this drag (released over the button) must not add a second component
      suppressClick.current = true;
      setTimeout(() => (suppressClick.current = false), 0);
      const r = svgRef.current?.getBoundingClientRect();
      if (!r || ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom) return;
      const v = latest.current.view;
      addAt(kind, { x: (ev.clientX - r.left - v.x) / v.k, y: (ev.clientY - r.top - v.y) / v.k }, { edit: kind === "note" });
      containerRef.current?.focus({ preventScroll: true });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };

  const onPaletteClick = (kind: DiagramNodeKind) => {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    const id = addAt(kind, viewCenterWorld(), { avoidOverlap: true, edit: kind === "note" });
    if (id && kind !== "note") {
      // keep keyboard users on the new component
      requestAnimationFrame(() => (svgRef.current?.querySelector(`[data-node-id="${id}"]`) as SVGGElement | null)?.focus({ preventScroll: true }));
    }
  };

  // ── export / clear ──
  const downloadPng = async () => {
    try {
      const url = await diagramPng(doc);
      if (!url) {
        toast("The board is empty — add a component first.");
        return;
      }
      const a = document.createElement("a");
      a.href = url;
      a.download = "system-design.png";
      a.click();
    } catch {
      toast.error("Couldn't export the board. Please try again.");
    }
  };

  const clearBoard = () => {
    if (doc.nodes.length === 0) return;
    commit(emptyDiagram());
    setSel(NO_SELECTION);
    toast("Board cleared", { action: { label: "Undo", onClick: () => dispatch({ type: "undo" }) } });
  };

  // ── render ──
  const draftFrom = draft ? nodeById.get(draft.from) : undefined;
  const draftGeom = draft && draftFrom ? M.draftGeometry(draftFrom, draft.side, { x: draft.x, y: draft.y }) : null;
  const singleSelected = selectedNodes.size === 1 ? nodeById.get([...selectedNodes][0]) : undefined;
  const dotGap = DOT_SPACING * view.k * (view.k < 0.6 ? 2 : 1);
  const cursor = panning ? "cursor-grabbing" : space ? "cursor-grab" : draft ? "cursor-crosshair" : "cursor-default";
  const mod = isMac() ? "⌘" : "Ctrl";

  return (
    <div
      ref={containerRef}
      tabIndex={0}
      role="group"
      aria-label={label ?? "Whiteboard"}
      aria-describedby="wb-help"
      onKeyDown={onKeyDown}
      onKeyUp={(e) => e.code === "Space" && setSpace(false)}
      onFocusCapture={onFocusCapture}
      className={cn(
        "relative isolate overflow-hidden rounded-2xl border border-line bg-canvas outline-none select-none focus-visible:ring-2 focus-visible:ring-accent/40",
        className,
      )}
    >
      <p id="wb-help" className="sr-only">
        Add components with the buttons in the palette. Tab moves between components; arrow keys move the selected
        component, Enter renames it, Delete removes it. {mod}+Z undoes.
      </p>
      <p className="sr-only" aria-live="polite">
        {announce}
      </p>

      <svg
        ref={svgRef}
        className={cn("absolute inset-0 size-full touch-none", cursor, !ready && "opacity-0")}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerOver={onPointerOver}
        onPointerLeave={() => setHover(null)}
        onDoubleClick={onDoubleClick}
        onContextMenu={(e) => e.preventDefault()}
      >
        <defs>
          <pattern id={ids.dots} width={dotGap} height={dotGap} x={view.x % dotGap} y={view.y % dotGap} patternUnits="userSpaceOnUse">
            <circle cx={1} cy={1} r={1} style={{ fill: "var(--line-strong)" }} />
          </pattern>
          <marker id={ids.arrow} viewBox="0 0 12 12" refX="10" refY="6" markerWidth="11" markerHeight="11" orient="auto-start-reverse" markerUnits="userSpaceOnUse">
            <path d="M1.5,1.5 L10.5,6 L1.5,10.5 Q3.5,6 1.5,1.5 Z" style={{ fill: "var(--fg-subtle)" }} />
          </marker>
          <marker id={ids.arrowOn} viewBox="0 0 12 12" refX="10" refY="6" markerWidth="11" markerHeight="11" orient="auto-start-reverse" markerUnits="userSpaceOnUse">
            <path d="M1.5,1.5 L10.5,6 L1.5,10.5 Q3.5,6 1.5,1.5 Z" style={{ fill: "var(--accent)" }} />
          </marker>
        </defs>
        <rect width="100%" height="100%" fill={`url(#${ids.dots})`} />
        <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
          {doc.edges.map((edge) => {
            const from = nodeById.get(edge.from);
            const to = nodeById.get(edge.to);
            if (!from || !to) return null;
            return (
              <EdgeView
                key={edge.id}
                edge={edge}
                from={from}
                to={to}
                selected={edge.id === selectedEdge}
                family={family}
                marker={`url(#${edge.id === selectedEdge ? ids.arrowOn : ids.arrow})`}
              />
            );
          })}
          {draftGeom && (
            <path
              d={draftGeom.d}
              fill="none"
              strokeWidth={1.5}
              strokeDasharray="5 5"
              vectorEffect="non-scaling-stroke"
              markerEnd={`url(#${ids.arrowOn})`}
              style={{ stroke: "var(--accent)", pointerEvents: "none" }}
            />
          )}
          {doc.nodes.map((node) => (
            <NodeView
              key={node.id}
              node={node}
              selected={selectedNodes.has(node.id)}
              handles={!draft && !panning && (hover === node.id || (selectedNodes.has(node.id) && selectedNodes.size === 1))}
              target={draft?.target === node.id}
              editing={editing?.type === "node" && editing.id === node.id}
              family={family}
            />
          ))}
        </g>
      </svg>

      {doc.nodes.length === 0 && ready && <EmptyHint />}

      <Palette onPointerDown={startPaletteDrag} onClick={onPaletteClick} />
      <div className="absolute inset-x-3 bottom-3 z-10 sm:hidden">
        <PaletteStrip onAdd={onPaletteClick} />
      </div>

      <Toolbar
        canUndo={hist.past.length > 0}
        canRedo={hist.future.length > 0}
        zoom={view.k}
        snapOn={snapOn}
        mod={mod}
        onUndo={undo}
        onRedo={redo}
        onZoomIn={() => zoomBy(1.2)}
        onZoomOut={() => zoomBy(1 / 1.2)}
        onFit={fitNow}
        onSnap={() => setSnapOn((s) => !s)}
        onDownload={downloadPng}
        onClear={clearBoard}
        onHelp={() => setHelpOpen(true)}
        empty={doc.nodes.length === 0}
      />

      {!editing && (singleSelected || selectedNodes.size > 1 || selectedEdge) && (
        <SelectionBar
          doc={doc}
          node={singleSelected}
          count={selectedNodes.size}
          edgeId={selectedEdge}
          onRename={() => (singleSelected ? startEditing("node", singleSelected.id) : selectedEdge && startEditing("edge", selectedEdge))}
          onConnect={(to) => {
            if (!singleSelected) return;
            const res = M.connect(doc, singleSelected.id, to);
            if (res) {
              commit(res.doc);
              say(`Connected ${M.nodeName(singleSelected)} to ${M.nodeName(nodeById.get(to)!)}.`);
            }
          }}
          onReverse={() => selectedEdge && commit(M.reverseEdge(doc, selectedEdge))}
          onDuplicate={duplicateSelection}
          onDelete={deleteSelection}
        />
      )}

      {editing && (
        <LabelEditor
          key={`${editing.type}:${editing.id}`}
          editing={editing}
          doc={doc}
          view={view}
          onChange={(value) => setEditing((ed) => (ed ? { ...ed, value } : ed))}
          onDone={finishEditing}
        />
      )}

      <p className="pointer-events-none absolute right-3 bottom-3 hidden text-micro text-fg-subtle tabular-nums sm:block">
        {doc.nodes.length > 0 &&
          `${doc.nodes.length}/${DIAGRAM_LIMITS.nodes} components · ${doc.edges.length} connection${doc.edges.length === 1 ? "" : "s"}`}
      </p>

      {ghost && <Ghost kind={ghost.kind} x={ghost.x} y={ghost.y} k={view.k} />}

      <Dialog open={helpOpen} onOpenChange={setHelpOpen}>
        <DialogContent title="Whiteboard shortcuts" description="Everything also works with the buttons on the board.">
          <ShortcutList mod={mod} />
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ───────────────────────────── nodes & edges ─────────────────────────────

const NodeView = React.memo(function NodeView({
  node,
  selected,
  handles,
  target,
  editing,
  family,
}: {
  node: DiagramNode;
  selected: boolean;
  handles: boolean;
  target: boolean;
  editing: boolean;
  family: string;
}) {
  const meta = NODE_KIND_META[node.kind];
  const style = KIND_STYLE[node.kind];
  const tone = TONE_VARS[style.tone];
  const Icon = style.icon;
  const isNote = node.kind === "note";
  const stroke = target || selected ? "var(--accent)" : "var(--line-strong)";
  const name = node.label.trim() || meta.label;
  const aria = isNote ? `Note: ${node.label || "empty"}` : `${meta.label}${node.label.trim() ? `: ${node.label}` : ""}`;

  let body: React.ReactNode;
  if (isNote) {
    const font = `${M.NOTE_FONT_SIZE}px ${family}`;
    const maxLines = Math.max(1, Math.floor((node.h - M.NOTE_PAD * 2) / M.NOTE_LINE));
    const lines = node.label ? M.wrapText(node.label, node.w - M.NOTE_PAD * 2, font, maxLines) : ["Double-click to write"];
    body = (
      <>
        <rect width={node.w} height={node.h} rx={12} style={{ fill: "var(--surface)" }} />
        <rect
          width={node.w}
          height={node.h}
          rx={12}
          strokeWidth={selected || target ? 1.5 : 1}
          vectorEffect="non-scaling-stroke"
          style={{ fill: "var(--warning-soft)", stroke: selected || target ? "var(--accent)" : "color-mix(in oklab, var(--warning) 35%, transparent)" }}
        />
        {!editing && (
          <text fontSize={M.NOTE_FONT_SIZE} style={{ fill: node.label ? "var(--fg)" : "var(--fg-subtle)" }}>
            {lines.map((l, i) => (
              <tspan key={i} x={M.NOTE_PAD} y={M.NOTE_PAD + 12.5 + i * M.NOTE_LINE}>
                {l}
              </tspan>
            ))}
          </text>
        )}
      </>
    );
  } else {
    const font = `500 13px ${family}`;
    const textX = 60;
    const maxW = node.w - textX - 12;
    const nameLines = M.wrapText(name, maxW, font, 2);
    const caption = node.label.trim() && nameLines.length === 1 ? meta.label : null;
    const blockH = nameLines.length * 16 + (caption ? 15 : 0);
    const top = node.h / 2 - blockH / 2;
    const tile = 36;
    body = (
      <>
        <rect
          width={node.w}
          height={node.h}
          rx={14}
          strokeWidth={selected || target ? 1.5 : 1}
          vectorEffect="non-scaling-stroke"
          style={{
            fill: "var(--surface)",
            stroke,
            filter: "drop-shadow(0 1px 1px hsl(var(--shadow-color) / 0.06)) drop-shadow(0 4px 10px hsl(var(--shadow-color) / 0.07))",
          }}
        />
        <rect x={12} y={(node.h - tile) / 2} width={tile} height={tile} rx={10} style={{ fill: tone.bg }} />
        <Icon x={12 + (tile - 20) / 2} y={(node.h - 20) / 2} size={20} weight="duotone" style={{ color: tone.fg }} aria-hidden />
        {!editing && (
          <text style={{ fill: "var(--fg)" }}>
            {nameLines.map((l, i) => (
              <tspan key={i} x={textX} y={top + 12 + i * 16} fontSize={13} fontWeight={500} style={{ fill: node.label.trim() ? "var(--fg)" : "var(--fg-muted)" }}>
                {l}
              </tspan>
            ))}
            {caption && (
              <tspan x={textX} y={top + 16 + 12} fontSize={11} style={{ fill: "var(--fg-subtle)" }}>
                {caption}
              </tspan>
            )}
          </text>
        )}
      </>
    );
  }

  return (
    <g
      data-node-id={node.id}
      transform={`translate(${node.x} ${node.y})`}
      tabIndex={0}
      role="button"
      aria-label={aria}
      aria-pressed={selected}
      className="group cursor-move outline-none"
    >
      {/* selection halo / keyboard focus ring */}
      <rect
        x={-4}
        y={-4}
        width={node.w + 8}
        height={node.h + 8}
        rx={isNote ? 15 : 17}
        fill="none"
        strokeWidth={4}
        vectorEffect="non-scaling-stroke"
        className={cn("transition-opacity duration-150", selected || target ? "opacity-100" : "opacity-0 group-focus-visible:opacity-100")}
        style={{ stroke: "var(--accent-soft)" }}
      />
      {body}
      {handles &&
        M.SIDES.map((side) => {
          const a = M.anchor({ ...node, x: 0, y: 0 }, side);
          return (
            <g key={side} data-handle={`${node.id}:${side}`} className="group/h cursor-crosshair">
              <circle cx={a.x} cy={a.y} r={11} fill="transparent" />
              <circle
                cx={a.x}
                cy={a.y}
                r={4.5}
                strokeWidth={1.5}
                vectorEffect="non-scaling-stroke"
                className="transition-[r] duration-100 group-hover/h:[r:6px]"
                style={{ fill: "var(--surface)", stroke: "var(--accent)" }}
              />
            </g>
          );
        })}
    </g>
  );
});

const EdgeView = React.memo(function EdgeView({
  edge,
  from,
  to,
  selected,
  family,
  marker,
}: {
  edge: DiagramEdge;
  from: DiagramNode;
  to: DiagramNode;
  selected: boolean;
  family: string;
  marker: string;
}) {
  const g = M.edgeGeometry(from, to);
  const labelW = edge.label ? Math.min(240, M.measureText(edge.label, `500 11.5px ${family}`) + 18) : 0;
  return (
    <g data-edge-id={edge.id} className="cursor-pointer">
      <path d={g.d} fill="none" stroke="transparent" strokeWidth={14} />
      <path
        d={g.d}
        fill="none"
        strokeWidth={selected ? 2 : 1.5}
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
        markerEnd={marker}
        style={{ stroke: selected ? "var(--accent)" : "var(--fg-subtle)" }}
      />
      {edge.label && (
        <g transform={`translate(${g.mid.x} ${g.mid.y})`}>
          <rect
            x={-labelW / 2}
            y={-11}
            width={labelW}
            height={22}
            rx={11}
            vectorEffect="non-scaling-stroke"
            style={{ fill: "var(--surface)", stroke: selected ? "var(--accent)" : "var(--line-strong)" }}
          />
          <text textAnchor="middle" y={4} fontSize={11.5} fontWeight={500} style={{ fill: "var(--fg-muted)" }}>
            {edge.label}
          </text>
        </g>
      )}
    </g>
  );
});

// ───────────────────────────── chrome ─────────────────────────────

function EmptyHint() {
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
      <div className="max-w-xs text-center">
        <p className="text-body font-medium text-fg">Start with the user</p>
        <p className="mt-1 text-small text-fg-muted">
          Drag a component onto the board — or double-click anywhere to add a service. Drag from a box’s edge to
          connect it.
        </p>
      </div>
    </div>
  );
}

function Palette({
  onPointerDown,
  onClick,
}: {
  onPointerDown: (kind: DiagramNodeKind, e: React.PointerEvent<HTMLButtonElement>) => void;
  onClick: (kind: DiagramNodeKind) => void;
}) {
  return (
    <div
      role="toolbar"
      aria-label="Components"
      aria-orientation="vertical"
      className="glass absolute top-1/2 left-3 z-10 hidden -translate-y-1/2 flex-col gap-0.5 rounded-2xl border border-line p-1.5 shadow-lift sm:flex"
    >
      {DIAGRAM_NODE_KINDS.map((kind) => (
        <PaletteButton key={kind} kind={kind} onPointerDown={onPointerDown} onClick={onClick} />
      ))}
    </div>
  );
}

/** Phones: a compact horizontal strip instead of the side palette. */
function PaletteStrip({ onAdd }: { onAdd: (kind: DiagramNodeKind) => void }) {
  return (
    <div role="toolbar" aria-label="Components" className="flex gap-1 overflow-x-auto rounded-2xl border border-line bg-surface/90 p-1 shadow-soft">
      {DIAGRAM_NODE_KINDS.map((kind) => {
        const s = KIND_STYLE[kind];
        const Icon = s.icon;
        return (
          <button
            key={kind}
            type="button"
            onClick={() => onAdd(kind)}
            className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl px-2.5 text-small text-fg hover:bg-surface-2"
          >
            <Icon className="size-4" weight="duotone" style={{ color: TONE_VARS[s.tone].fg }} aria-hidden />
            {NODE_KIND_META[kind].label}
          </button>
        );
      })}
    </div>
  );
}

function PaletteButton({
  kind,
  onPointerDown,
  onClick,
}: {
  kind: DiagramNodeKind;
  onPointerDown: (kind: DiagramNodeKind, e: React.PointerEvent<HTMLButtonElement>) => void;
  onClick: (kind: DiagramNodeKind) => void;
}) {
  const meta = NODE_KIND_META[kind];
  const s = KIND_STYLE[kind];
  const tone = TONE_VARS[s.tone];
  const Icon = s.icon;
  return (
    <Tooltip
      side="right"
      content={
        <span className="flex flex-col">
          <span className="font-medium">{meta.label}</span>
          <span className="opacity-75">{meta.hint}</span>
        </span>
      }
    >
      <button
        type="button"
        aria-label={`Add ${meta.label}`}
        onPointerDown={(e) => onPointerDown(kind, e)}
        onClick={() => onClick(kind)}
        className="group inline-flex size-10 cursor-grab touch-none items-center justify-center rounded-xl transition-colors hover:bg-surface-2 active:cursor-grabbing"
      >
        <span
          className="inline-flex size-8 items-center justify-center rounded-[9px] transition-transform duration-150 group-hover:scale-105"
          style={{ background: tone.bg, color: tone.fg }}
        >
          <Icon className="size-[18px]" weight="duotone" aria-hidden />
        </span>
      </button>
    </Tooltip>
  );
}

function ToolButton({
  label,
  onClick,
  disabled,
  pressed,
  children,
  className,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  pressed?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Tooltip content={label} side="bottom">
      <button
        type="button"
        aria-label={label}
        aria-pressed={pressed}
        disabled={disabled}
        onClick={onClick}
        className={cn(
          "inline-flex size-8 cursor-pointer items-center justify-center rounded-lg text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg disabled:pointer-events-none disabled:opacity-35 aria-pressed:bg-accent-soft aria-pressed:text-accent [&_svg]:size-4",
          className,
        )}
      >
        {children}
      </button>
    </Tooltip>
  );
}

function Toolbar(p: {
  canUndo: boolean;
  canRedo: boolean;
  zoom: number;
  snapOn: boolean;
  mod: string;
  empty: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
  onSnap: () => void;
  onDownload: () => void;
  onClear: () => void;
  onHelp: () => void;
}) {
  const sep = <span className="mx-0.5 h-5 w-px bg-line" aria-hidden />;
  return (
    <div
      role="toolbar"
      aria-label="Board"
      className="glass absolute top-3 right-3 z-10 flex items-center gap-0.5 rounded-xl border border-line p-1 shadow-soft"
    >
      <ToolButton label={`Undo (${p.mod}+Z)`} onClick={p.onUndo} disabled={!p.canUndo}>
        <ArrowUUpLeft />
      </ToolButton>
      <ToolButton label={`Redo (${p.mod}+Shift+Z)`} onClick={p.onRedo} disabled={!p.canRedo}>
        <ArrowUUpLeft mirrored />
      </ToolButton>
      {sep}
      <ToolButton label="Zoom out (−)" onClick={p.onZoomOut} className="hidden sm:inline-flex">
        <Minus />
      </ToolButton>
      <button
        type="button"
        onClick={p.onFit}
        aria-label="Fit the board to the screen (0)"
        className="h-8 min-w-12 cursor-pointer rounded-lg px-1.5 text-caption font-medium text-fg-muted tabular-nums hover:bg-surface-2 hover:text-fg"
      >
        {Math.round(p.zoom * 100)}%
      </button>
      <ToolButton label="Zoom in (+)" onClick={p.onZoomIn} className="hidden sm:inline-flex">
        <Plus />
      </ToolButton>
      <ToolButton label="Fit to screen (0)" onClick={p.onFit}>
        <Maximize />
      </ToolButton>
      {sep}
      <ToolButton label={p.snapOn ? "Snap to grid: on (hold Alt to place freely)" : "Snap to grid: off"} onClick={p.onSnap} pressed={p.snapOn} className="hidden sm:inline-flex">
        <Hash />
      </ToolButton>
      <ToolButton label="Download as PNG" onClick={p.onDownload} disabled={p.empty}>
        <ImageIcon />
      </ToolButton>
      <ToolButton label="Clear the board" onClick={p.onClear} disabled={p.empty}>
        <Trash2 />
      </ToolButton>
      <ToolButton label="Keyboard shortcuts" onClick={p.onHelp} className="hidden sm:inline-flex">
        <Keyboard />
      </ToolButton>
    </div>
  );
}

function SelectionBar({
  doc,
  node,
  count,
  edgeId,
  onRename,
  onConnect,
  onReverse,
  onDuplicate,
  onDelete,
}: {
  doc: DiagramDoc;
  node: DiagramNode | undefined;
  count: number;
  edgeId: string | null;
  onRename: () => void;
  onConnect: (to: string) => void;
  onReverse: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const btn =
    "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-small font-medium text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg [&_svg]:size-4";
  const others = node ? doc.nodes.filter((n) => n.id !== node.id && n.kind !== "note") : [];
  const linked = new Set(node ? doc.edges.filter((e) => e.from === node.id).map((e) => e.to) : []);
  return (
    <div
      role="toolbar"
      aria-label="Selection"
      className="glass absolute bottom-16 left-1/2 z-10 flex -translate-x-1/2 items-center gap-0.5 rounded-xl border border-line p-1 shadow-lift sm:bottom-3"
    >
      {count > 1 ? (
        <span className="px-2 text-small text-fg-subtle tabular-nums">{count} selected</span>
      ) : (
        <button type="button" className={btn} onClick={onRename}>
          <NotebookPen />
          {edgeId ? "Label" : "Rename"}
        </button>
      )}
      {node && node.kind !== "note" && others.length > 0 && (
        <Dropdown modal={false}>
          <DropdownTrigger asChild>
            <button type="button" className={btn}>
              <ArrowRight />
              Connect to
            </button>
          </DropdownTrigger>
          <DropdownContent align="center" side="top" className="max-h-72 overflow-y-auto">
            <DropdownLabel>From {M.nodeName(node)} to…</DropdownLabel>
            {others.map((n) => (
              <DropdownItem key={n.id} disabled={linked.has(n.id)} onSelect={() => onConnect(n.id)}>
                {React.createElement(KIND_STYLE[n.kind].icon, { weight: "duotone" })}
                <span className="truncate">{M.nodeName(n)}</span>
              </DropdownItem>
            ))}
          </DropdownContent>
        </Dropdown>
      )}
      {edgeId && (
        <button type="button" className={btn} onClick={onReverse}>
          <ArrowsLeftRight />
          Reverse
        </button>
      )}
      {count > 0 && (
        <button type="button" className={btn} onClick={onDuplicate}>
          <Copy />
          <span className="hidden sm:inline">Duplicate</span>
        </button>
      )}
      <button type="button" className={cn(btn, "hover:bg-danger-soft hover:text-danger-fg")} onClick={onDelete}>
        <Trash2 />
        <span className="hidden sm:inline">Delete</span>
      </button>
    </div>
  );
}

function LabelEditor({
  editing,
  doc,
  view,
  onChange,
  onDone,
}: {
  editing: NonNullable<Editing>;
  doc: DiagramDoc;
  view: View;
  onChange: (value: string) => void;
  onDone: (save: boolean) => void;
}) {
  const ref = React.useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  React.useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);

  const node = editing.type === "node" ? doc.nodes.find((n) => n.id === editing.id) : undefined;
  const edge = editing.type === "edge" ? doc.edges.find((e) => e.id === editing.id) : undefined;
  if (!node && !edge) return null;

  const common = {
    value: editing.value,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(e.target.value),
    onBlur: () => onDone(true),
    "aria-label": node ? (node.kind === "note" ? "Note text" : `Name of this ${NODE_KIND_META[node.kind].label.toLowerCase()}`) : "Connection label",
  };

  if (node?.kind === "note") {
    return (
      <textarea
        ref={ref}
        {...common}
        maxLength={DIAGRAM_LIMITS.note}
        placeholder="Assumptions, numbers, trade-offs…"
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") onDone(false);
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) onDone(true);
        }}
        className="absolute z-20 resize-none rounded-xl border border-accent bg-surface p-3 text-fg shadow-lift outline-none"
        style={{
          left: view.x + node.x * view.k,
          top: view.y + node.y * view.k,
          width: Math.max(180, node.w * view.k),
          height: Math.max(96, node.h * view.k),
          fontSize: 13,
          lineHeight: "18px",
        }}
      />
    );
  }

  let left: number;
  let top: number;
  let width: number;
  if (node) {
    width = Math.max(160, node.w * view.k);
    left = view.x + (node.x + node.w / 2) * view.k - width / 2;
    top = view.y + (node.y + node.h / 2) * view.k - 18;
  } else {
    const from = doc.nodes.find((n) => n.id === edge!.from)!;
    const to = doc.nodes.find((n) => n.id === edge!.to)!;
    const g = M.edgeGeometry(from, to);
    width = 200;
    left = view.x + g.mid.x * view.k - width / 2;
    top = view.y + g.mid.y * view.k - 18;
  }
  return (
    <input
      ref={ref}
      {...common}
      maxLength={DIAGRAM_LIMITS.label}
      placeholder={node ? NODE_KIND_META[node.kind].label : "e.g. writes, events, HTTPS"}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") onDone(true);
        if (e.key === "Escape") onDone(false);
      }}
      className="absolute z-20 h-9 rounded-full border border-accent bg-surface px-3.5 text-center text-body text-fg shadow-lift ring-4 ring-accent-soft outline-none placeholder:text-fg-subtle"
      style={{ left, top, width }}
    />
  );
}

function Ghost({ kind, x, y, k }: { kind: DiagramNodeKind; x: number; y: number; k: number }) {
  const meta = NODE_KIND_META[kind];
  const s = KIND_STYLE[kind];
  const Icon = s.icon;
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed z-50 flex items-center gap-2.5 rounded-[14px] border border-accent/50 bg-surface/90 px-3 shadow-float"
      style={{ left: x, top: y, width: meta.w * k, height: meta.h * k, transform: "translate(-50%, -50%)" }}
    >
      <span className="inline-flex size-7 items-center justify-center rounded-lg" style={{ background: TONE_VARS[s.tone].bg, color: TONE_VARS[s.tone].fg }}>
        <Icon className="size-4" weight="duotone" />
      </span>
      <span className="truncate text-small font-medium text-fg">{meta.label}</span>
    </div>
  );
}

function ShortcutList({ mod }: { mod: string }) {
  const rows: [React.ReactNode, string][] = [
    [<>Drag a component</>, "Add it where you drop it"],
    [<>Double-click empty space</>, "Add a service and name it"],
    [<>Drag from a box’s edge</>, "Connect it (drop on empty space for a new service)"],
    [<>Double-click / <Kbd>Enter</Kbd></>, "Rename the selection"],
    [<><Kbd>Shift</Kbd> + click</>, "Select several"],
    [<>Arrow keys</>, "Nudge (hold Shift for bigger steps)"],
    [<><Kbd>Alt</Kbd> while dragging</>, "Place without snapping to the grid"],
    [<><Kbd>Delete</Kbd></>, "Remove the selection"],
    [<><Kbd>{mod}</Kbd> <Kbd>D</Kbd></>, "Duplicate"],
    [<><Kbd>{mod}</Kbd> <Kbd>Z</Kbd> · <Kbd>{mod}</Kbd> <Kbd>Shift</Kbd> <Kbd>Z</Kbd></>, "Undo · redo"],
    [<><Kbd>Space</Kbd> + drag · drag empty space</>, "Pan"],
    [<><Kbd>{mod}</Kbd> + scroll · pinch · <Kbd>+</Kbd> <Kbd>−</Kbd></>, "Zoom"],
    [<><Kbd>0</Kbd></>, "Fit everything on screen"],
  ];
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2.5 text-small">
      {rows.map(([keys, what], i) => (
        <React.Fragment key={i}>
          <dt className="flex flex-wrap items-center gap-1 text-fg">{keys}</dt>
          <dd className="text-fg-muted">{what}</dd>
        </React.Fragment>
      ))}
    </dl>
  );
}
