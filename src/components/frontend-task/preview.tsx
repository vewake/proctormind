"use client";
import * as React from "react";
import { RefreshCw, SquareTerminal, Trash2 } from "@/components/icons";
import { buildFrontendDocument, isFrontendFrameMessage, type FrontendFiles } from "@/lib/frontend-task";
import { cn } from "@/lib/utils";
import { nonce } from "./runner";

/**
 * Live preview: the candidate's page in a sandboxed iframe (allow-scripts only), rebuilt shortly after they stop
 * typing, with a small console fed by postMessage (checked against the frame's window and a per-load nonce).
 */

interface ConsoleLine {
  id: number;
  level: "log" | "info" | "warn" | "error";
  text: string;
}

const REBUILD_MS = 450;
const MAX_LINES = 80;

export function Preview({ files, className }: { files: FrontendFiles; className?: string }) {
  const frameRef = React.useRef<HTMLIFrameElement>(null);
  const [page, setPage] = React.useState(() => build(files));
  const [lines, setLines] = React.useState<ConsoleLine[]>([]);
  const [showConsole, setShowConsole] = React.useState(false);
  const lineId = React.useRef(0);
  const builtFor = React.useRef(files);

  // rebuild after a pause in typing
  React.useEffect(() => {
    if (builtFor.current === files) return;
    const t = setTimeout(() => {
      builtFor.current = files;
      setPage(build(files));
    }, REBUILD_MS);
    return () => clearTimeout(t);
  }, [files]);

  React.useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frameRef.current?.contentWindow || e.origin !== "null") return;
      if (!isFrontendFrameMessage(e.data, page.nonce) || e.data.kind !== "console") return;
      const { level, text } = e.data;
      lineId.current += 1;
      const id = lineId.current;
      setLines((ls) => [...ls, { id, level, text }].slice(-MAX_LINES));
      if (level === "error") setShowConsole(true);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [page.nonce]);

  const errors = lines.filter((l) => l.level === "error").length;

  return (
    <div className={cn("flex min-h-0 flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-soft", className)}>
      <div className="flex h-11 shrink-0 items-center gap-2 border-b border-line px-3">
        <span className="flex gap-1.5" aria-hidden>
          <span className="size-2.5 rounded-full bg-surface-3" />
          <span className="size-2.5 rounded-full bg-surface-3" />
          <span className="size-2.5 rounded-full bg-surface-3" />
        </span>
        <span className="ml-1 flex-1 truncate text-caption font-medium text-fg-muted">Preview</span>
        <button
          type="button"
          onClick={() => setShowConsole((s) => !s)}
          aria-pressed={showConsole}
          className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-caption font-medium text-fg-muted hover:bg-surface-2 hover:text-fg aria-pressed:bg-surface-2 aria-pressed:text-fg"
        >
          <SquareTerminal className="size-3.5" aria-hidden />
          Console
          {errors > 0 && <span className="rounded-full bg-danger-soft px-1.5 text-micro font-semibold text-danger-fg tabular-nums">{errors}</span>}
        </button>
        <button
          type="button"
          onClick={() => {
            setLines([]);
            setPage(build(files));
          }}
          aria-label="Reload the preview"
          className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg text-fg-muted hover:bg-surface-2 hover:text-fg"
        >
          <RefreshCw className="size-3.5" aria-hidden />
        </button>
      </div>
      <iframe
        ref={frameRef}
        title="Preview of your page"
        sandbox="allow-scripts"
        srcDoc={page.doc}
        className="min-h-0 w-full flex-1 border-0 bg-white"
      />
      {showConsole && (
        <div className="flex max-h-44 min-h-24 shrink-0 flex-col border-t border-line bg-surface-2">
          <div className="flex items-center justify-between px-3 pt-2">
            <span className="text-micro font-semibold tracking-[0.06em] text-fg-subtle uppercase">Console</span>
            <button
              type="button"
              onClick={() => setLines([])}
              aria-label="Clear the console"
              className="inline-flex size-6 cursor-pointer items-center justify-center rounded-md text-fg-subtle hover:text-fg"
            >
              <Trash2 className="size-3.5" aria-hidden />
            </button>
          </div>
          <ol className="flex-1 overflow-y-auto px-3 pt-1 pb-2 font-mono text-caption" aria-live="polite">
            {lines.length === 0 && <li className="text-fg-subtle">console.log output shows up here.</li>}
            {lines.map((l) => (
              <li
                key={l.id}
                className={cn(
                  "border-b border-line py-1 break-words whitespace-pre-wrap last:border-0",
                  l.level === "error" ? "text-danger-fg" : l.level === "warn" ? "text-warning-fg" : "text-fg-muted",
                )}
              >
                {l.text}
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}

function build(files: FrontendFiles): { doc: string; nonce: string } {
  const id = nonce();
  return { nonce: id, doc: buildFrontendDocument({ files, nonce: id, parentOrigin: window.location.origin }) };
}
