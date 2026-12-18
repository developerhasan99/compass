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
  for (const conditions of ["x", 5, { 0: {} }, true]) assert.equal(E.ruleMet({ conditions }, {}, null), false, String(conditions));
});

// ---- rank mode (recommendationSystem "rank"): tiers, pin, similar, boost, demote, matchCap ----
const one = (choices, extra = {}) => ({
  preferences: {}, ...extra,
  questions: [{ ref: "q1", blocks: [{ ref: "b1", type: "choice", preferences: { multipleSelection: true, choices } }], logic: {} }],
  results: [{ preferences: {}, sections: [{ logic: {}, blocks: [{ type: "slots", preferences: { recommendationSystem: "rank", slots: [{ maxRecommendedItems: 4, excludedProductsIds: [p(9)] }] } }] }] }],
});
const all = (q) => ({ b1: q.questions[0].blocks[0].preferences.choices.map((c) => c.ref) });
const plain = (x) => JSON.parse(JSON.stringify(x));

test("rank: higher tier first whatever the score; same tier by score, then the order offered", () => {
  const q = one([
    { ref: "a", matches: [{ id: p(1), match: 50, tier: 0 }, { id: p(2), match: 90, tier: 0 }, { id: p(3), match: 90, tier: 0 }] },
    { ref: "b", matches: [{ id: p(4), match: 60, tier: 2 }, { id: p(5), match: 80, tier: 1 }] },
  ]);
  assert.deepEqual(plain(E.rank(q, all(q)).ids), [4, 5, 2, 3, 1].map(p));
});

test("rank: per product the highest tier wins, then the highest %; a replacing entry takes its own place in line", () => {
  const q = one([
    { ref: "a", matches: [{ id: p(1), match: 0, tier: 0 }, { id: p(2), match: 0, tier: 0 }, { id: p(3), match: 0, tier: 0 }] },
    { ref: "b", matches: [{ id: p(3), match: 80, tier: 2 }, { id: p(1), match: 80, tier: 2 }, { id: p(1), match: 70, tier: 2 }, { id: p(2), match: 99, tier: 1 }] },
  ]);
  const r = E.rank(q, all(q));
  assert.deepEqual(plain(r.ids), [3, 1, 2].map(p), "3 and 1 tie at tier 2: 3 was offered first at that tier");
  assert.deepEqual(plain(r.match), { [p(3)]: 80, [p(1)]: 80, [p(2)]: 99 }, "a tier-0 match of 0 shows no %");
});

test("rank: demoted products sink below the rest, a pinned one (the favourite) stays", () => {
  const q = one([
    { ref: "fav", matches: [{ id: p(1), match: 95, tier: 3, pin: true }] },
    { ref: "list", matches: [2, 3, 4].map((n) => ({ id: p(n), match: 90 - n, tier: 2 })) },
    { ref: "dis", demote: [p(1), p(2)] },
  ]);
  const r = E.rank(q, all(q));
  assert.deepEqual(plain(r.ids), [1, 3, 4, 2].map(p));
  assert.deepEqual(plain(r.pinned), { [p(1)]: true });
});

test("rank: boost adds only at its tier (or at any tier when none is given), only to products already offered", () => {
  const q = one([
    { ref: "a", matches: [{ id: p(1), match: 80, tier: 2 }, { id: p(2), match: 79, tier: 2 }, { id: p(3), match: 70, tier: 1 }, { id: p(4), match: 69, tier: 1 }] },
    { ref: "n1", boost: { tier: 2, add: 2, ids: [p(2), p(4), p(7)] } },
    { ref: "n2", boost: [{ add: 2, ids: [p(4)] }] },
  ]);
  const r = E.rank(q, all(q));
  assert.deepEqual(plain(r.ids), [2, 1, 4, 3].map(p), "2 gets +2 (tier 2), 4 gets +2 only from the untiered boost");
  assert.deepEqual(plain(r.match), { [p(2)]: 81, [p(1)]: 80, [p(4)]: 71, [p(3)]: 70 });
  assert.equal(r.match[p(7)], undefined, "boost never adds a product");
});

