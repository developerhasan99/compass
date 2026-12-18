// The standalone MAGYX "for me / as a gift" scent quiz (../magyx-gift-quiz) as Compass quiz files, one per language.
// Contract: docs/GIFT-QUIZ-CONTRACT.md §1. Copy, pictures, config and scoring all come from the standalone (index.html literals
// read in a vm, src/data.js); nothing is retyped here. Products are tryscent.co gids + def.sources (scent number), so on another
// store linkSources finds the same scent by number.
// usage: node dev/magyx-gift-quiz.gen.cjs [standaloneDir]   (default $GIFT_QUIZ_DIR, else ../magyx-gift-quiz next to the repo)
// writes dev/magyx-gift-quiz.sv.json (handle doftguide), dev/magyx-gift-quiz.en.json (scent-finder) and
// dev/magyx-gift-quiz.flows.json (QA flows A-D of contract §5 with the standalone's top 7, for dev/preview.html).
const fs = require("fs"), path = require("path");
const { load } = require("./magyx-gift-quiz.standalone.cjs");

const SA = load(process.argv[2]);
const { D, DIS, PIC, FEEL_PIC, CFG } = SA;
const readJson = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const TS = readJson(path.join(SA.dir, "scripts", "tryscent-co-products.json"));
const SET_IDS = new Set(readJson(path.join(SA.dir, "scripts", "set-builder-ids.json")).map(String));
const PICS = new Set(fs.readFileSync(path.join(SA.dir, "scripts", "answer-images.txt"), "utf8").split(/\s+/).filter(Boolean));
const SV_QUIZ = readJson(path.join(__dirname, "magyx-scent-quiz.sv.json")); // 5 UI strings, verbatim (contract §1.6.2)

const REF = /^[A-Za-z0-9_:\/.-]{1,128}$/;
const fail = (msg) => { console.error(`magyx-gift-quiz.gen: ${msg}`); process.exit(1); };

// ---- scents (numeric scent order: breaks `similar` ties exactly like the standalone's Object.keys(D.scents)) ----
const NOS = Object.keys(D.scents).sort((a, b) => a - b);
const gid = (no) => `gid://shopify/Product/${D.scents[no].pid}`;
const pad3 = (no) => ("00" + no).slice(-3);
const tsById = new Map(TS.map((p) => [String(p.id).split("/").pop(), p]));
const setProduct = TS.find((p) => p.handle === CFG.setHandle);
if (!setProduct) fail(`set product ${CFG.setHandle} not in scripts/tryscent-co-products.json`);

const okIn = (g) => NOS.filter((n) => SA.okGender(g, D.scents[n]));
const pop = SA.popularity();
const byPop = (list) => list.slice().sort((a, b) => (pop[b] || 0) - (pop[a] || 0)); // stable over numeric order
// favourite chips, standalone R.fav order: popularity, then 9 gendered + 3 unisex + rest gendered + rest unisex
function favOrder(g) {
  const pool = byPop(okIn(g));
  const gendered = pool.filter((n) => D.scents[n].type !== "Unisex"), uni = pool.filter((n) => D.scents[n].type === "Unisex");
  return gendered.slice(0, 9).concat(uni.slice(0, 3), gendered.slice(9), uni.slice(3));
}

// ---- profiles: v-prof code per answer (f: 0..7, m: 0/1/10/11), standalone profileKey() names ----
const VAL = {
  f: { sc: { warm: 0, fresh: 4 }, mo: { sophisticated: 0, playful: 2 }, en: { bold: 0, soft: 1 } },
  m: { sc: { sophisticated: 0, sporty: 10 }, mo: { dark: 0, light: 1 }, en: { sensual: 0, clean: 1 } },
};
for (const g of ["f", "m"]) for (const step of ["sc", "mo", "en"])
  for (const lang of ["sv", "en"]) if (Object.keys(SA.T[lang][step][g]).join() !== Object.keys(VAL[g][step]).join()) fail(`T.${lang}.${step}.${g} keys changed`);
