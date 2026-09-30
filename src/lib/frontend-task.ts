/**
 * Frontend build tasks — client-safe types plus the document builder for the sandboxed preview / test iframe.
 *
 * Candidate code runs ONLY inside `<iframe sandbox="allow-scripts" srcdoc=…>` (no allow-same-origin → an opaque
 * origin with no access to the app, its cookies or storage), under a strict CSP meta tag (no network at all).
 * Tests are JavaScript assertions against the DOM. Each test runs in a fresh document so tests can't leak state
 * into each other; the page posts one result back with postMessage, tagged with a per-run nonce that the parent
 * checks together with `event.source === iframe.contentWindow`.
 *
 * Tests run in the candidate's browser, so they are visible and this is practice, not a proctored check.
 */

export type FrontendDifficulty = "easy" | "medium" | "hard";
export const FRONTEND_DIFFICULTIES: Record<FrontendDifficulty, string> = { easy: "Easy", medium: "Medium", hard: "Hard" };

export interface FrontendFiles {
  /** body markup (no <html>/<head>) */
  html: string;
  css: string;
  js: string;
}
export type FrontendFileKey = keyof FrontendFiles;
export const FRONTEND_FILE_KEYS: FrontendFileKey[] = ["html", "css", "js"];
export const FRONTEND_FILE_LABELS: Record<FrontendFileKey, string> = { html: "HTML", css: "CSS", js: "JavaScript" };

export interface FrontendTest {
  name: string;
  /** body of an async function; helpers from FRONTEND_TEST_HELPERS are in scope */
  code: string;
}

export interface FrontendTask {
  id: string;
  title: string;
  /** markdown */
  brief: string;
  difficulty: FrontendDifficulty;
  tags: string[];
  starter: FrontendFiles;
  tests: FrontendTest[];
  source: "curated" | "generated";
}

export type FrontendTestStatus = "passed" | "failed" | "error" | "timeout";

export interface FrontendTestResult {
  name: string;
  status: FrontendTestStatus;
  message?: string;
  ms: number;
}

/** POST /api/labs/frontend/tip → FrontendTipResponse */
export interface FrontendTipRequest {
  taskId: string;
  /** echoed for generated tasks the server may no longer remember */
  task?: { title: string; brief: string };
  results: { name: string; status: FrontendTestStatus; message?: string }[];
  files: FrontendFiles;
}
export interface FrontendTipResponse {
  tip: string;
}

/** POST /api/labs/frontend/generate → FrontendGenerateResponse */
export interface FrontendGenerateRequest {
  difficulty?: FrontendDifficulty;
  /** titles already in the list (avoid repeats) */
  exclude?: string[];
}
/**
 * A generated task ships its reference solution: there is no browser on the server, so the page runs the
 * reference (must pass every test) and the starter (must fail at least one) once before offering the task.
 */
export interface FrontendGenerateResponse {
  task: FrontendTask;
  reference: FrontendFiles;
}

/** POST /api/labs/frontend/reveal { taskId } → FrontendRevealResponse (curated tasks) */
export interface FrontendRevealResponse {
  solution: FrontendFiles;
}

export const FRONTEND_LIMITS = {
  /** per file */
  fileChars: 40_000,
  tests: 10,
  testChars: 3_000,
  testName: 100,
  brief: 2_000,
  /** a single test (in the page) */
  testTimeoutMs: 4_000,
} as const;

/** Names in scope inside every test body (the order is the parameter order of the test function). */
export const FRONTEND_TEST_HELPERS = [
  "$",
  "$$",
  "click",
  "type",
  "clear",
  "press",
  "focus",
  "active",
  "text",
  "visible",
  "wait",
  "assert",
  "assertEqual",
] as const;

/** How tests are written — shown in the UI and given to the task generator. */
export const FRONTEND_TEST_API = `Each test is the body of an async function that runs after the page has loaded, in a fresh copy of the page.
Helpers in scope (a "target" is an element or a CSS selector):
- $(selector) → first matching element or null;  $$(selector) → array of elements
- click(target) — clicks it (also toggles checkboxes)
- type(target, text) — focuses it and types text one character at a time (keydown, "input" event, keyup per character; appends to the current value)
- clear(target) — empties an input and fires "input"
- press(target, key, { shift, ctrl, meta, alt }) — dispatches keydown then keyup (e.g. "Enter", "Escape", "Tab", "ArrowRight"); returns the keydown event. It never moves focus by itself.
- focus(target); active() → document.activeElement
- text(target) → trimmed textContent with whitespace collapsed
- visible(target) → true when the element exists and is rendered (not display:none / hidden / visibility:hidden)
- await wait(ms)
- assert(condition, message); assertEqual(actual, expected, message) (arrays/objects compare as JSON)
Throwing (or a failed assert) fails the test. Forms can't submit inside the preview: listen for keydown / click instead.`;

