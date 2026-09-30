import "server-only";
import { existsSync } from "node:fs";
import { config } from "@/server/config";
import type { Language } from "@/lib/types";
import { runCommand } from "./proc";
import { DEADLINE_LABEL, HARNESS_LABEL, RUNNER_IMAGE, dockerCliEnv, harnessHash, harnessPath, isValidRuntimeName } from "./sandbox";
import { Semaphore } from "./semaphore";

export type RunnerMode = "docker" | "local" | "unavailable";

export interface RunnerStatus {
  mode: RunnerMode;
  configured: "docker" | "local" | "auto";
  docker: {
    daemon: boolean;
    version: string | null;
    image: boolean;
    imageCurrent: boolean | null;
    /** RUNNER_RUNTIME (null → daemon default) and whether the daemon has it registered */
    runtime: string | null;
    runtimeOk: boolean;
  };
  /** per-language local toolchain availability; null when not probed (docker was usable) */
  local: Record<Language, boolean> | null;
  reason: string;
  checkedAt: string;
}

const CACHE_TTL_MS = 30_000;
const MAX_CONCURRENT = 2;
const MAX_QUEUE = 32;

interface RunnerGlobals {
  status: { value: RunnerStatus; at: number } | null;
  inflight: Promise<RunnerStatus> | null;
  warned: Set<string>;
  semaphore: Semaphore;
}

// Kept on globalThis: Next can instantiate this module more than once (route bundles, HMR), and the
// concurrency limit / cache / "warned once" flags must be process-wide.
const g = globalThis as typeof globalThis & { __proctormindRunner?: RunnerGlobals };

export function runnerGlobals(): RunnerGlobals {
  g.__proctormindRunner ??= {
    status: null,
    inflight: null,
    warned: new Set(),
    semaphore: new Semaphore(MAX_CONCURRENT, MAX_QUEUE),
  };
  return g.__proctormindRunner;
}

export function warnOnce(key: string, message: string): void {
  const { warned } = runnerGlobals();
  if (warned.has(key)) return;
  warned.add(key);
  console.warn(message);
}

/** Runtimes the daemon has registered (`docker info` → .Runtimes keys); null when it can't be read. */
async function dockerRuntimes(): Promise<string[] | null> {
  const r = await runCommand("docker", ["info", "--format", "{{json .Runtimes}}"], 6000, dockerCliEnv());
  if (r.code !== 0) return null;
  try {
    return Object.keys(JSON.parse(r.stdout.trim() || "{}") as Record<string, unknown>);
  } catch {
    return null;
  }
}

async function probeDocker(): Promise<RunnerStatus["docker"]> {
  const runtime = config.runner.runtime;
  const version = await runCommand("docker", ["version", "--format", "{{.Server.Version}}"], 4000, dockerCliEnv());
  if (version.code !== 0) return { daemon: false, version: null, image: false, imageCurrent: null, runtime, runtimeOk: false };
  const [inspect, runtimes] = await Promise.all([
    runCommand(
      "docker",
      ["image", "inspect", "--format", `{{index .Config.Labels "${HARNESS_LABEL}"}}`, RUNNER_IMAGE],
      4000,
      dockerCliEnv(),
    ),
    runtime ? dockerRuntimes() : Promise.resolve(null),
  ]);
  const image = inspect.code === 0;
  const want = harnessHash();
  const have = inspect.stdout.trim();
  return {
    daemon: true,
    version: version.stdout.trim() || null,
    image,
    imageCurrent: image && want ? have === want : null,
    runtime,
    runtimeOk: runtime === null || (isValidRuntimeName(runtime) && (runtimes ?? []).includes(runtime)),
  };
}

/**
 * Kill sandbox containers still running past their deadline (label set by exec.ts): e.g. left behind when
 * the server restarted mid-run or a `docker kill` was lost. Fire-and-forget, runs with each status probe.
 */
async function reapStaleContainers(): Promise<void> {
  const ps = await runCommand(
    "docker",
    ["ps", "--filter", "label=proctormind.runner=1", "--format", `{{.ID}} {{.Label "${DEADLINE_LABEL}"}}`],
    6000,
    dockerCliEnv(),
  );
  if (ps.code !== 0) return;
  const now = Date.now();
  const stale = ps.stdout
    .split("\n")
    .map((line) => line.trim().split(/\s+/))
    .filter(([id, deadline]) => /^[0-9a-f]{6,64}$/.test(id ?? "") && Number(deadline) > 0 && Number(deadline) + 30_000 < now)
    .map(([id]) => id);
  if (stale.length === 0) return;
  console.warn(`[runner] killing ${stale.length} sandbox container(s) past their deadline`);
  await runCommand("docker", ["kill", ...stale], 15_000, dockerCliEnv());
}

