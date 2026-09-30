import { z } from "zod";
import { requireUser } from "@/server/auth";
import { config } from "@/server/config";
import { json, rateLimit, readJson, route } from "@/server/http";
import { takeBudget } from "@/server/ratelimit";

/**
 * POST /api/voice/tts  {text, format?}  →  streamed Deepgram Aura speech (never buffered here).
 *   format "mp3" (default, the documented contract) → audio/mpeg
 *   format "pcm" → raw 16-bit little-endian mono PCM at 24 kHz (audio/L16). Used by the client voice
 *                  library to start playback on the first bytes (mp3 would have to be fully downloaded
 *                  before decodeAudioData; Aura takes ~2 s to finish a long sentence but ~0.3 s to start).
 * 503 {error} when Deepgram is disabled — the client then falls back to speechSynthesis.
 */

const PCM_SAMPLE_RATE = 24_000;

const bodySchema = z.object({
  text: z.string().trim().min(1, "text is required").max(2000),
  format: z.enum(["mp3", "pcm"]).optional(),
});

export const POST = route(async (req: Request) => {
  const user = await requireUser();
  if (!config.deepgram.enabled) return json({ error: "Deepgram text-to-speech is not configured" }, { status: 503 });
  rateLimit(req, "tts", { user: user.id });

  const { text, format = "mp3" } = await readJson(req, bodySchema, 64 * 1024);
  // daily Deepgram character budget (shared with the /ws/tts relay); over it the client falls back to
  // the browser's own speech synthesis
  if (!takeBudget("ttsChars", user.id, Math.min(text.length, 800))) {
    return json({ error: "Today's voice limit is used up — switching to your browser's voice." }, { status: 429 });
  }
  const params = new URLSearchParams({ model: config.deepgram.ttsVoice });
  if (format === "pcm") {
    params.set("encoding", "linear16");
    params.set("sample_rate", String(PCM_SAMPLE_RATE));
    params.set("container", "none");
  } else {
    params.set("encoding", "mp3");
  }

  let upstream: Response;
  try {
    upstream = await fetch(`https://api.deepgram.com/v1/speak?${params.toString()}`, {
      method: "POST",
      headers: { Authorization: `Token ${config.deepgram.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ text: text.slice(0, 800) }),
      signal: req.signal,
    });
  } catch (err) {
    if (req.signal.aborted) return new Response(null, { status: 499 });
    console.error("[tts] deepgram request failed:", err instanceof Error ? err.message : err);
    return json({ error: "Speech service unreachable" }, { status: 502 });
  }

  if (!upstream.ok || !upstream.body) {
    const detail = await upstream.text().catch(() => "");
    console.error(`[tts] deepgram HTTP ${upstream.status}: ${detail.slice(0, 200)}`);
    return json({ error: `Speech service error (${upstream.status})` }, { status: 502 });
  }

  return new Response(upstream.body, {
    headers: {
      "Content-Type": format === "pcm" ? `audio/L16;rate=${PCM_SAMPLE_RATE};channels=1` : "audio/mpeg",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
      ...(format === "pcm" ? { "X-Sample-Rate": String(PCM_SAMPLE_RATE) } : {}),
    },
  });
});
