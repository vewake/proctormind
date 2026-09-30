/**
 * PNG export of a diagram for the vision reviewer (and "Download as PNG"). The image is drawn from the model,
 * not screenshotted from the editor: always light, system fonts, explicit colours, fitted to the content —
 * so it looks the same in either theme and never depends on CSS variables or web fonts.
 */
import { DIAGRAM_LIMITS, NODE_KIND_META, type DiagramDoc, type DiagramNode } from "@/lib/diagram";
import { KIND_STYLE, TONE_EXPORT } from "./kinds";
import { NOTE_LINE, NOTE_PAD, arrivalAngle, bounds, edgeGeometry, wrapText } from "./model";

const FONT = "Helvetica, Arial, sans-serif";
const PAD = 40;

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

function nodeSvg(n: DiagramNode): string {
  const tone = TONE_EXPORT[KIND_STYLE[n.kind].tone];
  if (n.kind === "note") {
    const lines = wrapText(n.label || "Note", n.w - NOTE_PAD * 2, `12.5px ${FONT}`, 10);
    const text = lines
      .map((l, i) => `<text x="${n.x + NOTE_PAD}" y="${n.y + NOTE_PAD + 13 + i * NOTE_LINE}" font-size="12.5" fill="#3b3b44">${esc(l)}</text>`)
      .join("");
    return `<rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="10" fill="#fff6dc" stroke="#ecd9a0"/>${text}`;
  }
  const kind = NODE_KIND_META[n.kind].label.toUpperCase();
  const name = n.label.trim() || NODE_KIND_META[n.kind].label;
  const textX = n.x + 14;
  const lines = wrapText(name, n.w - 28, `600 13px ${FONT}`, 2);
  const top = n.y + n.h / 2 - (lines.length === 1 ? 2 : 10);
  const label = lines
    .map((l, i) => `<text x="${textX}" y="${top + 8 + i * 16}" font-size="13" font-weight="600" fill="#111118">${esc(l)}</text>`)
    .join("");
  const shape =
    n.kind === "database"
      ? // cylinder hint: a curved top rim
        `<path d="M${n.x + 1},${n.y + 12} Q${n.x + n.w / 2},${n.y + 22} ${n.x + n.w - 1},${n.y + 12}" fill="none" stroke="${tone.fg}" stroke-opacity="0.35"/>`
      : "";
  return (
    `<rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="12" fill="#ffffff" stroke="#c9c9d3" stroke-width="1.2"/>` +
    `<rect x="${n.x}" y="${n.y}" width="5" height="${n.h}" rx="2.5" fill="${tone.fg}"/>` +
    shape +
    `<text x="${textX}" y="${top - 8}" font-size="9.5" font-weight="700" letter-spacing="0.6" fill="${tone.fg}">${esc(kind)}</text>` +
    label
  );
}

function edgeSvg(from: DiagramNode, to: DiagramNode, label: string | undefined): string {
  const g = edgeGeometry(from, to, 2);
  const a = arrivalAngle(from, to);
  const size = 9;
  const p1 = { x: g.end.x - size * Math.cos(a - 0.45), y: g.end.y - size * Math.sin(a - 0.45) };
  const p2 = { x: g.end.x - size * Math.cos(a + 0.45), y: g.end.y - size * Math.sin(a + 0.45) };
  let out =
    `<path d="${g.d}" fill="none" stroke="#6b6b78" stroke-width="1.6"/>` +
    `<path d="M${g.end.x},${g.end.y} L${p1.x},${p1.y} L${p2.x},${p2.y} Z" fill="#6b6b78"/>`;
  if (label) {
    const w = Math.min(220, label.length * 6.4 + 16);
    out +=
      `<rect x="${g.mid.x - w / 2}" y="${g.mid.y - 10}" width="${w}" height="20" rx="10" fill="#ffffff" stroke="#d8d8e0"/>` +
      `<text x="${g.mid.x}" y="${g.mid.y + 4}" font-size="11" text-anchor="middle" fill="#3b3b44">${esc(label)}</text>`;
  }
  return out;
}

/** Standalone SVG markup of the diagram (null when empty). */
export function diagramSvg(doc: DiagramDoc): { svg: string; width: number; height: number } | null {
  const b = bounds(doc);
  if (!b) return null;
  const width = Math.ceil(b.w + PAD * 2);
  const height = Math.ceil(b.h + PAD * 2);
  const byId = new Map(doc.nodes.map((n) => [n.id, n]));
  const edges = doc.edges
    .map((e) => {
      const from = byId.get(e.from);
      const to = byId.get(e.to);
      return from && to ? edgeSvg(from, to, e.label) : "";
    })
    .join("");
  const notes = doc.nodes.filter((n) => n.kind === "note").map(nodeSvg).join("");
  const nodes = doc.nodes.filter((n) => n.kind !== "note").map(nodeSvg).join("");
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${b.x - PAD} ${b.y - PAD} ${width} ${height}" font-family="${FONT}">` +
    `<rect x="${b.x - PAD}" y="${b.y - PAD}" width="${width}" height="${height}" fill="#ffffff"/>` +
    notes +
    edges +
    nodes +
    `</svg>`;
  return { svg, width, height };
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Couldn't render the board"));
    img.src = src;
  });
}

/** data:image/png;base64,… of the diagram, at most `maxBytes` decoded (null when the board is empty). */
export async function diagramPng(doc: DiagramDoc, maxBytes: number = DIAGRAM_LIMITS.pngBytes): Promise<string | null> {
  const out = diagramSvg(doc);
  if (!out) return null;
  const img = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(out.svg)}`);
  const longest = Math.max(out.width, out.height);
  for (const target of [2, 1.5, 1, 0.75, 0.5, 0.35]) {
    const scale = Math.min(target, 2400 / longest);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(out.width * scale));
    canvas.height = Math.max(1, Math.round(out.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL("image/png");
    const bytes = Math.floor(((url.length - url.indexOf(",") - 1) * 3) / 4);
    if (bytes <= maxBytes) return url;
  }
  return null;
}
