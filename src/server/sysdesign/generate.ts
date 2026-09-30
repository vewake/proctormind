import "server-only";
import { z } from "zod";
import { nanoid } from "nanoid";
import { chatJSON, llmEnabled } from "@/server/llm";
import { takeBudget } from "@/server/ratelimit";
import { rolePreset } from "@/lib/roles";
import { SYS_DESIGN_LEVELS, SYS_DESIGN_STAGE_IDS, SYS_DESIGN_STAGES, type SysDesignLevel, type SysDesignStageId } from "@/lib/diagram";
import type { RoleId } from "@/lib/types";
import { GENERIC_STAGES, pickCurated, rememberPrompt } from "./prompts";
import type { StageSpec, SysDesignSpec } from "./types";
import { clip, errorMessage, log, timeboxed } from "./util";

/*
 * New system-design questions for a role and level: one structured LLM call that writes the question and its
 * staged answer key (with keywords, so the offline quick check can grade it too). Validated structurally; any
 * failure — or no LLM, or the daily budget spent — falls back to an unseen curated question.
 */

const GEN_TIMEOUT_MS = 45_000;

/** What each role's design questions tend to be about. */
const ROLE_THEMES: Record<RoleId, string> = {
  swe: "classic product backends: link shorteners, file sharing, ticket booking, leaderboards, notification systems, job schedulers",
  frontend:
    "frontend-heavy systems where the client matters: autocomplete, a collaborative editor, an image-heavy feed, offline-first web apps, a design-system delivery pipeline, client-side performance at scale",
  backend: "APIs and distributed backends: payments, rate limiting, job queues, inventory and booking, search, idempotent webhooks",
  fullstack: "end-to-end product features: comments with live updates, file upload and sharing, checkout, dashboards, multi-tenant SaaS",
  ml: "ML systems: model serving, feature stores, training pipelines, recommendation and ranking, embedding / vector search, experiment platforms, LLM-powered features with evaluation",
  "data-scientist": "data products: A/B testing platforms, metrics pipelines, recommendation experiments, fraud scoring, forecasting services",
  "data-engineer": "data platforms: streaming ingestion, CDC into a warehouse, batch ETL orchestration, data quality monitoring, lakehouse design",
  devops: "infrastructure: CI/CD systems, deployment orchestration, logging and metrics platforms, secrets management, multi-region failover",
  mobile: "mobile-first systems: offline sync, push notifications, media upload over flaky networks, feature flags for apps, chat",
  security: "security-critical systems: authentication and sessions, secrets management, audit logging, permission systems, abuse detection",
};

const LEVEL_GUIDE: Record<SysDesignLevel, string> = {
  junior: "junior: a small, well-scoped system; key points are fundamentals (clear requirements, a sensible high-level design, one simple deep dive).",
  mid: "mid-level: a realistic production system; key points include scaling a component, data modelling and at least one failure mode.",
  senior: "senior: a large system with a genuinely hard part (fan-out, consistency, hot spots, multi-region); key points include quantified trade-offs.",
};

const GenSchema = z.object({
  title: z.string().describe("'Design …', at most 8 words, e.g. 'Design a ride-sharing dispatch system'"),
  brief: z.string().describe("2–3 plain sentences: what to build and for whom. No solution hints."),
  constraints: z.array(z.string()).describe("2–4 short scale / constraint bullets with concrete numbers"),
  stages: z
    .array(
      z.object({
        stage: z.enum(SYS_DESIGN_STAGE_IDS as [SysDesignStageId, ...SysDesignStageId[]]),
        ask: z.string().describe("one guiding question for this stage, at most 22 words, that does not give away the answer"),
        points: z
          .array(
            z.object({
              text: z.string().describe("one specific, technically correct point a strong answer makes (one sentence)"),
              keywords: z.array(z.string()).describe("3–6 lowercase words or short phrases a candidate would write when making this point"),
            }),
          )
          .describe("3–4 key points"),
      }),
    )
    .describe("exactly one entry per stage: requirements, estimates, high_level, deep_dive, tradeoffs"),
  deepDives: z.array(z.string()).describe("3 follow-up deep-dive questions an interviewer would ask, one spoken sentence each"),
});

