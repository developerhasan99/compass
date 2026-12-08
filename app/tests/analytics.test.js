import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { choices, csv, daily, funnel, readableAnswers, topProducts, totals } from "../services/quiz-analytics.js";

const sweden = JSON.parse(readFileSync(new URL("./fixtures/sweden.json", import.meta.url), "utf8"));
const START = "qbc-8d5abb9a";
const man = (over = {}) => ({
  id: "r" + Math.random(), createdAt: "2026-12-07T10:00:00Z", completedAt: null,
  path: ["q-start", "q-m-1"], answers: { [START]: ["qbcc-male"] }, recommended: [], ...over,
});
const responses = [
  man({ completedAt: "2026-12-07T10:05:00Z", path: ["q-start", "q-m-1", "q-a4be2a2e"], recommended: ["gid://shopify/Product/1", "gid://shopify/Product/2"], email: "a@b.se" }),
  man(),
  man({ path: ["q-start"], answers: {} }),
  man({ createdAt: "2026-12-08T23:30:00Z", answers: { [START]: ["qbcc-female"] }, path: ["q-start", "q-f-2"], recommended: ["gid://shopify/Product/2"] }),
];
const orders = [{ createdAt: "2026-12-07T12:00:00Z", totalShop: "339.98" }];

test("totals: completion, conversion, revenue", () => {
  const t = totals(responses, orders);
  assert.equal(t.responses, 4);
  assert.equal(t.completed, 1);
  assert.equal(t.completionRate, 0.25);
  assert.equal(t.conversion, 0.25);
  assert.equal(t.revenue, 339.98);
});

test("daily buckets in the shop's time zone", () => {
  const d = daily(responses, orders, "2026-12-07T00:00:00Z", "2026-12-08T12:00:00Z", "Europe/Stockholm");
  // 2026-12-08T23:30Z is already Dec 9 in Stockholm → outside the range's days
  assert.deepEqual(d.map((x) => [x.day, x.responses, x.orders]), [["2026-12-07", 3, 1], ["2026-12-08", 0, 0]]);
});

test("funnel: views and exits per question, in quiz order", () => {
  const f = funnel(sweden, responses);
  assert.deepEqual(f.map((s) => [s.ref, s.views, s.exits]), [["q-start", 4, 1], ["q-m-1", 2, 1], ["q-f-2", 1, 1], ["q-a4be2a2e", 1, 0]]);
  assert.equal(f[0].label, "START: Which Scents");
});

test("choice distribution", () => {
  const q1 = choices(sweden, responses).find((q) => q.ref === "q-start");
  assert.equal(q1.answered, 3);
  assert.deepEqual(q1.options.map((o) => [o.label, o.count]), [["Man", 2], ["Kvinna", 1]]);
});

test("top recommended products", () => {
  assert.deepEqual(topProducts(responses), [{ id: "gid://shopify/Product/2", shown: 2 }, { id: "gid://shopify/Product/1", shown: 1 }]);
});

test("readable answers + CSV (quoted, formula-safe)", () => {
  assert.deepEqual(readableAnswers(sweden, responses[0])[0], { ref: "q-start", question: "START: Which Scents", answer: "Man" });
  const out = csv(sweden, [{ ...responses[0], email: "=cmd()", tags: ["a", "b"] }], { [responses[0].id]: "339.98" }).split("\n");
  assert.match(out[0], /^Date,Response ID,Email,Completed,Tags,Scores,Recommended,Order total,START: Which Scents,/);
  assert.match(out[1], /,"=cmd\(\)",yes,a b,,1 2,339.98,Man,/);
});
