import type { NextConfig } from "next";

const isProd = process.env.NODE_ENV === "production";

/**
 * Content Security Policy, shipped as REPORT-ONLY for now: it has not been exercised against every page yet.
 * Check the browser console on the live site (Monaco editor, voice, webcam, report) for "[Report Only]"
 * violations, then rename the header to `Content-Security-Policy` to enforce it.
 * - scripts: Next's inline bootstrap + the theme script need 'unsafe-inline' (no nonces without dynamic
 *   rendering); Monaco loads from cdn.jsdelivr.net; the mic AudioWorklet is a blob: module.
 * - connect: same-origin fetch + the /ws/stt and /ws/tts relays ('self' covers same-host ws/wss in CSP3).
 */
const reportOnlyCsp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' blob: https://cdn.jsdelivr.net",
  "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net",
  "font-src 'self' data: https://cdn.jsdelivr.net",
  "img-src 'self' data: blob:",
  "media-src 'self' blob: data: mediastream:",
  "worker-src 'self' blob:",
  "connect-src 'self' https://cdn.jsdelivr.net",
  "frame-src 'none'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  // enforced now: directives that can't affect how the app itself loads
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'" },
  {
    key: "Permissions-Policy",
    value: "camera=(self), microphone=(self), fullscreen=(self), display-capture=(), geolocation=(), payment=(), usb=()",
  },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ...(isProd
    ? [
        // the public site is HTTPS-only via Cloudflare; not sent in dev (http://localhost)
        { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
        { key: "Content-Security-Policy-Report-Only", value: reportOnlyCsp },
      ]
    : []),
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