const SYSTEM = `You write system-design interview questions and their grading keys for a practice platform.
- The question is realistic and fits a 35–45 minute whiteboard interview. Name the product in plain words; no brand names needed.
- The brief says what to build, never how. Constraints are short bullets with concrete numbers (users, requests, data, latency).
- Stages: requirements → estimates → high_level → deep_dive → tradeoffs. Each stage gets one guiding question ("ask") and 3–4 key
  points. Key points are POSITIVE, specific and gradeable ("Uses per-chat sequence numbers for ordering"), never anti-patterns.
- Keywords are what a candidate would actually write in notes or on a diagram box when making the point: lowercase, 1–3 words,
  common synonyms included (e.g. "kafka", "queue", "event stream").
- Deep dives are the probing follow-ups a senior interviewer asks next.`;

function toStages(raw: z.infer<typeof GenSchema>["stages"]): SysDesignSpec["stages"] | null {
  const out = {} as SysDesignSpec["stages"];
  for (const id of SYS_DESIGN_STAGE_IDS) {
    const s = raw.find((x) => x.stage === id);
    if (!s) return null;
    const points = s.points
      .map((p) => ({
        text: p.text.trim(),
        keywords: [...new Set(p.keywords.map((k) => k.trim().toLowerCase()).filter((k) => k.length >= 2 && k.length <= 40))].slice(0, 8),
      }))
      .filter((p) => p.text.length >= 12 && p.text.length <= 220 && p.keywords.length >= 1)
      .slice(0, 5);
    if (points.length < 2) return null;
    const ask = s.ask.trim();
    const stage: StageSpec = { ask: ask.length >= 8 && ask.length <= 200 ? ask : GENERIC_STAGES[id].ask, points };
    out[id] = stage;
  }
  return out;
}

async function generateSpec(roleId: RoleId, level: SysDesignLevel, exclude: string[]): Promise<SysDesignSpec | null> {
  const preset = rolePreset(roleId);
  const t0 = Date.now();
  try {
    const raw = await timeboxed(GEN_TIMEOUT_MS, (signal) =>
      chatJSON({
        system: SYSTEM,
        prompt: [
          `Role: ${preset.label} (${preset.persona.emphasis}).`,
          `Good themes for this role: ${ROLE_THEMES[roleId]}.`,
          `Level: ${LEVEL_GUIDE[level]}`,
          `Stages: ${SYS_DESIGN_STAGES.map((s) => `${s.id} (${s.blurb})`).join("; ")}.`,
          exclude.length ? `Do not repeat these questions: ${exclude.slice(0, 30).join(" | ")}` : "",
        ]
          .filter(Boolean)
          .join("\n"),
        schema: GenSchema,
        name: "system_design_question",
        effort: "low",
        maxTokens: 4000,
        temperature: 0.8,
        signal,
      }),
    );
    const title = raw.title.trim().replace(/\.$/, "");
    if (title.length < 8 || title.length > 80 || !/^design\b/i.test(title)) throw new Error(`bad title "${clip(title, 80)}"`);
    const brief = raw.brief.trim();
    if (brief.length < 40 || brief.length > 600) throw new Error("bad brief");
    if (exclude.some((e) => e.toLowerCase() === title.toLowerCase())) throw new Error("repeated a seen question");
    const stages = toStages(raw.stages);
    if (!stages) throw new Error("incomplete stages");
    const deepDives = raw.deepDives.map((d) => d.trim()).filter((d) => d.length >= 12 && d.length <= 240).slice(0, 4);
    if (deepDives.length < 1) throw new Error("no deep dives");
    const spec: SysDesignSpec = {
      id: `gen-${nanoid(10)}`,
      title,
      brief,
      constraints: raw.constraints.map((c) => c.trim()).filter((c) => c.length >= 4 && c.length <= 140).slice(0, 5),
      level,
      roleIds: [roleId],
      source: "generated",
      stages,
      deepDives,
    };
    log(`system design generated in ${((Date.now() - t0) / 1000).toFixed(1)} s: "${spec.title}" (${roleId}, ${SYS_DESIGN_LEVELS[level]})`);
    return spec;
  } catch (err) {
    log(`system design generation failed after ${((Date.now() - t0) / 1000).toFixed(1)} s: ${clip(errorMessage(err), 200)}`);
    return null;
  }
}

/** A fresh question for the role: generated when possible, otherwise an unseen curated one. */
export async function newPrompt(
  userId: string,
  opts: { roleId: RoleId; level: SysDesignLevel; exclude: string[] },
): Promise<{ spec: SysDesignSpec; generated: boolean }> {
  if (llmEnabled() && takeBudget("genOther", userId)) {
    const spec = await generateSpec(opts.roleId, opts.level, opts.exclude);
    if (spec) {
      rememberPrompt(userId, spec);
      return { spec, generated: true };
    }
  }
  return { spec: pickCurated(opts.roleId, opts.level, opts.exclude), generated: false };
}