async function probeLocal(): Promise<Record<Language, boolean>> {
  const ok = async (cmd: string, args: string[]) => (await runCommand(cmd, args, 5000)).code === 0;
  const [python, gpp, javac, java] = await Promise.all([
    ok("python3", ["--version"]),
    ok("g++", ["--version"]),
    ok("javac", ["-version"]),
    ok("java", ["-version"]),
  ]);
  // JavaScript runs on the server's own node binary.
  return { python, javascript: true, cpp: gpp, java: javac && java };
}

function unavailable(configured: RunnerStatus["configured"], docker: RunnerStatus["docker"], local: RunnerStatus["local"], reason: string, checkedAt: string): RunnerStatus {
  warnOnce(`unavailable:${reason}`, `[runner] Code execution UNAVAILABLE: ${reason}`);
  return { mode: "unavailable", configured, docker, local, reason, checkedAt };
}

async function detect(): Promise<RunnerStatus> {
  const configured = config.runner.mode;
  const checkedAt = new Date().toISOString();
  const noDocker: RunnerStatus["docker"] = {
    daemon: false,
    version: null,
    image: false,
    imageCurrent: null,
    runtime: config.runner.runtime,
    runtimeOk: false,
  };

  // Production never runs candidate code unsandboxed — RUNNER_MODE=local is refused outright.
  if (configured === "local" && config.production) {
    return unavailable(configured, noDocker, null, "RUNNER_MODE=local is not allowed in production (unsandboxed)", checkedAt);
  }

  const docker = configured === "local" ? noDocker : await probeDocker();
  if (docker.daemon) void reapStaleContainers().catch(() => undefined);

  // An explicit RUNNER_RUNTIME (e.g. gVisor's runsc) is a requirement, never silently replaced by runc.
  if (configured !== "local" && docker.daemon && !docker.runtimeOk) {
    return unavailable(
      configured,
      docker,
      null,
      `RUNNER_RUNTIME=${docker.runtime} is not a registered Docker runtime (see \`docker info\` → Runtimes)`,
      checkedAt,
    );
  }

  if (configured !== "local" && docker.daemon && docker.image) {
    if (docker.imageCurrent === false) {
      warnOnce(
        "image-stale",
        "[runner] The proctormind-runner image was built from an older harness — run `pnpm runner:setup` to rebuild it.",
      );
    }
    const via = docker.runtime ? ` (runtime ${docker.runtime})` : "";
    return { mode: "docker", configured, docker, local: null, reason: `docker sandbox ready${via}`, checkedAt };
  }

  if (configured === "docker" || config.production || config.runner.runtime) {
    const reason = docker.daemon
      ? `Docker image ${RUNNER_IMAGE} is missing — run \`pnpm runner:setup\``
      : "the Docker daemon is not reachable";
    return unavailable(configured, docker, null, reason, checkedAt);
  }

  if (docker.daemon && !docker.image) {
    warnOnce(
      "image-missing",
      `[runner] Docker is running but image ${RUNNER_IMAGE} is missing — run \`pnpm runner:setup\` to enable the sandbox.`,
    );
  }

  const local = await probeLocal();
  const anyToolchain = Object.values(local).some(Boolean);
  if (!existsSync(harnessPath()) || !anyToolchain) {
    const reason = !existsSync(harnessPath())
      ? `runner harness not found at ${harnessPath()}`
      : "no local toolchains found";
    return unavailable(configured, docker, local, reason, checkedAt);
  }

  const missing = (Object.keys(local) as Language[]).filter((l) => !local[l]);
  const rule = "=".repeat(80);
  warnOnce(
    "local-mode",
    [
      "",
      rule,
      "[runner] WARNING: LOCAL MODE — candidate code runs UNSANDBOXED on this machine.",
      "[runner] Development only (refused when NODE_ENV=production). Run `pnpm runner:setup` (Docker) for the real sandbox.",
      ...(missing.length ? [`[runner] Missing local toolchains: ${missing.join(", ")}`] : []),
      rule,
      "",
    ].join("\n"),
  );
  const reason = docker.daemon ? "docker image missing — local fallback" : "docker unavailable — local fallback";
  return { mode: "local", configured, docker, local, reason, checkedAt };
}

/** Detailed runner status (cached ~30 s, concurrent callers share one probe). */
export async function getRunnerStatus(): Promise<RunnerStatus> {
  const s = runnerGlobals();
  if (s.status && Date.now() - s.status.at < CACHE_TTL_MS) return s.status.value;
  if (!s.inflight) {
    s.inflight = detect()
      .then((value) => {
        s.status = { value, at: Date.now() };
        return value;
      })
      .finally(() => {
        s.inflight = null;
      });
  }
  return s.inflight;
}

/** Forget the cached status (e.g. docker failed mid-request). */
export function invalidateRunnerStatus(): void {
  runnerGlobals().status = null;
}

export async function getRunnerMode(): Promise<RunnerMode> {
  return (await getRunnerStatus()).mode;
}
