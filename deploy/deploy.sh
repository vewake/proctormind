#!/usr/bin/env bash
# Deploy the working tree to your server: sync source → build on the server → restart the systemd service.
# Configure once: cp deploy/deploy.env.example deploy/deploy.env and fill it in (deploy.env is gitignored),
# or export the same variables. Usage: deploy/deploy.sh
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f deploy/deploy.env ] && . deploy/deploy.env

: "${DEPLOY_HOST:?set DEPLOY_HOST (user@host) in deploy/deploy.env}"
DEPLOY_PORT="${DEPLOY_PORT:-22}"
DEPLOY_DIR="${DEPLOY_DIR:-proctormind}"
APP_PORT="${APP_PORT:-3100}"
SSH_OPTS=(-p "$DEPLOY_PORT")
[ -n "${DEPLOY_KEY:-}" ] && SSH_OPTS+=(-i "$DEPLOY_KEY")
SSH=(ssh "${SSH_OPTS[@]}" "$DEPLOY_HOST")

# Never ship secrets or local state: env files, keys/certs, tunnel credentials, databases, local deploy config.
# (--delete never touches excluded paths on the server, so the server's own .env and data/ survive.)
rsync -az --delete -e "ssh ${SSH_OPTS[*]}" \
  --exclude node_modules --exclude .next --exclude data --exclude '.env*' --exclude .git \
  --exclude '*.pem' --exclude '*.key' --exclude 'deploy/tunnel-creds.json' --exclude 'deploy/deploy.env' \
  --exclude '*.db' --exclude '*.db-*' --exclude 'docs/wip' --exclude 'scripts/.tmp-*' --exclude 'scripts/.scratch-*' \
  ./ "$DEPLOY_HOST:~/$DEPLOY_DIR/"

"${SSH[@]}" "set -e; cd ~/$DEPLOY_DIR
  chmod 600 .env 2>/dev/null || true; chmod 700 data 2>/dev/null || true
  export COREPACK_ENABLE_DOWNLOAD_PROMPT=0 NEXT_TELEMETRY_DISABLED=1
  pnpm install --frozen-lockfile --silent
  pnpm build > ~/native-build.log 2>&1 || { tail -30 ~/native-build.log; exit 1; }
  rm -rf .next/cache
  sudo systemctl restart proctormind
  for i in \$(seq 1 30); do curl -sf -o /dev/null http://127.0.0.1:$APP_PORT/api/system/status && break; sleep 2; done
  curl -s http://127.0.0.1:$APP_PORT/api/system/status; echo"
echo "deployed${PUBLIC_URL:+ → $PUBLIC_URL}"
