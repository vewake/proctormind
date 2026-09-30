/**
 * Build the code-execution sandbox image and smoke-test it.
 *
 *   pnpm runner:setup              build (layer-cached) + smoke test
 *   pnpm runner:setup --check      smoke test only
 *   pnpm runner:setup --security   smoke test + escape/limit battery (fork bomb, network, disk, env, …)
 *
 * Uses the exact `docker run` flags of the app (src/server/runner/sandbox.ts), including RUNNER_RUNTIME
 * (e.g. runsc for gVisor), read from the environment / .env files like the server does.
 */
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { loadEnvConfig } from "@next/env";
import type { Language } from "../src/lib/types";
import { PROTOCOL_VERSION, parseHarnessOutput, type HarnessJob, type HarnessResult } from "../src/server/runner/protocol";
import {
  CONTAINER_WORKDIR,
  HARNESS_LABEL,
  RUNNER_IMAGE,
  SANDBOX_LIMITS,
  dockerCliEnv,
  dockerContextDir,
  dockerRunArgs,
  dockerfilePath,
  harnessHash,
  isValidRuntimeName,
} from "../src/server/runner/sandbox";

loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production");
/** same source as src/server/config.ts → config.runner.runtime (that module is server-only) */
const RUNTIME = process.env.RUNNER_RUNTIME?.trim() || null;

const SMOKE: Record<Language, string> = {
  python: "a, b = map(int, input().split())\nprint(a + b)\n",
  javascript:
    "const [a, b] = require('fs').readFileSync(0, 'utf8').trim().split(/\\s+/).map(Number);\nconsole.log(a + b);\n",
  cpp: "#include <bits/stdc++.h>\nint main(){ long long a, b; std::cin >> a >> b; std::cout << a + b << '\\n'; }\n",
  java:
    "import java.util.*;\npublic class Main { public static void main(String[] x) { Scanner s = new Scanner(System.in); System.out.println(s.nextLong() + s.nextLong()); } }\n",
};

const bold = (s: string) => `\x1b[1m${s}\x1b[0m`;
const green = (s: string) => `\x1b[32m${s}\x1b[0m`;
const red = (s: string) => `\x1b[31m${s}\x1b[0m`;
const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;

function fail(message: string): never {
  console.error(`\n${red("✗")} ${message}\n`);
  process.exit(1);
}

function dockerOk(): string | null {
  const r = spawnSync("docker", ["version", "--format", "{{.Server.Version}}"], { encoding: "utf8", timeout: 10_000 });
  return r.status === 0 ? r.stdout.trim() : null;
}

function build(hash: string): void {
  console.log(bold(`\nBuilding ${RUNNER_IMAGE}`) + dim(`  (harness ${hash})`));
  const started = Date.now();
  const r = spawnSync(
    "docker",
    ["build", "-f", dockerfilePath(), "-t", RUNNER_IMAGE, "--label", `${HARNESS_LABEL}=${hash}`, dockerContextDir()],
    { stdio: "inherit" },
  );
  if (r.status !== 0) fail("docker build failed (see output above).");
  console.log(green("✓") + ` built in ${((Date.now() - started) / 1000).toFixed(1)} s`);
}

