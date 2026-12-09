import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { answerTags, applyArchetypes, applyRemap, emailConsent, quizVariables, referencedIds } from "../services/remap.js";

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
