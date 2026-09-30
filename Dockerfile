# ProctorMind app image (Next.js + custom server with the Deepgram WebSocket relays).
# The code sandbox runs as sibling containers through the host Docker socket (see docker-compose.yml);
# candidate code is piped over stdin, so no host paths need to be shared with the sandbox.
FROM node:24-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH
RUN corepack enable && corepack prepare pnpm@10.18.0 --activate
WORKDIR /app

# native modules (better-sqlite3) need a toolchain at install time only
FROM base AS toolchain
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./

FROM toolchain AS build
RUN pnpm install --frozen-lockfile
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm build && rm -rf .next/cache

FROM toolchain AS prod-deps
RUN pnpm install --frozen-lockfile --prod

FROM base AS runtime
# docker CLI only (the daemon is the host's, via the mounted socket)
COPY --from=docker:29-cli /usr/local/bin/docker /usr/local/bin/docker
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/.next ./.next
COPY --from=build /app/public ./public
COPY package.json tsconfig.json next.config.ts server.ts ./
COPY src ./src
COPY drizzle ./drizzle
COPY docker ./docker
COPY scripts/runner-setup.ts ./scripts/runner-setup.ts
RUN mkdir -p /app/data
EXPOSE 3000
CMD ["node_modules/.bin/tsx", "server.ts"]
