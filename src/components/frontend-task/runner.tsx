"use client";
import * as React from "react";
import {
  FRONTEND_LIMITS,
  buildFrontendDocument,
  isFrontendFrameMessage,
  type FrontendFiles,
  type FrontendTest,
  type FrontendTestResult,
} from "@/lib/frontend-task";

/**
 * Runs frontend tests in a hidden sandboxed iframe (sandbox="allow-scripts", no allow-same-origin → opaque
 * origin). One fresh document per test; a result only counts when it comes from that iframe's window
 * (event.source), from an opaque origin, and carries the run's nonce. A test that never answers (an endless
 * loop) times out and the iframe is replaced before the next test.
 */

/** Random hex id (works on plain-http hosts where crypto.randomUUID is missing). */
export function nonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

const HANG_GRACE_MS = 2500;

export function useSandboxRunner() {
  const frameRef = React.useRef<HTMLIFrameElement>(null);
  const [frameKey, setFrameKey] = React.useState(0);
  const busy = React.useRef(false);

  const runOne = React.useCallback((files: FrontendFiles, test: FrontendTest): Promise<{ result: FrontendTestResult; hung: boolean }> => {
    const frame = frameRef.current;
    if (!frame) return Promise.resolve({ result: { name: test.name, status: "error", message: "The test runner isn't ready.", ms: 0 }, hung: false });
    const id = nonce();
    const started = performance.now();
    return new Promise((resolve) => {
      let settled = false;
      const finish = (result: FrontendTestResult, hung = false) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        window.removeEventListener("message", onMessage);
        resolve({ result, hung });
      };
      const onMessage = (e: MessageEvent) => {
        if (e.source !== frame.contentWindow || e.origin !== "null") return;
        if (!isFrontendFrameMessage(e.data, id) || e.data.kind !== "result") return;
        finish({ name: test.name, status: e.data.status, message: e.data.message, ms: Math.round(e.data.ms) });
      };
      const timer = setTimeout(
        () =>
          finish(
            {
              name: test.name,
              status: "timeout",
              message: "The page stopped responding — look for a loop that never ends.",
              ms: Math.round(performance.now() - started),
            },
            true,
          ),
        FRONTEND_LIMITS.testTimeoutMs + HANG_GRACE_MS,
      );
      window.addEventListener("message", onMessage);
      frame.srcdoc = buildFrontendDocument({ files, nonce: id, parentOrigin: window.location.origin, test });
    });
  }, []);

  /** Runs every test in order; `onResult` fires after each one. */
  const run = React.useCallback(
    async (files: FrontendFiles, tests: FrontendTest[], onResult?: (index: number, r: FrontendTestResult) => void) => {
      if (busy.current) return null;
      busy.current = true;
      // tests focus elements inside the sandbox, which can pull focus out of the page — put it back afterwards
      const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const results: FrontendTestResult[] = [];
      try {
        for (let i = 0; i < tests.length; i++) {
          const { result, hung } = await runOne(files, tests[i]);
          results.push(result);
          onResult?.(i, result);
          if (hung) {
            // a fresh iframe for the next test; give React a frame to mount it
            setFrameKey((k) => k + 1);
            await new Promise((r) => setTimeout(r, 60));
          }
        }
        if (frameRef.current) frameRef.current.srcdoc = "";
        return results;
      } finally {
        busy.current = false;
        if (before?.isConnected && document.activeElement !== before) before.focus({ preventScroll: true });
      }
    },
    [runOne],
  );

  const frame = (
    <iframe
      key={frameKey}
      ref={frameRef}
      title="Test runner"
      sandbox="allow-scripts"
      aria-hidden
      tabIndex={-1}
      className="pointer-events-none fixed top-0 -left-[12000px] h-[700px] w-[1000px] border-0 opacity-0"
    />
  );

  return { frame, run };
}

/**
 * A generated task is offered only if its reference passes every test and its starter fails at least one
 * (otherwise the tests don't test anything).
 */
export async function validateTask(
  run: ReturnType<typeof useSandboxRunner>["run"],
  task: { starter: FrontendFiles; tests: FrontendTest[] },
  reference: FrontendFiles,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const ref = await run(reference, task.tests);
  if (!ref) return { ok: false, reason: "busy" };
  const broken = ref.filter((r) => r.status !== "passed");
  if (broken.length) return { ok: false, reason: `reference fails "${broken[0].name}": ${broken[0].message ?? broken[0].status}` };
  const start = await run(task.starter, task.tests);
  if (!start) return { ok: false, reason: "busy" };
  if (start.every((r) => r.status === "passed")) return { ok: false, reason: "the starter already passes every test" };
  return { ok: true };
}