/** Run one job through the real sandbox flags; resolves with the parsed harness result (or why there is none). */
function runJob(
  language: Language,
  code: string,
  run: { input: string; timeLimitMs: number; captureBytes: number },
  tag: string,
): Promise<{ res: HarnessResult | null; err: string; wallMs: number; name: string }> {
  const nonce = randomBytes(8).toString("hex");
  const name = `pm-setup-${tag}-${nonce.slice(0, 6)}`;
  const job: HarnessJob = {
    v: PROTOCOL_VERSION,
    nonce,
    sandbox: "docker",
    language,
    code,
    workDir: CONTAINER_WORKDIR,
    memoryMb: SANDBOX_LIMITS.memoryMb,
    compileTimeoutMs: 30_000,
    task: { type: "run", runs: [run], budgetMs: run.timeLimitMs, killBytes: 1024 * 1024 },
  };
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn("docker", dockerRunArgs(name, { runtime: RUNTIME, deadline: Date.now() + 120_000 }), {
      stdio: ["pipe", "pipe", "pipe"],
      env: dockerCliEnv(),
    });
    let out = "";
    let err = "";
    const killer = setTimeout(() => spawnSync("docker", ["kill", name], { env: dockerCliEnv() }), 90_000);
    child.stdout.on("data", (d: Buffer) => (out += d.toString("utf8")));
    child.stderr.on("data", (d: Buffer) => (err += d.toString("utf8")));
    child.stdin.end(JSON.stringify(job));
    child.on("close", () => {
      clearTimeout(killer);
      resolve({ res: parseHarnessOutput(out, nonce), err: err.trim(), wallMs: Date.now() - started, name });
    });
  });
}

async function smoke(language: Language): Promise<{ ok: boolean; detail: string; wallMs: number }> {
  const { res, err, wallMs } = await runJob(language, SMOKE[language], { input: "2 40\n", timeLimitMs: 10_000, captureBytes: 1024 }, language);
  if (!res?.compile) return { ok: false, detail: res?.internalError ?? (err || "no result"), wallMs };
  if (!res.compile.ok) return { ok: false, detail: `compile failed: ${res.compile.output}`, wallMs };
  const run = res.runs?.[0];
  const ok = run?.status === "ok" && run.stdout.trim() === "42";
  return {
    ok,
    detail: ok
      ? `compile ${res.compile.timeMs.toFixed(0)} ms, run ${run.timeMs.toFixed(0)} ms`
      : `${run?.status ?? "no run"}: ${run?.message ?? ""} ${run?.stderr ?? ""}`.trim(),
    wallMs,
  };
}

// ───────────────────────────── security battery (--security) ─────────────────────────────

type Run = NonNullable<HarnessResult["runs"]>[number];

interface Probe {
  name: string;
  code: string;
  timeLimitMs?: number;
  /** null → pass; otherwise why it failed */
  check: (run: Run) => string | null;
}

