// dev/magyx-scent-quiz.json: magyx.co /pages/scent-quiz rebuilt for tryscent.co (generated 2026-12-09).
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
const strip = (def) => JSON.stringify(def, (k, v) => (["name", "content", "label", "imageAltText", "errorMessage", "heading", "description"].includes(k) ? undefined : v));
const englishLines = new Set(JSON.stringify(quiz).match(/<p>[^<]{12,}<\/p>/g));
for (const lang of ["sv", "da", "fi"]) {
  const t = JSON.parse(readFileSync(new URL(`../../dev/magyx-scent-quiz.${lang}.json`, import.meta.url), "utf8"));
  test(`${lang} copy: valid, same logic/products as the source, no English left`, () => {
    assert.deepEqual(validate(t).errors, []);
    assert.equal(strip(t), strip(quiz));
    const left = (JSON.stringify(t).match(/<p>[^<]{12,}<\/p>/g) || []).filter((p) => englishLines.has(p));
    assert.deepEqual(left, []);
    for (const k of ["next", "add_to_cart", "bundle_cta", "proceed_to_cart"]) assert.ok(t.content[k].value);
  });
}
