import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { answerTags, applyArchetypes, applyCards, applyRemap, emailConsent, metafieldText, quizVariables, referencedIds } from "../services/remap.js";

const sweden = JSON.parse(readFileSync(new URL("./fixtures/sweden.json", import.meta.url)));
const MEN = "gid://shopify/Collection/300524699718";

test("referencedIds lists collections with the answers that use them", () => {
  const refs = referencedIds(sweden);
  assert.deepEqual([...refs.get(MEN)], ["Man"]);
  assert.deepEqual([...refs.get("gid://shopify/Collection/307431276614")], ["Kvinna"]);
});

test("applyRemap swaps whole gids only and leaves the original untouched", () => {
  const to = "gid://shopify/Collection/1";
  const out = applyRemap(sweden, { [MEN]: to, "gid://shopify/Collection/30052469971": "gid://shopify/Collection/2" });
  assert.ok(referencedIds(out).has(to));
  assert.ok(!referencedIds(out).has(MEN));
  assert.ok(referencedIds(sweden).has(MEN));
  assert.equal(applyRemap(sweden, {}), sweden);
});

test("quizVariables lists the archetype variables with their tags", () => {
  const vars = quizVariables(sweden);
  assert.deepEqual([...vars.keys()].sort(), ["v-archetype-a", "v-archetype-b", "v-archetype-c", "v-archetype-d", "v-archetype-e"]);
  assert.deepEqual([...vars.get("v-archetype-b")].sort(), ["romantic", "sensual"]);
});

test("applyArchetypes sets variableUpvotes on upvote slots, skips fixed results, empty = no-op", () => {
  const ids = ["gid://shopify/Collection/9"];
  const out = applyArchetypes(sweden, { "v-archetype-b": ids, "v-archetype-c": [] });
  const slots = out.results[0].sections.flatMap((s) => s.blocks).find((b) => b.type === "slots");
  assert.deepEqual(slots.preferences.variableUpvotes, { "v-archetype-b": ids });
  assert.ok(referencedIds(out).has(ids[0]), "publish resolves archetype collections");
  assert.equal(applyArchetypes(sweden, {}), sweden);
  const finland = JSON.parse(readFileSync(new URL("./fixtures/finland.json", import.meta.url)));
  const f = applyArchetypes(finland, { x: ids });
  assert.ok(!f.results[0].sections.flatMap((s) => s.blocks).some((b) => b.preferences?.variableUpvotes));
});

test("answerTags comes from the stored quiz, ignoring unknown choices", () => {
  const tags = answerTags(sweden, { "qbc-116be493": ["qbcc-c54a597b", "forged"], "nope": ["x"] });
  assert.deepEqual(tags, ["archetype:sensual"]);
  assert.deepEqual(answerTags(sweden, {}), []);
});

test("emailConsent follows the email step (Sweden asks, single opt-in)", () => {
  assert.deepEqual(emailConsent(sweden), { optInLevel: "SINGLE_OPT_IN" });
  assert.equal(emailConsent({ questions: [] }), null);
});

test("metafieldText: text, lists and rich text become one short line; references give nothing", () => {
  assert.equal(metafieldText("single_line_text_field", " Söt "), "Söt");
  assert.equal(metafieldText("list.single_line_text_field", '["Håller 12+ timmar","Eau de parfum"]'), "Håller 12+ timmar, Eau de parfum");
  const rich = JSON.stringify({ type: "root", children: [{ type: "paragraph", children: [{ type: "text", value: "Crisp" }, { type: "text", value: "blackcurrant." }] }] });
  assert.equal(metafieldText("rich_text_field", rich), "Crisp blackcurrant.");
  assert.equal(metafieldText("metaobject_reference", "gid://shopify/Metaobject/1"), "");
  assert.equal(metafieldText("list.single_line_text_field", "not json"), "");
  assert.ok(metafieldText("multi_line_text_field", "x".repeat(400)).length <= 140);
});

test("applyCards: typed line wins, fields join in order, unknown products dropped, bundle normalised", () => {
  const P = (n) => `gid://shopify/Product/${n}`;
  const def = { questions: [] };
  const out = applyCards(def, {
    fields: ["custom.fragrance_family", "custom.occasion"],
    subtitles: { [P(1)]: "Our pick for date night", [P(9)]: "not in this quiz" },
    bundle: { productId: P(8468974764102), handle: "6-x-50ml-parfymflasko", max: "40", label: "Get all {{count}}" },
  }, {
    [P(1)]: { "custom.fragrance_family": "Söt" },
    [P(2)]: { "custom.fragrance_family": "Söt", "custom.occasion": "Dejtkväll" },
    [P(3)]: {},
  });
  assert.deepEqual(out.cards.subtitles, { [P(1)]: "Our pick for date night", [P(2)]: "Söt · Dejtkväll" });
  assert.deepEqual(out.cards.bundle, { handle: "6-x-50ml-parfymflasko", productId: "8468974764102", max: 12, label: "Get all {{count}}" });
  assert.equal(def.cards, undefined, "input untouched");
  assert.equal(applyCards(def, {}, {}), def, "nothing set = same definition");
});
