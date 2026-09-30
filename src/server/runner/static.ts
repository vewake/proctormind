import "server-only";
import type { Language, StaticAnalysis } from "@/lib/types";

// Fast heuristic code-quality pass. Not a parser: strings and comments are blanked out first so that
// braces, keywords and names inside them don't count, then structure is read from braces (C-family)
// or indentation (Python).

const LONG_FUNCTION_LINES = 60;
const MAX_NESTING = 4;
const LONG_LINE = 120;
/** conventional names that don't hurt readability in algorithmic code */
const OK_SHORT_NAMES = new Set(["i", "j", "k", "n", "m", "_"]);

interface Scanned {
  /** source with comments removed and literal contents blanked (line structure preserved) */
  code: string;
  /** 0-based lines containing a comment (or a docstring, for Python) */
  commentLines: Set<number>;
}

interface FunctionSpan {
  name: string;
  lines: number;
}

interface Structure {
  functions: number;
  spans: FunctionSpan[];
  maxNesting: number;
  hasMain: boolean;
}

// ───────────────────────────── scanners ─────────────────────────────

function scanCFamily(src: string, language: Language): Scanned {
  const commentLines = new Set<number>();
  let out = "";
  let line = 0;
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    if (c === "\n") {
      out += c;
      line++;
      i++;
    } else if (c === "/" && d === "/") {
      commentLines.add(line);
      while (i < n && src[i] !== "\n") i++;
    } else if (c === "/" && d === "*") {
      commentLines.add(line);
      i += 2;
      while (i < n && !(src[i] === "*" && src[i + 1] === "/")) {
        if (src[i] === "\n") {
          out += "\n";
          line++;
          commentLines.add(line);
        }
        i++;
      }
      i += 2;
    } else if (language === "java" && src.startsWith('"""', i)) {
      out += '""';
      i += 3;
      while (i < n && !src.startsWith('"""', i)) {
        if (src[i] === "\n") {
          out += "\n";
          line++;
        }
        i++;
      }
      i += 3;
    } else if (c === '"' || c === "'" || (c === "`" && language === "javascript")) {
      out += c;
      i++;
      while (i < n && src[i] !== c) {
        if (src[i] === "\\") i++;
        else if (src[i] === "\n") {
          if (c !== "`") break; // unterminated ordinary literal: stop at the line end
          out += "\n";
          line++;
        }
        i++;
      }
      out += c;
      i++;
    } else {
      out += c;
      i++;
    }
  }
  return { code: out, commentLines };
}

function scanPython(src: string): Scanned {
  const commentLines = new Set<number>();
  let out = "";
  let line = 0;
  let i = 0;
  const n = src.length;
  let lineHasCode = false;
  while (i < n) {
    const c = src[i];
    if (c === "\n") {
      out += c;
      line++;
      lineHasCode = false;
      i++;
    } else if (c === "#") {
      commentLines.add(line);
      while (i < n && src[i] !== "\n") i++;
    } else if (c === '"' || c === "'") {
      const triple = src.startsWith(c.repeat(3), i);
      const quote = triple ? c.repeat(3) : c;
      // a string that starts its own statement line is a docstring / block comment
      const isDoc = triple && !lineHasCode;
      if (isDoc) commentLines.add(line);
      out += '""';
      i += quote.length;
      while (i < n && !src.startsWith(quote, i)) {
        if (src[i] === "\\") i++;
        else if (src[i] === "\n") {
          if (!triple) break;
          out += "\n";
          line++;
          if (isDoc) commentLines.add(line);
        }
        i++;
      }
      i += quote.length;
      lineHasCode = true;
    } else {
      if (c !== " " && c !== "\t") lineHasCode = true;
      out += c;
      i++;
    }
  }
  return { code: out, commentLines };
}

// ───────────────────────────── structure ─────────────────────────────

