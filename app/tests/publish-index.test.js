// planStorefront: what publish() writes under Shopify's 128 KB JSON-metafield cap (docs/GIFT-QUIZ-CONTRACT.md §3.1).
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { INDEX_BUDGET, bytes, catalogFor, fillFiles, indexFiles, planStorefront } from "../services/storefront.js";
import { referencedIds } from "../services/remap.js";

const sweden = JSON.parse(readFileSync(new URL("./fixtures/sweden.json", import.meta.url)));
const P = (n) => `gid://shopify/Product/${n}`;
const C = (n) => `gid://shopify/Collection/${n}`;

// A catalog for every id a quiz references: collections hold one product each.
function catalogOf(...defs) {
  const collections = {}, products = {};
  defs.forEach((d, i) => {
    for (const id of referencedIds(d).keys()) {
      if (id.includes("/Collection/")) {
        const p = P(9_000_000 + Object.keys(collections).length * 10 + i);
        collections[id] = [p];
        products[p] = `h-${p.split("/").pop()}`;
      } else products[id] = `h-${id.split("/").pop()}`;
    }
  });
  return { collections, products };
}
// A small linked quiz (rank-mode keys) and a big one, sized by a filler string.
const gift = (fill = "", extra = {}) => ({
  name: "Hitta rätt doft",
  handle: "doftguide",
  questions: [{ ref: "q-start", blocks: [{ ref: "b-start", type: "choice", preferences: { choices: [{ ref: "c-start-me", label: "Åt mig", link: "me", matches: [{ id: P(1), match: 95, tier: 3, pin: true }] }] } }] }],
  results: [],
  scents: [{ id: P(2), no: "002", name: "Ä".repeat(fill.length) }],
  cards: { bundle: { handle: "set", productId: "1", eligibleIds: [P(3)], offer: { layout: "set" } } },
  ...extra,
});
const swedenQ = { id: "sweden1", handle: null, marketId: "gid://shopify/Market/1", isDefault: true, definition: sweden };

test("today's shop (one market quiz, no handle): inline, no files, catalog only its own", () => {
  const catalog = catalogOf(sweden);
  const { index, files } = planStorefront({ quizzes: [swedenQ], catalog, current: null });
  assert.equal(index.version, 2);
  assert.equal(index.default, "sweden1");
  assert.deepEqual(index.byMarket, { "gid://shopify/Market/1": "sweden1" });
  assert.equal(index.quizzes.sweden1, sweden, "inline: old renderers keep reading it");
  assert.equal(index.links, undefined);
  assert.deepEqual(files, []);
  assert.deepEqual(index.catalog, catalog);
  assert.ok(bytes(index) < INDEX_BUDGET);
});

test("a quiz with a handle: file + link, never inline, its catalog in the file only", () => {
  const g = gift();
  const catalog = catalogOf(sweden, g);
  const { index, files } = planStorefront({ quizzes: [swedenQ, { id: "giftsv", handle: "doftguide", definition: g }], catalog, current: null });
  assert.deepEqual(Object.keys(index.quizzes), ["sweden1"], "not a market quiz: not in quizzes");
  assert.deepEqual(index.links, [{ handle: "doftguide", id: "giftsv", src: "", hash: files[0].hash }]);
  assert.equal(files.length, 1);
  const f = files[0];
  assert.match(f.name, /^compass-giftsv-[0-9a-f]{12}\.json$/);
  assert.equal(f.src, null, "needs an upload");
  const body = JSON.parse(f.body);
  assert.deepEqual(Object.keys(body), ["version", "id", "handle", "definition", "catalog"]);
  assert.equal(body.handle, "doftguide");
  assert.deepEqual(Object.keys(body.catalog.products).sort(), [P(1), P(2), P(3)].sort(), "matches, scents and set ids are in its catalog");
  assert.ok(!(P(1) in index.catalog.products), "the index carries only inline quizzes' catalog");
  // urls go in after the upload
  f.src = "https://cdn.shopify.com/s/files/1/0/files/" + f.name + "?v=1";
  f.fileId = "gid://shopify/GenericFile/7";
  const filled = fillFiles(index, files);
  assert.deepEqual(filled.links[0], { handle: "doftguide", id: "giftsv", src: f.src, hash: f.hash, fileId: f.fileId });
  assert.equal(filled.quizzes.sweden1, sweden);
});

test("market quiz with a handle: inline for the market AND a file for its link", () => {
  const g = gift();
  const { index, files } = planStorefront({ quizzes: [{ id: "g", handle: "doftguide", isDefault: true, definition: g }], catalog: catalogOf(g), current: null });
  assert.equal(index.quizzes.g, g);
  assert.equal(index.links[0].id, "g");
  assert.equal(files.length, 1);
});

