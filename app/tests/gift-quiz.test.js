// dev/magyx-gift-quiz.{sv,en}.json: the standalone MAGYX "for me / as a gift" quiz as Compass files (dev/magyx-gift-quiz.gen.cjs,
// docs/GIFT-QUIZ-CONTRACT.md §1 and §4). Validation, structure and every route always run. Parity with the standalone's own
// recommend() needs the standalone folder ($GIFT_QUIZ_DIR, default ../magyx-gift-quiz next to the repo) and the engine's rank mode
// (contract §2.1); without either it is skipped with a message.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { validate, flowGraph } from "../services/quiz-builder.js";

const require = createRequire(import.meta.url);
const ctx = {};
vm.runInNewContext(readFileSync(new URL("../../extensions/compass-theme/assets/compass-engine.js", import.meta.url), "utf8"), { globalThis: ctx });
const E = ctx.CompassEngine;
const read = (f) => JSON.parse(readFileSync(new URL(`../../dev/${f}`, import.meta.url), "utf8"));
const sv = read("magyx-gift-quiz.sv.json"), en = read("magyx-gift-quiz.en.json"), FLOWS = read("magyx-gift-quiz.flows.json");
const DEFS = { sv, en };

const REF = /^[A-Za-z0-9_:\/.-]{1,128}$/;
const questionOf = (def, ref) => def.questions.find((q) => q.ref === ref);
const choiceBlock = (q) => q.blocks.find((b) => Array.isArray(b.preferences && b.preferences.choices));
const catalogOf = (def) => ({ collections: {}, products: Object.fromEntries(def.scents.map((s) => [s.id, def.sources[s.id].handle])) });
const noOf = (def) => Object.fromEntries(def.scents.map((s) => [s.id, String(Number(s.no))]));
const walk = (def, answers) => {
  const out = [];
  for (let ref = def.questions[0].ref; ref !== E.RESULTS; ref = E.next(def, ref, answers)) {
    if (out.length > def.questions.length) throw new Error("loop");
    out.push(ref);
  }
  return out;
};
// The Compass-only momentum screens (contract §7) are not in the standalone: where they sit on its step order, with answers
// m = { alc: often|once|never, rit: signature|variety|unsure, bb: yes|no|idk }. Written apart from the generator's momentum() on purpose.
function withMomentum(r, S, m = {}) {
  const x = { alc: "often", rit: "signature", bb: "yes", ...m };
  const before = { "q-oc": ["q-bb", `q-g1-${x.bb === "yes" ? "yes" : "no"}`] };
  const after = { "q-g-gift": ["q-g2"], "q-di": ["q-rit", ...(x.rit === "variety" ? ["q-s3-variety"] : ["q-s3-sig", "q-l-me"])], "q-oc": ["q-g3"], "q-su": ["q-l-gift"] };
  const tail = (q) => after[q] || (q.startsWith("q-fav-me-") ? ["q-alc", `q-s1-${x.alc}`] : q.startsWith("q-fe-me-") ? ["q-s2"] : []);
  const path = r.path.flatMap((q) => [...(before[q] || []), q, ...tail(q)]);
  const answers = { ...r.answers };
  if (S.path === "me") Object.assign(answers, { "b-alc": [`c-alc-${x.alc}`], "b-rit": [`c-rit-${x.rit}`] });
  else answers["b-bb"] = [`c-bb-${x.bb}`];
  return { path, answers };
}
const MOMENTUM = ["q-alc", "q-s1-often", "q-s1-once", "q-s1-never", "q-s2", "q-rit", "q-s3-sig", "q-s3-variety", "q-l-me",
  "q-g2", "q-bb", "q-g1-yes", "q-g1-no", "q-g3", "q-l-gift"];
const strings = (x, at = "", out = []) => {
  if (typeof x === "string") out.push([at, x]);
  else if (x && typeof x === "object") for (const k of Object.keys(x)) strings(x[k], `${at}.${k}`, out);
  return out;
};

