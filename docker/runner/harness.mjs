// ProctorMind execution harness.
//
// Reads ONE job (JSON) from stdin, compiles the program once, then either runs it on every input
// sequentially ("run") or runs the growing-input benchmark ("bench"), and prints a single
// nonce-delimited JSON result on stdout.
//
// The same file is baked into the Docker image and used by the local (unsandboxed) fallback, so both
// modes share identical semantics. Expected outputs are never sent here — comparison happens on the
// host — so user code cannot read answers from inside the sandbox. The job arrives on stdin (not a
// mounted file) so hidden inputs are never on a filesystem the user program can read.
//
// No dependencies: runs on the image's Node 22 and on whatever Node the host server uses.

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const PROTOCOL_VERSION = 1;
const KB = 1024;
const MB = 1024 * KB;
const STDERR_KEEP = 64 * KB;
const COMPILE_OUTPUT_KEEP = 64 * KB;
/** A process writing more than this to stdout or stderr is killed ("output limit exceeded"). */
const DEFAULT_KILL_BYTES = 8 * MB;
/** After the process exits, wait at most this long for its pipes to close (grandchildren may hold them). */
const CLOSE_GRACE_MS = 300;
/** Process groups currently running, so a SIGTERM from the host can take them down too. */
const activeGroups = new Set();

const SIGNAL_HINTS = {
  SIGSEGV: "segmentation fault — invalid memory access or stack overflow",
  SIGBUS: "bus error — invalid memory access",
  SIGABRT: "aborted — failed assertion, uncaught exception or allocation failure",
  SIGFPE: "arithmetic error — e.g. integer division by zero",
  SIGKILL: "killed — most likely exceeded the memory limit",
  SIGILL: "illegal instruction",
};

function nowMs() {
  return Number(process.hrtime.bigint()) / 1e6;
}

