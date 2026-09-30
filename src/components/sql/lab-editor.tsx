"use client";
import * as React from "react";
import Editor, { type BeforeMount, type Monaco, type OnMount } from "@monaco-editor/react";
import type { editor as MonacoEditorNS } from "monaco-editor";
import { cn } from "@/lib/utils";

/**
 * Monaco editor for the Labs formats (SQL, Python / JS / C++ debugging, notebook scratch code). Colours come
 * from the design tokens and follow the light/dark theme. ⌘/Ctrl+' runs, ⌘/Ctrl+Enter submits.
 */

const THEME = "proctormind-labs";

let colorCtx: CanvasRenderingContext2D | null | undefined;
function toHex(css: string, fallback: string): string {
  const value = css.trim();
  if (!value) return fallback;
  if (colorCtx === undefined) colorCtx = document.createElement("canvas").getContext("2d");
  if (!colorCtx) return fallback;
  colorCtx.fillStyle = "#000000";
  colorCtx.fillStyle = value;
  const norm = String(colorCtx.fillStyle);
  if (norm.startsWith("#")) return norm.length === 7 ? norm : fallback;
  const m = norm.match(/rgba?\(([^)]+)\)/);
  if (!m) return fallback;
  const [r, g, b, a = 1] = m[1].split(/[,\s/]+/).filter(Boolean).map(Number);
  const h = (n: number) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}${a < 1 ? h(a * 255) : ""}`;
}
const alpha = (hex: string, a: number) => `${hex.slice(0, 7)}${Math.round(a * 255).toString(16).padStart(2, "0")}`;

function defineTheme(monaco: Monaco) {
  const root = getComputedStyle(document.documentElement);
  const dark = document.documentElement.classList.contains("dark");
  const v = (name: string, fallback: string) => toHex(root.getPropertyValue(name), fallback);
  const bg = v("--editor-bg", dark ? "#0d0d12" : "#fdfdfe");
  const fg = v("--fg", dark ? "#f3f3f6" : "#0b0b12");
  const muted = v("--fg-muted", dark ? "#a6a6b3" : "#555563");
  const subtle = v("--fg-subtle", dark ? "#8b8b98" : "#6b6b78");
  const surface = v("--surface", dark ? "#111116" : "#ffffff");
  const lineStrong = v("--line-strong", dark ? "#ffffff26" : "#0a0a1424");
  const accent = v("--accent", dark ? "#7c75ff" : "#635bff");
  const s = dark
    ? { keyword: "b4aeff", string: "7ee2a8", number: "ffb46b", type: "d9b3ff", fn: "8fd0ff", constant: "ff9ecb" }
    : { keyword: "5145e5", string: "0b7a43", number: "c2410c", type: "8b3fd9", fn: "0b6fb8", constant: "c0266d" };
  monaco.editor.defineTheme(THEME, {
    base: dark ? "vs-dark" : "vs",
    inherit: true,
    rules: [
      { token: "", foreground: fg.slice(1, 7) },
      { token: "comment", foreground: subtle.slice(1, 7), fontStyle: "italic" },
      { token: "keyword", foreground: s.keyword },
      { token: "operator.sql", foreground: s.keyword },
      { token: "predefined.sql", foreground: s.fn },
      { token: "string", foreground: s.string },
      { token: "number", foreground: s.number },
      { token: "type", foreground: s.type },
      { token: "identifier.function", foreground: s.fn },
      { token: "constant", foreground: s.constant },
      { token: "delimiter", foreground: muted.slice(1, 7) },
      { token: "operator", foreground: muted.slice(1, 7) },
    ],
    colors: {
      "editor.background": bg,
      "editor.foreground": fg,
      "editorGutter.background": bg,
      "editorLineNumber.foreground": alpha(subtle, 0.7),
      "editorLineNumber.activeForeground": muted,
      "editor.lineHighlightBackground": alpha(fg, dark ? 0.035 : 0.028),
      "editor.lineHighlightBorder": "#00000000",
      "editor.selectionBackground": alpha(accent, dark ? 0.32 : 0.2),
      "editor.inactiveSelectionBackground": alpha(accent, 0.12),
      "editorCursor.foreground": accent,
      "editorWidget.background": surface,
      "editorWidget.border": lineStrong,
      "editorSuggestWidget.background": surface,
      "editorSuggestWidget.border": lineStrong,
      "editorSuggestWidget.selectedBackground": alpha(accent, 0.14),
      "editorHoverWidget.background": surface,
      "editorHoverWidget.border": lineStrong,
      "scrollbarSlider.background": alpha(subtle, 0.22),
      "scrollbarSlider.hoverBackground": alpha(subtle, 0.35),
      "scrollbar.shadow": "#00000000",
      focusBorder: "#00000000",
    },
  });
}

function subscribeTheme(cb: () => void) {
  const obs = new MutationObserver(cb);
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => obs.disconnect();
}

export function useIsDark(): boolean {
  return React.useSyncExternalStore(
    subscribeTheme,
    () => document.documentElement.classList.contains("dark"),
    () => false,
  );
}

export interface LabEditorProps {
  /** one Monaco model (and undo stack) per path */
  path: string;
  /** Monaco language id: "sql", "python", "javascript", "cpp", "java" */
  language: string;
  value: string;
  onChange: (value: string) => void;
  onRun?: () => void;
  onSubmit?: () => void;
  readOnly?: boolean;
  tabSize?: number;
  ariaLabel: string;
  className?: string;
}

export function LabEditor({ path, language, value, onChange, onRun, onSubmit, readOnly, tabSize = 4, ariaLabel, className }: LabEditorProps) {
  const monacoRef = React.useRef<Monaco | null>(null);
  const handlers = React.useRef({ onChange, onRun, onSubmit });
  React.useLayoutEffect(() => {
    handlers.current = { onChange, onRun, onSubmit };
  });
  const isDark = useIsDark();

  React.useEffect(() => {
    const monaco = monacoRef.current;
    if (!monaco) return;
    defineTheme(monaco);
    monaco.editor.setTheme(THEME);
  }, [isDark]);

  const beforeMount = React.useCallback<BeforeMount>((monaco) => defineTheme(monaco), []);
  const onMount = React.useCallback<OnMount>((editor, monaco) => {
    monacoRef.current = monaco;
    const mono = getComputedStyle(document.documentElement).getPropertyValue("--font-geist-mono").trim();
    editor.updateOptions({ fontFamily: `${mono ? `${mono}, ` : ""}ui-monospace, "SF Mono", Menlo, Consolas, monospace` });
    if (document.fonts) void document.fonts.ready.then(() => monaco.editor.remeasureFonts());
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => handlers.current.onSubmit?.());
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Quote, () => handlers.current.onRun?.());
  }, []);

  const options = React.useMemo<MonacoEditorNS.IStandaloneEditorConstructionOptions>(
    () => ({
      readOnly,
      fontSize: 14,
      lineHeight: 22,
      minimap: { enabled: false },
      padding: { top: 14, bottom: 14 },
      scrollBeyondLastLine: false,
      renderLineHighlight: "all",
      automaticLayout: true,
      tabSize,
      insertSpaces: true,
      detectIndentation: false,
      lineNumbersMinChars: 3,
      glyphMargin: false,
      folding: false,
      overviewRulerLanes: 0,
      overviewRulerBorder: false,
      hideCursorInOverviewRuler: true,
      stickyScroll: { enabled: false },
      scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, useShadows: false, alwaysConsumeMouseWheel: false },
      fixedOverflowWidgets: true,
      wordWrap: language === "sql" ? "on" : "off",
      ariaLabel,
    }),
    [readOnly, tabSize, language, ariaLabel],
  );

  return (
    <div className={cn("h-full w-full bg-[var(--editor-bg)]", className)}>
      <Editor
        path={path}
        language={language}
        value={value}
        theme={THEME}
        options={options}
        beforeMount={beforeMount}
        onMount={onMount}
        onChange={(v) => handlers.current.onChange(v ?? "")}
        loading={<EditorSkeleton />}
      />
    </div>
  );
}

export function EditorSkeleton() {
  return (
    <div className="flex h-full w-full flex-col gap-2.5 bg-[var(--editor-bg)] px-6 py-5" aria-label="Loading editor">
      {[62, 44, 78, 30, 56].map((w, i) => (
        <div key={i} className="skeleton h-3.5 rounded-md" style={{ width: `${w}%` }} />
      ))}
    </div>
  );
}
