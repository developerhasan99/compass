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

// ---- the same quiz on another store ----
import { linkSources, productKey, withSources } from "../services/remap.js";

test("productKey: scent number from the SKU, else the title; packs and special editions are told apart", () => {
  assert.deepEqual(productKey({ title: "Doftar som Born in Roma – No. 469", skus: ["469w03", "469w05", "469w"] }), { code: "469", pack: false, plain: true });
  assert.deepEqual(productKey({ title: "Born in Roma Intense (30% EDP) – No. 469", skus: ["469w03I", "469wI"] }), { code: "469", pack: false, plain: false });
  assert.deepEqual(productKey({ title: "3-pack: Born in Roma – No. 469, 3 x 50 ml", skus: ["469w05-3PK"] }), { code: "469", pack: true, plain: false });
  // no SKU: the title's own number wins over a number in a designer name
  assert.equal(productKey({ title: "No. 5 Dupe: MAGYX No. 077 – Inspired by Chanel No. 5" }).code, "77");
  assert.equal(productKey({ title: "Inspiré de... Rouge 540 - N° 466" }).code, "466");
  assert.equal(productKey({ title: "Pomarańcza-Paczula Nr 067W" }).code, "67");
  assert.equal(productKey({ title: "Y 3-Pack: MAGYX No. 283 x 3 (50 ml)" }).pack, true);
  // not a scent: bundles, gift sets, other brands
  assert.equal(productKey({ title: "6 X 50ml Perfume Wardrobe", skus: ["bundle6x50-ts"] }).code, null);
  assert.equal(productKey({ title: "Midnight Drama Luxury Fragrance - UTIQUE", skus: ["502066.01"] }).code, null);
  assert.equal(productKey({ title: "Presentset 3x50 ml", skus: ["GIFTSET-438-159-067"] }).code, null);
});

test("linkSources: finds this store's product for each source entry, reports look-alikes and gaps", () => {
  const P = (n) => `gid://shopify/Product/${n}`, C = (n) => `gid://shopify/Collection/${n}`;
  const choice = (ids, cols = []) => ({ label: "x", upvotedProductsIds: ids, upvotedCollectionsIds: cols });
  const def = {
    questions: [{ blocks: [{ preferences: { choices: [choice([P(1), P(2), P(3), P(4), P(5), P(6), P(7)], [C(1), C(2)])] } }] }],
    sources: {
      [P(1)]: { type: "product", code: "469", title: "Pink Vanilla – No. 469 (inspired by Born in Roma)" },
      [P(2)]: { type: "product", code: "067", title: "Orange Patchouli – No. 067 (inspired by Mademoiselle Intense)" },
      [P(3)]: { type: "product", code: "139", title: "Paris Muse – No. 139" },
      [P(4)]: { type: "product", title: "Midnight Drama Luxury Fragrance - UTIQUE", skus: ["502066.01"] },
      [P(5)]: { type: "product", title: "Gift card", handle: "gift-card" },
      [P(6)]: { type: "product", code: "132", title: "Black Coffee – No. 132" },
      [C(1)]: { type: "collection", title: "For her", handle: "women" },
      [C(2)]: { type: "collection", title: "Bestsellers", handle: "best" },
      // P(7) has no entry: left alone (the admin picks it by hand)
    },
  };
  const store = {
    products: [
      { id: P(11), title: "3-pack: Doftar som Born in Roma – No. 469, 3 x 50 ml", handle: "a", skus: ["469w05-3PK"] },
      { id: P(12), title: "Doftar som Born in Roma Intense (30% EDP) – No. 469", handle: "b", skus: ["469w03I"] },
      { id: P(13), title: "Doftar som Born in Roma – No. 469", handle: "c", skus: ["469w03", "469w05"] },
      { id: P(22), title: "Pomarańcza-Paczula Nr 067W", handle: "d", skus: ["067W05"] },
      { id: P(21), title: "Pachnie jak... Mademoiselle Intense - Nr 067", handle: "e", skus: ["067w05"] },
      { id: P(41), title: "Midnight Drama Lyxparfym - UTIQUE", handle: "f", skus: ["502066.01"] },
      { id: P(51), title: "Presentkort", handle: "gift-card", skus: [] },
      { id: P(6), title: "Doftar som Black Opium – No. 132", handle: "g", skus: ["132w05"] },
    ],
    collections: [{ id: C(9), title: "Dam", handle: "women" }, { id: C(8), title: "bestsellers", handle: "topp" }],
  };
  const { map, report } = linkSources(def, store);
  assert.deepEqual(map, { [P(1)]: P(13), [P(2)]: P(21), [P(4)]: P(41), [P(5)]: P(51), [C(1)]: C(9), [C(2)]: C(8) });
  assert.deepEqual(report, { [P(1)]: "linked", [P(2)]: "picked", [P(3)]: "missing", [P(4)]: "linked", [P(5)]: "linked", [C(1)]: "linked", [C(2)]: "linked" });
  assert.deepEqual(linkSources({ questions: def.questions }, store), { map: {}, report: {} }, "no source entries = nothing to do");
});

