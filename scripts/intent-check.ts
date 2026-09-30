/**
 * Table test for src/lib/intent.ts — the candidate-intent detector that decides whether "skip", "next",
 * "end", "stop" or "that's it" is a request to the interviewer or just part of an explanation.
 *
 *   pnpm exec tsx scripts/intent-check.ts
 *
 * Every misfire from the conversation-flow review must stay null (or at most "possible", which only lets
 * Mira ask a yes/no question); true positives must match. Exits non-zero on any failure.
 */
import { classifyConfirmReply, detectIntent, isEchoOf, isQuestion, looksIncomplete, offersNextQuestion, type ConfirmReply, type Intent } from "../src/lib/intent";

type Expect = "none" | "not-explicit" | `${Intent["kind"]}:${Intent["strength"]}`;

const INTENT_CASES: [string, Expect][] = [
  // ── misfires from the review: describing code / reasoning, never a request
  ["I want to stop the loop when left meets right", "none"],
  ["I want to leave that edge case for later", "none"],
  ["before we end this session can I ask something", "not-explicit"],
  ["Before we end this session, can I ask…", "not-explicit"],
  ["if it's a space we skip it", "none"],
  ["skip this element if it's a duplicate", "none"],
  ["compare it with the next one", "none"],
  ["then we move on to the right half", "none"],
  ["I don't want to give up on O(n)", "none"],
  ["pass on this value to the helper", "none"],
  ["should I move on or optimize?", "none"],
  ["don't skip this one", "none"],
  ["that's it, the base case returns", "not-explicit"],
  ["that's all we need for step one, now…", "not-explicit"],
  ["I don't think I'm done", "none"],
  ["Wait, why is B wrong?", "none"],
  ["we skip the duplicates and keep going", "none"],
  ["and then it moves to the next node", "none"],
  ["when the window hits the end of the array we stop", "none"],
  ["so we just skip over the spaces", "none"],
  ["I'd move on to the next index", "none"],
  ["the loop stops at the last element", "none"],
  ["let me finish this function first", "none"],
  ["okay so then I end the recursion at the base case", "none"],
  ["I want to stop", "none"],
  ["stop", "none"],
  ["quit", "none"],
  ["what would happen if I skip the sort", "none"],
  ["okay so I'll skip the first element and start from index one", "none"],
  ["we can move on to the implementation", "none"],
  ["let's move on to the optimization", "none"],
  ["I'll give up on the brute force and use a hash map", "none"],
  ["I'm done with the code", "none"],
  ["stop the timer", "none"],
  ["end", "none"],
  ["let's wrap this up", "not-explicit"],
  ["pass", "not-explicit"],
  // ── true positives
  ["skip", "skip:explicit"],
  ["Can we skip this one?", "skip:explicit"],
  ["Let's skip this question.", "skip:explicit"],
  ["I want to skip this problem", "skip:explicit"],
  ["Um, please skip it.", "skip:explicit"],
  ["Let's move on to the next question.", "skip:explicit"],
  ["can we go to the next one", "skip:explicit"],
  ["Next question, please.", "skip:explicit"],
  ["I give up.", "skip:explicit"],
  ["I'll pass on this one", "skip:explicit"],
  ["okay, let's move on", "skip:explicit"],
  ["I don't know this one, can we skip it?", "skip:explicit"],
  ["i have no idea can we just skip this", "skip:explicit"],
  ["No, let's just skip this one.", "skip:explicit"],
  ["I think we should move on", "skip:possible"],
  ["next one", "skip:possible"],
  ["Can I skip this and come back later?", "skip:explicit"],
  ["Is it okay if we skip this one?", "skip:explicit"],
  ["could we maybe skip this one", "skip:explicit"],
  ["I'd rather skip this one", "skip:explicit"],
  ["I'm not able to solve this, let's move to the next one", "skip:explicit"],
  ["can we please move on", "skip:explicit"],
  ["okay next", "skip:possible"],
  ["End the interview.", "end:explicit"],
  ["Can we end the session now?", "end:explicit"],
  ["I'd like to stop the interview here.", "end:explicit"],
  ["let's wrap up the session", "end:explicit"],
  ["I want to finish this practice", "end:explicit"],
  ["okay let's call it a day", "end:explicit"],
  ["I'm done for today", "end:explicit"],
  ["I think I want to stop the interview", "end:explicit"],
  ["maybe we can stop the session", "end:possible"],
  ["let's stop here", "end:possible"],
  ["okay I'm done", "done:explicit"],
  ["That's it.", "done:explicit"],
  ["I think that covers it", "done:explicit"],
  ["Nothing more to add.", "done:explicit"],
  ["so yeah, that's pretty much it", "done:explicit"],
  ["you'd use a heap for the top k, and that's it", "done:possible"],
];