const CONTROL_HEADER = /^(?:else\s+)?(?:if|for|while|switch|do|try|catch|finally|else|synchronized|foreach)\b/;
const TYPE_HEADER = /\b(?:class|struct|interface|enum|namespace|union|record)\b/;
const CONTROL_WORDS = new Set(["if", "for", "while", "switch", "catch", "return", "sizeof", "new", "else", "do"]);

function functionName(header: string, language: Language): string | null {
  if (language === "javascript") {
    const fn = /\bfunction\s*\*?\s*([A-Za-z_$][\w$]*)?\s*\(/.exec(header);
    if (fn) return fn[1] ?? "anonymous function";
    if (/=>\s*$/.test(header)) {
      const bound = /([A-Za-z_$][\w$]*)\s*[:=]\s*(?:async\s*)?(?:\([^()]*\)|[A-Za-z_$][\w$]*)\s*=>\s*$/.exec(header);
      return bound?.[1] ?? "arrow function";
    }
    const method = /^(?:(?:async|static|get|set)\s+)*([A-Za-z_$][\w$]*)\s*\([^()]*\)\s*$/.exec(header);
    if (method && !CONTROL_WORDS.has(method[1])) return method[1];
    return null;
  }
  if (/\)\s*->\s*$/.test(header) || /->\s*$/.test(header)) return "lambda"; // Java lambda
  if (language === "cpp" && /\[[^\]]*\]\s*(?:\([^()]*\))?\s*(?:mutable\s*)?(?:->\s*[\w:<>]+\s*)?$/.test(header)) {
    return "lambda";
  }
  const m =
    /(?:^|[\s*&>\]])(~?[A-Za-z_]\w*(?:::~?[A-Za-z_]\w*)*)\s*\([^;]*\)\s*(?:const\s*)?(?:noexcept\s*)?(?:override\s*)?(?:throws\s+[\w.,\s]+)?(?:->\s*[\w:<>]+\s*)?(?::[^;{]*)?$/.exec(
      header,
    );
  if (!m) return null;
  const name = m[1].split("::").pop() ?? m[1];
  return CONTROL_WORDS.has(name) ? null : name;
}