const PROFILES = Object.keys(D.profiles).map((key) => {
  const [g, sc, x, y] = key.split("-");
  const a = g === "f" ? { sc, mo: x, en: y } : sc === "sophisticated" ? { sc, mo: x } : { sc, en: x };
  const code = Object.keys(a).reduce((n, k) => n + VAL[g][k][a[k]], 0);
  // the question whose answer completes the profile (feel routing lives there)
  const last = g === "f" ? "en" : sc === "sophisticated" ? "mo" : "en";
  return { key, g, code, last };
});
if (PROFILES.length !== 12 || new Set(PROFILES.map((p) => p.g + p.code)).size !== 12) fail("expected 12 distinct profiles in data.js");
const FEELS = { f: Object.keys(SA.T.sv.fe.f), m: Object.keys(SA.T.sv.fe.m) };
const DEFAULT_FEEL = { f: "relaxed", m: "casual" }; // standalone idkBtn('fe', ...)
const SETS = ["me", "gift", "giftsoft"];

// ---- picture URLs: magyx.co theme assets, only names listed in scripts/answer-images.txt ----
const picUrl = (name) => {
  const url = `https://www.magyx.co/cdn/shop/t/8/assets/${name}.jpg`;
  if (!PICS.has(url)) fail(`picture ${name} is not in scripts/answer-images.txt`);
  return url;
};

// ---- shape builders (Compass/RevenueHunt shape) ----
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const html = (text) => `<p>${esc(text)}</p>`;
const is = (b, c) => ({ sourceType: "questionChoice", blockRef: b, operator: "is", value: c });
const variable = (ref, operator, value) => ({ sourceType: "variable", variableRef: ref, operator, value });
const add = (ref, value) => ({ variableRef: ref, operation: "add", value });
// RevenueHunt's empty defaults (weight 1, imageUrl "", upvoted*/excluded*/customerTags/calculations []) are left out: every reader
// defaults them (engine, builder, remap), and ~470 choices x 170 bytes would push the file past the 400 KB target.
const choice = (ref, label, extra = {}) => ({ ref, label, ...extra });

