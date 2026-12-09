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