function median(xs) {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function round1(x) {
  return Math.round(x * 10) / 10;
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

// ───────────────────────────── toolchains ─────────────────────────────

function stripJavaComments(code) {
  return code.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ");
}

/** Java needs the file named after its public class; accept `Main` or whatever class holds main(). */
function javaMainClass(code) {
  const src = stripJavaComments(code);
  const pub = /\bpublic\s+(?:(?:final|abstract|strictfp)\s+)*class\s+([A-Za-z_$][\w$]*)/.exec(src);
  if (pub) return pub[1];
  const mainAt = src.search(/\bstatic\s+(?:final\s+)?void\s+main\s*\(/);
  if (mainAt >= 0) {
    let found = null;
    const re = /\bclass\s+([A-Za-z_$][\w$]*)/g;
    let m;
    while ((m = re.exec(src)) && m.index < mainAt) found = m[1];
    if (found) return found;
  }
  return "Main";
}

/**
 * Commands per language. `limitAs` wraps a command in `ulimit -v` (address-space cap) — only for
 * runtimes that don't reserve huge virtual ranges (V8 and the JVM do, so they get heap flags instead).
 */
function toolchain(job) {
  const heapMb = Math.max(64, Math.floor(job.memoryMb / 2));
  const asKb = job.memoryMb * 2 * KB;
  const node = job.node || "node";
  const limitAs = (argv) => ["/bin/sh", "-c", `ulimit -v ${asKb} 2>/dev/null; exec "$@"`, "sh", ...argv];

  switch (job.language) {
    case "python":
      return {
        file: "main.py",
        compile: ["python3", "-B", "-m", "py_compile", "main.py"],
        run: limitAs(["python3", "-B", "main.py"]),
        trivial: ["python3", "-B", "-c", "pass"],
      };
    case "javascript":
      return {
        file: "main.js",
        compile: [node, "--check", "main.js"],
        run: [node, `--max-old-space-size=${heapMb}`, "main.js"],
        trivial: [node, "-e", "0"],
      };
    case "cpp":
      return {
        file: "main.cpp",
        compile: ["g++", "-O2", "-std=c++17", "-pipe", "-DONLINE_JUDGE", "-o", "main", "main.cpp"],
        run: limitAs(["./main"]),
        trivial: null,
      };
    case "java": {
      const cls = javaMainClass(job.code);
      const jvm = ["-Xshare:auto", "-XX:+UseSerialGC", "-XX:-UsePerfData"];
      return {
        file: `${cls}.java`,
        compile: [
          "javac",
          ...jvm.map((f) => `-J${f}`),
          "-J-XX:TieredStopAtLevel=1",
          `-J-Xmx${heapMb}m`,
          "-encoding",
          "UTF-8",
          "-nowarn",
          "-d",
          ".",
          `${cls}.java`,
        ],
        run: ["java", ...jvm, `-Xmx${heapMb}m`, "-Xss64m", "-cp", ".", cls],
        trivial: ["java", ...jvm, "-version"],
      };
    }
    default:
      throw new Error(`unsupported language: ${job.language}`);
  }
}

// ───────────────────────────── process execution ─────────────────────────────

/**
 * Spawn one process in its own process group, feed stdin, enforce a wall-clock limit and output caps.
 * Never throws; resolves with a status record. Wall time is measured from spawn to exit.
 */
function execProgram(argv, opts) {
  const { cwd, env, input, timeLimitMs, captureBytes } = opts;
  const killBytes = opts.killBytes ?? DEFAULT_KILL_BYTES;
  const stderrKeep = opts.stderrBytes ?? STDERR_KEEP;

  return new Promise((resolve) => {
    const started = nowMs();
    let child;
    try {
      child = spawn(argv[0], argv.slice(1), { cwd, env, detached: true, stdio: ["pipe", "pipe", "pipe"] });
    } catch (e) {
      resolve(spawnError(argv[0], e));
      return;
    }

    const out = [];
    const err = [];
    let outBytes = 0;
    let outKept = 0;
    let errBytes = 0;
    let errKept = 0;
    let timedOut = false;
    let outputLimit = false;
    let exited = null;
    let endedAt = null;
    let done = false;
    let graceTimer = null;

    const killGroup = () => {
      if (!child.pid) return;
      activeGroups.delete(child.pid);
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {
        try {
          child.kill("SIGKILL");
        } catch {
          /* already gone */
        }
      }
    };

    const finish = (spawnErr) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      clearTimeout(graceTimer);
      killGroup(); // reap anything the program left behind in its group
      child.stdout?.destroy();
      child.stderr?.destroy();
      if (spawnErr) {
        resolve(spawnError(argv[0], spawnErr));
        return;
      }
      const timeMs = round1((endedAt ?? nowMs()) - started);
      const stdout = Buffer.concat(out).toString("utf8");
      const stderr = Buffer.concat(err).toString("utf8");
      let status;
      let message = null;
      if (timedOut) {
        status = "timeout";
        message = `Time limit exceeded (${timeLimitMs} ms)`;
      } else if (outputLimit) {
        status = "output_limit";
        message = `Output limit exceeded (more than ${Math.round(killBytes / MB)} MB written)`;
      } else if (exited && exited.code === 0) {
        status = "ok";
      } else {
        status = "runtime_error";
        if (exited?.signal) {
          const hint = SIGNAL_HINTS[exited.signal];
          message = `Killed by ${exited.signal}${hint ? ` (${hint})` : ""}`;
        } else {
          message = `Exited with code ${exited?.code ?? "?"}`;
        }
      }
      resolve({
        status,
        exitCode: exited?.code ?? null,
        signal: exited?.signal ?? null,
        stdout,
        stdoutBytes: outBytes,
        stdoutTruncated: outBytes > outKept,
        stderr,
        stderrTruncated: errBytes > errKept,
        timeMs,
        message,
      });
    };

    child.on("error", (e) => finish(e));

    if (child.pid) {
      activeGroups.add(child.pid);
      // Make the user program the OOM killer's first choice instead of the harness.
      try {
        writeFileSync(`/proc/${child.pid}/oom_score_adj`, "1000");
      } catch {
        /* not linux or not permitted — harmless */
      }
    }

    const timer = setTimeout(() => {
      timedOut = true;
      endedAt = nowMs();
      killGroup();
    }, timeLimitMs);

    child.stdout.on("data", (chunk) => {
      outBytes += chunk.length;
      if (outKept < captureBytes) {
        const take = chunk.length <= captureBytes - outKept ? chunk : chunk.subarray(0, captureBytes - outKept);
        out.push(take);
        outKept += take.length;
      }
      if (outBytes > killBytes && !outputLimit) {
        outputLimit = true;
        endedAt = nowMs();
        killGroup();
      }
    });
    child.stderr.on("data", (chunk) => {
      errBytes += chunk.length;
      if (errKept < stderrKeep) {
        const take = chunk.length <= stderrKeep - errKept ? chunk : chunk.subarray(0, stderrKeep - errKept);
        err.push(take);
        errKept += take.length;
      }
      if (errBytes > killBytes && !outputLimit) {
        outputLimit = true;
        endedAt = nowMs();
        killGroup();
      }
    });

    child.stdin.on("error", () => {
      /* EPIPE: the program exited without reading all of its input — not an error for us */
    });
    if (input) child.stdin.end(input);
    else child.stdin.end();

    child.on("exit", (code, signal) => {
      if (endedAt === null) endedAt = nowMs();
      exited = { code, signal };
      // A grandchild might keep the pipes open forever; don't wait on it.
      graceTimer = setTimeout(() => finish(null), CLOSE_GRACE_MS);
    });
    child.on("close", () => {
      if (exited) finish(null);
    });
  });
}

function spawnError(cmd, e) {
  const code = e && typeof e === "object" && "code" in e ? e.code : null;
  return {
    status: "spawn_error",
    exitCode: null,
    signal: null,
    stdout: "",
    stdoutBytes: 0,
    stdoutTruncated: false,
    stderr: "",
    stderrTruncated: false,
    timeMs: 0,
    message: code === "ENOENT" ? `Toolchain not found: ${cmd}` : `Failed to start ${cmd}: ${String(e?.message ?? e)}`,
    missing: code === "ENOENT" ? cmd : null,
  };
}

// ───────────────────────────── tasks ─────────────────────────────

function cleanPaths(text, workDir) {
  if (!text) return text;
  return text.split(`${workDir}/`).join("").split(workDir).join(".");
}

function childEnv(job) {
  return {
    PATH: process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin",
    HOME: job.workDir,
    TMPDIR: job.workDir,
    LANG: "C.UTF-8",
    LC_ALL: "C.UTF-8",
    PYTHONIOENCODING: "utf-8",
    PYTHONDONTWRITEBYTECODE: "1",
    PYTHONHASHSEED: "0",
    CCACHE_DISABLE: "1",
  };
}

function publicRun(r, workDir) {
  return {
    status: r.status,
    exitCode: r.exitCode,
    signal: r.signal,
    stdout: r.stdout,
    stdoutBytes: r.stdoutBytes,
    stdoutTruncated: r.stdoutTruncated,
    stderr: cleanPaths(r.stderr, workDir),
    timeMs: r.timeMs,
    message: r.message,
  };
}

async function runTask(job, tc, env) {
  const task = job.task;
  // Small inputs first: if a slow solution burns the budget, the cheap tests still get a verdict.
  const order = task.runs.map((r, i) => i).sort((a, b) => task.runs[a].input.length - task.runs[b].input.length);
  const results = new Array(task.runs.length);
  const started = nowMs();
  for (const i of order) {
    const spec = task.runs[i];
    if (nowMs() - started >= task.budgetMs) {
      results[i] = {
        status: "skipped",
        exitCode: null,
        signal: null,
        stdout: "",
        stdoutBytes: 0,
        stdoutTruncated: false,
        stderr: "",
        timeMs: 0,
        message: "Not run: the time budget was used up by earlier tests",
      };
      continue;
    }
    const r = await execProgram(tc.run, {
      cwd: job.workDir,
      env,
      input: spec.input,
      timeLimitMs: spec.timeLimitMs,
      captureBytes: spec.captureBytes,
      killBytes: task.killBytes,
    });
    results[i] = publicRun(r, job.workDir);
    if (r.status === "spawn_error") {
      for (let k = 0; k < results.length; k++) if (!results[k]) results[k] = publicRun(r, job.workDir);
      break;
    }
  }
  return results;
}

async function benchTask(job, tc, env) {
  const task = job.task;
  const started = nowMs();
  const elapsed = () => nowMs() - started;
  const once = (argv, input, capMs) =>
    execProgram(argv, {
      cwd: job.workDir,
      env,
      input,
      timeLimitMs: capMs,
      captureBytes: 0,
      stderrBytes: 2 * KB,
      killBytes: 64 * MB,
    });

  const bench = { baseline: { source: null, times: [] }, points: [], stoppedBy: "done" };

  // Startup baseline: the user's own program on a trivial input (captures interpreter/JVM start and
  // class loading); fall back to the bare runtime when the trivial input makes the program fail.
  if (task.tiny !== null) {
    const times = [];
    for (let k = 0; k < 3; k++) {
      const r = await once(tc.run, task.tiny, task.tinyCapMs);
      if (r.status !== "ok") {
        times.length = 0;
        break;
      }
      times.push(r.timeMs);
    }
    if (times.length) bench.baseline = { source: "tiny", times };
  }
  if (bench.baseline.times.length === 0 && tc.trivial) {
    const times = [];
    for (let k = 0; k < 3; k++) {
      const r = await once(tc.trivial, "", task.tinyCapMs);
      if (r.status === "ok") times.push(r.timeMs);
    }
    if (times.length) bench.baseline = { source: "runtime", times };
  }
  const baseMs = median(bench.baseline.times) ?? 0;

  let lastMs = null;
  for (const size of task.sizes) {
    const remaining = task.budgetMs - elapsed();
    if (remaining < 200) {
      bench.stoppedBy = "budget";
      break;
    }
    // Extra (beyond the problem's own) sizes exist only to get above the noise floor.
    if (size.extra && lastMs !== null && lastMs - baseMs >= task.targetWorkMs) {
      bench.stoppedBy = "enough";
      break;
    }
    const capMs = Math.floor(Math.min(task.capMs, remaining));
    const first = await once(tc.run, size.input, capMs);
    if (first.status === "timeout") {
      bench.points.push({ n: size.n, status: "timeout", times: [], capMs });
      bench.stoppedBy = "timeout";
      break;
    }
    if (first.status !== "ok") {
      bench.points.push({
        n: size.n,
        status: "error",
        times: [],
        capMs,
        message: [first.message, cleanPaths(first.stderr, job.workDir).slice(0, 500)].filter(Boolean).join(": "),
      });
      bench.stoppedBy = "error";
      break;
    }
    const times = [first.timeMs];
    const reps = first.timeMs < task.repeatBelowMs / 4 ? 3 : first.timeMs < task.repeatBelowMs ? 2 : 1;
    while (times.length < reps && elapsed() + first.timeMs * 2 < task.budgetMs) {
      const again = await once(tc.run, size.input, Math.min(task.capMs, Math.max(1000, first.timeMs * 4)));
      if (again.status !== "ok") break;
      times.push(again.timeMs);
    }
    bench.points.push({ n: size.n, status: "ok", times, capMs });
    lastMs = median(times);
  }
  return bench;
}

// ───────────────────────────── main ─────────────────────────────

let nonce = "none";

function emit(result) {
  const body = JSON.stringify({ v: PROTOCOL_VERSION, ...result });
  process.stdout.write(`\n@@PM_RESULT_BEGIN ${nonce}@@\n${body}\n@@PM_RESULT_END ${nonce}@@\n`, () => {
    process.exit(0);
  });
}

/**
 * Inside the container only: kill every other process of this uid (anything that escaped its process
 * group with setsid) so nothing can write to the container's stdout after the result.
 */
function sweepSandbox(job) {
  if (job.sandbox !== "docker" || process.env.PM_IN_SANDBOX !== "1" || !existsSync("/.dockerenv")) return;
  for (let k = 0; k < 2; k++) {
    try {
      process.kill(-1, "SIGKILL");
    } catch {
      /* nothing left */
    }
  }
}

async function main() {
  const raw = await readStdin();
  let job;
  try {
    job = JSON.parse(raw);
  } catch {
    emit({ internalError: "harness: job is not valid JSON" });
    return;
  }
  if (typeof job.nonce === "string") nonce = job.nonce;
  if (job.v !== PROTOCOL_VERSION) {
    emit({ internalError: `harness: protocol mismatch (job v${job.v}, harness v${PROTOCOL_VERSION}) — rebuild the runner image` });
    return;
  }

  const tc = toolchain(job);
  mkdirSync(job.workDir, { recursive: true });
  writeFileSync(join(job.workDir, tc.file), job.code);
  const env = childEnv(job);

  const compileStarted = nowMs();
  const c = await execProgram(tc.compile, {
    cwd: job.workDir,
    env,
    input: null,
    timeLimitMs: job.compileTimeoutMs,
    captureBytes: COMPILE_OUTPUT_KEEP,
  });
  const compile = {
    ok: c.status === "ok",
    timeMs: round1(nowMs() - compileStarted),
    output: cleanPaths([c.stderr, c.stdout].filter(Boolean).join("\n").trim(), job.workDir),
    missing: c.missing ?? null,
  };
  if (c.status === "timeout") compile.output = `Compilation timed out after ${job.compileTimeoutMs} ms`;
  else if (c.status === "spawn_error") compile.output = c.message;
  else if (!compile.ok && !compile.output) compile.output = c.message ?? "Compilation failed";

  if (!compile.ok) {
    sweepSandbox(job);
    emit({ compile, runs: [], bench: null });
    return;
  }

  if (job.task.type === "run") {
    const runs = await runTask(job, tc, env);
    sweepSandbox(job);
    emit({ compile, runs, bench: null });
  } else {
    const bench = await benchTask(job, tc, env);
    sweepSandbox(job);
    emit({ compile, runs: [], bench });
  }
}

for (const sig of ["SIGTERM", "SIGINT"]) {
  process.on(sig, () => {
    for (const pid of activeGroups) {
      try {
        process.kill(-pid, "SIGKILL");
      } catch {
        /* gone */
      }
    }
    process.exit(143);
  });
}

main().catch((e) => {
  emit({ internalError: `harness crashed: ${e instanceof Error ? e.stack ?? e.message : String(e)}` });
});