function build(lang) {
  const T = SA.T[lang];
  const t = (key, sub) => {
    const v = sub === undefined ? T[key] : T[key] && T[key][sub];
    if (typeof v !== "string" || !v.trim()) fail(`${lang}: string T.${key}${sub === undefined ? "" : "." + sub} missing`);
    return v;
  };
  const tp = (key, p) => t(`${key}_${p}`);
  const name = (no) => (lang === "sv" ? D.scents[no].sv : D.scents[no].en);

  function question(ref, title, { kicker, sub, choices, type = "multiple_choice", prefs = {}, button = "", dest, rules = [], email } = {}) {
    const k = ref.replace(/^q-/, "");
    const blocks = [];
    if (kicker) blocks.push({ ref: `h-${k}-k`, type: "heading", preferences: { type: "heading", content: html(kicker), headingSize: "small", headingAlignment: "center" } });
    blocks.push({ ref: `h-${k}`, type: "heading", preferences: { type: "heading", content: html(title), headingSize: "medium", headingAlignment: "center" } });
    if (sub) blocks.push({ ref: `t-${k}`, type: "text", preferences: { type: "text", content: html(sub), textAlignment: "center" } });
    if (choices) blocks.push({ ref: `b-${k}`, type: "choice", preferences: { type, multipleSelection: false, choices, ...prefs } });
    if (email) blocks.push({ ref: `e-${k.replace(/^em-/, "")}`, type: "input", preferences: email });
    blocks.push({ ref: `n-${k}`, type: "button", preferences: { type: "button", content: button } });
    return { ref, name: title, blocks, logic: { jumpLogic: rules, skipLogic: [], defaultDestinationRef: dest } };
  }
  const jump = (to, conditions) => ({ conditions, destinationRef: to });

  const qs = [];
  // start + relation
  qs.push(question("q-start", t("start_h"), {
    kicker: t("start_k"), sub: t("start_s"), dest: "q-g-me", rules: [jump("q-rel", [is("b-start", "c-start-gift")])],
    choices: [
      choice("c-start-me", t("start_me"), { description: t("start_me_s"), link: "me", customerTags: ["quiz-self"] }),
      choice("c-start-gift", t("start_gift"), { description: t("start_gift_s"), link: "gift", customerTags: ["quiz-gift"] }),
    ],
  }));
  const RELS = Object.keys(SA.T.sv.rel);
  qs.push(question("q-rel", t("rel_h"), {
    dest: "q-g-gift", choices: RELS.map((x) => choice(`c-rel-${x}`, t("rel", x), { customerTags: [`gift-${x}`] })),
  }));

  // gender: picks the results section; carries the top-up list (gender scope by popularity, tier 0)
  for (const p of ["me", "gift"]) {
    qs.push(question(`q-g-${p}`, tp("g_h", p), {
      sub: t("g_s"), type: "picture_choice", dest: `q-fav-${p}-f`, rules: [jump(`q-fav-${p}-m`, [is(`b-g-${p}`, `c-g-${p}-m`)])],
      choices: ["f", "m"].map((g) => choice(`c-g-${p}-${g}`, t(`g_${g}`), {
        imageUrl: picUrl(PIC[`g-${g}`]), imageAltText: t(`g_${g}`),
        matches: byPop(okIn(g)).map((no) => ({ id: gid(no), match: 0, tier: 0 })),
      })),
    }));
  }

  // favourite perfume: one chip per gender-ok scent; pinned at 95, then the closest scents by note group (tier 1)
  for (const p of ["me", "gift"]) for (const g of ["f", "m"]) {
    const k = `fav-${p}-${g}`;
    qs.push(question(`q-${k}`, tp("fav_h", p), {
      sub: tp("fav_s", p), button: t("next"), dest: `q-sc-${p}-${g}`,
      rules: p === "gift" ? [jump("q-oc", [variable("v-fav", "gte", 1)])] : [],
      prefs: {
        multipleSelection: true, maxSelected: 1, optional: true, searchPlaceholder: t("fav_search"), initialCount: 12,
        moreLabel: t("fav_more"), emptyText: t("fav_none"), skipLabel: tp("fav_skip", p),
      },
      choices: favOrder(g).map((no) => choice(`c-${k}-${no}`, D.scents[no].insp, {
        ...(D.scents[no].house ? { description: D.scents[no].house } : {}),
        calculations: [add("v-fav", 1)],
        matches: [{ id: gid(no), match: 95, tier: 3, pin: true }],
        similar: { id: gid(no), tier: 1, base: 78, span: 12 },
      })),
    }));
  }

  // style questions: sc, mo, en (two pictures; "don't know" link on the gift path = the standalone's default answer)
  const feelRules = (p, g, last) => {
    const own = PROFILES.filter((x) => x.g === g && x.last === last);
    const rules = [];
    for (const x of own) {
      if (p === "me") rules.push(jump(`q-fe-me-${x.key}`, [variable("v-prof", "eq", x.code)]));
      else {
        rules.push(jump(`q-fe-gift-${x.key}`, [variable("v-prof", "eq", x.code), is("b-rel", "c-rel-partner")]));
        rules.push(jump(`q-fe-giftsoft-${x.key}`, [variable("v-prof", "eq", x.code)]));
      }
    }
    // never reached (every code has a rule); keeps the flow map pointing at this track's first feel copy
    return { rules, dest: `q-fe-${p === "me" ? "me" : "giftsoft"}-${own[0].key}` };
  };
  for (const step of ["sc", "mo", "en"]) for (const p of ["me", "gift"]) for (const g of ["f", "m"]) {
    const k = `${step}-${p}-${g}`, keys = Object.keys(VAL[g][step]);
    let route;
    if (step === "sc") route = g === "f" ? { dest: `q-mo-${p}-f`, rules: [] } : { dest: `q-mo-${p}-m`, rules: [jump(`q-en-${p}-m`, [is(`b-${k}`, `c-${k}-sporty`)])] };
    else if (step === "mo" && g === "f") route = { dest: `q-en-${p}-f`, rules: [] };
    else route = feelRules(p, g, step);
    const choices = keys.map((x) => {
      const [label, desc] = T[step][g][x];
      if (!label || !desc) fail(`${lang}: T.${step}.${g}.${x} missing`);
      return choice(`c-${k}-${x}`, label, {
        description: desc, imageUrl: picUrl(PIC[`${step}-${g}-${x}`]), imageAltText: label, pill: label,
        calculations: [add("v-prof", VAL[g][step][x])],
      });
    });
    if (p === "gift") choices.push(choice(`c-${k}-idk`, t("idk"), { asLink: true, calculations: [add("v-prof", VAL[g][step][keys[0]]), add("v-idk", 1)] }));
    qs.push(question(`q-${k}`, tp(`${step}_h`, p), { type: "picture_choice", choices, ...route }));
  }

  // feel: one copy per set x profile; each answer carries that profile x feel ranking (tier 2, gender filtered)
  const feelLabel = (set, g, x) => (set === "giftsoft" && T.fe_soft[g] && T.fe_soft[g][x]) || (T.fe[g] && T.fe[g][x]) || fail(`${lang}: T.fe.${g}.${x} missing`);
  const ranking = (key, g, feel) => (D.profiles[key][feel] || [])
    .filter(([no]) => SA.okGender(g, D.scents[no]))
    .map(([no, pct]) => ({ id: gid(no), match: pct || 80, tier: 2 }));
  for (const set of SETS) for (const x of PROFILES) {
    const k = `fe-${set}-${x.key}`, p = set === "me" ? "me" : "gift";
    const choices = FEELS[x.g].map((feel) => {
      const label = feelLabel(set, x.g, feel);
      return choice(`c-${k}-${feel}`, label, {
        imageUrl: picUrl(FEEL_PIC(x.g, feel)), imageAltText: label, why: { feel: label.toLowerCase() }, matches: ranking(x.key, x.g, feel),
      });
    });
    if (set !== "me") choices.push(choice(`c-${k}-idk`, t("idk"), { asLink: true, calculations: [add("v-idk", 1)], matches: ranking(x.key, x.g, DEFAULT_FEEL[x.g]) }));
    qs.push(question(`q-${k}`, tp("fe_h", p), { type: "picture_choice", choices, dest: set === "me" ? "q-no" : "q-oc" }));
  }

  // self path: liked notes (+2 on the profile list), disliked families (sink to the bottom, favourite stays)
  const GROUPS = Object.keys(SA.T.sv.notes);
  qs.push(question("q-no", t("no_h"), {
    sub: t("no_s"), button: t("next"), dest: "q-di",
    prefs: { multipleSelection: true, optional: true, maxSelected: GROUPS.length, skipLabel: t("skip") },
    choices: GROUPS.map((x) => choice(`c-no-${x}`, t("notes", x), { boost: { tier: 2, add: 2, ids: NOS.filter((n) => D.scents[n].groups.includes(x)).map(gid) } })),
  }));
  const DISK = Object.keys(DIS);
  qs.push(question("q-di", t("di_h"), {
    sub: t("di_s"), button: t("next"), dest: "q-em-me",
    prefs: { multipleSelection: true, optional: true, maxSelected: DISK.length, skipLabel: t("nothing") },
    choices: DISK.map((x) => choice(`c-di-${x}`, t("dis", x), { demote: NOS.filter((n) => D.scents[n].groups.some((gr) => DIS[x].includes(gr))).map(gid) })),
  }));

  // gift path: occasion, how sure
  qs.push(question("q-oc", t("oc_h"), {
    dest: "q-su", choices: Object.keys(SA.T.sv.oc).map((x) => choice(`c-oc-${x}`, t("oc", x), { customerTags: [`occasion-${x}`] })),
  }));
  qs.push(question("q-su", t("su_h"), {
    dest: "q-em-gift",
    choices: ["yes", "no"].map((x) => choice(`c-su-${x}`, t(`su_${x}`), { description: t(`su_${x}_s`) })),
  }));

  // email (optional); consent box unticked, never SUBSCRIBED by default
  for (const p of ["me", "gift"]) {
    qs.push(question(`q-em-${p}`, tp("em_h", p), {
      sub: t("em_s"), button: t("em_go"), dest: "results",
      email: {
        type: "email", optional: true, inputPlaceholder: t("em_ph"), errorMessage: t("em_bad"), consentLabel: t("em_consent"),
        skipLabel: t("em_skip"), shopifyOptInLevel: "SINGLE_OPT_IN", shopifyConsentState: "",
      },
    }));
  }

  // ---- results: one ranked section per gender scope ----
  const section = (g, notType) => ({
    ref: `rs-${g}`,
    logic: { showLogic: [{ match: "any", conditions: [is("b-g-me", `c-g-me-${g}`), is("b-g-gift", `c-g-gift-${g}`)] }], defaultShow: false },
    blocks: [{
      ref: `sb-${g}`, type: "slots",
      preferences: {
        type: "slots", recommendationSystem: "rank",
        slots: [{ maxRecommendedItems: 7, includedProductsIds: [], excludedProductsIds: NOS.filter((n) => D.scents[n].type === notType).map(gid) }],
      },
    }],
  });

  // ---- content (§1.6.2): standalone keys, {x} → {{x}} ----
  const GIFT = { conditions: [is("b-start", "c-start-gift")] };
  const FAV = { conditions: [variable("v-fav", "gte", 1)] };
  const GIFTFAV = { conditions: [is("b-start", "c-start-gift"), variable("v-fav", "gte", 1)] };
  const REL = (x) => ({ conditions: [is("b-rel", `c-rel-${x}`)] });
  const VARS = { insp: "inspired", feel: "feel", vibe: "vibe", pct: "percent", no: "no" };
  const v = (s) => s.replace(/\{(\w+)\}/g, (m, k) => (VARS[k] ? `{{${VARS[k]}}}` : fail(`${lang}: unknown placeholder ${m}`)));
  const c = (value, variants) => ({ value, category: "general", ...(variants ? { variants } : {}) });
  const blank = () => ({ value: "", category: "general", blank: true });
  const content = {
    match_eyebrow: c(t("res_k_me"), RELS.map((x) => ({ when: REL(x), value: t("res_k_gift").replace("{rel}", t("relShort", x)) }))),
    match_title: c(t("res_h_me"), [{ when: GIFTFAV, value: v(t("res_h_fav_gift")) }, { when: FAV, value: v(t("res_h_fav_me")) }, { when: GIFT, value: t("res_h_gift") }]),
    profile_pill: c("{{pills}}", [{ when: FAV, blank: true }]),
    why_set_feel: c(v(t("why_me")), [{ when: FAV, blank: true }, { when: GIFT, value: v(t("why_gift")) }]),
    why_set_vibe: c(v(t("why_vibe")).trim(), [{ when: GIFT, blank: true }]),
    set_title: c(t("set_h_me"), [{ when: GIFT, value: t("set_h_gift") }]),
    set_sub: c(t("set_p_me"), [{ when: GIFT, value: t("set_p_gift") }]),
    guarantee_line: c(t("guar_me"), [{ when: GIFT, value: t("guar_gift") }]),
    scent_no: c(v(t("no"))),
    inspired_by: c(t("insp")),
    add_to_cart: c(t("add")),
    best_quality: c(t("qual")),
    view_product: c(t("view")),
    add_short: c(t("addShort")),
    view_short: c(t("viewShort")),
    match_pct: c(`{{percent}}% ${t("match")}`),
    match_pct_short: c("{{percent}}%"),
    was_prefix: c(t("set_ord")),
    save_pct: c(v(t("set_save"))),
    ends_in: c(t("clock")),
    unit_d: c(t("units", 0)), unit_h: c(t("units", 1)), unit_m: c(t("units", 2)), unit_s: c(t("units", 3)),
    set_vs: c(t("set_vs")),
    set_cta: c(t("set_cta")),
    terms_link: c(t("guar_link")),
    more_title: c(t("more_h")),
    retake_quiz: c(t("retake")),
    analyzing_title: c(t("an_h")),
    analyzing_body: c(t("an_s")),
    next: c(t("next")),
    back: c(t("back")),
    ada_previous_question: c(t("back")),
    picked_count: blank(), offer_label: blank(), offer_value: blank(), timer_note: blank(), pack_title: blank(), pack_sub: blank(),
  };
  if (lang === "sv") for (const k of ["x_of_y", "close", "sold_out", "count_in_cart", "proceed_to_cart"]) {
    const s = SV_QUIZ.content && SV_QUIZ.content[k];
    if (!s || !s.value) fail(`dev/magyx-scent-quiz.sv.json: content.${k} missing`);
    content[k] = c(s.value);
  }

  // ---- sources: how another store finds each scent (scent number first) ----
  const sources = {};
  for (const no of NOS) {
    const ts = tsById.get(D.scents[no].pid);
    sources[gid(no)] = { type: "product", code: String(Number(no)), title: ts ? ts.title : `${name(no)} - No. ${pad3(no)}`, handle: D.scents[no].handle };
  }

  return {
    name: t("start_h"),
    handle: lang === "sv" ? "doftguide" : "scent-finder",
    preferences: { saveQuizProgress: true, matchCap: 95, matchShowAbove: 72 },
    design: { skin: "magyx", logoText: "MAGYX", fontUrl: SA.fontUrl },
    variables: [{ ref: "v-idk", name: "Don't know answers" }, { ref: "v-fav", name: "Favourite picked" }, { ref: "v-prof", name: "Scent profile code" }],
    content,
    sources,
    questions: qs,
    results: [{
      ref: "r-main",
      preferences: {
        name: lang === "sv" ? "Resultat" : "Results", showBar: false, retakeQuiz: true, allowDuplicatedRecommendations: false,
        analyzing: { ms: 1600, auto: true },
      },
      sections: [section("f", "Herr"), section("m", "Dam")],
    }],
    scents: NOS.map((no) => {
      const s = D.scents[no];
      return {
        id: gid(no), no: pad3(s.no), name: name(no),
        inspired: { name: s.insp, house: s.house, image: s.dz || "" },
        compare: s.cmp || "",
        chips: (lang === "sv" ? s.notesSv : s.notes).filter(Boolean).slice(0, 4),
        vibe: lang === "sv" ? s.vibeSv : s.vibe,
        groups: s.groups.slice(),
      };
    }),
    cards: {
      bundle: {
        handle: CFG.setHandle, productId: String(setProduct.id).split("/").pop(), max: 6,
        eligibleIds: NOS.filter((n) => SET_IDS.has(String(D.scents[n].pid))).map(gid),
        offer: {
          layout: "set", endsAt: CFG.offerEnd, checkout: false, guarantee: false, termsUrl: "/policies/refund-policy",
          bestSize: ["50", "100", "30"], more: 6, // standalone defaultSize() order; 6 more matches
          firstWhen: { match: "any", conditions: [is("b-su", "c-su-no"), variable("v-idk", "gte", 2)] },
        },
      },
    },
  };
}