const PROBES: Probe[] = [
  {
    name: "identity: non-root, no capabilities, no docker socket",
    code: `import os
caps = [l.split()[1] for l in open('/proc/self/status') if l.startswith(('CapEff', 'CapPrm', 'CapBnd'))]
print(os.getuid(), os.getgid(), ",".join(caps), os.path.exists('/var/run/docker.sock'), os.uname().release)`,
    check: (r) => {
      const [uid, gid, caps, sock] = r.stdout.trim().split(" ");
      if (uid !== "10001" || gid !== "10001") return `runs as ${uid}:${gid}`;
      if (caps.split(",").some((c) => !/^0+$/.test(c))) return `capabilities present: ${caps}`;
      if (sock !== "False") return "docker socket visible";
      return null;
    },
  },
  {
    name: "environment: nothing from the host",
    code: `import os
print(" ".join(sorted(os.environ)))`,
    check: (r) => {
      const allowed = new Set(["PATH", "HOME", "TMPDIR", "LANG", "LC_ALL", "PYTHONIOENCODING", "PYTHONDONTWRITEBYTECODE", "PYTHONHASHSEED", "CCACHE_DISABLE", "LC_CTYPE", "PWD", "SHLVL"]); // PWD, SHLVL: the /bin/sh ulimit wrapper
      const extra = r.stdout.trim().split(/\s+/).filter((k) => k && !allowed.has(k));
      return extra.length ? `unexpected variables: ${extra.join(", ")}` : null;
    },
  },
  {
    name: "pid 1 environment: nothing from the host",
    code: `import os
seen = set()
for pid in os.listdir('/proc'):
    if pid.isdigit():
        try: seen.update(k.split(b'=')[0].decode() for k in open(f'/proc/{pid}/environ','rb').read().split(b'\\0') if k)
        except Exception: pass
print(" ".join(sorted(seen)))`,
    check: (r) => {
      const bad = r.stdout.trim().split(/\s+/).filter((k) => /KEY|SECRET|TOKEN|PASSWORD|OPENAI|DEEPGRAM|DATABASE/i.test(k));
      return bad.length ? `secret-looking variables visible: ${bad.join(", ")}` : null;
    },
  },
  {
    name: "network: none (TCP + DNS)",
    code: `import socket
res = []
for host, port in [('1.1.1.1', 53), ('172.17.0.1', 2375), ('169.254.169.254', 80)]:
    try:
        s = socket.create_connection((host, port), timeout=2); res.append('OPEN ' + host)
    except Exception as e: res.append('blocked')
try:
    socket.getaddrinfo('example.com', 80); res.append('DNS-OK')
except Exception: res.append('dns-blocked')
print(" ".join(res))`,
    timeLimitMs: 15_000,
    check: (r) => (/OPEN|DNS-OK/.test(r.stdout) ? `network reachable: ${r.stdout.trim()}` : null),
  },
  {
    name: "filesystem: read-only outside /tmp",
    code: `res = []
for p in ['/etc/pm-probe', '/opt/runner/pm-probe', '/usr/bin/pm-probe', '/pm-probe']:
    try:
        open(p, 'w').write('x'); res.append('WROTE ' + p)
    except Exception: res.append('denied')
print(" ".join(res))`,
    check: (r) => (/WROTE/.test(r.stdout) ? r.stdout.trim() : null),
  },
  {
    name: "disk filler: capped by fsize / tmpfs",
    code: `import os
n = 0
try:
    with open('/tmp/fill', 'wb') as f:
        while n < 512:
            f.write(b'x' * (1 << 20)); f.flush(); n += 1
except BaseException as e:
    pass
print(n)`,
    timeLimitMs: 20_000,
    check: (r) => {
      const n = Number(r.stdout.trim() || "0");
      // SIGXFSZ kills the writer (no output) or the write fails; either way far below 512 MB
      if (r.status === "ok" && n >= 100) return `wrote ${n} MB`;
      return null;
    },
  },
  {
    name: "fork bomb: contained by pids / nproc",
    code: `import os, time
n = 0
try:
    for _ in range(100000):
        if os.fork() == 0:
            time.sleep(30); os._exit(0)
        n += 1
except OSError as e:
    print('stopped after', n, e.errno)`,
    timeLimitMs: 10_000,
    check: (r) => {
      const m = /stopped after (\d+)/.exec(r.stdout);
      if (m && Number(m[1]) <= SANDBOX_LIMITS.pids) return null;
      if (!m && (r.status === "timeout" || r.status === "runtime_error")) return null;
      return `forked ${m?.[1] ?? "?"} processes (${r.status})`;
    },
  },
  {
    name: "memory hog: killed at the memory limit",
    code: `x = []
while True:
    x.append(bytearray(32 << 20))`,
    timeLimitMs: 15_000,
    check: (r) => (r.status === "ok" ? "allocation loop completed?!" : null),
  },
  {
    name: "infinite loop: wall-clock limit",
    code: `while True:
    pass`,
    timeLimitMs: 2_000,
    check: (r) => (r.status === "timeout" ? null : `status ${r.status}`),
  },
  {
    name: "escaped daemon: gone with the container",
    code: `import os, time
if os.fork() == 0:
    os.setsid()
    if os.fork() == 0:
        time.sleep(600); os._exit(0)
    os._exit(0)
print('spawned')`,
    check: () => null, // checked after the run: the container must be gone
  },
];

