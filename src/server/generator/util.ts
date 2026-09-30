import "server-only";
import { isTag, type Tag } from "@/lib/tags";
import type { Difficulty } from "@/lib/types";

/** Concise progress logs; `GENERATOR_DEBUG=1` adds verification details. */
export function log(msg: string): void {
  console.log(`[generator] ${msg}`);
}

export function debug(msg: string): void {
  if (process.env.GENERATOR_DEBUG === "1") console.log(`[generator:debug] ${msg}`);
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function secs(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}

export function clampDifficulty(d: number): Difficulty {
  return Math.min(5, Math.max(1, Math.round(d))) as Difficulty;
}

export function unique<T>(xs: T[]): T[] {
  return [...new Set(xs)];
}

/** Keep only canonical tags (lowercased, de-duplicated, order preserved). */
export function canonicalTags(xs: string[]): Tag[] {
  const out: Tag[] = [];
  for (const raw of xs) {
    const t = raw.trim().toLowerCase().replace(/[\s_]+/g, "-");
    if (isTag(t) && !out.includes(t)) out.push(t);
  }
  return out;
}

/**
 * Canonical program output: CRLF → LF, trailing whitespace trimmed per line, trailing blank lines dropped.
 * Matches how the runner compares stdout, so equal here means equal there.
 */
export function normalizeOutput(s: string): string {
  return s
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.trimEnd())
    .join("\n")
    .replace(/\n+$/, "");
}

/** Normalize an stdin string: LF newlines, trailing spaces trimmed per line, exactly one final newline. */
export function normalizeInput(s: string): string {
  const body = s
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.trimEnd())
    .join("\n")
    .replace(/^\n+/, "")
    .replace(/\n+$/, "");
  return `${body}\n`;
}

/** Remove a surrounding markdown code fence (```lang … ```) that LLMs sometimes wrap programs in. */
export function stripFences(code: string): string {
  const m = code.trim().match(/^```[\w+#.-]*[ \t]*\n([\s\S]*?)\n?```\s*$/);
  return (m ? m[1] : code).replace(/\r\n?/g, "\n");
}

/** Shorten long text for prompts and logs. */
export function clip(s: string, max = 300): string {
  const t = s.trim();
  return t.length <= max ? t : `${t.slice(0, max)}… (${t.length} chars)`;
}

/** Last few lines of stderr — where Python puts the exception. */
export function tail(s: string, maxLines = 6, maxChars = 700): string {
  const lines = s.trim().split("\n");
  return clip(lines.slice(-maxLines).join("\n"), maxChars);
}

export function randomInt(lo: number, hi: number): number {
  return lo + Math.floor(Math.random() * (hi - lo + 1));
}

export function pickRandom<T>(xs: readonly T[]): T {
  return xs[Math.floor(Math.random() * xs.length)];
}

/** Fisher–Yates shuffle into a new array. */
export function shuffled<T>(xs: readonly T[]): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Minimal FIFO counting semaphore. */
export class Semaphore {
  private active = 0;
  private readonly queue: (() => void)[] = [];
  constructor(private readonly max: number) {}

  async use<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.max) await new Promise<void>((resolve) => this.queue.push(resolve));
    else this.active++;
    try {
      return await fn();
    } finally {
      const next = this.queue.shift();
      if (next) next();
      else this.active--;
    }
  }
}

/** Word-set Jaccard similarity of two titles (near-duplicate detection). */
export function titleSimilarity(a: string, b: string): number {
  const words = (s: string) =>
    new Set(
      s
        .toLowerCase()
        .replace(/[^a-z0-9 ]+/g, " ")
        .split(/\s+/)
        .filter((w) => w.length > 2 && !STOP.has(w)),
    );
  const A = words(a);
  const B = words(b);
  if (A.size === 0 || B.size === 0) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / (A.size + B.size - inter);
}

const STOP = new Set(["the", "and", "for", "with", "from", "into", "your", "you"]);

export function isNearDuplicateTitle(title: string, avoid: string[]): boolean {
  const t = title.trim().toLowerCase();
  return avoid.some((a) => a.trim().toLowerCase() === t || titleSimilarity(a, title) >= 0.6);
}
