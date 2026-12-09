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
