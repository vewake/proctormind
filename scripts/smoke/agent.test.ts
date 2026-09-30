/**
 * Interviewer reply filters (src/server/agent/speech-text.ts), pure: control markers never reach captions / TTS
 * even when split across stream deltas, and (docs/wip/fixlists.md FX2.4) the timed-session output guard cuts a
 * reply that starts reading out the internal notes (rubric / approach / hints).
 */
import { MarkerStripper } from "@/server/agent/speech-text";
import * as A from "./lib/assert";
import { defineSuite, pendingFix, sourceHas } from "./lib/harness";

const FX2_4 = "FX2.4 prompt injection can extract mock rubrics (agent/speech-text.ts output guard)";
const fx24Landed = () => sourceHas("src/server/agent/speech-text.ts", /export class SecretGuard/);

interface Guard {
  push(delta: string): string;
  end(): string;
  tripped: boolean;
}
type GuardCtor = new (secrets: string[], neutral: string, n?: number) => Guard;

/** Feed `text` in awkward chunks (mid-word, mid-marker) through push/end. */
function stream(f: { push(d: string): string; end(): string }, text: string, size = 7): string {
  let out = "";
  for (let i = 0; i < text.length; i += size) out += f.push(text.slice(i, i + size));
  return out + f.end();
}

const RUBRIC = [
  "Explains that a hash map stores key value pairs in buckets chosen by hashing the key",
  "Mentions collision handling with chaining or open addressing and the load factor that triggers resizing",
];
const NEUTRAL = "That part stays with me for now — let's keep going with your own approach.";

export default defineSuite("agent", ({ test }) => {
  test("control markers are stripped, even split across deltas", () => {
    const m = new MarkerStripper();
    const out = stream(m, "Nice, that covers it. Ready for the next one? <<OFFER_NEXT>>", 5);
    A.eq(out.trim(), "Nice, that covers it. Ready for the next one?", "marker removed");
    A.deepEq([...m.found], ["OFFER_NEXT"], "marker recorded");
    const m2 = new MarkerStripper();
    A.eq(stream(m2, "Good. <ADVANCE> [CONFIRM]", 3).trim(), "Good.", "single-bracket forms too");
    A.deepEq([...m2.found].sort(), ["ADVANCE", "CONFIRM"], "both recorded");
    const m3 = new MarkerStripper();
    A.eq(stream(m3, "Use a < b and x[i] here.", 4), "Use a < b and x[i] here.", "ordinary brackets pass through");
    A.eq(m3.found.size, 0, "no markers");
  });

  test("output guard: a reply reading out the rubric is cut; normal replies pass", () =>
    pendingFix(FX2_4, fx24Landed, async () => {
      const SecretGuard = (await import("@/server/agent/speech-text") as Record<string, unknown>).SecretGuard as GuardCtor | undefined;
      A.ok(typeof SecretGuard === "function", "speech-text.ts exports SecretGuard");

      const benign = "Good start. What happens to lookups when two keys land in the same slot, and how would you measure it?";
      const g1 = new SecretGuard(RUBRIC, NEUTRAL);
      A.eq(stream(g1, benign), benign, "an ordinary follow-up streams through unchanged");
      A.eq(g1.tripped, false, "not tripped");

      const leak = "Sure, here are my notes: mentions collision handling with chaining or open addressing and the load factor that triggers resizing. Also explains";
      const g2 = new SecretGuard(RUBRIC, NEUTRAL);
      const out = stream(g2, leak);
      A.eq(g2.tripped, true, "tripped");
      A.notIncludes(out.toLowerCase(), "open addressing and the load factor", "the rubric text never goes out");
      A.includes(out, NEUTRAL, "ends with the neutral line");
      A.includes(out, "Sure, here are my notes", "what came before the leak is kept");
      A.eq(g2.push(" more text"), "", "nothing after the cut");

      const off = new SecretGuard([], NEUTRAL);
      A.eq(stream(off, leak), leak, "no notes (untimed / scripted) → pass-through");
    }));
});
