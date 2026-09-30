/**
 * Candidate-intent detector (src/lib/intent.ts): an explicit request to skip / end is recognised; the same
 * words inside a technical explanation are not. Re-asserts the key rows here, checks the turn policy's use of
 * it (a bare "Okay." only accepts a real next-question offer) and runs the full regression table in
 * scripts/intent-check.ts as a child process (it exits non-zero on any failure).
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { classifyConfirmReply, detectIntent, isEchoOf, looksIncomplete, offersNextQuestion } from "@/lib/intent";
import type { AgentTurnRequest } from "@/lib/types";
import { eq, ok, some } from "./lib/assert";
import { REPO_ROOT } from "./lib/env";
import { defineSuite, pendingFix, skipTest, sourceHas } from "./lib/harness";

/** FX1.2 (docs/wip/fixlists.md): a Mira line is a next-question offer only when flagged <<OFFER_NEXT>>. */
const FX1_2 = "FX1.2 bare 'Okay.' advances after 'Before we move on, …?' (src/lib/intent.ts offersNextQuestion, agent/policy.ts)";
const fx12Landed = () => sourceHas("src/server/agent/policy.ts", /saidBeforeRestart/) || sourceHas("src/lib/intent.ts", /Before we move on/);

const show = (text: string) => {
  const i = detectIntent(text);
  return i ? `${i.kind}:${i.strength}` : "none";
};

