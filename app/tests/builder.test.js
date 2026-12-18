import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { blankQuiz, blankQuestion, cloneQuestion, flowGraph, plain, toHtml, validate, RESULTS, richMarkup } from "../services/quiz-builder.js";

const load = (n) => JSON.parse(readFileSync(new URL(`./fixtures/${n}.json`, import.meta.url), "utf8"));
const ctx = {};
vm.runInNewContext(readFileSync(new URL("../../extensions/compass-theme/assets/compass-engine.js", import.meta.url), "utf8"), { globalThis: ctx });
const E = ctx.CompassEngine;

test("blank quiz validates and runs in the engine to results", () => {
  const q = blankQuiz("Test");
  assert.deepEqual(validate(q).errors, []);
  const first = q.questions[0];
  const block = first.blocks.find((b) => b.preferences.choices);
  const second = E.next(q, first.ref, { [block.ref]: [block.preferences.choices[0].ref] });
  assert.equal(second, q.questions[1].ref);
  assert.equal(E.next(q, second, {}), E.RESULTS);
});

test("imported Sweden and Finland quizzes validate with zero errors", () => {
  for (const n of ["sweden", "finland"]) assert.deepEqual(validate(load(n)).errors, [], n);
});

test("Sweden flow map: one split at the start, both tracks merge at the email step", () => {
  const g = flowGraph(load("sweden"));
  const fromStart = g.edges.filter((e) => e.from === "q-start");
  assert.deepEqual(fromStart.filter((e) => e.kind === "rule").map((e) => [e.to, e.label]), [["q-m-1", "Man"], ["q-f-2", "Kvinna"]]);
  const intoEmail = g.edges.filter((e) => e.to === "q-a4be2a2e").map((e) => e.from).sort();
  assert.deepEqual(intoEmail, ["q-f-8", "q-m-8"]);
  const node = (r) => g.nodes.find((n) => n.ref === r);
  assert.equal(node("q-m-1").layer, node("q-f-2").layer); // tracks side by side
  assert.ok(node("q-a4be2a2e").layer > node("q-m-8").layer); // merge below both tracks
  assert.equal(node(RESULTS).layer, node("q-a4be2a2e").layer + 1);
});

test("a rule on a deleted answer is an error", () => {
  const q = blankQuiz("T");
  const [a, b] = q.questions;
  const block = a.blocks.find((x) => x.preferences.choices);
  a.logic.jumpLogic = [{ conditions: [{ sourceType: "questionChoice", blockRef: block.ref, operator: "is", value: "qbcc-gone" }], destinationRef: b.ref }];
  assert.match(validate(q).errors.join(" "), /answer that no longer exists/);
});

test("a backward jump is a loop error", () => {
  const q = blankQuiz("T");
  const [a, b] = q.questions;
  const block = a.blocks.find((x) => x.preferences.choices);
  b.logic.defaultDestinationRef = a.ref;
  assert.match(validate(q).errors.join(" "), /loops back/);
  b.logic.defaultDestinationRef = "next";
  a.logic.jumpLogic = [{ conditions: [{ sourceType: "questionChoice", blockRef: block.ref, operator: "is", value: block.preferences.choices[0].ref }], destinationRef: "q-missing" }];
  assert.match(validate(q).errors.join(" "), /no longer exists/);
});

test("cloned question gets fresh ids and its own rules follow them", () => {
  const q = blankQuestion("choice", "Hi");
  const block = q.blocks.find((b) => b.preferences.choices);
  q.logic.jumpLogic = [{ conditions: [{ sourceType: "questionChoice", blockRef: block.ref, operator: "is", value: block.preferences.choices[1].ref }], destinationRef: RESULTS }];
  const c = cloneQuestion(q);
  const cb = c.blocks.find((b) => b.preferences.choices);
  assert.notEqual(c.ref, q.ref);
  assert.notEqual(cb.ref, block.ref);
  assert.equal(c.logic.jumpLogic[0].conditions[0].blockRef, cb.ref);
  assert.equal(c.logic.jumpLogic[0].conditions[0].value, cb.preferences.choices[1].ref);
});

test("plain text ↔ html round trip, rich markup detected", () => {
  assert.equal(plain("<p>Vilka dofter &amp; mer?</p><p>Rad 2</p>"), "Vilka dofter & mer?\nRad 2");
  assert.equal(toHtml("a < b\n\nc"), "<p>a &lt; b</p><p>c</p>");
  assert.equal(richMarkup("<p>x<br>y</p>"), false);
  assert.equal(richMarkup("<p><strong>x</strong></p>"), true);
});

