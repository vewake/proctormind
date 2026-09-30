/**
 * Wave-3 saved questions & notes (src/server/saved), offline: only closed items can be saved (mock sessions
 * once finished, practice any time), saving is idempotent per item, views never carry answers, notes / labels
 * normalise, filters + facets, and every read / write is scoped to the owner. Skips when the module is absent.
 */
import fs from "node:fs";
import path from "node:path";
import type { User } from "@/server/db/schema";
import * as A from "./lib/assert";
import { REPO_ROOT } from "./lib/env";
import { defineSuite, skipTest } from "./lib/harness";
import { activeItem, createUser, itemRows, playSession } from "./lib/fixture";

function requireSaved(): void {
  if (!fs.existsSync(path.join(REPO_ROOT, "src/server/saved/index.ts"))) skipTest("src/server/saved not present");
}

export default defineSuite("saved", ({ test, before }) => {
  let owner: User;
  let other: User;
  let finished: string;

  before(async () => {
    owner = (await createUser({ roleId: "ml" })).user;
    other = (await createUser({ roleId: "ml" })).user;
    finished = await playSession(owner, { mode: "oa", roleId: "ml" }, { answers: 4, wrongMcq: true });
  });

  test("save rules: closed items only; mock sessions once finished; practice any time", async () => {
    requireSaved();
    const { saveItem } = await import("@/server/saved");
    const live = await playSession(owner, { mode: "technical", roleId: "ml" }, { answers: 1, finish: false });
    const act = A.some(activeItem(live), "active item");
    await A.rejectsStatus(() => saveItem(owner.id, { itemId: act.id }), 409, "an active item can't be saved");
    const closedLive = itemRows(live).find((i) => i.status !== "active")!;
    await A.rejectsStatus(() => saveItem(owner.id, { itemId: closedLive.id }), 409, "a running mock session's items wait until it ends");

    const practice = await playSession(owner, { mode: "practice", roleId: "ml", practice: { difficulty: "easy", kinds: ["mcq"], topics: [] } }, { answers: 2, finish: false });
    const done = itemRows(practice).find((i) => i.status === "submitted")!;
    A.eq(saveItem(owner.id, { itemId: done.id }).created, true, "practice: a finished question can be saved mid-session");

    await A.rejectsStatus(() => saveItem(other.id, { itemId: done.id }), 404, "someone else's item");
    await A.rejectsStatus(() => saveItem(owner.id, { itemId: done.id, interviewId: finished }), 404, "item / interview mismatch");
    await A.rejectsStatus(() => saveItem(owner.id, { itemId: "it_nope" }), 404, "unknown item");
  });

  test("save is idempotent; views carry no answers; notes + labels normalise", async () => {
    requireSaved();
    const { getSaved, saveItem, savedStatus, updateSaved, SaveItemSchema, UpdateSavedSchema } = await import("@/server/saved");
    const mcq = itemRows(finished).find((i) => i.kind === "mcq" && i.status === "submitted")!;
    const first = saveItem(owner.id, { itemId: mcq.id, note: "Why is B wrong?\r\n\n  ", labels: [" tricky ", "Tricky", "revisit"] });
    A.eq(first.created, true, "created");
    A.eq(first.saved.note, "Why is B wrong?", "note: newlines normalised, trailing space trimmed");
    A.deepEq(first.saved.labels, ["tricky", "revisit"], "labels trimmed + de-duplicated case-insensitively");
    A.eq(first.saved.title, mcq.content.title, "title from the item");
    A.includes(["Correct", "Incorrect"], first.saved.result.label, "MCQ result label");
    A.eq(first.saved.links.review, `/review/${mcq.id}`, "review link");
    A.noKeys(first.saved, ["instance", "answerIndex", "evaluation", "response", "options", "prompt"], "saved view");

    const again = saveItem(owner.id, { itemId: mcq.id, note: "updated note" });
    A.eq(again.created, false, "saving again returns the same row");
    A.eq(again.saved.id, first.saved.id, "same id");
    A.eq(again.saved.note, "updated note", "note applied");
    A.deepEq(again.saved.labels, ["tricky", "revisit"], "labels untouched when not sent");

    const edited = updateSaved(owner.id, first.saved.id, { labels: ["must know"] });
    A.deepEq(edited.labels, ["must know"], "labels replaced");
    await A.rejectsStatus(() => updateSaved(other.id, first.saved.id, { note: "hijack" }), 404, "someone else's bookmark");
    await A.rejectsStatus(() => getSaved(other.id, first.saved.id), 404, "someone else can't read it");
    A.deepEq(Object.keys(savedStatus(owner.id, [mcq.id, "it_unknown"])), [mcq.id], "status only for own saved items");
    A.deepEq(savedStatus(other.id, [mcq.id]), {}, "status never reveals other users' bookmarks");

    A.ok(!SaveItemSchema.safeParse({ itemId: mcq.id, extra: 1 }).success, "unknown keys rejected");
    A.ok(!SaveItemSchema.safeParse({ itemId: "bad id!" }).success, "id format enforced");
    A.ok(!UpdateSavedSchema.safeParse({}).success, "an empty update is rejected");
    A.ok(!SaveItemSchema.safeParse({ itemId: mcq.id, labels: Array.from({ length: 9 }, (_, i) => `l${i}`) }).success, "label count capped");
  });

  test("list: filters, facets, delete", async () => {
    requireSaved();
    const { deleteSaved, latestFinishedInterviewId, listSaved, saveItem } = await import("@/server/saved");
    const u = (await createUser({ roleId: "ml" })).user;
    const iv = await playSession(u, { mode: "oa", roleId: "ml" }, { answers: 3 });
    A.eq(latestFinishedInterviewId(u.id), iv, "latest finished session with a report");
    const closed = itemRows(iv).filter((i) => i.status !== "active");
    const ids = closed.slice(0, 3).map((it, n) => saveItem(u.id, { itemId: it.id, labels: n === 0 ? ["focus"] : [] }).saved.id);
    const all = listSaved(u.id);
    A.eq(all.total, ids.length, "all saved listed");
    A.deepEq(all.items.map((i) => i.id).sort(), [...ids].sort(), "own items only");
    A.eq(all.facets.kinds.reduce((a, k) => a + k.count, 0), ids.length, "kind facets add up");
    A.deepEq(all.facets.labels.map((l) => [l.label, l.count]), [["focus", 1]], "label facet");
    const byLabel = listSaved(u.id, { label: "FOCUS" });
    A.eq(byLabel.items.length, 1, "label filter (case-insensitive)");
    A.eq(byLabel.total, ids.length, "total is before filtering");
    const kind = all.items[0].kind;
    A.ok(listSaved(u.id, { kind }).items.every((i) => i.kind === kind), "kind filter");
    A.eq(listSaved(u.id, { q: "zzz-no-such-words" }).items.length, 0, "text search");

    await A.rejectsStatus(() => deleteSaved(other.id, ids[0]), 404, "can't delete someone else's bookmark");
    deleteSaved(u.id, ids[0]);
    await A.rejectsStatus(() => deleteSaved(u.id, ids[0]), 404, "already deleted");
    A.eq(listSaved(u.id).total, ids.length - 1, "one fewer");
    A.eq(listSaved(other.id).total, 0, "other users see nothing");
  });
});
