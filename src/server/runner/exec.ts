import "server-only";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { config } from "@/server/config";
import { getRunnerStatus, invalidateRunnerStatus, runnerGlobals, warnOnce } from "./mode";
import { runCommand } from "./proc";
import { PROTOCOL_VERSION, parseHarnessOutput, type HarnessJob, type HarnessResult } from "./protocol";
import { CONTAINER_WORKDIR, SANDBOX_LIMITS, dockerCliEnv, dockerRunArgs, harnessPath } from "./sandbox";

/** What callers describe; the executor fills in nonce, sandbox, workDir and limits. */
export type JobInput = Pick<HarnessJob, "language" | "code" | "compileTimeoutMs" | "task">;

export interface ExecOutcome {
  sandbox: "docker" | "local";
  /** null on infrastructure failure — `error` says why */
  result: HarnessResult | null;
  error: string | null;
  /** host wall time of the execution itself (container start → result), excluding queueing */
  wallMs: number;
  queuedMs: number;
}

interface RawOutcome {
  sandbox: "docker" | "local";
  result: HarnessResult | null;
  error: string | null;
  wallMs: number;
  /** docker itself failed (daemon gone, image missing): worth falling back to local in auto mode */
  infraFailure: boolean;
}

const MAX_HOST_STDOUT = 96 * 1024 * 1024;

function hostTimeoutMs(job: JobInput, sandbox: "docker" | "local"): number {
  const startup = sandbox === "docker" ? 15_000 : 5_000;
  const t = job.task;
  const work =
    t.type === "run"
      ? t.budgetMs + Math.max(0, ...t.runs.map((r) => r.timeLimitMs))
      : t.budgetMs + t.capMs + 4 * t.tinyCapMs;
  return startup + job.compileTimeoutMs + work;
}

interface SpawnedHarness {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  overflow: boolean;
  spawnError: string | null;
  wallMs: number;
}

/** Start the harness (via `docker run` or directly), pipe the job in, collect its stdout. */
function spawnHarness(
  cmd: string,
  args: string[],
  job: HarnessJob,
  opts: { cwd?: string; env: NodeJS.ProcessEnv; detached: boolean; timeoutMs: number; onTimeout: (pid: number | undefined) => void },
): Promise<SpawnedHarness> {
  return new Promise((resolve) => {
    const started = Date.now();
    const out: Buffer[] = [];
    let outBytes = 0;
    let stderr = "";
    let timedOut = false;
    let overflow = false;
    let settled = false;

    const child = spawn(cmd, args, {
      cwd: opts.cwd,
      env: opts.env,
      detached: opts.detached,
      stdio: ["pipe", "pipe", "pipe"],
    });
    const finish = (code: number | null, spawnError: string | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        code,
        stdout: Buffer.concat(out).toString("utf8"),
        stderr,
        timedOut,
        overflow,
        spawnError,
        wallMs: Date.now() - started,
      });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      opts.onTimeout(child.pid);
    }, opts.timeoutMs);

    child.on("error", (e) => finish(null, e.message));
    child.stdout.on("data", (d: Buffer) => {
      outBytes += d.length;
      if (outBytes <= MAX_HOST_STDOUT) out.push(d);
      else if (!overflow) {
        overflow = true;
        opts.onTimeout(child.pid);
      }
    });
    child.stderr.on("data", (d: Buffer) => {
      if (stderr.length < 16 * 1024) stderr += d.toString("utf8");
    });
    child.stdin.on("error", () => {
      /* harness/docker died before reading the whole job; reported via the exit status */
    });
    child.stdin.end(JSON.stringify(job));
    child.on("close", (code) => finish(code, null));
  });
}

function describeFailure(h: SpawnedHarness, label: string, overallMs: number): string {
  if (h.timedOut) return `Execution exceeded the overall limit (${Math.round(overallMs / 1000)} s) and was stopped.`;
  if (h.overflow) return "The sandbox produced too much output and was stopped.";
  if (h.spawnError) return `${label} could not be started: ${h.spawnError}`;
  if (h.code === 137) return "The sandbox was killed (out of memory).";
  const detail = h.stderr.trim().split("\n").slice(-3).join(" ").slice(0, 400);
  return `${label} returned no result (exit ${h.code ?? "?"})${detail ? `: ${detail}` : ""}`;
}

/** Failures whose detail is host plumbing (docker stderr, spawn errors): logged, not shown, in production. */
function publicFailure(h: SpawnedHarness, detail: string): string {
  if (!config.production || h.timedOut || h.overflow || h.code === 137) return detail;
  console.error(`[runner] sandbox failure: ${detail}`);
  return "The code runner failed. Please try again in a moment.";
}

function interpret(h: SpawnedHarness, nonce: string, label: string, overallMs: number) {
  const result = parseHarnessOutput(h.stdout, nonce);
  if (result && !result.internalError) return { result, error: null };
  if (result?.internalError) return { result: null, error: publicFailure(h, result.internalError) };
  return { result: null, error: publicFailure(h, describeFailure(h, label, overallMs)) };
}

