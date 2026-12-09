import { test } from "node:test";
import assert from "node:assert/strict";
import { quizOrderFromWebhook, quizResponseId } from "../services/attribution.js";

const order = {
  admin_graphql_api_id: "gid://shopify/Order/1",
  created_at: "2026-12-08T10:00:00Z",
  total_price: "21.00",
  total_price_set: { shop_money: { amount: "239.00" } },
};

test("credits a quiz order in shop currency", () => {
  const row = quizOrderFromWebhook("s.myshopify.com", { ...order, note_attributes: [{ name: "_compass", value: "r1" }] });
  assert.equal(row.responseId, "r1");
  assert.equal(row.totalShop, "239.00");
  assert.equal(row.id, "gid://shopify/Order/1");
});

test("ignores orders without the quiz attribute", () => {
  assert.equal(quizOrderFromWebhook("s", { ...order, note_attributes: [] }), null);
  assert.equal(quizOrderFromWebhook("s", order), null);
});

test("checkout payload → quiz run id", () => {
  assert.equal(quizResponseId({ note_attributes: [{ name: "x", value: "1" }, { name: "_compass", value: "r9" }] }), "r9");
  assert.equal(quizResponseId({ note_attributes: [{ name: "_compass", value: "" }] }), null);
  assert.equal(quizResponseId({}), null);
});
