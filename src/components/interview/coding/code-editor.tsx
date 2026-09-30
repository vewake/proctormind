"use client";
import * as React from "react";
import Editor, { type BeforeMount, type Monaco, type OnMount } from "@monaco-editor/react";
import type { editor as MonacoEditorNS } from "monaco-editor";
import type { Language } from "@/lib/types";
import { MONACO_LANGUAGE, TAB_SIZE } from "../meta";
import { useIsDark } from "../hooks";

const THEME = "proctormind";

// ── design tokens → Monaco colors ──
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
  const parts = m[1].split(/[,\s/]+/).filter(Boolean).map(Number);
  const [r, g, b] = parts;
  const a = parts.length > 3 ? parts[3] : 1;
  const h = (n: number) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}${a < 1 ? h(a * 255) : ""}`;
}
const withAlpha = (hex: string, alpha: number) =>
  `${hex.slice(0, 7)}${Math.round(alpha * 255).toString(16).padStart(2, "0")}`;
const bare = (hex: string) => hex.slice(1, 7);

function defineTheme(monaco: Monaco) {
  const root = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => toHex(root.getPropertyValue(name), fallback);
  const dark = document.documentElement.classList.contains("dark");

  const bg = v("--editor-bg", dark ? "#0d0d12" : "#fdfdfe");
  const fg = v("--fg", dark ? "#f3f3f6" : "#0b0b12");
  const muted = v("--fg-muted", dark ? "#a6a6b3" : "#555563");
  const subtle = v("--fg-subtle", dark ? "#6f6f7c" : "#8b8b98");
  const surface = v("--surface", dark ? "#111116" : "#ffffff");
  const line = v("--line", dark ? "#ffffff14" : "#0a0a1414");
  const lineStrong = v("--line-strong", dark ? "#ffffff26" : "#0a0a1424");
  const accent = v("--accent", dark ? "#7c75ff" : "#635bff");

  const syntax = dark
    ? { keyword: "b4aeff", string: "7ee2a8", number: "ffb46b", type: "d9b3ff", fn: "8fd0ff", constant: "ff9ecb" }
    : { keyword: "5145e5", string: "0b7a43", number: "c2410c", type: "8b3fd9", fn: "0b6fb8", constant: "c0266d" };

  monaco.editor.defineTheme(THEME, {
    base: dark ? "vs-dark" : "vs",
    inherit: true,
    rules: [
      { token: "", foreground: bare(fg) },
      { token: "comment", foreground: bare(subtle), fontStyle: "italic" },
      { token: "keyword", foreground: syntax.keyword },
      { token: "keyword.control", foreground: syntax.keyword },
      { token: "string", foreground: syntax.string },
      { token: "string.escape", foreground: syntax.constant },
      { token: "number", foreground: syntax.number },
      { token: "type", foreground: syntax.type },
      { token: "type.identifier", foreground: syntax.type },
      { token: "identifier.function", foreground: syntax.fn },
      { token: "constant", foreground: syntax.constant },
      { token: "annotation", foreground: syntax.constant },
      { token: "delimiter", foreground: bare(muted) },
      { token: "operator", foreground: bare(muted) },
    ],
    colors: {
      "editor.background": bg,
      "editor.foreground": fg,
      "editorGutter.background": bg,
      "editorLineNumber.foreground": withAlpha(subtle, 0.7),
      "editorLineNumber.activeForeground": muted,
      "editor.lineHighlightBackground": withAlpha(fg, dark ? 0.035 : 0.028),
      "editor.lineHighlightBorder": "#00000000",
      "editor.selectionBackground": withAlpha(accent, dark ? 0.32 : 0.2),
      "editor.inactiveSelectionBackground": withAlpha(accent, 0.12),
      "editor.selectionHighlightBackground": withAlpha(accent, 0.1),
      "editor.wordHighlightBackground": withAlpha(accent, 0.08),
      "editor.findMatchBackground": withAlpha(accent, 0.35),
      "editor.findMatchHighlightBackground": withAlpha(accent, 0.15),
      "editorCursor.foreground": accent,
      "editorIndentGuide.background1": line,
      "editorIndentGuide.activeBackground1": lineStrong,
      "editorWhitespace.foreground": line,
      "editorBracketMatch.background": withAlpha(accent, 0.1),
      "editorBracketMatch.border": withAlpha(accent, 0.45),
      "editorOverviewRuler.border": "#00000000",
      "editorWidget.background": surface,
      "editorWidget.border": lineStrong,
      "editorSuggestWidget.background": surface,
      "editorSuggestWidget.border": lineStrong,
      "editorSuggestWidget.selectedBackground": withAlpha(accent, 0.14),
      "editorHoverWidget.background": surface,
      "editorHoverWidget.border": lineStrong,
      "scrollbarSlider.background": withAlpha(subtle, 0.22),
      "scrollbarSlider.hoverBackground": withAlpha(subtle, 0.35),
      "scrollbarSlider.activeBackground": withAlpha(subtle, 0.45),
      "scrollbar.shadow": "#00000000",
      focusBorder: "#00000000",
    },
  });
}

function monoFontFamily(): string {
  const geist = getComputedStyle(document.documentElement).getPropertyValue("--font-geist-mono").trim();
  return `${geist ? `${geist}, ` : ""}ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, monospace`;
}

export interface CodeEditorHandle {
  /** Replace the whole document as an undoable edit. */
  replaceAll(text: string): void;
  focus(): void;
}

export interface CodeEditorProps {
  /** unique per item + language: Monaco keeps one model (and undo stack) per path */
  path: string;
  language: Language;
  defaultValue: string;
  readOnly: boolean;
  onChange: (value: string) => void;
  onRun: () => void;
  onSubmit: () => void;
  /** large paste (> 150 chars) */
  onLargePaste: (chars: number) => void;
  handleRef?: React.Ref<CodeEditorHandle>;
}

export const CodeEditor = React.memo(function CodeEditor({
  path,
  language,
  defaultValue,
  readOnly,
  onChange,
  onRun,
  onSubmit,
  onLargePaste,
  handleRef,
}: CodeEditorProps) {
  const editorRef = React.useRef<MonacoEditorNS.IStandaloneCodeEditor | null>(null);
  const monacoRef = React.useRef<Monaco | null>(null);
  const handlers = React.useRef({ onChange, onRun, onSubmit, onLargePaste });
  React.useLayoutEffect(() => {
    handlers.current = { onChange, onRun, onSubmit, onLargePaste };
  });
  const isDark = useIsDark();

  React.useImperativeHandle(
    handleRef,
    () => ({
      replaceAll(text: string) {
        const ed = editorRef.current;
        const model = ed?.getModel();
        if (!ed || !model) return;
        ed.pushUndoStop();
        ed.executeEdits("reset", [{ range: model.getFullModelRange(), text }]);
        ed.pushUndoStop();
        ed.setPosition({ lineNumber: 1, column: 1 });
        ed.focus();
      },
      focus() {
        editorRef.current?.focus();
      },
    }),
    [],
  );

  // Re-derive the theme from the tokens whenever `.dark` flips on <html>.
  React.useEffect(() => {
    const monaco = monacoRef.current;
    if (!monaco) return;
    defineTheme(monaco);
    monaco.editor.setTheme(THEME);
  }, [isDark]);

  const beforeMount = React.useCallback<BeforeMount>((monaco) => {
    defineTheme(monaco);
  }, []);

  const onMount = React.useCallback<OnMount>(
    (editor, monaco) => {
      editorRef.current = editor;
      monacoRef.current = monaco;
      editor.updateOptions({ fontFamily: monoFontFamily() });
      if (typeof document !== "undefined" && document.fonts) {
        void document.fonts.ready.then(() => monaco.editor.remeasureFonts());
      }
      editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => handlers.current.onSubmit());
      editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Quote, () => handlers.current.onRun());
      editor.onDidPaste((e) => {
        const text = editor.getModel()?.getValueInRange(e.range) ?? "";
        if (text.length > 150) handlers.current.onLargePaste(text.length);
      });
      editor.focus();
    },
    [],
  );

  const options = React.useMemo<MonacoEditorNS.IStandaloneEditorConstructionOptions>(
    () => ({
      readOnly,
      readOnlyMessage: { value: "Submitted — the editor is read-only now." },
      fontSize: 14,
      lineHeight: 22,
      fontLigatures: false,
      minimap: { enabled: false },
      padding: { top: 16, bottom: 16 },
      smoothScrolling: true,
      cursorSmoothCaretAnimation: "on",
      cursorBlinking: "smooth",
      cursorWidth: 2,
      scrollBeyondLastLine: false,
      renderLineHighlight: "all",
      roundedSelection: true,
      automaticLayout: true,
      tabSize: TAB_SIZE[language],
      insertSpaces: true,
      detectIndentation: false,
      lineNumbersMinChars: 3,
      glyphMargin: false,
      folding: true,
      overviewRulerLanes: 0,
      overviewRulerBorder: false,
      hideCursorInOverviewRuler: true,
      stickyScroll: { enabled: false },
      guides: { indentation: true, highlightActiveIndentation: true },
      bracketPairColorization: { enabled: false },
      scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, useShadows: false },
      fixedOverflowWidgets: true,
      contextmenu: true,
      wordWrap: "off",
      accessibilitySupport: "auto",
      ariaLabel: "Code editor",
    }),
    [readOnly, language],
  );

  const handleChange = React.useCallback(
    (value: string | undefined) => handlers.current.onChange(value ?? ""),
    [],
  );

  return (
    <Editor
      path={path}
      language={MONACO_LANGUAGE[language]}
      defaultValue={defaultValue}
      theme={THEME}
      options={options}
      beforeMount={beforeMount}
      onMount={onMount}
      onChange={handleChange}
      saveViewState
      loading={<EditorSkeleton />}
      className="pm-editor"
    />
  );
});

export function EditorSkeleton() {
  return (
    <div className="flex h-full w-full flex-col gap-2.5 bg-[var(--editor-bg)] px-6 py-5" aria-label="Loading editor">
      {[62, 44, 78, 30, 56, 70, 38, 52].map((w, i) => (
        <div key={i} className="skeleton h-3.5 rounded-md" style={{ width: `${w}%` }} />
      ))}
    </div>
  );
}
