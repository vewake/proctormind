"use client";
import type { AgentAction, AgentStreamEvent, AgentTurnRequest, ConfirmOffer } from "@/lib/types";

export interface AgentTurnResult {
  turnId: string;
  candidateTurnId: string | null;
  text: string;
  /** what the room should do after the reply is spoken: next item / end the session */
  action?: AgentAction;
  /** Mira asked the candidate to confirm a skip / end (the room shows a confirm banner until ttlMs passes) */
  confirm?: ConfirmOffer;
  /** Mira asked "ready for the next one?" — the candidate's next turn answers it */
  offerNext?: boolean;
}

/**
 * POST /api/interviews/:id/turn and consume its SSE stream (`data: <AgentStreamEvent JSON>\n\n`).
 * - `onDelta` fires for every streamed text chunk (feed it to `voice.createSpeechStream().push`)
 * - resolves `{turnId, candidateTurnId, text, action?, confirm?, offerNext?}` on `done`; `null` when the server chose
 *   silence (`skip`); a silent skip that still carries an action (e.g. advance after an MCQ) resolves `{…, text: "", action}`
 * - `req.confirming` (the utterance answers an open skip/end confirmation) and `req.partial` (salvaged from an
 *   interrupted turn — never acted on) are sent as-is
 * - rejects on HTTP errors / `error` events / a stream that ends without `done`
 * - aborting `signal` rejects with the fetch AbortError (check `err.name === "AbortError"`)
 */
export async function requestAgentTurn(
  interviewId: string,
  req: AgentTurnRequest,
  opts: { onDelta?: (text: string) => void; signal?: AbortSignal } = {},
): Promise<AgentTurnResult | null> {
  const res = await fetch(`/api/interviews/${encodeURIComponent(interviewId)}/turn`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
    body: JSON.stringify(req),
    signal: opts.signal,
  });
  if (!res.ok) {
    let message = `Interviewer request failed (${res.status})`;
    try {
      const data = (await res.json()) as { error?: unknown };
      if (typeof data.error === "string" && data.error) message = data.error;
    } catch {
      /* not JSON */
    }
    throw new Error(message);
  }
  if (!res.body) throw new Error("Interviewer response had no body");

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let text = "";

  const handle = (ev: AgentStreamEvent): AgentTurnResult | null | undefined => {
    switch (ev.type) {
      case "delta":
        text += ev.text;
        opts.onDelta?.(ev.text);
        return undefined;
      case "done":
        return {
          turnId: ev.turnId,
          candidateTurnId: ev.candidateTurnId,
          text: ev.text || text,
          ...(ev.action ? { action: ev.action } : {}),
          ...(ev.confirm ? { confirm: ev.confirm } : {}),
          ...(ev.offerNext ? { offerNext: true } : {}),
        };
      case "skip":
        return ev.action ? { turnId: "", candidateTurnId: null, text: "", action: ev.action } : null;
      case "error":
        throw new Error(ev.message || "The interviewer could not respond");
    }
  };

  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (value) buffer += decoder.decode(value, { stream: true });
      if (done) buffer += decoder.decode();
      let sep: number;
      while ((sep = buffer.search(/\r?\n\r?\n/)) >= 0) {
        const block = buffer.slice(0, sep);
        buffer = buffer.slice(sep).replace(/^\r?\n\r?\n/, "");
        const data = block
          .split(/\r?\n/)
          .filter((l) => l.startsWith("data:"))
          .map((l) => l.slice(5).replace(/^ /, ""))
          .join("\n");
        if (!data) continue;
        let ev: AgentStreamEvent;
        try {
          ev = JSON.parse(data) as AgentStreamEvent;
        } catch {
          continue;
        }
        const result = handle(ev);
        if (result !== undefined) {
          void reader.cancel().catch(() => undefined);
          return result;
        }
      }
      if (done) break;
    }
  } catch (err) {
    if (opts.signal?.aborted) throw abortError();
    throw err;
  } finally {
    reader.releaseLock?.();
  }
  if (opts.signal?.aborted) throw abortError();
  throw new Error("The interviewer stream ended unexpectedly");
}

function abortError(): Error {
  return typeof DOMException !== "undefined" ? new DOMException("The operation was aborted.", "AbortError") : Object.assign(new Error("Aborted"), { name: "AbortError" });
}