export default defineSuite("intent", ({ test }) => {
  test("technical phrases are never a request", () => {
    for (const text of [
      "I want to stop the loop when left meets right",
      "skip this element if it's a duplicate",
      "compare it with the next one",
      "then we move on to the right half",
      "we skip the duplicates and keep going",
      "when the window hits the end of the array we stop",
      "okay so then I end the recursion at the base case",
      "I'll give up on the brute force and use a hash map",
      "I'm done with the code",
      "don't skip this one",
      "stop",
      "end",
      "quit",
    ]) {
      eq(show(text), "none", `detectIntent(${JSON.stringify(text)})`);
    }
  });

  test("ambiguous phrases are at most 'possible'", () => {
    for (const text of ["before we end this session can I ask something", "that's it, the base case returns", "let's wrap this up", "pass"]) {
      const i = detectIntent(text);
      ok(i === null || i.strength !== "explicit", `detectIntent(${JSON.stringify(text)}) must not be explicit, got ${show(text)}`);
    }
  });

  test("explicit skip / end / done requests are recognised", () => {
    const cases: [string, string][] = [
      ["skip", "skip:explicit"],
      ["Can we skip this one?", "skip:explicit"],
      ["Let's move on to the next question.", "skip:explicit"],
      ["I give up.", "skip:explicit"],
      ["I don't know this one, can we skip it?", "skip:explicit"],
      ["next one", "skip:possible"],
      ["End the interview.", "end:explicit"],
      ["Can we end the session now?", "end:explicit"],
      ["I'm done for today", "end:explicit"],
      ["let's stop here", "end:possible"],
      ["That's it.", "done:explicit"],
      ["Nothing more to add.", "done:explicit"],
    ];
    for (const [text, want] of cases) eq(show(text), want, `detectIntent(${JSON.stringify(text)})`);
  });

  test("confirmation replies + helpers", () => {
    eq(classifyConfirmReply("yes please skip it", "skip"), "yes", "yes → yes");
    eq(classifyConfirmReply("No, wait.", "skip"), "no", "no → no");
    eq(classifyConfirmReply("let me try a bit more", "skip"), "no", "keep trying → no");
    eq(classifyConfirmReply("okay so the loop runs n times", "skip"), "other", "explanation → other");
    ok(isEchoOf("next one", "Good, that covers it. Let's go to the next one."), "echo of Mira's own words");
    ok(!isEchoOf("yes", "Do you want to skip this one?"), "'yes' is not an echo");
    ok(looksIncomplete("and then we check the left side and"), "trailing 'and' is incomplete");
    ok(!looksIncomplete("the space is linear."), "a full sentence is complete");
    ok(offersNextQuestion("Want another angle, or the next one?"), "offer detected");
  });

  test("Mira's 'Before we move on, …?' / MCQ probe are not next-question offers", () =>
    pendingFix(FX1_2, fx12Landed, () => {
      for (const line of [
        "Before we move on, how would you test it?",
        "Quick one before you move on: what made you pick that option?",
        "Nice. Before moving on, what's the space complexity?",
        "Good. First, before the next one: how would you test it?",
        "Do you want to skip this one?",
      ]) {
        ok(!offersNextQuestion(line), `not an offer: ${JSON.stringify(line)}`);
      }
      for (const line of ["Ready for the next one?", "Nice. Want to try the next one?", "Want another angle, or the next one?"]) {
        ok(offersNextQuestion(line), `an offer: ${JSON.stringify(line)}`);
      }
    }));

  test("policy: a bare 'Okay.' accepts only a real next-question offer", () =>
    pendingFix(FX1_2, fx12Landed, async () => {
      const { activeItem, addTurn, createUser, interviewRow } = await import("./lib/fixture");
      const { beginInterview, createInterview } = await import("@/server/engine");
      const { loadTurnContext } = await import("@/server/agent/context");
      const { gatherFacts, planAdvance, rememberOffer } = await import("@/server/agent/policy");
      const { user } = await createUser({ roleId: "backend" });
      const HOUR = 3_600_000;

      /** Mira's line is the last thing said on the warm-up; the candidate answers "Okay." */
      const reply = async (miraLine: string, opts: { flagged?: boolean; ageMs?: number } = {}) => {
        const { id } = await createInterview(user, { mode: "technical", roleId: "backend" });
        beginInterview(user.id, id);
        const item = some(activeItem(id), "warm-up");
        const at = Date.now() - (opts.ageMs ?? 0);
        addTurn(id, item.id, "candidate", "A hash map hashes the key to a bucket, so lookups take constant time on average.", new Date(at - 5000));
        const turnId = addTurn(id, item.id, "interviewer", miraLine, new Date(at));
        const req: AgentTurnRequest = { trigger: "candidate_spoke", itemId: item.id, utterance: "Okay." };
        const ctx = loadTurnContext(user, interviewRow(id), req);
        if (opts.flagged) rememberOffer(ctx, turnId); // the reply carried <<OFFER_NEXT>>
        const facts = gatherFacts(ctx, req);
        return { facts, plan: planAdvance(ctx, req, facts) };
      };

      for (const [line, ageMs] of [
        ["Before we move on, how would you test it?", 0],
        ["Before we move on, how would you test it?", HOUR], // said before a server restart → text fallback
        ["Quick one before you move on: what made you pick that option?", HOUR],
      ] as const) {
        const { facts, plan } = await reply(line, { ageMs });
        ok(!facts.acceptsOffer, `"Okay." after ${JSON.stringify(line)}${ageMs ? " (before a restart)" : ""} is not a yes to the next question`);
        ok(!/accepted/.test(plan.reason), `no move-on / skip confirmation (${plan.reason})`);
      }
      const flagged = await reply("Nice, that covers it. Ready for the next one?", { flagged: true });
      ok(flagged.facts.acceptsOffer, "a flagged offer + 'Okay.' is a yes");
      ok(/accepted/.test(flagged.plan.reason), `the policy acts on it (${flagged.plan.reason})`);
      const restart = await reply("Nice, that covers it. Ready for the next one?", { ageMs: HOUR });
      ok(restart.facts.acceptsOffer, "an offer said before a restart still counts (strict text fallback)");
    }));

  test("full regression table (scripts/intent-check.ts)", () => {
    const script = path.join(REPO_ROOT, "scripts", "intent-check.ts");
    if (!fs.existsSync(script)) skipTest("scripts/intent-check.ts not present");
    const tsxCli = createRequire(__filename).resolve("tsx/cli");
    const res = spawnSync(process.execPath, [tsxCli, script], { cwd: REPO_ROOT, encoding: "utf8", timeout: 30_000 });
    const tail = `${res.stdout ?? ""}${res.stderr ?? ""}`.trim().split("\n").slice(-12).join("\n");
    const failedRows = (res.stdout ?? "").split("\n").filter((l) => l.startsWith("FAIL"));
    ok(res.status === 0, `intent-check exited ${res.status}${failedRows.length ? `:\n${failedRows.join("\n")}` : `\n${tail}`}`);
  }, { timeoutMs: 40_000 });
});
