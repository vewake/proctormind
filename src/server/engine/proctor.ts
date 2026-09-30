import "server-only";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { newId } from "@/server/auth";
import { HttpError, badRequest } from "@/server/http";
import { llmEnabled, visionJSON } from "@/server/llm";
import { getOwnedInterview } from "@/server/queries";
import type { ProctorEventType, ProctorFrameResult } from "@/lib/types";
import { clamp, engineGlobals, errorMessage, timeboxed } from "./util";

/** Webcam frames are analyzed at most this often per interview. */
export const FRAME_INTERVAL_MS = 20_000;
/** Max decoded frame size. */
export const MAX_FRAME_BYTES = 400 * 1024;
/** Identical client events closer together than this are collapsed. */
const EVENT_DEBOUNCE_MS = 1_000;
const VISION_TIMEOUT_MS = 15_000;

export interface ProctorResponse {
  ok: true;
  result?: ProctorFrameResult;
}

/** itemId only if it belongs to this interview (quietly dropped otherwise). */
function ownItemId(interviewId: string, itemId: string | null | undefined): string | null {
  if (!itemId) return null;
  const row = db
    .select({ id: schema.interviewItems.id })
    .from(schema.interviewItems)
    .where(and(eq(schema.interviewItems.id, itemId), eq(schema.interviewItems.interviewId, interviewId)))
    .get();
  return row?.id ?? null;
}

function insertEvent(interviewId: string, type: ProctorEventType, itemId: string | null, detail: string | null): void {
  db.insert(schema.proctorEvents)
    .values({ id: newId("pe_"), interviewId, itemId, type, detail: detail ? detail.slice(0, 500) : null })
    .run();
}

export function recordProctorEvent(
  userId: string,
  interviewId: string,
  body: { type: ProctorEventType; itemId?: string | null; detail?: string | null },
): ProctorResponse {
  const interview = getOwnedInterview(userId, interviewId);
  if (interview.status !== "active") return { ok: true };
  const key = `${interviewId}:${body.type}`;
  const now = Date.now();
  const last = engineGlobals.lastEventAt.get(key) ?? 0;
  if (now - last < EVENT_DEBOUNCE_MS) return { ok: true };
  engineGlobals.lastEventAt.set(key, now);
  insertEvent(interviewId, body.type, ownItemId(interviewId, body.itemId), body.detail?.trim() || null);
  return { ok: true };
}

const FrameAnalysis = z.object({
  facesVisible: z.number().describe("number of human faces clearly visible (0 if none)"),
  lookingAway: z.boolean().describe("true only if the main person is clearly looking well away from the screen"),
  phoneVisible: z.boolean().describe("true only if a mobile phone is clearly visible"),
  notes: z.string().describe("at most 12 neutral words describing the frame"),
});

const DATA_URL = /^data:image\/(jpeg|jpg|png|webp);base64,/i;

export async function analyzeProctorFrame(
  userId: string,
  interviewId: string,
  body: { frame: string; itemId?: string | null },
): Promise<ProctorResponse> {
  const interview = getOwnedInterview(userId, interviewId);
  if (interview.status !== "active") return { ok: true };
  const m = DATA_URL.exec(body.frame);
  if (!m) throw badRequest("frame must be a base64 data:image URL (jpeg, png or webp)");
  const b64 = body.frame.slice(m[0].length);
  const bytes = Math.floor((b64.length * 3) / 4) - (b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0);
  if (bytes > MAX_FRAME_BYTES) throw new HttpError(413, "Frame too large (max 400 KB) — downscale before sending");
  if (!llmEnabled()) return { ok: true };

  const now = Date.now();
  const last = engineGlobals.lastFrameAt.get(interviewId) ?? 0;
  if (now - last < FRAME_INTERVAL_MS) return { ok: true };
  engineGlobals.lastFrameAt.set(interviewId, now);

  let raw: z.infer<typeof FrameAnalysis>;
  try {
    raw = await timeboxed(VISION_TIMEOUT_MS, (signal) =>
      visionJSON({
        system:
          "You are a remote-exam proctoring assistant. You look at one webcam frame of a candidate taking an online assessment and report only what is clearly visible. Reply with JSON only.",
        prompt:
          "Analyze this webcam frame. facesVisible: how many human faces are clearly visible (0 if none). lookingAway: true only if the main person is clearly looking well away from the screen (head turned to the side, or looking down at something off-screen). phoneVisible: true only if a mobile phone is clearly visible. notes: at most 12 neutral words, e.g. 'one face, centered, looking at screen'.",
        imageDataUrl: body.frame,
        schema: FrameAnalysis,
        effort: "minimal",
        maxTokens: 300,
        signal,
      }),
    );
  } catch (err) {
    console.warn(`[engine] proctor frame analysis failed: ${errorMessage(err)}`);
    return { ok: true };
  }

  const result: ProctorFrameResult = {
    facesVisible: clamp(Math.round(Number.isFinite(raw.facesVisible) ? raw.facesVisible : 1), 0, 10),
    lookingAway: Boolean(raw.lookingAway),
    phoneVisible: Boolean(raw.phoneVisible),
    notes: raw.notes.replace(/\s+/g, " ").trim().slice(0, 200),
  };
  const itemId = ownItemId(interviewId, body.itemId);
  const detail = result.notes || null;
  if (result.facesVisible === 0) insertEvent(interviewId, "face_missing", itemId, detail);
  if (result.facesVisible > 1) insertEvent(interviewId, "multiple_faces", itemId, `${result.facesVisible} faces. ${detail ?? ""}`.trim());
  if (result.lookingAway && result.facesVisible > 0) insertEvent(interviewId, "looking_away", itemId, detail);
  if (result.phoneVisible) insertEvent(interviewId, "phone_detected", itemId, detail);
  return { ok: true, result };
}