test("rank: similar scores every other scent by shared groups, ties keep quiz.scents order", () => {
  const scents = [
    { id: p(5), groups: ["vanilla"] }, { id: p(1), groups: ["vanilla", "amber"] }, { id: p(2), groups: ["citrus"] },
    { id: p(3), groups: ["vanilla", "amber", "musk"] }, { id: p(4), groups: ["amber"] }, { id: p(6), groups: [] },
  ];
  const q = one([{ ref: "fav", matches: [{ id: p(1), match: 95, tier: 3, pin: true }], similar: { id: p(1), tier: 1, base: 78, span: 12 } }], { scents });
  const r = E.rank(q, all(q));
  // overlap / min(size): 5 → 1/1, 3 → 2/2, 4 → 1/1, 2 → 0, 6 → 0 (empty groups)
  assert.deepEqual(plain(r.ids), [1, 5, 3, 4, 2, 6].map(p));
  assert.deepEqual(plain(r.match), { [p(1)]: 95, [p(5)]: 90, [p(3)]: 90, [p(4)]: 90, [p(2)]: 78, [p(6)]: 78 });
});

test("rank: preferences.matchCap caps the %, recommend() takes the ranked list through the slot filters", () => {
  const q = one([{ ref: "a", matches: [9, 8, 7, 6, 5, 4].map((n) => ({ id: p(n), match: 90 + n, tier: 2 })) }], { preferences: { matchCap: 95 } });
  assert.deepEqual(plain(E.matches(q, all(q))), { [p(9)]: 95, [p(8)]: 95, [p(7)]: 95, [p(6)]: 95, [p(5)]: 95, [p(4)]: 94 });
  const cat = { collections: {}, products: Object.fromEntries([9, 8, 6, 5, 4].map((n) => [p(n), `h${n}`])) };
  assert.deepEqual(plain(E.recommend(q, all(q), cat).slots), [[8, 6, 5, 4].map(p)], "9 excluded by the slot, 7 not sold here, max 4");
  assert.deepEqual(plain(E.recommend(q, all(q), cat, true).slots), [[8, 6, 5, 4].map(p)]);
});

test("rank: bad data never throws and is ignored", () => {
  const q = one([
    { ref: "a", matches: { id: p(1) }, similar: { id: p(99) }, boost: null, demote: "x" },
    { ref: "b", matches: [null, { id: 5, match: 80 }, { id: p(2), match: "x" }, { id: p(3), match: -1 }, { id: p(4), match: "60", tier: "2" }], boost: [null, { ids: "x" }], similar: null },
    null,
  ], { scents: "nope", preferences: { matchCap: "x" } });
  q.questions[0].blocks[0].preferences.choices[2] = null;
  const r = E.rank(q, { b1: ["a", "b"] });
  assert.deepEqual(plain(r.ids), [p(4)]);
  assert.deepEqual(plain(r.match), { [p(4)]: 60 });
  assert.deepEqual(plain(E.rank({ questions: [] }, {}).ids), []);
});

// The match % before rank mode existed (max % per product, rounded, capped at 100). Every file without the new keys
// must give exactly this.
function oldMatches(quiz, answers) {
  const out = {};
  quiz.questions.forEach((q) => (q.blocks || []).forEach((b) => ((b.preferences && b.preferences.choices) || []).forEach((c) => {
    if (((answers && answers[b.ref]) || []).indexOf(c.ref) === -1) return;
    (c.matches || []).forEach((m) => {
      const n = Number(m && m.match);
      if (m && typeof m.id === "string" && n > 0 && !(out[m.id] >= n)) out[m.id] = Math.min(100, Math.round(n));
    });
  })));
  return out;
}

test("matches(): unchanged for quiz files without the rank keys (magyx scent quiz, Sweden, Finland)", () => {
  const magyx = JSON.parse(readFileSync(new URL("../../dev/magyx-scent-quiz.sv.json", import.meta.url), "utf8"));
  for (const quiz of [magyx, sweden, finland]) {
    const blocks = quiz.questions.flatMap((q) => q.blocks.filter((b) => b.preferences?.choices?.length));
    for (let seed = 0; seed < 40; seed++) {
      const answers = Object.fromEntries(blocks.map((b, i) => [b.ref, [b.preferences.choices[(seed * 7 + i * 3) % b.preferences.choices.length].ref]]));
      assert.deepEqual(plain(E.matches(quiz, answers)), oldMatches(quiz, answers));
    }
  }
  const withMatches = magyx.questions.some((q) => q.blocks.some((b) => b.preferences?.choices?.some((c) => c.matches?.length)));
  assert.ok(withMatches, "the magyx file really carries matches");
});