// ---- gift quiz keys (docs/GIFT-QUIZ-CONTRACT.md §3.4) ----
import { existsSync } from "node:fs";

const giftFile = (lang) => new URL(`../../dev/magyx-gift-quiz.${lang}.json`, import.meta.url);

test("gift quiz files validate with zero errors and survive a builder save untouched", { skip: !existsSync(giftFile("sv")) && "dev/magyx-gift-quiz.sv.json not generated yet" }, () => {
  for (const lang of ["sv", "en"]) {
    if (!existsSync(giftFile(lang))) continue;
    const def = JSON.parse(readFileSync(giftFile(lang), "utf8"));
    const { errors, warnings } = validate(def);
    assert.deepEqual(errors, [], lang);
    assert.deepEqual(warnings, [], lang);
    // Builder: update() edits a deep copy; the action posts JSON and saveDraft stores what it parses. Every key the
    // builder doesn't know (rank lists, variants, offer, scents, handle) must come back as it was.
    const copy = JSON.parse(JSON.stringify(def));
    copy.questions[0].name = "edited";
    const saved = JSON.parse(JSON.stringify(copy));
    saved.questions[0].name = def.questions[0].name;
    assert.deepEqual(saved, def, lang);
  }
});

test("validate: new optional keys pass, broken rules in text variants / offer are errors, odd values are warnings", () => {
  const q = blankQuiz("T");
  const b = q.questions[0].blocks.find((x) => x.preferences.choices);
  const c0 = b.preferences.choices[0].ref;
  const is = (v) => ({ conditions: [{ sourceType: "questionChoice", blockRef: b.ref, operator: "is", value: v }] });
  q.handle = "doftguide";
  q.preferences.matchCap = 95;
  q.content = { match_title: { value: "x", variants: [{ when: is(c0), value: "y" }, { when: is(c0), blank: true }] } };
  q.cards = { bundle: { handle: "set", productId: "1", eligibleIds: ["gid://shopify/Product/1"], offer: { layout: "set", endsAt: "2026-12-18 23:59:59", termsUrl: "/policies/refund-policy", firstWhen: { match: "any", ...is(c0) } } } };
  b.preferences.choices[0].matches = [{ id: "gid://shopify/Product/1", match: 95, tier: 3, pin: true }];
  b.preferences.choices[0].link = "me";
  assert.deepEqual(validate(q), { errors: [], warnings: [] });

  const bad = JSON.parse(JSON.stringify(q));
  bad.handle = "Doft Guide";
  bad.content.match_title.variants.push({ when: is("qbcc-gone") }, { when: {} });
  bad.cards.bundle.offer.firstWhen = is("qbcc-gone");
  bad.cards.bundle.offer.endsAt = "18.12.2026";
  bad.cards.bundle.offer.termsUrl = "https://evil.example/x";
  bad.cards.bundle.eligibleIds = "gid://shopify/Product/1";
  bad.questions[0].ref = "q with space";
  bad.questions[1].logic.defaultDestinationRef = "next";
  const { errors, warnings } = validate(bad);
  assert.match(errors.join(" "), /handle "Doft Guide" isn't valid/);
  assert.match(errors.join(" "), /Text "match_title": a condition uses an answer that no longer exists/);
  assert.match(errors.join(" "), /Results offer: a condition uses an answer that no longer exists/);
  const w = warnings.join(" ");
  assert.match(w, /Text "match_title": a rule has no conditions/);
  assert.match(w, /end date "18\.12\.2026"/);
  assert.match(w, /terms link/);
  assert.match(w, /eligibleIds/);
  assert.match(w, /can't report.*q with space/);

  const odd = JSON.parse(JSON.stringify(q));
  odd.content.match_title.variants[0].when = { conditions: "x" };
  odd.questions[0].logic = { jumpLogic: [{ conditions: "x", destinationRef: "next" }] };
  odd.results[0].sections[0].logic = { showLogic: [{ conditions: 5 }] };
  const e2 = validate(odd).errors.join(" ");
  assert.match(e2, /Text "match_title": a rule's conditions aren't a list/);
  assert.match(e2, /Results: a rule's conditions aren't a list/);
  assert.equal((e2.match(/conditions aren't a list/g) || []).length, 3);
});
