<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# ProctorMind

Voice-first, two-way AI online assessment / interview practice platform. Read `docs/ARCHITECTURE.md` first —
it defines module ownership, API contracts and conventions. Shared types live in `src/lib/types.ts`.

- Package manager: pnpm. Do not add dependencies without a strong reason.
- Run: `pnpm dev` (custom server `server.ts` via tsx: Next.js + Deepgram STT relay at `/ws/stt`).
- Typecheck: `pnpm typecheck`. Lint: `pnpm lint`.
- Secrets live in `.env.local` (gitignored). The app must keep working with no keys (deterministic fallbacks).
