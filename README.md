# ProctorMind

**The online assessment that listens.** A voice-first, two-way online assessment and interview-practice platform:
the familiar OA format (aptitude, CS fundamentals, coding in a real editor), plus a live voice interviewer who talks
with you while you solve — asking you to explain your approach, challenging reasoning that doesn't match your code,
and probing complexity and trade-offs.

- **Resume-conditioned questions** — your resume is parsed into a skill/tag profile; questions are chosen by tag
  similarity and coding problems are reframed around your own projects (I/O untouched).
- **Adaptive difficulty** — 2PL Item Response Theory with EAP ability estimation picks each next item at your level.
- **Real code execution** — Docker sandbox (no network, CPU/memory/pid limits) for Python, JavaScript, C++ and Java,
  hidden tests, and empirical time-complexity detection from runtime vs. input size.
- **Live voice interviewer** — Deepgram streaming speech-to-text and Aura text-to-speech, plus any LLM behind an
  OpenAI-compatible API that sees your code, test runs and the conversation, with barge-in support.
- **Understanding score** — combines code signals, explanation-vs-code consistency of what you said, and
  paralinguistic voice confidence (pace, pauses, fillers, pitch) into one report.
- **Integrity signals** — tab switches, large pastes, optional webcam checks via a vision model.

## Quick start

```bash
pnpm install
cp .env.example .env.local      # optional: OPENAI_BASE_URL / OPENAI_API_KEY / LLM_MODEL (any OpenAI-compatible API), DEEPGRAM_API_KEY
pnpm runner:setup               # builds the sandbox image (needs Docker); without it code runs locally, unsandboxed
pnpm dev                        # http://localhost:3000
```

Everything degrades gracefully: without an LLM key the interviewer is scripted and resumes are parsed heuristically;
without Deepgram the browser's Web Speech API is used; without a microphone you can type.

## How it fits together

See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for module ownership, API contracts and data flow.

| Layer | Tech |
|---|---|
| App | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, custom Node server for the STT WebSocket relay |
| Data | SQLite (better-sqlite3) + Drizzle ORM, migrations in `drizzle/` |
| AI | Any OpenAI-compatible chat API (URL, key and model from `.env`): interviewer, resume extraction, grading, reports, vision |
| Voice | Deepgram nova-3 live STT (relayed at `/ws/stt`), Deepgram Aura-2 TTS, Web Audio pitch/energy analysis |
| Code | Docker sandbox image `proctormind-runner` (alpine + python3 + node + g++ + OpenJDK) |

## Scripts

| Command | What it does |
|---|---|
| `pnpm dev` | custom server (Next.js dev + `/ws/stt` relay) |
| `pnpm build` / `pnpm start` | production build / serve |
| `pnpm typecheck` / `pnpm lint` | static checks |
| `pnpm runner:setup` | build the code-execution sandbox image |
| `pnpm db:generate` | generate a Drizzle migration after editing `src/server/db/schema.ts` |

## Deployment

One option (what `deploy/` is set up for): run natively on a Linux host under systemd
(`deploy/proctormind.service`, listening on `127.0.0.1:3100`) and expose it with a named Cloudflare tunnel
(`deploy/cloudflared.example.yml` → `deploy/cloudflared.yml`, run from `deploy/docker-compose.tunnel.yml` with host
networking) — no inbound ports. The app starts code-sandbox containers on the host Docker daemon
(`proctormind-runner:latest`, built by `pnpm runner:setup`; set `RUNNER_RUNTIME=runsc` for gVisor).

```bash
cp deploy/deploy.env.example deploy/deploy.env   # server address, ssh key, public URL (gitignored)
deploy/deploy.sh                                 # rsync source → pnpm install + next build on the server → restart
```

Server files: `~/proctormind/.env` (keys — see `.env.example`, mode 600), `~/proctormind/data/` (SQLite),
`/etc/cloudflared/proctormind.json` (tunnel credentials). Logs: `sudo journalctl -u proctormind -f`.
Rebuild the sandbox image only when `docker/runner/harness.mjs` changes (`pnpm runner:setup` on the server).
A containerised alternative is in `docker-compose.yml`.
