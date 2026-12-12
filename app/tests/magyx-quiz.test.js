// dev/magyx-scent-quiz.json: magyx.co /pages/scent-quiz rebuilt for Compass, one file for every store (dev/magyx-scent-quiz.gen.cjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { validate } from "../services/quiz-builder.js";

const ctx = {};
vm.runInNewContext(readFileSync(new URL("../../extensions/compass-theme/assets/compass-engine.js", import.meta.url), "utf8"), { globalThis: ctx });
const E = ctx.CompassEngine;
const quiz = JSON.parse(readFileSync(new URL("../../dev/magyx-scent-quiz.json", import.meta.url), "utf8"));

test("magyx quiz file passes the builder's validation", () => {
  assert.deepEqual(validate(quiz).errors, []);
});

test("feminine, feminine-only path: profile copy + 6 picks, no unisex or men's scents", () => {
  const a = {}, path = [];
  const pick = { gender: "female", "unisex-f": "no", "scents-f": "warm", "mood-f": "sophisticated", "energy-f": "bold", "habit-f": "shifter", age: "1", "feel-f-warm-sophisticated-bold": "chic" };
  let ref = "q-gender";
  while (ref !== E.RESULTS) {
    path.push(ref);
    const key = ref.slice(2);
    a[`qbc-${key}`] = key === "notes" ? ["c-notes-vanilla"] : [`c-${key}-${pick[key]}`];
    ref = E.next(quiz, ref, a);
  }
  assert.deepEqual(path, ["q-gender", "q-unisex-f", "q-notes", "q-scents-f", "q-mood-f", "q-energy-f", "q-habit-f", "q-age", "q-feel-f-warm-sophisticated-bold"]);
  const shown = quiz.results[0].sections.filter((s) => E.showSection(quiz, s, a)).map((s) => s.ref);
  assert.deepEqual(shown, ["rs-f-warm-sophisticated-bold", "rs-picks-f-no"]);
  const picks = E.recommend(quiz, a, { collections: {} }).slots.flat();
  const excluded = quiz.results[0].sections.find((s) => s.ref === "rs-picks-f-no").blocks[0].preferences.slots[0].excludedProductsIds;
  assert.equal(picks.length, 6);
  assert.ok(picks.every((p) => !excluded.includes(p)));
});

// dev/magyx-scent-quiz.{sv,da,fi}.json (dev/magyx-scent-quiz.translate.cjs): same quiz, native copy per market.
// Translated: copy fields, choice.why phrases, scents' notes / vibe / occasion (designer names, ids and groups stay).
const strip = (def) => JSON.stringify(def, (k, v) =>
  ["name", "content", "label", "imageAltText", "errorMessage", "heading", "description", "body", "why", "notes", "vibe", "occ"].includes(k) ? undefined : v);
const englishLines = new Set(JSON.stringify(quiz).match(/<p>[^<]{12,}<\/p>/g));
for (const lang of ["sv", "da", "fi"]) {
  const t = JSON.parse(readFileSync(new URL(`../../dev/magyx-scent-quiz.${lang}.json`, import.meta.url), "utf8"));
  test(`${lang} copy: valid, same logic/products as the source, no English left`, () => {
    assert.deepEqual(validate(t).errors, []);
    assert.equal(strip(t), strip(quiz));
    const left = (JSON.stringify(t).match(/<p>[^<]{12,}<\/p>/g) || []).filter((p) => englishLines.has(p));
    assert.deepEqual(left, []);
    for (const k of ["next", "add_to_cart", "bundle_cta", "proceed_to_cart", "inspired_by", "why_proof"]) assert.ok(t.content[k].value);
    // designer names are proper names: never translated
    assert.deepEqual(t.scents.map((s) => s.inspired.name), quiz.scents.map((s) => s.inspired.name));
    const why = (d) => d.questions.flatMap((q) => q.blocks.flatMap((b) => (b.preferences.choices || []).filter((c) => c.why)));
    assert.equal(why(t).length, why(quiz).length);
    assert.ok(why(t).length > 0 && why(t).every((c) => Object.values(c.why).every((v) => !why(quiz).some((e) => Object.values(e.why).includes(v)))));
  });
}

// One file for every store: def.sources carries each scent's number, linkSources finds the store's own product.
import { applyRemap, linkSources } from "../services/remap.js";
test("on another store: scents are found by number, the ones it doesn't sell are skipped, still 6 picks", () => {
  const codes = Object.values(quiz.sources).map((s) => s.code);
  assert.equal(new Set(codes).size, 71);
  const gone = new Set(["487", "139", "484", "699", "55"]);
  const products = codes.filter((c) => !gone.has(c)).flatMap((c, i) => [
    { id: `gid://shopify/Product/${9000 + i}`, title: `Doftar som X – No. ${c.padStart(3, "0")}`, handle: `no-${c}`, skus: [`${c.padStart(3, "0")}w05`] },
    { id: `gid://shopify/Product/${8000 + i}`, title: `3-pack: X – No. ${c.padStart(3, "0")}, 3 x 50 ml`, handle: `no-${c}-3`, skus: [`${c.padStart(3, "0")}w05-3PK`] },
  ]);
  const { map, report } = linkSources(quiz, { products, collections: [] });
  assert.equal(Object.keys(map).length, 66);
  assert.ok(Object.values(map).every((id) => id.startsWith("gid://shopify/Product/9")), "single bottles, never the 3-pack");
  assert.deepEqual(Object.entries(report).filter(([, s]) => s === "missing").map(([id]) => quiz.sources[id].code).sort(), [...gone].sort());
  const live = applyRemap(quiz, map);
  const catalog = { collections: {}, products: Object.fromEntries(products.map((p) => [p.id, p.handle])) };
  // every answer path (no notes, first age option)
  let n = 0;
  (function walk(ref, a) {
    if (ref === E.RESULTS) {
      const picks = E.recommend(live, a, catalog).slots.flat();
      n++;
      assert.equal(picks.length, 6);
      assert.ok(picks.every((p) => catalog.products[p]), "only products this store sells");
      return;
    }
    const b = live.questions.find((q) => q.ref === ref).blocks.find((x) => x.type === "choice");
    const cs = b.preferences.multipleSelection ? [null] : ref === "q-age" ? [b.preferences.choices[0]] : b.preferences.choices;
    for (const c of cs) { const next = { ...a, [b.ref]: c ? [c.ref] : [] }; walk(E.next(live, ref, next), next); }
  })(live.questions[0].ref, {});
  assert.equal(n, 240);
});