test("withSources: an exported quiz describes everything it recommends", () => {
  const P = (n) => `gid://shopify/Product/${n}`;
  const def = { name: "Q", questions: [{ blocks: [{ preferences: { choices: [{ label: "x", upvotedProductsIds: [P(1), P(2)], upvotedCollectionsIds: ["gid://shopify/Collection/3"] }] } }] }], sources: { [P(2)]: { type: "product", code: "5", title: "kept" }, [P(9)]: { type: "product", title: "unused" } } };
  const out = withSources(def, { [P(1)]: { title: "Doftar som Libre – No. 034", handle: "libre", skus: ["034w05"] }, "gid://shopify/Collection/3": { title: "Dam", handle: "women" } });
  assert.deepEqual(out.sources, {
    [P(1)]: { type: "product", code: "34", title: "Doftar som Libre – No. 034", handle: "libre", skus: ["034w05"] },
    [P(2)]: { type: "product", code: "5", title: "kept" },
    "gid://shopify/Collection/3": { type: "collection", title: "Dam", handle: "women" },
  });
});

test("productKey / linkSources: sizes aren't scent numbers, an Intense stays an Intense, a broken file can't crash", () => {
  const P = (n) => `gid://shopify/Product/${n}`;
  assert.equal(productKey({ title: "Travel atomizer", skus: ["50ML-469"] }).code, null, "50ML is a size");
  assert.equal(productKey({ title: "x", skus: ["270m_24"] }).code, "270", "variant suffix after the letter");
  assert.equal(productKey({ title: "Pink Vanilla – No. 469", skus: "469w05" }).code, "469", "skus that isn't a list falls back to the title");
  const def = (src) => ({ questions: [{ blocks: [{ preferences: { choices: [{ label: "x", upvotedProductsIds: [P(1)] }] } }] }], sources: { [P(1)]: src } });
  const store = { products: [
    { id: P(12), title: "Born in Roma Intense – No. 469", handle: "b", skus: ["469w05I"] },
    { id: P(13), title: "Born in Roma – No. 469", handle: "c", skus: ["469w05"] },
    { id: P(14), title: "Atomizer set", handle: "s", skus: ["30ML-SET"] },
  ] };
  assert.equal(linkSources(def({ title: "Ombre Intense – No. 469", skus: ["469w05I"] }), store).map[P(1)], P(12));
  assert.equal(linkSources(def({ title: "Ombre – No. 469", skus: ["469w03"] }), store).map[P(1)], P(13), "no shared SKU: the regular bottle");
  assert.deepEqual(linkSources(def({ code: "30", title: "No. 30" }), store).report, { [P(1)]: "missing" }, "a 30 ml set is not scent 30");
  assert.equal(linkSources(def({ code: "469", skus: "469w05" }), store).map[P(1)], P(13));
  assert.deepEqual(linkSources(def("469"), store), { map: {}, report: {} }, "a source entry that isn't an object is ignored");
});

