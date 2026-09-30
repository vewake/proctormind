"use client";
import * as React from "react";
import Editor, { type BeforeMount, type Monaco, type OnMount } from "@monaco-editor/react";
import type { editor as MonacoEditorNS } from "monaco-editor";
import { useIsDark } from "@/components/shell/use-theme";
import type { FrontendFileKey, FrontendFiles } from "@/lib/frontend-task";

/**
 * One Monaco editor for the three files of a task (one model per task + file, so each keeps its own undo
 * history). Themed from the design tokens so it matches both app themes.
 */

const THEME = "pm-frontend";
const LANGUAGE: Record<FrontendFileKey, string> = { html: "html", css: "css", js: "javascript" };
const EXT: Record<FrontendFileKey, string> = { html: "html", css: "css", js: "js" };

export const modelPath = (taskId: string, key: FrontendFileKey) => `labs/${taskId}/index.${EXT[key]}`;

let colorCtx: CanvasRenderingContext2D | null | undefined;
function hex(css: string, fallback: string): string {
  const v = css.trim();
  if (!v) return fallback;
  if (colorCtx === undefined) colorCtx = document.createElement("canvas").getContext("2d");
  if (!colorCtx) return fallback;
  colorCtx.fillStyle = "#000000";
  colorCtx.fillStyle = v;
  const out = String(colorCtx.fillStyle);
  if (/^#[0-9a-f]{6}$/i.test(out)) return out;
  const m = out.match(/rgba?\(([^)]+)\)/);
  if (!m) return fallback;
  const [r, g, b, a = 1] = m[1].split(/[,\s/]+/).filter(Boolean).map(Number);
  const h = (n: number) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}${a < 1 ? h(a * 255) : ""}`;
}
const alpha = (c: string, a: number) => `${c.slice(0, 7)}${Math.round(a * 255).toString(16).padStart(2, "0")}`;

function defineTheme(monaco: Monaco) {
  const root = getComputedStyle(document.documentElement);
  const dark = document.documentElement.classList.contains("dark");
  const v = (name: string, fb: string) => hex(root.getPropertyValue(name), fb);
  const bg = v("--editor-bg", dark ? "#0d0d12" : "#fdfdfe");
  const fg = v("--fg", dark ? "#f3f3f6" : "#0b0b12");
  const muted = v("--fg-muted", dark ? "#a6a6b3" : "#555563");
  const subtle = v("--fg-subtle", dark ? "#8b8b98" : "#6b6b78");
  const surface = v("--surface", dark ? "#111116" : "#ffffff");
  const lineStrong = v("--line-strong", dark ? "#ffffff26" : "#0a0a1424");
  const accent = v("--accent", dark ? "#7c75ff" : "#635bff");
  const s = dark
    ? { keyword: "b4aeff", string: "7ee2a8", number: "ffb46b", type: "d9b3ff", tag: "8fd0ff", attr: "ff9ecb" }
    : { keyword: "5145e5", string: "0b7a43", number: "c2410c", type: "8b3fd9", tag: "0b6fb8", attr: "c0266d" };
  monaco.editor.defineTheme(THEME, {
    base: dark ? "vs-dark" : "vs",
    inherit: true,
    rules: [
      { token: "", foreground: fg.slice(1, 7) },
      { token: "comment", foreground: subtle.slice(1, 7), fontStyle: "italic" },
      { token: "keyword", foreground: s.keyword },
      { token: "string", foreground: s.string },
      { token: "number", foreground: s.number },
      { token: "type", foreground: s.type },
      { token: "tag", foreground: s.tag },
      { token: "attribute.name", foreground: s.attr },
      { token: "attribute.value", foreground: s.string },
      { token: "delimiter", foreground: muted.slice(1, 7) },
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
      "editorCursor.foreground": accent,
      "editorWidget.background": surface,
      "editorWidget.border": lineStrong,
      "editorSuggestWidget.background": surface,
      "editorSuggestWidget.border": lineStrong,
      "editorHoverWidget.background": surface,
      "editorHoverWidget.border": lineStrong,
      "scrollbar.shadow": "#00000000",
      focusBorder: "#00000000",
    },
  });
}

export interface FileEditorHandle {
  /** Replace every file (undoable in each open model). */
  setAll(files: FrontendFiles): void;
  focus(): void;
}

export const FileEditor = React.memo(function FileEditor({
  taskId,
  active,
  files,
  onChange,
  onRun,
  handleRef,
}: {
  taskId: string;
  active: FrontendFileKey;
  /** used to seed each model the first time it's opened */
  files: FrontendFiles;
  onChange: (key: FrontendFileKey, value: string) => void;
  onRun: () => void;
  handleRef?: React.Ref<FileEditorHandle>;
}) {
  const monacoRef = React.useRef<Monaco | null>(null);
  const editorRef = React.useRef<MonacoEditorNS.IStandaloneCodeEditor | null>(null);
  const handlers = React.useRef({ onChange, onRun, active });
  React.useLayoutEffect(() => {
    handlers.current = { onChange, onRun, active };
  });
  const dark = useIsDark();

  React.useEffect(() => {
    const monaco = monacoRef.current;
    if (!monaco) return;
    defineTheme(monaco);
    monaco.editor.setTheme(THEME);
  }, [dark]);

  React.useImperativeHandle(
    handleRef,
    () => ({
      setAll(next: FrontendFiles) {
        const monaco = monacoRef.current;
        if (!monaco) return;
        for (const key of ["html", "css", "js"] as FrontendFileKey[]) {
          const model = monaco.editor.getModel(monaco.Uri.parse(modelPath(taskId, key)));
          if (model && model.getValue() !== next[key]) {
            model.pushEditOperations([], [{ range: model.getFullModelRange(), text: next[key] }], () => null);
          }
        }
      },
      focus() {
        editorRef.current?.focus();
      },
    }),
    [taskId],
  );

  const beforeMount = React.useCallback<BeforeMount>((monaco) => defineTheme(monaco), []);
  const onMount = React.useCallback<OnMount>((editor, monaco) => {
    editorRef.current = editor;
    monacoRef.current = monaco;
    const mono = getComputedStyle(document.documentElement).getPropertyValue("--font-geist-mono").trim();
    editor.updateOptions({ fontFamily: `${mono ? `${mono}, ` : ""}ui-monospace, "SF Mono", Menlo, Consolas, monospace` });
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => handlers.current.onRun());
  }, []);

  const handleChange = React.useCallback((value: string | undefined) => handlers.current.onChange(handlers.current.active, value ?? ""), []);

  const options = React.useMemo<MonacoEditorNS.IStandaloneEditorConstructionOptions>(
    () => ({
      fontSize: 13.5,
      lineHeight: 21,
      minimap: { enabled: false },
      padding: { top: 14, bottom: 14 },
      scrollBeyondLastLine: false,
      automaticLayout: true,
      tabSize: 2,
      insertSpaces: true,
      detectIndentation: false,
      lineNumbersMinChars: 3,
      glyphMargin: false,
      overviewRulerLanes: 0,
      overviewRulerBorder: false,
      hideCursorInOverviewRuler: true,
      renderLineHighlight: "all",
      smoothScrolling: true,
      cursorBlinking: "smooth",
      stickyScroll: { enabled: false },
      scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, useShadows: false },
      fixedOverflowWidgets: true,
      wordWrap: "on",
      ariaLabel: `${active.toUpperCase()} editor`,
    }),
    [active],
  );

  return (
    <Editor
      path={modelPath(taskId, active)}
      language={LANGUAGE[active]}
      defaultValue={files[active]}
      theme={THEME}
      options={options}
      beforeMount={beforeMount}
      onMount={onMount}
      onChange={handleChange}
      saveViewState
      loading={<div className="skeleton size-full" aria-label="Loading editor" />}
    />
  );
});