// ---- checks: refs, customer copy, completeness ----
function check(def, lang) {
  const refs = [];
  for (const v of def.variables) refs.push(v.ref);
  for (const q of def.questions) {
    refs.push(q.ref);
    for (const b of q.blocks) { refs.push(b.ref); for (const ch of b.preferences.choices || []) refs.push(ch.ref); }
  }
  for (const r of def.results) { refs.push(r.ref); for (const s of r.sections) { refs.push(s.ref); for (const b of s.blocks) refs.push(b.ref); } }
  const bad = refs.filter((r) => !REF.test(r));
  if (bad.length) fail(`${lang}: refs break the REF regex: ${bad.slice(0, 5).join(", ")}`);
  const strings = [];
  (function walk(x, at) {
    if (typeof x === "string") strings.push([at, x]);
    else if (x && typeof x === "object") for (const k of Object.keys(x)) walk(x[k], `${at}.${k}`);
  })(def, lang);
  const dash = strings.filter(([, s]) => s.includes("—"));
  if (dash.length) fail(`${lang}: em dash in ${dash[0][0]}: ${dash[0][1]}`);
  const pct = strings.filter(([, s]) => /\s%/.test(s));
  if (pct.length) fail(`${lang}: space before % in ${pct[0][0]}: ${pct[0][1]}`);
  if (def.scents.some((s) => !s.name || !s.vibe)) fail(`${lang}: a scent has no name or vibe`);
  if (/tryscent\.co/.test(JSON.stringify(def.content))) fail(`${lang}: the standalone footer line must not be carried over`);
}

