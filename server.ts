/**
 * Custom Next.js server. Only reason it exists: WebSocket relays for Deepgram — live STT (Flux) at /ws/stt and
 * streaming TTS at /ws/tts — so the Deepgram key never reaches the browser. Everything else is plain Next.js.
 */
import { createServer } from "node:http";
import { loadEnvConfig } from "@next/env";
import next from "next";

const dev = process.env.NODE_ENV !== "production";
// `next dev` starts its server with this flag in the environment; set it before the first loadEnvConfig so it is part
// of the env snapshot. Otherwise Next's .env reload (which resets process.env to that snapshot) drops it, and pages
// compiled afterwards think they're production (500: missing .next/dev/required-server-files.json).
if (dev) process.env.__NEXT_DEV_SERVER = "1";
loadEnvConfig(process.cwd(), dev);

const port = parseInt(process.env.PORT || "3000", 10);
const hostname = process.env.HOSTNAME || "localhost";

async function main() {
  const app = next({ dev, hostname, port });
  const handle = app.getRequestHandler();
  await app.prepare();
  const upgradeNext = app.getUpgradeHandler();
  const { handleSttUpgrade, handleTtsUpgrade } = await import("./src/server/voice/relay");
  const { CLIENT_IP_HEADER, clientIpOf } = await import("./src/server/ratelimit");

  const server = createServer((req, res) => {
    // The one trusted source of the client address for rate limits (route handlers can't see the socket).
    // Always overwritten, so a client can't pick its own value.
    req.headers[CLIENT_IP_HEADER] = clientIpOf(req);
    // Next parses the URL itself (WHATWG); no legacy url.parse needed
    void handle(req, res);
  });
  // slow-loris guards (Node defaults are 60 s headers / 300 s request)
  server.headersTimeout = 20_000;
  server.requestTimeout = 120_000;

  server.on("upgrade", (req, socket, head) => {
    const { pathname } = new URL(req.url ?? "/", "http://localhost");
    if (pathname === "/ws/stt") return handleSttUpgrade(req, socket, head);
    if (pathname === "/ws/tts") return handleTtsUpgrade(req, socket, head);
    // Next only needs upgrades for its dev-mode HMR socket; production has none.
    if (!dev) return void socket.destroy();
    return upgradeNext(req, socket, head);
  });

  server.listen(port, hostname, () => {
    console.log(`> ProctorMind ready on http://${hostname}:${port} (${dev ? "dev" : "production"})`);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