test("published quiz with no market, not default and no handle is left out; bad or repeated handles are ignored", () => {
  const g = gift();
  const { index, files } = planStorefront({
    quizzes: [swedenQ, { id: "x", definition: g }, { id: "y", handle: "Bad Handle", definition: g }, { id: "a", handle: "same", definition: g }, { id: "b", handle: "same", definition: g }],
    catalog: catalogOf(sweden, g), current: null,
  });
  assert.deepEqual(Object.keys(index.quizzes), ["sweden1"]);
  assert.deepEqual(index.links.map((l) => [l.handle, l.id]), [["same", "a"]]);
  assert.deepEqual(files.map((f) => f.id), ["a"]);
});

test("unchanged file is reused from the current index; a changed one gets a new name", () => {
  const g = gift();
  const quizzes = [{ id: "giftsv", handle: "doftguide", definition: g }];
  const catalog = catalogOf(g);
  const first = planStorefront({ quizzes, catalog, current: null });
  first.files[0].src = "https://cdn.shopify.com/s/files/1/a.json?v=1";
  first.files[0].fileId = "gid://shopify/GenericFile/1";
  const live = fillFiles(first.index, first.files);
  const again = planStorefront({ quizzes, catalog, current: live });
  assert.equal(again.files[0].src, first.files[0].src);
  assert.equal(again.files[0].fileId, "gid://shopify/GenericFile/1");
  assert.deepEqual(again.index, live, "same quiz → same index, no upload");
  const changed = planStorefront({ quizzes: [{ ...quizzes[0], definition: { ...g, name: "Ny" } }], catalog, current: live });
  assert.notEqual(changed.files[0].hash, first.files[0].hash);
  assert.equal(changed.files[0].src, null);
  // a v1 index (today's live shape) has no files to reuse
  assert.equal(indexFiles({ version: 1, quizzes: { a: sweden } }).size, 0);
});

test("over budget: the largest inline market quiz moves to a file (å/ä/ö counted in bytes), until it fits", () => {
  // 50,000 "Ä" = 100,000 bytes but only 50,000 characters: a .length check would let it through.
  const big = gift("x".repeat(50_000), { handle: undefined });
  assert.ok(JSON.stringify(big).length < INDEX_BUDGET && bytes(big) > INDEX_BUDGET - bytes(sweden));
  const quizzes = [swedenQ, { id: "big", marketId: "gid://shopify/Market/2", definition: big }];
  const { index, files } = planStorefront({ quizzes, catalog: catalogOf(sweden, big), current: null });
  assert.equal(index.quizzes.sweden1, sweden, "the smaller live quiz stays inline");
  assert.deepEqual(index.quizzes.big, { src: "", hash: files[0].hash });
  assert.equal(JSON.parse(files[0].body).handle, null);
  assert.ok(!(P(1) in index.catalog.products), "moved quiz's catalog leaves the index");
  assert.ok(bytes(index) <= INDEX_BUDGET);
  // nothing left to move
  assert.throws(() => planStorefront({ quizzes, catalog: catalogOf(sweden, big), current: null, budget: 200 }), /too large for the storefront index/);
});

test("catalogFor: a quiz's own collections with their products, and its products", () => {
  const def = { questions: [{ blocks: [{ preferences: { choices: [{ label: "x", upvotedCollectionsIds: [C(1)], upvotedProductsIds: [P(5), P(404)] }] } }] }] };
  const out = catalogFor(def, { collections: { [C(1)]: [P(1), P(2)], [C(9)]: [P(9)] }, products: { [P(1)]: "a", [P(2)]: "b", [P(5)]: "e", [P(9)]: "z" } });
  assert.deepEqual(out, { collections: { [C(1)]: [P(1), P(2)] }, products: { [P(1)]: "a", [P(2)]: "b", [P(5)]: "e" } });
});

test("live shop + both gift files: Sweden inline as today, gift quizzes only as links, index far under the cap", { skip: !existsSync(new URL("../../dev/magyx-gift-quiz.sv.json", import.meta.url)) && "gift files not generated yet" }, () => {
  const load = (l) => { const d = JSON.parse(readFileSync(new URL(`../../dev/magyx-gift-quiz.${l}.json`, import.meta.url), "utf8")); delete d.sources; return d; };
  const sv = load("sv"), en = load("en");
  const quizzes = [swedenQ, { id: "giftsv", handle: sv.handle, definition: sv }, { id: "giften", handle: en.handle, definition: en }];
  const { index, files } = planStorefront({ quizzes, catalog: catalogOf(sweden, sv, en), current: null });
  assert.equal(index.quizzes.sweden1, sweden);
  assert.deepEqual(index.links.map((l) => l.handle), ["doftguide", "scent-finder"]);
  assert.ok(bytes(index) < bytes({ ...index, links: undefined }) + 1000, "links cost a few hundred bytes");
  assert.ok(bytes(index) <= INDEX_BUDGET);
  for (const f of files) {
    const body = JSON.parse(f.body);
    assert.equal(body.definition.questions.length, (f.id === "giftsv" ? sv : en).questions.length);
    assert.equal(Object.keys(body.catalog.products).length, (f.id === "giftsv" ? sv : en).scents.length, "every scent, match and set id resolves");
  }
});