test("gql: a throttled call waits and asks again; other errors fail at once", async () => {
  const { gql, throttle } = await import("../services/gql.server.js");
  throttle.waitMs = 0;
  let calls = 0;
  const admin = (replies) => ({ graphql: async () => ({ json: async () => (calls++, replies.shift()) }) });
  const throttled = { errors: [{ message: "Throttled", extensions: { code: "THROTTLED" } }] };
  assert.deepEqual(await gql(admin([throttled, throttled, { data: { ok: 1 } }]), "{ ok }"), { ok: 1 });
  assert.equal(calls, 3);
  await assert.rejects(gql(admin([throttled, throttled, throttled, { data: {} }]), "{ ok }"), /THROTTLED/, "gives up after 3 tries");
  calls = 0;
  await assert.rejects(gql(admin([{ errors: [{ message: "Field 'x' doesn't exist" }] }, { data: {} }]), "{ x }"), /doesn't exist/);
  assert.equal(calls, 1);
});

// ---- gift quiz keys (docs/GIFT-QUIZ-CONTRACT.md §3.3, §3.4) ----
import { leadConsent, withoutConsentBox } from "../services/remap.js";

test("referencedIds covers rank lists, the scent list and the set builder, so they link and reach the catalog", () => {
  const P = (n) => `gid://shopify/Product/${n}`;
  const def = {
    questions: [{ blocks: [{ preferences: { choices: [
      { label: "Libre", matches: [{ id: P(1), match: 95, tier: 3, pin: true }, { id: 5 }], similar: { id: P(2), tier: 1 } },
      { label: "Vanilj", boost: { tier: 2, add: 2, ids: [P(3)] } },
      { label: "Rökiga", boost: [{ add: 1, ids: [P(4)] }], demote: [P(5), null] },
    ] } }] }],
    scents: [{ id: P(6) }, { no: "007" }],
    cards: { bundle: { productId: "8468974764102", eligibleIds: [P(7)] } },
  };
  const refs = referencedIds(def);
  assert.deepEqual([...refs.keys()], [P(1), P(2), P(3), P(4), P(5), P(6), P(7)]);
  assert.deepEqual([...refs.get(P(1))], ["Libre"]);
  assert.deepEqual([...refs.get(P(6))], ["Scent list"]);
  assert.deepEqual([...refs.get(P(7))], ["Set builder"]);
  assert.deepEqual([...referencedIds({ questions: [{ blocks: [{ preferences: { choices: [{ matches: "x", boost: 3, demote: {} }] } }] }], scents: {} }).keys()], [], "junk shapes are ignored");
});

test("applyCards keeps the file's offer and set list; Quiz.cards only swaps the product", () => {
  const offer = { layout: "set", endsAt: "2026-12-18 23:59:59", checkout: false, termsUrl: "/policies/refund-policy" };
  const def = { questions: [], cards: { bundle: { handle: "6-x-50ml-parfymflasko", productId: "1", max: 6, eligibleIds: ["a"], offer }, subtitles: { a: "file line" } } };
  assert.equal(applyCards(def, {}, {}), def, "nothing set in Compass = the file's cards as they are");
  const out = applyCards(def, { bundle: { productId: "gid://shopify/Product/9", handle: "other-set", max: 4, label: "Ta alla" } }, {});
  assert.deepEqual(out.cards.bundle, { handle: "other-set", productId: "9", max: 4, label: "Ta alla", eligibleIds: ["a"], offer });
  assert.deepEqual(out.cards.subtitles, { a: "file line" }, "no subtitles typed here: the file's stay");
  const typed = applyCards(def, { subtitles: { "gid://shopify/Product/2": "mine" } }, { "gid://shopify/Product/2": {} });
  assert.deepEqual(typed.cards.subtitles, { "gid://shopify/Product/2": "mine" });
  assert.equal(typed.cards.bundle.offer, offer, "subtitles only: the file's bundle stays");
});

test("leadConsent: a consent checkbox subscribes only a visitor who ticked it; without one, the step's setting", () => {
  const withBox = (extra = {}) => ({ questions: [{ blocks: [{ ref: "e-me", type: "email", preferences: { type: "email", consentLabel: "Ja tack", ...extra } }] }] });
  assert.deepEqual(leadConsent(withBox(), true), { optInLevel: "SINGLE_OPT_IN" });
  assert.equal(leadConsent(withBox(), false), null);
  assert.equal(leadConsent(withBox(), "true"), null, "only a real true counts");
  assert.equal(leadConsent(withBox({ shopifyConsentState: "SUBSCRIBED" }), false), null, "the box wins over the quiz-wide setting");
  assert.deepEqual(leadConsent(withBox({ shopifyOptInLevel: "CONFIRMED_OPT_IN" }), true), { optInLevel: "CONFIRMED_OPT_IN" });
  assert.deepEqual(leadConsent(sweden, false), { optInLevel: "SINGLE_OPT_IN" }, "Sweden (no box) keeps today's behaviour");
  assert.equal(leadConsent({ questions: [] }, true), null);
  assert.equal(leadConsent(withBox({ consentLabel: "  " }), true), null, "an empty label is no checkbox");
});

test("withoutConsentBox: email steps lose the box (quiz doesn't subscribe), everything else and the input stay", () => {
  const def = { name: "x", questions: [{ ref: "q", blocks: [{ ref: "e", type: "input", preferences: { type: "email", consentLabel: "Ja tack", skipLabel: "Hoppa över" } }, { ref: "n", type: "button" }] }] };
  const out = JSON.parse(JSON.stringify(withoutConsentBox(def)));
  assert.deepEqual(out.questions[0].blocks[0].preferences, { type: "email", skipLabel: "Hoppa över" });
  assert.equal(def.questions[0].blocks[0].preferences.consentLabel, "Ja tack", "the stored quiz is untouched");
  assert.equal(withoutConsentBox(sweden), sweden, "no box: same object");
  assert.deepEqual(withoutConsentBox({}), {});
});