// ---- validation + structure ----
for (const [lang, def] of Object.entries(DEFS)) {
  test(`${lang}: passes the builder's validation, every question reachable, no loops`, () => {
    assert.deepEqual(validate(def).errors, []);
    const g = flowGraph(def);
    assert.deepEqual(g.nodes.filter((n) => !n.reachable || n.loop).map((n) => n.ref), []);
  });

  test(`${lang}: refs follow §1.2, ids are unique, every product has a source`, () => {
    const refs = [...def.variables.map((v) => v.ref)];
    const blockRefs = [];
    for (const q of def.questions) {
      refs.push(q.ref);
      for (const b of q.blocks) {
        refs.push(b.ref);
        blockRefs.push(b.ref);
        const own = (b.preferences.choices || []).map((c) => c.ref);
        assert.equal(new Set(own).size, own.length, `duplicate choice ref in ${b.ref}`);
        refs.push(...own);
      }
    }
    assert.deepEqual(refs.filter((r) => !REF.test(r)), []);
    const qRefs = def.questions.map((q) => q.ref);
    assert.equal(new Set([...qRefs, ...blockRefs]).size, qRefs.length + blockRefs.length);
    assert.equal(def.questions.length, 62 + MOMENTUM.length);
    const profiles = [...new Set(qRefs.filter((r) => r.startsWith("q-fe-me-")).map((r) => r.slice(8)))];
    assert.equal(profiles.length, 12);
    const want = ["q-start", "q-rel", "q-g-me", "q-g-gift"];
    for (const p of ["me", "gift"]) for (const g of ["f", "m"]) want.push(`q-fav-${p}-${g}`, `q-sc-${p}-${g}`, `q-mo-${p}-${g}`, `q-en-${p}-${g}`);
    for (const set of ["me", "gift", "giftsoft"]) for (const pr of profiles) want.push(`q-fe-${set}-${pr}`);
    want.push("q-no", "q-di", "q-oc", "q-su", "q-em-me", "q-em-gift", ...MOMENTUM);
    assert.deepEqual([...qRefs].sort(), want.sort());
    assert.ok(questionOf(def, "q-em-me").blocks.some((b) => b.ref === "e-me" && b.type === "input"));

    // every product id the file uses is a scent with a source (scent number), so linkSources can find it on another store
    const scentIds = new Set(def.scents.map((s) => s.id));
    const used = new Set(def.cards.bundle.eligibleIds);
    for (const q of def.questions) for (const c of choiceBlock(q)?.preferences.choices || []) {
      (c.matches || []).forEach((m) => used.add(m.id));
      if (c.similar) used.add(c.similar.id);
      (c.boost ? c.boost.ids : []).forEach((id) => used.add(id));
      (c.demote || []).forEach((id) => used.add(id));
    }
    for (const s of def.results[0].sections) for (const b of s.blocks) for (const sl of b.preferences.slots) sl.excludedProductsIds.forEach((id) => used.add(id));
    assert.deepEqual([...used].filter((id) => !scentIds.has(id)), []);
    assert.deepEqual(Object.keys(def.sources).sort(), [...scentIds].sort());
    for (const s of def.scents) assert.equal(def.sources[s.id].code, String(Number(s.no)));
    const nos = def.scents.map((s) => Number(s.no));
    assert.deepEqual(nos, [...nos].sort((a, b) => a - b), "scents in numeric order");
    assert.ok(def.scents.every((s) => /^\d{3}$/.test(s.no) && s.name && s.vibe && s.groups.length && s.chips.length <= 4 && s.inspired.name));
  });

  test(`${lang}: customer copy rules, content keys, offer`, () => {
    const all = strings(def);
    assert.deepEqual(all.filter(([, s]) => s.includes("—")), [], "no em dashes");
    assert.deepEqual(all.filter(([, s]) => /\s%/.test(s)), [], "no space before %");
    assert.doesNotMatch(JSON.stringify(def.content), /tryscent\.co/);
    const shown = all.filter(([at]) => !at.startsWith(".sources."));
    for (const re of [/\bdupes?\b/i, /pengarna tillbaka/i, /money[- ]back/i, /trustpilot/i]) assert.deepEqual(shown.filter(([, s]) => re.test(s)), [], String(re));
    assert.deepEqual(shown.filter(([, s]) => /20% (parfymolja|perfume oil)/i.test(s) && !/12\+/.test(s)), [], "20% oil only with 12+ hours");
    const keys = ["match_eyebrow", "match_title", "profile_pill", "why_set_feel", "why_set_vibe", "set_title", "set_sub", "guarantee_line",
      "scent_no", "inspired_by", "add_to_cart", "best_quality", "view_product", "add_short", "view_short", "match_pct", "match_pct_short",
      "was_prefix", "save_pct", "ends_in", "unit_d", "unit_h", "unit_m", "unit_s", "set_vs", "set_cta", "terms_link", "more_title",
      "retake_quiz", "analyzing_title", "analyzing_body", "next", "back", "ada_previous_question",
      "picked_count", "offer_label", "offer_value", "timer_note", "pack_title", "pack_sub", "reviews_title", "reviews_summary"];
    const svOnly = ["x_of_y", "close", "sold_out", "count_in_cart", "proceed_to_cart", "swap", "picker_title", "picker_sub", "picker_search", "picker_matches", "picker_empty", "in_set"];
    assert.deepEqual(Object.keys(def.content).sort(), [...keys, ...(lang === "sv" ? svOnly : [])].sort());
    for (const k of ["picked_count", "offer_label", "offer_value", "timer_note", "pack_title", "pack_sub", "analyzing_body"]) assert.equal(def.content[k].blank, true);
    assert.match(def.content.reviews_summary.value, /\{\{rating\}\}.*\{\{count\}\}/);
    assert.equal(def.content.analyzing_title.value, lang === "sv" ? "Hämtar dina resultat" : "Getting your results");
    for (const [k, c] of Object.entries(def.content)) {
      assert.ok(c.blank || c.value, `${k} has a value`);
      for (const v of c.variants || []) assert.ok(v.blank || v.value, `${k} variant has a value`);
    }
    assert.equal(def.content.match_eyebrow.variants.length, 6);
    assert.equal(def.content.match_title.variants[0].when.conditions.length, 2, "gift + favourite first");
    assert.match(def.content.save_pct.value, /\{\{percent\}\}%/);
    assert.match(def.content.match_title.variants[0].value, /\{\{inspired\}\}/);

    assert.equal(def.handle, lang === "sv" ? "doftguide" : "scent-finder");
    assert.deepEqual(def.preferences, { saveQuizProgress: true, matchCap: 95, matchShowAbove: 72 });
    const b = def.cards.bundle, o = b.offer;
    assert.equal(b.handle, "6-x-50ml-parfymflasko");
    assert.equal(b.max, 6, "6 x 50 ml bundle");
    assert.match(o.endsAt, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    assert.match(o.termsUrl, /^\/[A-Za-z0-9_\/-]{1,100}$/);
    assert.deepEqual([o.layout, o.checkout, o.guarantee, o.more, o.sprintSeconds], ["set", false, false, 6, 150]);
    assert.ok(b.eligibleIds.length >= 6 && b.eligibleIds.every((id) => def.scents.some((s) => s.id === id)));
    const email = def.questions.filter((q) => q.ref.startsWith("q-em-")).map((q) => q.blocks.find((x) => x.type === "input").preferences);
    assert.ok(email.every((p) => p.optional && p.consentLabel && p.skipLabel && p.shopifyConsentState !== "SUBSCRIBED"));
    const start = choiceBlock(questionOf(def, "q-start")).preferences.choices;
    assert.deepEqual(start.map((c) => c.link), ["me", "gift"]);
  });

  test(`${lang}: momentum screens (contract §7): stops, loaders, reviews, questions, tags, CSS`, () => {
    const text = (q) => q.blocks.filter((b) => b.type === "heading" || b.type === "text").map((b) => b.preferences.content).join("");
    // Q1-Q3: one-pick text choices with a customer tag per answer
    const tags = (ref) => choiceBlock(questionOf(def, ref)).preferences.choices.map((c) => [c.ref, c.customerTags.join()]);
    assert.deepEqual(tags("q-alc"), [["c-alc-often", "alcohol-often"], ["c-alc-once", "alcohol-once"], ["c-alc-never", "alcohol-never"]]);
    assert.deepEqual(tags("q-rit"), [["c-rit-signature", "ritual-signature"], ["c-rit-variety", "ritual-variety"], ["c-rit-unsure", "ritual-unsure"]]);
    assert.deepEqual(tags("q-bb"), [["c-bb-yes", "blindbuy-yes"], ["c-bb-no", "blindbuy-no"], ["c-bb-idk", "blindbuy-unsure"]]);
    for (const r of ["q-alc", "q-rit", "q-bb"]) {
      const p = choiceBlock(questionOf(def, r)).preferences;
      assert.deepEqual([p.type, p.multipleSelection], ["multiple_choice", false], r);
    }
    // stop screens + loaders: text only (no answer block), a labelled button, centred mx-stop copy
    const stops = MOMENTUM.filter((r) => !["q-alc", "q-rit", "q-bb"].includes(r));
    for (const r of stops) {
      const q = questionOf(def, r);
      assert.equal(choiceBlock(q), undefined, r);
      assert.ok(q.blocks.find((b) => b.type === "button").preferences.content.trim(), `${r} button label`);
      assert.match(text(q), /class="mx-stop"/, r);
      assert.equal(/class="mx-ic"><svg viewBox="0 0 24 24"/.test(text(q)), !r.startsWith("q-l-") && r !== "q-s3-variety", `${r} icon`);
      assert.equal(q.blocks.some((b) => b.type === "reviews"), ["q-s3-sig", "q-s3-variety", "q-g1-yes", "q-g1-no"].includes(r), `${r} reviews`);
    }
    for (const q of def.questions) assert.equal(q.preferences?.autoMs, q.ref.startsWith("q-l-") ? 3000 : q.ref === "q-s3-variety" ? 5000 : undefined, q.ref);
    for (const r of ["q-l-me", "q-l-gift"]) {
      const q = questionOf(def, r);
      assert.match(q.name, new RegExp(` ${def.scents.length} `));
      assert.equal((text(q).match(/<li>/g) || []).length, 3);
    }
    for (const r of ["q-s3-sig", "q-g1-yes", "q-g1-no"]) assert.ok(text(questionOf(def, r)).includes(`href="${def.cards.bundle.offer.termsUrl}"`), r);
    // variety = a loading screen: 3 ticks + carousel, no offer copy, no terms link
    const vt = text(questionOf(def, "q-s3-variety"));
    assert.equal((vt.match(/<li>/g) || []).length, 3);
    assert.doesNotMatch(vt, /href=|garanti|guarantee|50 ml/);
    for (const r of ["q-s1-often", "q-s3-sig", "q-g2"]) assert.match(text(questionOf(def, r)), /<b>20–30% (parfymolja|perfume oil)<\/b>/, r);
    // reviews: shape the renderer reads
    const rv = def.reviews;
    assert.ok(typeof rv.rating === "number" && rv.rating > 0 && rv.rating <= 5 && Number.isInteger(rv.count) && rv.items.length > 0);
    assert.ok(rv.items.every((x) => Number.isInteger(x.stars) && x.stars >= 1 && x.stars <= 5 && x.text.trim() && x.name.trim()));
    // design.customCSS: small, motion off for reduced-motion visitors
    const css = def.design.customCSS;
    assert.ok(Buffer.byteLength(css) < 1536, `${Buffer.byteLength(css)} bytes`);
    for (const k of [".cq-question{animation:cq-in", ".mx-ic{", ".mx-tick", "prefers-reduced-motion"]) assert.ok(css.includes(k), k);
  });

  test(`${lang}: set first (firstWhen) also for ritual variety and blind-buy no / not sure`, () => {
    const o = def.cards.bundle.offer;
    const first = (a) => E.ruleMet(o.firstWhen, a, E.score(def, a));
    assert.equal(first({ "b-rit": ["c-rit-variety"] }), true);
    assert.equal(first({ "b-rit": ["c-rit-signature"] }), false);
    assert.equal(first({ "b-rit": ["c-rit-unsure"] }), false);
    assert.equal(first({ "b-bb": ["c-bb-no"] }), true);
    assert.equal(first({ "b-bb": ["c-bb-idk"] }), true);
    assert.equal(first({ "b-bb": ["c-bb-yes"] }), false);
    assert.equal(first({ "b-su": ["c-su-no"] }), true, "existing condition kept");
    assert.equal(first({ "b-su": ["c-su-yes"], "b-bb": ["c-bb-yes"] }), false);
  });
}

test("sv and en: same refs, routing and ranking data, different copy", () => {
  const COPY = ["name", "content", "label", "description", "imageAltText", "why", "pill", "chips", "vibe", "handle", "skipLabel",
    "searchPlaceholder", "moreLabel", "emptyText", "inputPlaceholder", "errorMessage", "consentLabel", "reviews"];
  const strip = (def) => JSON.stringify(def, (k, v) => (COPY.includes(k) ? undefined : v));
  assert.equal(strip(en), strip(sv));
  assert.notEqual(sv.content.next.value, en.content.next.value);
});

// ---- every route: the path follows the standalone's step order (§1.3) ----
test("every route ends on the email step of its path, with the right feel copy and one results section", () => {
  const def = sv;
  const VAL = { f: { sc: { warm: 0, fresh: 4 }, mo: { sophisticated: 0, playful: 2 }, en: { bold: 0, soft: 1 } } };
  let routes = 0;
  const seen = new Set();
  const visit = (ref, a, trail) => {
    if (ref === E.RESULTS) return finish(a, trail);
    seen.add(ref);
    const q = questionOf(def, ref), b = choiceBlock(q);
    let options = [null];
    if (b) {
      const cs = b.preferences.choices;
      if (b.ref.startsWith("b-fav-")) options = [[], [cs[0].ref]];
      else if (b.preferences.multipleSelection) options = [[]];
      else options = cs.map((c) => [c.ref]);
    }
    for (const o of options) {
      const next = o ? { ...a, [b.ref]: o } : a;
      visit(E.next(def, ref, next), next, [...trail, ref]);
    }
  };
  const pick = (a, prefix) => { const k = Object.keys(a).find((x) => x.startsWith(prefix)); return k ? a[k][0] : undefined; };
  function finish(a, trail) {
    routes++;
    const p = a["b-start"][0] === "c-start-gift" ? "gift" : "me", g = pick(a, `b-g-${p}`).slice(-1);
    const fav = (a[`b-fav-${p}-${g}`] || []).length > 0;
    assert.equal(trail[trail.length - 1], `q-em-${p}`);
    assert.ok(trail.every((r) => !/-(me|gift)-/.test(r) || r.includes(`-${p}-`)), trail.join(" "));
    assert.equal(trail.includes("q-rel"), p === "gift");
    // momentum screens (contract §7): right place, right variant, the right gender after S1 / G2
    const after = (ref) => trail[trail.indexOf(ref) + 1];
    if (p === "me") {
      const alc = a["b-alc"][0].slice(6), rit = a["b-rit"][0].slice(6);
      assert.deepEqual(trail.slice(0, 5), ["q-start", "q-g-me", `q-fav-me-${g}`, "q-alc", `q-s1-${alc}`]);
      assert.equal(after(`q-s1-${alc}`), `q-sc-me-${g}`);
      assert.match(trail[trail.indexOf("q-s2") - 1], /^q-fe-me-/);
      const end = ["q-s2", "q-no", "q-di", "q-rit", ...(rit === "variety" ? ["q-s3-variety"] : ["q-s3-sig", "q-l-me"]), "q-em-me"];
      assert.deepEqual(trail.slice(-end.length), end);
    } else {
      const bb = a["b-bb"][0].slice(5);
      assert.deepEqual(trail.slice(0, 5), ["q-start", "q-rel", "q-g-gift", "q-g2", `q-fav-gift-${g}`]);
      assert.deepEqual(trail.slice(-7), ["q-bb", `q-g1-${bb === "yes" ? "yes" : "no"}`, "q-oc", "q-g3", "q-su", "q-l-gift", "q-em-gift"]);
    }
    if (p === "gift" && fav) {
      assert.equal(trail.length, 12);
      assert.ok(!trail.some((r) => /^q-(sc|mo|en|fe)-/.test(r)));
    } else {
      // profile from the answers (a "don't know" counts as the first option), feel copy set from the relation
      const ans = (step) => { const c = pick(a, `b-${step}-${p}-${g}`); return c && (c.endsWith("-idk") ? null : c.split("-").pop()); };
      let profile;
      if (g === "f") profile = ["sc", "mo", "en"].map((s) => ans(s) || Object.keys(VAL.f[s])[0]).join("-");
      else {
        const sc = ans("sc") || "sophisticated";
        profile = sc === "sophisticated" ? `sophisticated-${ans("mo") || "dark"}` : `sporty-${ans("en") || "sensual"}`;
        assert.equal(trail.includes(`q-mo-${p}-m`), sc === "sophisticated");
        assert.equal(trail.includes(`q-en-${p}-m`), sc === "sporty");
      }
      const set = p === "me" ? "me" : a["b-rel"][0] === "c-rel-partner" ? "gift" : "giftsoft";
      assert.ok(trail.includes(`q-fe-${set}-${g}-${profile}`), `${trail.join(" ")} expected q-fe-${set}-${g}-${profile}`);
      if (p === "gift") assert.equal(after(`q-fe-${set}-${g}-${profile}`), "q-bb");
    }
    const shown = def.results[0].sections.filter((s) => E.showSection(def, s, a)).map((s) => s.ref);
    assert.deepEqual(shown, [`rs-${g}`]);
  }
  visit("q-start", {}, []);
  // me: (f 40 + m 20 style x feel) x favourite or not x 3 alcohol x 3 ritual answers;
  // gift: 6 relations x (f 162 + m 54 style x feel with "don't know", + 2 favourite) x 3 blind-buy x 5 occasions x 2
  assert.equal(routes, 120 * 9 + 6 * (162 + 54 + 2) * 3 * 10);
  assert.equal(seen.size, def.questions.length);
});

test("QA flows (dev/magyx-gift-quiz.flows.json) walk the path they list", () => {
  for (const [name, f] of Object.entries(FLOWS)) {
    const def = f.quiz === "doftguide" ? sv : en;
    assert.deepEqual(walk(def, f.answers), f.path, name);
    assert.equal(f.top7.length, 7);
  }
});

// ---- parity with the standalone (contract §4) ----
const DIR = path.resolve(process.env.GIFT_QUIZ_DIR || fileURLToPath(new URL("../../../magyx-gift-quiz", import.meta.url)));
const noStandalone = !existsSync(path.join(DIR, "index.html")) && `standalone quiz not found at ${DIR} (set GIFT_QUIZ_DIR)`;
const noRank = typeof E.rank !== "function" && "compass-engine.js has no rank mode yet (contract §2.1)";
const skip = noStandalone || noRank;
if (skip) console.log(`# gift-quiz parity skipped: ${skip}`);

test("parity with the standalone recommend(): routing, top 1, ranking, match %, set", { skip }, (t) => {
  const SA = require("../../dev/magyx-gift-quiz.standalone.cjs").load(DIR);
  const { D, DIS } = SA;
  const CAT = catalogOf(sv), NO = noOf(sv);
  const GROUPS = Object.keys(SA.T.sv.notes), DISK = Object.keys(DIS);
  const combos = (g) => Object.keys(D.profiles).filter((k) => k[0] === g).flatMap((k) => {
    const [, sc, x, y] = k.split("-");
    const a = g === "f" ? { sc, mo: x, en: y } : sc === "sophisticated" ? { sc, mo: x } : { sc, en: x };
    return Object.keys(SA.T.sv.fe[g]).map((fe) => ({ g, ...a, fe }));
  });
  const chips = (g) => choiceBlock(questionOf(sv, `q-fav-me-${g}`)).preferences.choices.map((c) => c.ref.split("-").pop());
  const fails = [];
  let cases = 0, runs = 0;
  // momentum answers rotate over every case: they carry tags only, so the ranking must stay the standalone's
  const ALC = ["often", "once", "never"], RIT = ["signature", "variety", "unsure"], BB = ["yes", "no", "idk"];
  const compare = (S, langs) => {
    cases++;
    const sa = SA.toCompass(S), keys = sa.ranked.map((x) => x.n);
    const want = { ranked: sa.ranked, ...withMomentum(sa, S, { alc: ALC[cases % 3], rit: RIT[(cases >> 1) % 3], bb: BB[cases % 3] }) };
    const pct = want.ranked.slice(0, 7).map((x) => (x.p > 72 ? x.p : null));
    const wantSet = want.ranked.filter((x) => D.scents[x.n].inSet).slice(0, 6).map((x) => x.n);
    for (const lang of langs) {
      runs++;
      const def = DEFS[lang], fail = (check, a, b) => {
        const i = a.findIndex((x, k) => x !== b[k]);
        fails.push(`${lang} ${check}: S=${JSON.stringify(S)}\n  standalone ${JSON.stringify(a)}\n  compass    ${JSON.stringify(b)}\n  first difference at ${i}`);
      };
      if (lang === "sv") {
        const path = walk(def, want.answers);
        if (path.join() !== want.path.join()) { fail("routing", want.path, path); continue; }
      }
      const ids = E.recommend(def, want.answers, CAT, true).slots.flat(), got = ids.map((id) => NO[id]);
      if (got[0] !== keys[0]) fail("top 1", keys.slice(0, 1), got.slice(0, 1));
      if (got.slice(0, 7).join() !== keys.slice(0, 7).join()) fail("top 7", keys.slice(0, 7), got.slice(0, 7));
      const m = E.matches(def, want.answers), above = def.preferences.matchShowAbove;
      const gotPct = ids.slice(0, 7).map((id) => (m[id] > above ? m[id] : null));
      if (gotPct.join() !== pct.join()) fail("match %", pct, gotPct);
      const elig = new Set(def.cards.bundle.eligibleIds);
      const gotSet = ids.filter((id) => elig.has(id)).slice(0, 6).map((id) => NO[id]);
      if (gotSet.join() !== wantSet.join()) fail("set", wantSet, gotSet);
    }
  };
  const NOTES = [[], ...GROUPS.map((x) => [x]), ["vanilla", "musk"], ["citrus", "green", "aromatic"]];
  const DISL = [[], ...DISK.map((x) => [x]), ["sweet", "fruity", "musky"], DISK];
  // self, no favourite: 60 profile x feel x notes x dislikes (checks 2-5 on en too)
  for (const g of ["f", "m"]) for (const c of combos(g)) for (const notes of NOTES) for (const dis of DISL) compare({ path: "me", ...c, notes, dis }, ["sv", "en"]);
  // self, favourite: every chip x 5 profile x feel combos x notes x dislikes
  for (const g of ["f", "m"]) {
    const cs = combos(g).filter((_, i) => i % (g === "f" ? 8 : 4) === 0);
    for (const fav of chips(g)) {
      const first = D.scents[fav].groups[0];
      const fam = DISK.find((k) => DIS[k].includes(first));
      for (const c of cs) for (const notes of [[], first ? [first] : []]) for (const dis of [[], fam ? [fam] : [], DISK])
        compare({ path: "me", ...c, fav, notes, dis }, ["sv"]);
    }
  }
  // gift, no favourite: partner / friend x every profile x feel; "don't know" at each position alone and everywhere
  for (const g of ["f", "m"]) for (const rel of ["partner", "friend"]) for (const c of combos(g)) {
    compare({ path: "gift", rel, ...c, oc: "christmas", sure: "yes" }, ["sv"]);
    const steps = ["sc", g === "f" || c.sc === "sophisticated" ? "mo" : null, g === "f" || c.sc === "sporty" ? "en" : null, "fe"].filter(Boolean);
    const first = { sc: g === "f" ? "warm" : "sophisticated", mo: g === "f" ? "sophisticated" : "dark", en: g === "f" ? "bold" : "sensual", fe: g === "f" ? "relaxed" : "casual" };
    for (const idk of [...steps.map((s) => [s]), steps]) {
      const S = { path: "gift", rel, ...c, oc: "birthday", sure: "no", unk: {} };
      for (const s of idk) { S.unk[s] = 1; S[s] = first[s]; }
      if (g === "m" && S.sc !== c.sc) { delete S.en; S.mo = "dark"; } // sc "don't know" = the sophisticated track
      compare(S, ["sv"]);
    }
  }
  // gift, favourite: every chip, friend (checks 2-5 on en too)
  for (const g of ["f", "m"]) for (const fav of chips(g)) compare({ path: "gift", rel: "friend", g, fav, oc: "christmas", sure: "yes" }, ["sv", "en"]);

  t.diagnostic(`parity: ${cases} answer paths, ${runs} path x language runs, ${fails.length} differences`);
  assert.ok(cases > 19000, `${cases} cases`);
  assert.equal(fails.length, 0, `${fails.length} of ${cases} cases differ:\n${fails.slice(0, 3).join("\n")}`);
});

test("QA flows A-D: expected top 7 = standalone now = Compass engine", { skip }, () => {
  const SA = require("../../dev/magyx-gift-quiz.standalone.cjs").load(DIR);
  for (const [name, f] of Object.entries(FLOWS)) {
    const def = f.quiz === "doftguide" ? sv : en;
    const fresh = SA.toCompass(f.state), mo = withMomentum(fresh, f.state, f.momentum);
    assert.deepEqual(mo.answers, f.answers, `${name}: flows file is stale, rerun the generator`);
    assert.deepEqual(mo.path, f.path, `${name}: momentum screens in the wrong place`);
    assert.deepEqual([...fresh.ranked.slice(0, 7)].map((x) => x.n), f.top7.map((x) => String(Number(x.no))), name);
    const ids = [...E.recommend(def, f.answers, catalogOf(def), true).slots.flat().slice(0, 7)];
    const m = E.matches(def, f.answers), above = def.preferences.matchShowAbove;
    assert.deepEqual(ids.map((id) => ({ id, no: def.scents.find((s) => s.id === id).no, percent: m[id] > above ? m[id] : null })), f.top7, name);
  }
});