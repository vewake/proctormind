import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

// Sandbox constants shared by the runner and scripts/runner-setup.ts (so no "server-only" here).

export const RUNNER_IMAGE = "proctormind-runner:latest";
/** image label holding the sha256 of the baked-in harness, to detect a stale image */
export const HARNESS_LABEL = "proctormind.harness";
export const CONTAINER_WORKDIR = "/tmp/work";

export const SANDBOX_LIMITS = {
  memoryMb: 512,
  cpus: 1,
  pids: 128,
  tmpfsMb: 64,
  uid: 10001,
  /** open files per process */
  nofile: 256,
  /**
   * processes + threads for uid 10001. Under runc RLIMIT_NPROC counts every process of that uid on the host,
   * so this must cover two concurrent containers (2 × pids); the per-container cap is `pids`. Under gVisor it
   * is enforced by the sandbox kernel and is the fork-bomb backstop.
   */
  nproc: 512,
  /** largest file a program may write (bytes); the tmpfs caps the total at tmpfsMb */
  fsizeBytes: 64 * 1024 * 1024,
} as const;

/** Label carrying the epoch-ms deadline after which a still-running sandbox container is reaped. */
export const DEADLINE_LABEL = "proctormind.deadline";

/** OCI runtime names Docker accepts (e.g. "runsc", "runsc-kvm", "io.containerd.runc.v2"). */
const RUNTIME_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

export function isValidRuntimeName(runtime: string): boolean {
  return RUNTIME_NAME.test(runtime);
}

export function dockerContextDir(root = process.cwd()): string {
  return path.join(root, "docker");
}

export function dockerfilePath(root = process.cwd()): string {
  return path.join(root, "docker", "runner.Dockerfile");
}

export function harnessPath(root = process.cwd()): string {
  return path.join(root, "docker", "runner", "harness.mjs");
}

/** Short content hash of the harness on disk (null when the file is missing). */
export function harnessHash(root = process.cwd()): string | null {
  try {
    return createHash("sha256").update(readFileSync(harnessPath(root))).digest("hex").slice(0, 16);
  } catch {
    return null;
  }
}

/**
 * `docker run` arguments for one execution. The job is piped to the harness on stdin, so nothing
 * from the host filesystem is mounted and user code is never part of any command line.
 *
 * Isolation: no network; read-only rootfs plus a small tmpfs at /tmp (exec allowed: compiled binaries run
 * from it); all capabilities
 * dropped + no-new-privileges; non-root uid; private IPC/UTS/PID namespaces (Docker's defaults, IPC made
 * explicit); memory (no swap), CPU, pid, open-file, process and file-size limits; no log driver; only
 * PM_IN_SANDBOX in the environment (nothing from the host env is forwarded). `runtime` (e.g. "runsc" for
 * gVisor) adds a user-space kernel between the program and the host.
 */
export function dockerRunArgs(containerName: string, opts: { runtime?: string | null; deadline?: number } = {}): string[] {
  const { memoryMb, cpus, pids, tmpfsMb, uid, nofile, nproc, fsizeBytes } = SANDBOX_LIMITS;
  const runtime = opts.runtime ?? null;
  if (runtime !== null && !isValidRuntimeName(runtime)) throw new Error(`invalid RUNNER_RUNTIME: ${JSON.stringify(runtime)}`);
  return [
    "run",
    "--rm",
    "-i",
    "--pull",
    "never",
    ...(runtime ? ["--runtime", runtime] : []),
    "--name",
    containerName,
    "--label",
    "proctormind.runner=1",
    ...(opts.deadline ? ["--label", `${DEADLINE_LABEL}=${Math.round(opts.deadline)}`] : []),
    "--network",
    "none",
    "--ipc",
    "private",
    "--hostname",
    "sandbox",
    "--memory",
    `${memoryMb}m`,
    "--memory-swap",
    `${memoryMb}m`,
    "--cpus",
    String(cpus),
    "--pids-limit",
    String(pids),
    "--read-only",
    "--tmpfs",
    `/tmp:rw,exec,nosuid,nodev,size=${tmpfsMb}m,mode=1777`,
    "--cap-drop",
    "ALL",
    "--security-opt",
    "no-new-privileges",
    "--user",
    `${uid}:${uid}`,
    "--init",
    "--ulimit",
    `nofile=${nofile}:${nofile}`,
    "--ulimit",
    `nproc=${nproc}:${nproc}`,
    "--ulimit",
    `fsize=${fsizeBytes}:${fsizeBytes}`,
    "--ulimit",
    "core=0",
    "--log-driver",
    "none",
    "--env",
    "PM_IN_SANDBOX=1",
    RUNNER_IMAGE,
  ];
}

/**
 * Environment for the `docker` CLI itself: just what it needs to find the daemon. Keeps API keys and other
 * server secrets out of the CLI process (they would never reach the container anyway — only explicit
 * `--env` values do — but a bare `--env NAME` added later would silently forward the host's value).
 */
export function dockerCliEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const keep = ["PATH", "HOME", "DOCKER_HOST", "DOCKER_CONFIG", "DOCKER_CONTEXT", "DOCKER_CERT_PATH", "DOCKER_TLS_VERIFY", "XDG_RUNTIME_DIR"];
  const out: Record<string, string> = {};
  for (const k of keep) {
    const v = env[k];
    if (v !== undefined) out[k] = v;
  }
  return out as NodeJS.ProcessEnv;
}