// ───────────────────────────── sandbox document ─────────────────────────────

/** Strict CSP for candidate pages: inline code only, no network, no forms, no base tag tricks. */
const SANDBOX_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'";

const BASE_CSS = `*,*::before,*::after{box-sizing:border-box}
html{color-scheme:light;-webkit-text-size-adjust:100%}
body{margin:0;font:14px/1.5 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#111118;background:#fff}
[hidden]{display:none!important}`;

/** Keep user code from closing its own <script>/<style> element early. */
const scriptSafe = (s: string) => s.replace(/<\/script/gi, "<\\/script").replace(/<!--/g, "<\\!--");
const styleSafe = (s: string) => s.replace(/<\/style/gi, "<\\/style");
const js = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c");

/** Messages the sandboxed page posts to the parent (always tagged with __pm = "fe" and the run's nonce). */
export type FrontendFrameMessage =
  | { __pm: "fe"; nonce: string; kind: "console"; level: "log" | "info" | "warn" | "error"; text: string }
  | { __pm: "fe"; nonce: string; kind: "result"; status: FrontendTestStatus; message?: string; ms: number };

export function isFrontendFrameMessage(data: unknown, nonce: string): data is FrontendFrameMessage {
  if (!data || typeof data !== "object") return false;
  const d = data as Record<string, unknown>;
  return d.__pm === "fe" && d.nonce === nonce && (d.kind === "console" || d.kind === "result");
}

function prelude(nonce: string, parentOrigin: string): string {
  // __PM_JS_LINE__ / __PM_JS_LINES__ are replaced once the document is assembled (same line count).
  return `(function(){
var NONCE=${js(nonce)},ORIGIN=${js(parentOrigin)},JS_LINE=__PM_JS_LINE__,JS_LINES=__PM_JS_LINES__;
function send(m){m.__pm="fe";m.nonce=NONCE;try{parent.postMessage(m,ORIGIN)}catch(e){}}
window.__pmSend=send;window.__pmErrors=[];
function fmt(v){try{if(typeof v==="string")return v;if(v instanceof Error)return v.name+": "+v.message;if(v instanceof Element)return "<"+v.tagName.toLowerCase()+(v.id?"#"+v.id:"")+">";var s=JSON.stringify(v);return s===undefined?String(v):s}catch(e){return String(v)}}
["log","info","warn","error"].forEach(function(level){var orig=console[level];console[level]=function(){var a=Array.prototype.slice.call(arguments);send({kind:"console",level:level,text:a.map(fmt).join(" ").slice(0,2000)});if(orig)orig.apply(console,arguments)}});
function where(line){var l=line-JS_LINE+1;return l>=1&&l<=JS_LINES?" (JavaScript line "+l+")":""}
window.addEventListener("error",function(e){var msg=(e.message||"Script error")+where(e.lineno||0);window.__pmErrors.push(msg);send({kind:"console",level:"error",text:msg})});
window.addEventListener("unhandledrejection",function(e){var r=e.reason;var msg="Unhandled promise rejection: "+(r&&r.message?r.message:String(r));window.__pmErrors.push(msg);send({kind:"console",level:"error",text:msg})});
})();`;
}

