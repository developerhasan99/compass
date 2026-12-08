import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { applyRemap, referencedIds } from "../services/remap.js";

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
