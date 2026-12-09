// Runs the real storefront engine against TryScent's RevenueHunt quizzes (fixtures pulled 2026-12-08).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const ctx = {};
vm.runInNewContext(
  readFileSync(new URL("../../extensions/compass-theme/assets/compass-engine.js", import.meta.url), "utf8"),
  { globalThis: ctx },
);
const E = ctx.CompassEngine;
const load = (n) => JSON.parse(readFileSync(new URL(`./fixtures/${n}.json`, import.meta.url), "utf8"));
const sweden = load("sweden");
const finland = load("finland");

const MEN = "gid://shopify/Collection/300524699718";
const WOMEN = "gid://shopify/Collection/307431276614";
const p = (n) => `gid://shopify/Product/${n}`;
const catalog = { collections: { [MEN]: [1, 2, 3, 4, 5, 6, 7].map(p), [WOMEN]: [8, 9].map(p) } };

test("gender fork jumps to the right track, tracks converge on email, then results", () => {
  assert.equal(E.next(sweden, "q-start", { "qbc-8d5abb9a": ["qbcc-male"] }), "q-m-1");
  assert.equal(E.next(sweden, "q-start", { "qbc-8d5abb9a": ["qbcc-female"] }), "q-f-2");
  assert.equal(E.next(sweden, "q-m-8", {}), "q-a4be2a2e");
  assert.equal(E.next(sweden, "q-f-8", {}), "q-a4be2a2e");
  assert.equal(E.next(sweden, "q-a4be2a2e", {}), E.RESULTS);
});

test("progress follows the visitor's path (10 steps), not all 18 questions", () => {
  const a = { "qbc-8d5abb9a": ["qbcc-male"] };
  assert.equal(E.progress(sweden, ["q-start"], {}), 0);
  assert.equal(E.progress(sweden, ["q-start", "q-m-1"], a), 0.1);
  assert.equal(E.progress(sweden, ["q-start", "q-m-1", "q-m-2", "q-m-3", "q-m-4", "q-m-5", "q-m-6", "q-m-7", "q-m-8", "q-a4be2a2e"], a), 0.9);
});

test("scores archetypes, collects tags, upvotes gender collection", () => {
  const s = E.score(sweden, {
    "qbc-8d5abb9a": ["qbcc-male"],
    "qbc-116be493": ["qbcc-c54a597b"], // +1 archetype-b, tag archetype:sensual
  });
  assert.deepEqual({ ...s.scores }, { "v-archetype-b": 1 });
  assert.deepEqual([...s.tags], ["archetype:sensual"]);
  assert.equal(s.votes[MEN], 1);
  assert.equal(s.winner, "v-archetype-b");
});

test("upvotes: top 5 of the gender collection in collection order (RevenueHunt behaviour)", () => {
  const r = E.recommend(sweden, { "qbc-8d5abb9a": ["qbcc-male"] }, catalog);
  assert.deepEqual([...r.slots[0]], [1, 2, 3, 4, 5].map(p));
});

test("variableUpvotes: winning archetype lifts its products to the top", () => {
  const quiz = structuredClone(sweden);
  quiz.results[0].sections[0].blocks[1].preferences.variableUpvotes = { "v-archetype-b": [p(6)] };
  const r = E.recommend(quiz, { "qbc-8d5abb9a": ["qbcc-male"], "qbc-116be493": ["qbcc-c54a597b"] }, catalog);
  assert.deepEqual([...r.slots[0]], [6, 1, 2, 3, 4].map(p));
});

test("fixed: Finland shows its 3 hand-picked products whatever the answers", () => {
  const r = E.recommend(finland, {}, { collections: {} });
  assert.deepEqual(JSON.parse(JSON.stringify(r.slots)), [[p(8245969649734)], [p(8245969322054)], [p(8245969846342)]]);
});

test("broken references never throw", () => {
  assert.equal(E.next(sweden, "nope", {}), E.RESULTS);
  assert.deepEqual([...E.recommend(sweden, {}, null).slots[0]], []);
});