function cFamilyStructure(code: string, language: Language): Structure {
  type Frame = { kind: "control" | "function" | "type" | "block"; line: number; name?: string; parens: number };
  const stack: Frame[] = [];
  const spans: FunctionSpan[] = [];
  let functions = 0;
  let maxNesting = 0;
  let controlDepth = 0;
  let headerStart = 0;
  let line = 0;
  let parens = 0; // `;` inside for(...;...;...) must not end the header; saved per block
  let hasMain = false;

  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (c === "\n") line++;
    else if (c === "(") parens++;
    else if (c === ")") parens = Math.max(0, parens - 1);
    else if (c === ";" && parens === 0) headerStart = i + 1;
    else if (c === "{") {
      const header = code.slice(headerStart, i).replace(/\s+/g, " ").trim();
      let frame: Frame;
      if (CONTROL_HEADER.test(header)) frame = { kind: "control", line, parens };
      else if (TYPE_HEADER.test(header) && !/\(/.test(header)) frame = { kind: "type", line, parens };
      else {
        const name = functionName(header, language);
        frame = name ? { kind: "function", line, name, parens } : { kind: "block", line, parens };
      }
      if (frame.kind === "function") {
        functions++;
        if (frame.name === "main") hasMain = true;
      }
      if (frame.kind === "control") maxNesting = Math.max(maxNesting, ++controlDepth);
      stack.push(frame);
      parens = 0;
      headerStart = i + 1;
    } else if (c === "}") {
      const frame = stack.pop();
      parens = frame?.parens ?? 0;
      if (frame?.kind === "control") controlDepth--;
      if (frame?.kind === "function") spans.push({ name: frame.name ?? "function", lines: line - frame.line + 1 });
      headerStart = i + 1;
    }
  }
  if (language === "javascript") functions += (code.match(/=>\s*[^{\s]/g) ?? []).length; // expression-bodied arrows
  return { functions, spans, maxNesting, hasMain };
}

function pythonStructure(code: string): Structure {
  type Frame = { indent: number; kind: "def" | "class" | "control"; line: number; name: string };
  const stack: Frame[] = [];
  const spans: FunctionSpan[] = [];
  let functions = 0;
  let maxNesting = 0;
  let depth = 0; // open brackets: continuation lines are not statements
  let lastCodeLine = 0;
  const lines = code.split("\n");

  const closeFrame = (f: Frame) => {
    if (f.kind === "def") spans.push({ name: f.name, lines: lastCodeLine - f.line + 1 });
  };

  lines.forEach((raw, idx) => {
    const text = raw.trimEnd();
    if (!text.trim()) return;
    const startsStatement = depth === 0;
    for (const ch of text) {
      if (ch === "(" || ch === "[" || ch === "{") depth++;
      else if ((ch === ")" || ch === "]" || ch === "}") && depth > 0) depth--;
    }
    if (!startsStatement) {
      lastCodeLine = idx;
      return;
    }
    const indent = (/^[ \t]*/.exec(raw)?.[0] ?? "").replace(/\t/g, "    ").length;
    while (stack.length && stack[stack.length - 1].indent >= indent) closeFrame(stack.pop() as Frame);
    const body = text.trim();
    const def = /^(?:async\s+)?def\s+([A-Za-z_]\w*)/.exec(body);
    if (def) {
      functions++;
      stack.push({ indent, kind: "def", line: idx, name: def[1] });
    } else if (/^class\s/.test(body)) {
      stack.push({ indent, kind: "class", line: idx, name: "class" });
    } else if (/^(?:if|elif|else|for|while|with|try|except|finally|match|case|async\s+for|async\s+with)\b.*:$/.test(body)) {
      stack.push({ indent, kind: "control", line: idx, name: "" });
      maxNesting = Math.max(maxNesting, stack.filter((f) => f.kind === "control").length);
    }
    lastCodeLine = idx;
  });
  while (stack.length) closeFrame(stack.pop() as Frame);
  functions += (code.match(/\blambda\b/g) ?? []).length;
  return { functions, spans, maxNesting, hasMain: false };
}

// ───────────────────────────── names ─────────────────────────────

function declaredNames(code: string, language: Language): Set<string> {
  const names = new Set<string>();
  const addList = (list: string) => {
    for (const part of list.split(",")) {
      const m = /^\s*[*&]*\s*([A-Za-z_$][\w$]*)/.exec(part);
      if (m) names.add(m[1]);
    }
  };
  if (language === "python") {
    for (const m of code.matchAll(/^[ \t]*([A-Za-z_][\w]*(?:\s*,\s*[A-Za-z_][\w]*)*)\s*=(?!=)/gm)) addList(m[1]);
    for (const m of code.matchAll(/\bfor\s+([A-Za-z_][\w\s,]*?)\s+in\b/g)) addList(m[1].replace(/[()]/g, ""));
    for (const m of code.matchAll(/\bdef\s+\w+\s*\(([^)]*)\)/g)) addList(m[1].replace(/[:=][^,]*/g, ""));
    return names;
  }
  const types =
    "int|long|short|double|float|char|bool|boolean|auto|var|let|const|string|String|size_t|unsigned|ll|Integer|Long|Double";
  const decl = new RegExp(
    `\\b(?:${types})\\b(?:\\s*<[^;=(){}]*?>)?(?:\\s*\\[\\s*\\])*\\s+((?:[*&]\\s*)?[A-Za-z_$][\\w$]*(?:\\s*\\[[^\\]]*\\])*(?:\\s*=\\s*[^,;(){}]+)?(?:\\s*,\\s*(?:[*&]\\s*)?[A-Za-z_$][\\w$]*(?:\\s*\\[[^\\]]*\\])*(?:\\s*=\\s*[^,;(){}]+)?)*)`,
    "g",
  );
  for (const m of code.matchAll(decl)) addList(m[1].replace(/\[[^\]]*\]/g, "").replace(/=\s*[^,]*/g, ""));
  return names;
}