async function runInDocker(input: JobInput): Promise<RawOutcome> {
  const nonce = randomBytes(12).toString("hex");
  const name = `pm-run-${randomBytes(6).toString("hex")}`;
  const job: HarnessJob = {
    ...input,
    v: PROTOCOL_VERSION,
    nonce,
    sandbox: "docker",
    workDir: CONTAINER_WORKDIR,
    memoryMb: SANDBOX_LIMITS.memoryMb,
  };
  const timeoutMs = hostTimeoutMs(input, "docker");
  // the deadline label lets the reaper (mode.ts) kill the container if this process never gets to
  const args = dockerRunArgs(name, { runtime: config.runner.runtime, deadline: Date.now() + timeoutMs });
  const h = await spawnHarness("docker", args, job, {
    env: dockerCliEnv(),
    detached: false,
    timeoutMs,
    onTimeout: (pid) => {
      // Killing the CLI would leave the container running; kill the container by name.
      void runCommand("docker", ["kill", name], 10_000, dockerCliEnv()).finally(() => {
        if (pid) {
          try {
            process.kill(pid, "SIGKILL");
          } catch {
            /* exited */
          }
        }
      });
    },
  });
  const { result, error } = interpret(h, nonce, "Docker sandbox", timeoutMs);
  // 125: docker could not create/start the container; 126/127: entrypoint missing (broken image).
  const infraFailure =
    !result && !h.timedOut && (h.spawnError !== null || h.code === 125 || h.code === 126 || h.code === 127);
  return { sandbox: "docker", result, error, wallMs: h.wallMs, infraFailure };
}

async function runLocally(input: JobInput): Promise<RawOutcome> {
  // Defense in depth: mode detection never picks local in production, but never run unsandboxed there anyway.
  if (config.production) {
    return { sandbox: "local", result: null, error: "Code execution is unavailable.", wallMs: 0, infraFailure: false };
  }
  const nonce = randomBytes(12).toString("hex");
  const workDir = await mkdtemp(path.join(os.tmpdir(), "pm-run-"));
  const job: HarnessJob = {
    ...input,
    v: PROTOCOL_VERSION,
    nonce,
    sandbox: "local",
    workDir,
    memoryMb: SANDBOX_LIMITS.memoryMb,
    node: process.execPath,
  };
  const timeoutMs = hostTimeoutMs(input, "local");
  // Minimal environment: never hand server secrets (API keys) to candidate code.
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: process.env.NODE_ENV,
    PATH: process.env.PATH,
    HOME: workDir,
    LANG: "C.UTF-8",
    ...(process.env.JAVA_HOME ? { JAVA_HOME: process.env.JAVA_HOME } : {}),
  };
  try {
    const h = await spawnHarness(process.execPath, [harnessPath()], job, {
      cwd: workDir,
      env,
      detached: true,
      timeoutMs,
      onTimeout: (pid) => {
        if (!pid) return;
        // SIGTERM first so the harness can kill the program's own process group, then the hammer.
        try {
          process.kill(-pid, "SIGTERM");
        } catch {
          /* gone */
        }
        setTimeout(() => {
          try {
            process.kill(-pid, "SIGKILL");
          } catch {
            /* gone */
          }
        }, 1000).unref();
      },
    });
    const { result, error } = interpret(h, nonce, "Local runner", timeoutMs);
    return { sandbox: "local", result, error, wallMs: h.wallMs, infraFailure: false };
  } finally {
    await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

/** Run one harness job under the concurrency limit in the best available sandbox. Never throws. */
export async function executeJob(input: JobInput): Promise<ExecOutcome> {
  try {
    return await execute(input);
  } catch (e) {
    return {
      sandbox: "local",
      result: null,
      error: `Runner failure: ${e instanceof Error ? e.message : String(e)}`,
      wallMs: 0,
      queuedMs: 0,
    };
  }
}

function toOutcome(raw: RawOutcome, queuedMs: number): ExecOutcome {
  return { sandbox: raw.sandbox, result: raw.result, error: raw.error, wallMs: raw.wallMs, queuedMs };
}

async function execute(input: JobInput): Promise<ExecOutcome> {
  const status = await getRunnerStatus();
  if (status.mode === "unavailable") {
    return {
      sandbox: "local",
      result: null,
      // the reason (paths, setup hints) is logged by mode.ts; production users get the short version
      error: config.production ? "Code execution is temporarily unavailable." : `Code execution is unavailable: ${status.reason}`,
      wallMs: 0,
      queuedMs: 0,
    };
  }

  const queuedAt = Date.now();
  let release: () => void;
  try {
    release = await runnerGlobals().semaphore.acquire();
  } catch (e) {
    return {
      sandbox: status.mode,
      result: null,
      error: e instanceof Error ? e.message : String(e),
      wallMs: 0,
      queuedMs: Date.now() - queuedAt,
    };
  }
  const queuedMs = Date.now() - queuedAt;

  try {
    if (status.mode === "local") return toOutcome(await runLocally(input), queuedMs);

    const docker = await runInDocker(input);
    if (docker.infraFailure) {
      invalidateRunnerStatus();
      if (config.runner.mode === "auto" && !config.production && !config.runner.runtime) {
        const again = await getRunnerStatus();
        if (again.mode === "local") {
          warnOnce("docker-failed", `[runner] Docker execution failed (${docker.error}); falling back to local mode.`);
          return toOutcome(await runLocally(input), queuedMs);
        }
      }
    }
    return toOutcome(docker, queuedMs);
  } finally {
    release();
  }
}