function runner(timeoutMs: number): string {
  return `(function(){
var send=window.__pmSend,done=false,started=0;
function finish(status,message){if(done)return;done=true;var m={kind:"result",status:status,ms:Date.now()-started};if(message)m.message=String(message).slice(0,600);send(m)}
function show(v){try{var s=JSON.stringify(v);return s===undefined?String(v):s}catch(e){return String(v)}}
function el(t){if(typeof t==="string"){var n=document.querySelector(t);if(!n)throw new Error("Couldn't find "+t+" on the page");return n}if(!t||typeof t!=="object")throw new Error("Expected an element or a selector, got "+show(t));return t}
var $=function(s){return document.querySelector(s)};
var $$=function(s){return Array.prototype.slice.call(document.querySelectorAll(s))};
function click(t){el(t).click()}
function key(k,o){o=o||{};return{key:k,code:k.length===1?"Key"+k.toUpperCase():k,bubbles:true,cancelable:true,shiftKey:!!o.shift,ctrlKey:!!o.ctrl,metaKey:!!o.meta,altKey:!!o.alt}}
function press(t,k,o){var n=el(t);var init=key(k,o);var down=new KeyboardEvent("keydown",init);n.dispatchEvent(down);n.dispatchEvent(new KeyboardEvent("keyup",init));return down}
function type(t,s){var n=el(t);n.focus();s=String(s);for(var i=0;i<s.length;i++){var init=key(s[i]);var down=new KeyboardEvent("keydown",init);n.dispatchEvent(down);if(!down.defaultPrevented){n.value=(n.value||"")+s[i];n.dispatchEvent(new Event("input",{bubbles:true}))}n.dispatchEvent(new KeyboardEvent("keyup",init))}}
function clear(t){var n=el(t);n.value="";n.dispatchEvent(new Event("input",{bubbles:true}))}
function focus(t){el(t).focus()}
function active(){return document.activeElement}
function text(t){var n=typeof t==="string"?document.querySelector(t):t;if(!n)return "";var c=n.cloneNode(true);if(c.querySelectorAll)Array.prototype.forEach.call(c.querySelectorAll("script,style,template"),function(x){x.remove()});return (c.textContent||"").replace(/\\s+/g," ").trim()}
function visible(t){var n=typeof t==="string"?document.querySelector(t):t;if(!n||!n.isConnected)return false;if(n.closest&&n.closest("[hidden]"))return false;var cs=getComputedStyle(n);if(cs.display==="none"||cs.visibility==="hidden")return false;return n.getClientRects().length>0}
function wait(ms){return new Promise(function(r){setTimeout(r,ms)})}
function assert(c,m){if(!c)throw new Error(m||"Assertion failed")}
function assertEqual(a,e,m){var ok=(a!==null&&typeof a==="object")||(e!==null&&typeof e==="object")?show(a)===show(e):a===e;if(!ok)throw new Error((m?m+" — ":"")+"expected "+show(e)+", got "+show(a))}
function run(){
started=Date.now();
if(typeof window.__pmTest!=="function"){finish("error","This test couldn't be loaded (it has a syntax error).");return}
var timer=setTimeout(function(){finish("timeout","Took longer than ${Math.round(timeoutMs / 1000)} seconds")},${timeoutMs});
Promise.resolve().then(function(){return window.__pmTest($,$$,click,type,clear,press,focus,active,text,visible,wait,assert,assertEqual)}).then(function(){clearTimeout(timer);finish("passed")},function(err){clearTimeout(timer);var msg=err&&err.message?err.message:String(err);var errs=window.__pmErrors||[];if(errs.length)msg+=" · Your code threw: "+errs[0];finish("failed",msg)})}
if(document.readyState==="complete")setTimeout(run,0);else window.addEventListener("load",function(){setTimeout(run,0)});
})();`;
}

export interface BuildDocumentOptions {
  files: FrontendFiles;
  nonce: string;
  /** window.location.origin of the app (postMessage target) */
  parentOrigin: string;
  /** omit for a plain live preview */
  test?: FrontendTest;
  timeoutMs?: number;
}

/** The complete srcdoc for one preview or one test run. */
export function buildFrontendDocument({ files, nonce, parentOrigin, test, timeoutMs }: BuildDocumentOptions): string {
  const head = [
    "<!doctype html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${SANDBOX_CSP}">`,
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<script>${prelude(nonce, parentOrigin)}</script>`,
    `<style>${BASE_CSS}</style>`,
    `<style>${styleSafe(files.css)}</style>`,
    "</head>",
    "<body>",
    files.html,
    "<script>",
  ].join("\n");
  const userJs = scriptSafe(files.js);
  const tail: string[] = ["</script>"];
  if (test) {
    const params = FRONTEND_TEST_HELPERS.join(",");
    tail.push(`<script>window.__pmTest=async function(${params}){\n${scriptSafe(test.code)}\n};</script>`);
    tail.push(`<script>${runner(timeoutMs ?? FRONTEND_LIMITS.testTimeoutMs)}</script>`);
  }
  tail.push("</body>", "</html>");
  const jsLine = head.split("\n").length + 1;
  const jsLines = userJs.split("\n").length;
  const doc = `${head}\n${userJs}\n${tail.join("\n")}`;
  return doc.replace("__PM_JS_LINE__", String(jsLine)).replace("__PM_JS_LINES__", String(jsLines));
}