// ───────────────────────────── analysis ─────────────────────────────

export function analyzeStatic(language: Language, code: string): StaticAnalysis {
  const source = code.replace(/\r\n?/g, "\n");
  const rawLines = source.split("\n");
  const lines = rawLines.filter((l) => l.trim() !== "").length;
  if (lines === 0) {
    return { lines: 0, functions: 0, maxNesting: 0, comments: 0, issues: ["No code submitted."], score: 0 };
  }

  const scanned = language === "python" ? scanPython(source) : scanCFamily(source, language);
  const structure = language === "python" ? pythonStructure(scanned.code) : cFamilyStructure(scanned.code, language);
  const comments = scanned.commentLines.size;
  const issues: string[] = [];
  let score = 100;

  if (structure.maxNesting > MAX_NESTING) {
    issues.push(
      `Deeply nested control flow (depth ${structure.maxNesting}) — flatten it with early returns or helper functions.`,
    );
    score -= Math.min(25, (structure.maxNesting - MAX_NESTING) * 8);
  }

  const long = structure.spans.filter((s) => s.lines > LONG_FUNCTION_LINES).sort((a, b) => b.lines - a.lines);
  for (const s of long.slice(0, 2)) {
    issues.push(`\`${s.name}\` is ${s.lines} lines long — split it into smaller, named steps.`);
  }
  score -= Math.min(20, long.length * 10);

  const helpers = structure.functions - (structure.hasMain ? 1 : 0);
  if (language === "python" || language === "javascript") {
    if (structure.functions === 0 && lines > 25) {
      issues.push("No functions — all logic runs at the top level; extract the core algorithm into a function.");
      score -= 10;
    }
  } else if (helpers <= 0 && lines > 40) {
    issues.push("Everything lives in main() — extract helper functions for the distinct steps.");
    score -= 10;
  }

  const shortNames = [...declaredNames(scanned.code, language)].filter((n) => n.length === 1 && !OK_SHORT_NAMES.has(n));
  if (shortNames.length >= 4) {
    issues.push(
      `Many single-letter names (${shortNames.slice(0, 6).join(", ")}) — descriptive names make the logic easier to follow.`,
    );
    score -= 8;
  }

  const longLines = rawLines.filter((l) => l.length > LONG_LINE).length;
  if (longLines > 0) {
    issues.push(`${longLines} line${longLines > 1 ? "s" : ""} longer than ${LONG_LINE} characters.`);
    score -= Math.min(10, longLines * 2);
  }

  if (lines > 40 && comments === 0) {
    issues.push(`No comments in a ${lines}-line solution — a short note on the approach helps reviewers.`);
    score -= 5;
  }

  if (language === "python" && /^[ \t]*except\s*:/m.test(scanned.code)) {
    issues.push("Bare `except:` swallows every error — catch the specific exception.");
    score -= 5;
  }
  if (language === "javascript") {
    if (/\bvar\s+[A-Za-z_$]/.test(scanned.code)) {
      issues.push("Uses `var` — prefer `let`/`const` for block scoping.");
      score -= 3;
    }
    if (/[^=!<>]==(?!=)/.test(scanned.code)) {
      issues.push("Uses loose equality (`==`) — prefer `===`.");
      score -= 3;
    }
  }
  if (language === "cpp" && /\bgoto\b/.test(scanned.code)) {
    issues.push("Uses `goto` — structured loops are easier to follow.");
    score -= 5;
  }

  return {
    lines,
    functions: structure.functions,
    maxNesting: structure.maxNesting,
    comments,
    issues,
    score: Math.max(0, Math.min(100, Math.round(score))),
  };
}
