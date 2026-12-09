import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { applySegment, csv, daily, outcome, readableAnswers, segmentOptions, steps, topProducts, totals } from "../services/quiz-analytics.js";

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

test("totals: quiz funnel rates are shares of starts", () => {
  const rs = responses.map((r, i) => ({ ...r, id: "f" + i, cartedAt: i < 2 ? "x" : null, checkoutAt: i === 0 ? "x" : null }));
  // two orders from one run count as one buyer; an order from another run doesn't count
  const os = [{ responseId: "f0", totalShop: "1" }, { responseId: "f0", totalShop: "1" }, { responseId: "elsewhere", totalShop: "1" }];
  const t = totals(rs, os);
  assert.deepEqual([t.leads, t.optInRate, t.carted, t.cartRate, t.checkouts, t.checkoutRate, t.buyers, t.purchaseRate], [1, 0.25, 2, 0.5, 1, 0.25, 1, 0.25]);
  assert.equal(totals([], []).purchaseRate, 0);
});

test("daily buckets in the shop's time zone", () => {
  const d = daily(responses, orders, "2026-12-07T00:00:00Z", "2026-12-08T12:00:00Z", "Europe/Stockholm");
  // 2026-12-08T23:30Z is already Dec 9 in Stockholm → outside the range's days
  assert.deepEqual(d.map((x) => [x.day, x.responses, x.orders]), [["2026-12-07", 3, 1], ["2026-12-08", 0, 0]]);
});

test("daily funnel counts land on the run's start day", () => {
  const rs = [man({ id: "a", completedAt: "x", email: "a@b.se", cartedAt: "x", checkoutAt: "x" }), man({ id: "b" })];
  const d = daily(rs, [{ responseId: "a", createdAt: "2026-12-08T09:00:00Z", totalShop: "100" }], "2026-12-07T00:00:00Z", "2026-12-08T12:00:00Z", "UTC");
  assert.deepEqual(d[0], { day: "2026-12-07", responses: 2, completed: 1, leads: 1, carted: 1, checkouts: 1, buyers: 1, orders: 0, revenue: 0 });
  assert.deepEqual([d[1].orders, d[1].revenue, d[1].buyers], [1, 100, 0]);
});

// The completed man ordered twice; one order belongs to a run outside the range.
const stepOrders = [
  { responseId: responses[0].id, createdAt: "2026-12-07T12:00:00Z", totalShop: "300" },
  { responseId: responses[0].id, createdAt: "2026-12-07T13:00:00Z", totalShop: "39.98" },
  { responseId: "elsewhere", createdAt: "2026-12-07T13:00:00Z", totalShop: "999" },
];

test("steps: reach and exits per question, in quiz order", () => {
  const s = steps(sweden, responses, stepOrders);
  assert.deepEqual(s.map((x) => [x.ref, x.views, x.exits, x.kind]), [
    ["q-start", 4, 1, "choice"], ["q-m-1", 2, 1, "choice"], ["q-f-2", 1, 1, "choice"], ["q-a4be2a2e", 1, 0, "email"],
  ]);
  assert.equal(s[0].label, "START: Which Scents");
  assert.equal(s[1].reachRate, 0.5);
  assert.equal(s[3].emails, 1);
});

test("steps: per answer picks, orders, revenue, conversion", () => {
  const q1 = steps(sweden, responses, stepOrders)[0];
  assert.equal(q1.answered, 3);
  assert.deepEqual(q1.options.map((o) => [o.label, o.picked, o.orders, o.revenue, o.conversion]), [
    ["Man", 2, 2, 339.98, 0.5], ["Kvinna", 1, 0, 0, 0], // one of two men ordered (twice)
  ]);
});

test("segment: only men keeps the male track and its orders", () => {
  const opts = segmentOptions(sweden);
  const male = opts.find((o) => o.label === "START: Which Scents: Man");
  assert.equal(male.value, `${START}::qbcc-male`);
  const [r, o] = applySegment(responses, stepOrders, male.value);
  assert.equal(r.length, 2);
  assert.equal(o.length, 2);
  assert.ok(!steps(sweden, r, o).some((s) => s.ref === "q-f-2"));
  assert.deepEqual(applySegment(responses, stepOrders, "junk"), [responses, stepOrders]);
  const odd = [{ id: "x", path: ["q"], answers: { b: ["c::d"] } }];
  assert.equal(applySegment(odd, [], "b::c::d")[0].length, 1, "refs containing the separator still match");
});

test("outcome: results, carts, ordering runs", () => {
  const withCart = responses.map((r, i) => (i === 0 ? { ...r, cartedAt: "2026-12-07T10:06:00Z", checkoutAt: "2026-12-07T10:07:00Z" } : r));
  // the "elsewhere" order is not one of these runs, so it stays out
  assert.deepEqual(outcome(withCart, stepOrders), { starts: 4, results: 1, carted: 1, checkouts: 1, ordered: 1, revenue: 339.98 });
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

test("daily series walks calendar days across a DST change; previous period has the same length", async () => {
  const { daily } = await import("../services/quiz-analytics.js");
  const tz = "Europe/Stockholm";
  const to = "2027-04-10T22:30:00Z", from = new Date(Date.parse(to) - 90 * 864e5);
  const s = daily([{ id: "r", createdAt: new Date("2027-03-28T12:00:00Z") }], [], from, to, tz);
  const keys = s.map((d) => d.day);
  assert.ok(keys.includes("2027-03-28"));
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(s.find((d) => d.day === "2027-03-28").responses, 1);
  const prev = daily([], [], new Date(Date.parse(from) - 90 * 864e5), from, tz, s.length);
  assert.equal(prev.length, s.length);
});