// ---- QA flows (contract §5) with the standalone's own top 7 ----
function flows(sv) {
  const firstChip = (p, g) => sv.questions.find((q) => q.ref === `q-fav-${p}-${g}`).blocks.find((b) => b.ref === `b-fav-${p}-${g}`).preferences.choices[0].ref.split("-").pop();
  const cases = {
    FLOW_A: { quiz: "doftguide", hash: "#quiz-doftguide=gift", S: { path: "gift", rel: "friend", g: "f", fav: firstChip("gift", "f"), oc: "christmas", sure: "yes" } },
    FLOW_B: { quiz: "doftguide", hash: "#quiz-doftguide=gift", S: { path: "gift", rel: "partner", g: "m", sc: "sophisticated", mo: "dark", fe: "casual", oc: "birthday", sure: "yes", unk: { sc: 1, mo: 1 } } },
    FLOW_C: { quiz: "doftguide", hash: "#quiz-doftguide=me", S: { path: "me", g: "f", sc: "warm", mo: "playful", en: "soft", fe: "flirty", notes: ["vanilla", "musk"], dis: ["smoky"] } },
    FLOW_D: { quiz: "scent-finder", hash: "#quiz-scent-finder=me", S: { path: "me", g: "m", sc: "sophisticated", mo: "dark", fe: "classic", notes: ["citrus", "cedar-wood"], dis: [] } },
  };
  const out = {};
  for (const [k, f] of Object.entries(cases)) {
    const r = SA.toCompass(f.S);
    out[k] = {
      quiz: f.quiz, hash: f.hash, state: f.S, path: r.path, answers: r.answers,
      top7: r.ranked.slice(0, 7).map((x) => ({ id: gid(x.n), no: pad3(D.scents[x.n].no), percent: x.p > 72 ? x.p : null })),
    };
  }
  return out;
}

const write = (file, data) => {
  const text = JSON.stringify(data) + "\n";
  fs.writeFileSync(path.join(__dirname, file), text);
  return Buffer.byteLength(text);
};
const defs = { sv: build("sv"), en: build("en") };
for (const [lang, def] of Object.entries(defs)) {
  check(def, lang);
  const bytes = write(`magyx-gift-quiz.${lang}.json`, def);
  if (bytes > 400000) fail(`${lang}: ${bytes} bytes, over the 400 KB target`);
  console.log(`${lang}: questions ${def.questions.length}, scents ${def.scents.length}, set-eligible ${def.cards.bundle.eligibleIds.length}, bytes ${bytes}`);
}
write("magyx-gift-quiz.flows.json", flows(defs.sv));
console.log("flows: FLOW_A..FLOW_D written");
