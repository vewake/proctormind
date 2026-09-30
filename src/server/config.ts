import "server-only";

/** Central runtime configuration. Read env only through here. */
export const config = {
  /** production never runs candidate code outside the Docker sandbox, whatever RUNNER_MODE says */
  production: process.env.NODE_ENV === "production",
  /**
   * Any OpenAI-compatible chat-completions endpoint. Everything comes from the environment — no provider is
   * baked in: OPENAI_BASE_URL (unset → the OpenAI SDK default), OPENAI_API_KEY and LLM_MODEL are required for
   * AI features; without them the app runs on its deterministic fallbacks.
   */
  llm: {
    baseURL: process.env.OPENAI_BASE_URL?.trim() || undefined,
    apiKey: process.env.OPENAI_API_KEY?.trim() ?? "",
    /** fast model for live conversation, extraction and grading */
    model: process.env.LLM_MODEL?.trim() ?? "",
    /** vision-capable model for images (resume scans, proctoring frames, whiteboards); defaults to LLM_MODEL */
    visionModel: process.env.LLM_VISION_MODEL?.trim() || process.env.LLM_MODEL?.trim() || "",
    /**
     * Send `reasoning_effort` with requests (LLM_REASONING_EFFORT=1). Only for endpoints/models that accept it
     * (reasoning models); live voice turns then ask for "minimal" thinking to keep latency low.
     */
    reasoningEffort: process.env.LLM_REASONING_EFFORT === "1" || process.env.LLM_REASONING_EFFORT === "true",
    enabled:
      Boolean(process.env.OPENAI_API_KEY?.trim()) && Boolean(process.env.LLM_MODEL?.trim()) && process.env.LLM_DISABLED !== "1",
  },
  deepgram: {
    apiKey: process.env.DEEPGRAM_API_KEY ?? "",
    sttModel: process.env.DEEPGRAM_STT_MODEL ?? "nova-3",
    ttsVoice: process.env.DEEPGRAM_TTS_VOICE ?? "aura-2-thalia-en",
    enabled: Boolean(process.env.DEEPGRAM_API_KEY) && process.env.DEEPGRAM_DISABLED !== "1",
  },
  runner: {
    /** "docker" | "local" | "auto" (docker when reachable, else local) */
    mode: (process.env.RUNNER_MODE ?? "auto") as "docker" | "local" | "auto",
    /**
     * OCI runtime for sandbox containers (`docker run --runtime …`), e.g. "runsc" for gVisor. Unset → the
     * daemon's default (runc). When set, it is required: if Docker doesn't know it, code execution reports
     * "unavailable" instead of silently falling back to runc.
     */
    runtime: process.env.RUNNER_RUNTIME?.trim() || null,
  },
  auth: {
    cookieName: "pm_session",
    sessionDays: 30,
  },
} as const;