const CONFIRM_CASES: [string, "skip" | "end" | "next" | undefined, ConfirmReply][] = [
  ["yes", "skip", "yes"],
  ["Yeah, sure.", "skip", "yes"],
  ["yes please skip it", "skip", "yes"],
  ["okay", "end", "yes"],
  ["go ahead", "end", "yes"],
  ["Sure, next one.", "next", "yes"],
  ["let's do the next one", "next", "yes"],
  ["the next one", "next", "yes"],
  ["actually yes, skip it", "skip", "yes"],
  ["no", "skip", "no"],
  ["No, wait.", "skip", "no"],
  ["wait", "end", "no"],
  ["not yet", "next", "no"],
  ["keep working", "skip", "no"],
  ["let me try a bit more", "skip", "no"],
  ["actually I think I've got it", "skip", "no"],
  ["hold on", "skip", "no"],
  ["yes but what about the empty input", "skip", "other"],
  ["another angle", "next", "other"],
  ["okay so the loop runs n times", "skip", "other"],
  ["next one", "end", "other"],
  ["let's end", "skip", "other"],
  ["hmm what do you mean", "skip", "other"],
];

let failed = 0;
let total = 0;
const show = (i: Intent | null) => (i ? `${i.kind}:${i.strength}` : "none");

for (const [text, expect] of INTENT_CASES) {
  total++;
  const got = detectIntent(text);
  const ok =
    expect === "none" ? got === null : expect === "not-explicit" ? got === null || got.strength !== "explicit" : show(got) === expect;
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  detectIntent(${JSON.stringify(text)}) → ${show(got)}${ok ? "" : `   (expected ${expect})`}`);
}

for (const [text, action, expect] of CONFIRM_CASES) {
  total++;
  const got = classifyConfirmReply(text, action);
  const ok = got === expect;
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  classifyConfirmReply(${JSON.stringify(text)}, ${action}) → ${got}${ok ? "" : `   (expected ${expect})`}`);
}

const checks: [string, boolean][] = [
  ["echo: 'next one' after Mira's '…go to the next one.'", isEchoOf("next one", "Good, that covers it. Let's go to the next one.")],
  ["echo: 'skip this one' after 'Do you want to skip this one?'", isEchoOf("skip this one", "Do you want to skip this one?")],
  ["not echo: 'let's skip this one' after 'Do you want to skip this one?'", !isEchoOf("let's skip this one", "Do you want to skip this one?")],
  ["not echo: 'yes' after 'Do you want to skip this one?'", !isEchoOf("yes", "Do you want to skip this one?")],
  ["question: 'wait why is b wrong'", isQuestion("wait why is b wrong")],
  ["statement: 'what I'd do is use a hash map'", !isQuestion("what I'd do is use a hash map")],
  ["incomplete: 'and then we check the left side and'", looksIncomplete("and then we check the left side and")],
  ["complete: 'the space is linear.'", !looksIncomplete("the space is linear.")],
  ["offer: 'Want another angle, or the next one?'", offersNextQuestion("Want another angle, or the next one?")],
  ["not offer: 'Do you want to skip this one?'", !offersNextQuestion("Do you want to skip this one?")],
  // a bare "Okay." / "Sure." after these must never move on (FX1 #2): the question isn't ABOUT moving on
  ["offer: 'Nice, that covers it. Ready for the next one?'", offersNextQuestion("Nice, that covers it. Ready for the next one?")],
  ["offer: 'Good. Shall we move on?'", offersNextQuestion("Good. Shall we move on?")],
  ["offer: 'Want to talk through the complexity, or try the next one?'", offersNextQuestion("Want to talk through the complexity, or try the next one?")],
  ["offer: 'Would you like to move on to the next question?'", offersNextQuestion("Would you like to move on to the next question?")],
  ["not offer: 'Before we move on, how would you test it?'", !offersNextQuestion("Before we move on, how would you test it?")],
  ["not offer: 'Quick one before you move on: what made you pick that option?'", !offersNextQuestion("Quick one before you move on: what made you pick that option?")],
  ["not offer: 'Anything else you'd add before moving on?'", !offersNextQuestion("Anything else you'd add before moving on?")],
  ["not offer: 'Nice. What would you compare with the next one?'", !offersNextQuestion("Nice. What would you compare with the next one?")],
  ["not offer: 'Ready for the next one? First, what's the space complexity?'", !offersNextQuestion("Ready for the next one? First, what's the space complexity?")],
  ["not offer: 'Let's move on. How would you scale it?'", !offersNextQuestion("Let's move on. How would you scale it?")],
  ["not offer: 'We can move on soon.' (no question)", !offersNextQuestion("We can move on soon.")],
];
for (const [label, ok] of checks) {
  total++;
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}`);
}

console.log(`\n${total - failed}/${total} passed${failed ? ` — ${failed} FAILED` : ""}`);
process.exit(failed ? 1 : 0);