test("archetype collections (via applyArchetypes): overlap with the gender list ranks first, other gender stays out", async () => {
  const { applyArchetypes } = await import("../services/remap.js");
  const SENSUAL = "gid://shopify/Collection/77"; // mixed: two men's (3, 7) + one women's (8) perfume
  const quiz = applyArchetypes(sweden, { "v-archetype-b": [SENSUAL] });
  const cat = { collections: { ...catalog.collections, [SENSUAL]: [3, 7, 8].map(p) } };
  const r = E.recommend(quiz, { "qbc-8d5abb9a": ["qbcc-male"], "qbc-116be493": ["qbcc-c54a597b"] }, cat);
  assert.deepEqual([...r.slots[0]], [3, 7, 1, 2, 4].map(p));
});

// ---- Compass logic extensions (builder): OR rules, score / top-archetype conditions, results show-logic ----
const mini = () => ({
  questions: [
    { ref: "q1", blocks: [{ ref: "b1", type: "choice", preferences: { type: "multiple_choice", choices: [
      { ref: "a", label: "A", calculations: [{ variableRef: "v-x", operation: "add", value: 2 }] },
      { ref: "b", label: "B", calculations: [{ variableRef: "v-y", operation: "add", value: 1 }] },
      { ref: "c", label: "C", calculations: [] },
    ] } }], logic: { jumpLogic: [], defaultDestinationRef: "next" } },
    { ref: "q2", blocks: [], logic: {} },
    { ref: "q3", blocks: [], logic: {} },
  ],
  results: [{ sections: [], preferences: {} }],
});

test("ANY rule jumps when one condition holds; ALL (default) needs every one", () => {
  const q = mini();
  const conds = [
    { sourceType: "questionChoice", blockRef: "b1", operator: "is", value: "a" },
    { sourceType: "questionChoice", blockRef: "b1", operator: "is", value: "b" },
  ];
  q.questions[0].logic.jumpLogic = [{ conditions: conds, destinationRef: "q3" }];
  assert.equal(E.next(q, "q1", { b1: ["a"] }), "q2");
  q.questions[0].logic.jumpLogic[0].match = "any";
  assert.equal(E.next(q, "q1", { b1: ["a"] }), "q3");
  assert.equal(E.next(q, "q1", { b1: ["b"] }), "q3");
  assert.equal(E.next(q, "q1", { b1: ["c"] }), "q2");
});

test("score and top-archetype conditions", () => {
  const q = mini();
  q.questions[0].logic.jumpLogic = [
    { conditions: [{ sourceType: "variable", variableRef: "v-x", operator: "gte", value: 2 }], destinationRef: "q3" },
    { conditions: [{ sourceType: "winner", value: "v-y" }], destinationRef: E.RESULTS },
  ];
  assert.equal(E.next(q, "q1", { b1: ["a"] }), "q3");
  assert.equal(E.next(q, "q1", { b1: ["b"] }), E.RESULTS);
  assert.equal(E.next(q, "q1", { b1: ["c"] }), "q2"); // no score, no winner
  assert.equal(E.next(q, "q1", {}), "q2");
});

test("results sections: show-logic rules, else defaultShow", () => {
  const q = mini();
  const sec = { logic: { defaultShow: false, showLogic: [{ conditions: [{ sourceType: "winner", value: "v-x" }] }] } };
  assert.equal(E.showSection(q, sec, { b1: ["a"] }), true);
  assert.equal(E.showSection(q, sec, { b1: ["b"] }), false);
  assert.equal(E.showSection(q, { logic: { defaultShow: true, showLogic: [] } }, {}), true);
  assert.equal(E.showSection(q, {}, {}), true);
  assert.equal(E.showSection(q, { logic: { defaultShow: false } }, {}), false);
});

test("bad logic data never throws", () => {
  const q = mini();
  q.questions[0].logic.jumpLogic = [{ conditions: [null, { sourceType: "nope" }], destinationRef: "q3" }, {}];
  assert.equal(E.next(q, "q1", { b1: ["a"] }), "q2");
  assert.equal(E.showSection(q, { logic: { showLogic: [{}, null] } }, {}), true);
});
