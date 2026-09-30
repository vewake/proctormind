import "server-only";

/** Text helpers shared by extraction, heuristic parsing and normalization. */

const BULLET_RE = /^[\s]*(?:[•●▪◦‣∙·*►▸➢➤✓✔■□o-]|–|—|\d{1,2}[.)])\s+/;

/** Clean whitespace/encoding noise from extracted resume text, keeping the line structure. */
export function cleanText(raw: string): string {
  return raw
    .normalize("NFKC") // ligatures (ﬁ → fi), full-width chars
    .replace(/\r\n?/g, "\n")
    .replace(/[​-‍﻿­]/g, "") // zero-width + soft hyphen
    .replace(/[  -   　\t]/g, " ")
    .replace(/|||/g, "•") // private-use bullet glyphs from Word/PDF symbol fonts
    .split("\n")
    .map((l) => l.replace(/ {2,}/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function isBullet(line: string): boolean {
  return BULLET_RE.test(line);
}

export function stripBullet(line: string): string {
  return line.replace(BULLET_RE, "").trim();
}

/** Count letters to tell real text from scanned/empty extraction output. */
export function letterCount(s: string): number {
  const m = s.match(/\p{L}/gu);
  return m ? m.length : 0;
}

/** First `n` sentences, capped at `maxChars` on a word boundary. */
export function firstSentences(s: string, n = 2, maxChars = 300): string {
  const text = s.replace(/\s+/g, " ").trim();
  if (!text) return "";
  const parts = text.split(/(?<=[.!?])\s+(?=[A-Z0-9"“(])/);
  let out = parts.slice(0, n).join(" ");
  if (out.length > maxChars) {
    const cut = out.slice(0, maxChars);
    out = cut.slice(0, Math.max(cut.lastIndexOf(" "), maxChars * 0.6)).replace(/[\s,;:–—-]+$/, "") + "…";
  }
  return out;
}

export function truncate(s: string, max: number): string {
  const t = s.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  return cut.slice(0, Math.max(cut.lastIndexOf(" "), max * 0.6)).replace(/[\s,;:–—-]+$/, "") + "…";
}

// ───────────────────────────── dates ─────────────────────────────

const MONTHS: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11,
};

const MONTH_NAME =
  "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const DATE_TOKEN = `(?:${MONTH_NAME}\\.?\\s*[''’]?\\d{2,4}|\\d{1,2}\\s*[/.-]\\s*\\d{4}|(?:19|20)\\d{2})`;
const PRESENT = "(?:present|current|now|ongoing|till\\s+date|to\\s+date|today)";

/** Matches "May 2025 – Jul 2025", "2023 - Present", "06/2024 to 08/2024", "Sept '24 – Now". */
export const DATE_RANGE_RE = new RegExp(
  `(${DATE_TOKEN})\\s*(?:[-–—~]|to|until|till)\\s*(${DATE_TOKEN}|${PRESENT})`,
  "i",
);
const SINGLE_DATE_RE = new RegExp(`(?:expected\\s+|exp\\.?\\s+|class\\s+of\\s+)?(${DATE_TOKEN}|${PRESENT})`, "i");

/** Parse one date token to a month index (year*12+month). `end` picks December for bare years. */
export function parseDateToken(tok: string, end = false, now = new Date()): number | null {
  const t = tok.toLowerCase().trim();
  if (new RegExp(`^${PRESENT}$`, "i").test(t)) return now.getFullYear() * 12 + now.getMonth();
  const mName = t.match(new RegExp(`^(${MONTH_NAME})\\.?\\s*[''’]?(\\d{2,4})$`, "i"));
  if (mName) {
    const month = MONTHS[mName[1].slice(0, mName[1].toLowerCase().startsWith("sept") ? 4 : 3).toLowerCase()] ?? 0;
    let year = Number(mName[2]);
    if (year < 100) year += 2000;
    return year * 12 + month;
  }
  const mNum = t.match(/^(\d{1,2})\s*[/.-]\s*(\d{4})$/);
  if (mNum) return Number(mNum[2]) * 12 + Math.min(11, Math.max(0, Number(mNum[1]) - 1));
  const mYear = t.match(/^((?:19|20)\d{2})$/);
  if (mYear) return Number(mYear[1]) * 12 + (end ? 11 : 0);
  return null;
}

export interface DateRange {
  /** the raw matched text */
  raw: string;
  startText: string;
  endText: string;
  start: number | null;
  end: number | null;
}

export function findDateRange(line: string, now = new Date()): DateRange | null {
  const m = line.match(DATE_RANGE_RE);
  if (!m) return null;
  const endText = m[2].trim();
  const isPresent = new RegExp(`^${PRESENT}$`, "i").test(endText);
  return {
    raw: m[0],
    startText: tidyDate(m[1]),
    endText: isPresent ? "Present" : tidyDate(endText),
    start: parseDateToken(m[1], false, now),
    end: parseDateToken(endText, true, now),
  };
}

export function findSingleDate(line: string): string | null {
  const m = line.match(SINGLE_DATE_RE);
  return m ? tidyDate(m[0]) : null;
}

function tidyDate(s: string): string {
  const t = s.replace(/\s+/g, " ").trim();
  return t.replace(new RegExp(`^(${MONTH_NAME})`, "i"), (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
}

/** Remove date ranges / trailing single dates from a line. */
export function stripDates(line: string): string {
  return line
    .replace(new RegExp(DATE_RANGE_RE.source, "gi"), " ")
    .replace(new RegExp(`[(\\[]?\\s*(?:${DATE_TOKEN})\\s*[)\\]]?\\s*$`, "i"), " ")
    .replace(/\s{2,}/g, " ")
    .replace(/[\s|,–—-]+$/, "")
    .trim();
}

/** Total years covered by month ranges (overlaps merged). */
export function yearsFromRanges(ranges: { start: number | null; end: number | null }[]): number {
  const iv = ranges
    .filter((r): r is { start: number; end: number } => r.start != null && r.end != null && r.end >= r.start)
    .map((r) => [r.start, r.end + 1] as [number, number])
    .sort((a, b) => a[0] - b[0]);
  let months = 0;
  let cur: [number, number] | null = null;
  for (const r of iv) {
    if (!cur || r[0] > cur[1]) {
      if (cur) months += cur[1] - cur[0];
      cur = [r[0], r[1]];
    } else cur[1] = Math.max(cur[1], r[1]);
  }
  if (cur) months += cur[1] - cur[0];
  return Math.round((months / 12) * 10) / 10;
}