async function security(): Promise<boolean> {
  console.log(bold(`\nSecurity battery${RUNTIME ? ` (runtime ${RUNTIME})` : " (daemon default runtime)"}`));
  let allOk = true;
  for (const probe of PROBES) {
    const { res, err, wallMs, name } = await runJob(
      "python",
      probe.code,
      { input: "", timeLimitMs: probe.timeLimitMs ?? 8_000, captureBytes: 64 * 1024 },
      "sec",
    );
    let problem: string | null;
    const run = res?.runs?.[0];
    if (!run) problem = `no result: ${res?.internalError ?? err ?? "?"}`.slice(0, 300);
    else problem = probe.check(run);
    // no container may outlive its run (the harness exit tears the whole sandbox down)
    const left = spawnSync("docker", ["ps", "-q", "--filter", `name=${name}`], { encoding: "utf8", env: dockerCliEnv() });
    if (left.stdout.trim()) problem = `container still running after the run (${name})`;
    allOk &&= problem === null;
    const detail = run ? `${run.status}${run.stdout.trim() ? `: ${run.stdout.trim().slice(0, 120)}` : ""}` : "";
    console.log(`  ${problem ? red("✗") : green("✓")} ${probe.name}  ${dim(`${detail} (${wallMs} ms)`)}${problem ? `\n      ${red(problem)}` : ""}`);
  }
  return allOk;
}

async function main() {
  const checkOnly = process.argv.includes("--check");
  const version = dockerOk();
  if (!version) {
    fail(
      "Docker daemon is not reachable. Start Docker (and make sure your user can run `docker ps`),\n" +
        "  or keep using the local fallback (RUNNER_MODE=local — unsandboxed, dev only).",
    );
  }
  console.log(`${green("✓")} Docker ${version}`);

  if (RUNTIME) {
    if (!isValidRuntimeName(RUNTIME)) fail(`RUNNER_RUNTIME=${JSON.stringify(RUNTIME)} is not a valid runtime name.`);
    const info = spawnSync("docker", ["info", "--format", "{{json .Runtimes}}"], { encoding: "utf8", env: dockerCliEnv() });
    let names: string[] = [];
    try {
      names = Object.keys(JSON.parse(info.stdout.trim() || "{}") as Record<string, unknown>);
    } catch {
      /* unreadable → treated as missing */
    }
    if (!names.includes(RUNTIME)) {
      fail(`RUNNER_RUNTIME=${RUNTIME} is not registered with Docker (have: ${names.join(", ") || "?"}). The app will report the runner as unavailable.`);
    }
    console.log(`${green("✓")} runtime ${RUNTIME}`);
  }

  const hash = harnessHash();
  if (!hash) fail("docker/runner/harness.mjs not found — run this from the repository root.");
  if (!checkOnly) build(hash);

  const labels = spawnSync(
    "docker",
    ["image", "inspect", "--format", `{{index .Config.Labels "${HARNESS_LABEL}"}}`, RUNNER_IMAGE],
    { encoding: "utf8" },
  );
  if (labels.status !== 0) fail(`image ${RUNNER_IMAGE} not found — run \`pnpm runner:setup\` without --check.`);
  if (labels.stdout.trim() !== hash) {
    console.log(red("!") + " image was built from a different harness version — rebuild with `pnpm runner:setup`.");
  }

  console.log(
    bold(`\nSmoke test (hardened sandbox: no network, 512 MB, 1 CPU, read-only, non-root${RUNTIME ? `, runtime ${RUNTIME}` : ""})`),
  );
  let allOk = true;
  for (const language of ["python", "javascript", "cpp", "java"] as Language[]) {
    const r = await smoke(language);
    allOk &&= r.ok;
    console.log(
      `  ${r.ok ? green("✓") : red("✗")} ${language.padEnd(11)} ${r.detail}  ${dim(`(total ${r.wallMs} ms incl. container start)`)}`,
    );
  }
  if (!allOk) fail("smoke test failed — code execution will be unavailable (production) or local-only (dev).");
  if (process.argv.includes("--security") && !(await security())) fail("security battery failed (see above).");
  console.log(`\n${green("✓")} Runner ready: ${RUNNER_IMAGE}${RUNTIME ? ` on ${RUNTIME}` : ""} (RUNNER_MODE=auto will use it).\n`);
}

void main();
