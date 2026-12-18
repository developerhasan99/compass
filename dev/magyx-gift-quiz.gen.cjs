// The standalone MAGYX "for me / as a gift" scent quiz (../magyx-gift-quiz) as Compass quiz files, one per language.
// Contract: docs/GIFT-QUIZ-CONTRACT.md §1. Copy, pictures, config and scoring all come from the standalone (index.html literals
// read in a vm, src/data.js); nothing is retyped here, except the Compass-only momentum screens (MX below, contract §7) and the
// reviews (dev/magyx-gift-quiz.reviews.json). Products are tryscent.co gids + def.sources (scent number), so on another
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

// ---- reviews for the carousel (contract §7.2): dev/magyx-gift-quiz.reviews.json { sv, en: {rating, count, items}, meta } ----
const REVIEWS = (() => {
  const file = path.join(__dirname, "magyx-gift-quiz.reviews.json");
  if (!fs.existsSync(file)) fail("dev/magyx-gift-quiz.reviews.json missing");
  const all = readJson(file), out = {};
  for (const lang of ["sv", "en"]) {
    const r = all[lang], at = `reviews.json ${lang}`;
    if (!r || !Array.isArray(r.items) || !r.items.length) fail(`${at}: no items`);
    if (!(typeof r.rating === "number" && r.rating > 0 && r.rating <= 5)) fail(`${at}: rating must be a number in (0, 5]`);
    if (!(Number.isInteger(r.count) && r.count > 0)) fail(`${at}: count must be a positive integer`);
    r.items.forEach((x, i) => {
      if (!x || !Number.isInteger(x.stars) || x.stars < 1 || x.stars > 5) fail(`${at}: item ${i} stars must be an integer 1..5`);
      for (const k of ["text", "name"]) if (typeof x[k] !== "string" || !x[k].trim()) fail(`${at}: item ${i} has no ${k}`);
    });
    out[lang] = { rating: r.rating, count: r.count, items: r.items.map((x) => ({ stars: x.stars, text: x.text.trim(), name: x.name.trim() })) };
  }
  return out;
})();

// ---- momentum screens (Compass only, not in the standalone; contract §7): copy per language ----
// **x** = bold; {N} = number of scents. Every string is escaped before it goes into HTML.
const MX = {
  sv: {
    alc_h: "Har du köpt en parfym som mest luktade sprit?", alc: { often: "Ja, flera gånger", once: "Någon gång", never: "Nej, aldrig" },
    s1_h: { often: "Du är inte ensam om det", once: "Det händer oftare än man tror", never: "Bra, så ska det vara" },
    s1_b: "Doften i en parfym kommer från parfymoljan. Våra dofter har **20–30% parfymolja**, mer än de flesta designerdofter (10–15%). Därför sitter doften i 12+ timmar, och det räcker med färre sprayningar.",
    s1_btn: "Bra att veta", cont: "Fortsätt",
    s2_h: "Din doftprofil är klar", s2_ticks: ["Doftfamilj", "Karaktär", "Känsla"], s2_b: "Nu finslipar vi med noterna.",
    rit_h: "Hur ser din doftrutin ut?", rit: { signature: "En signaturdoft varje dag", variety: "Olika dofter för olika tillfällen", unsure: "Vet inte än" },
    sig_h: "Doften som sitter kvar", sig_b: "Håller 12+ timmar tack vare **20–30% parfymolja**. Dessutom har du 60 dagars doftgaranti.",
    var_h: "Vi sätter ihop din perfekta doftgarderob", var_ticks: ["Din doftprofil", "Dina noter", "Sex dofter för olika tillfällen"],
    s3_btn: "Låter bra", terms: "Villkor",
    lme_h: "Vi jämför dina svar med {N} dofter", lme_ticks: ["Din doftprofil", "Dina noter", "Din bästa match"],
    g2_h: "Lyxig doft, smart pris", g2_b: "**20–30% parfymolja**, mer än de flesta designerdofter. Därför håller doften 12+ timmar.",
    bb_h: "Skulle du ge bort en doft du inte har luktat på?", bb: { yes: "Ja, gärna", no: "Nej, det känns riskabelt", idk: "Vet inte" },
    g1_h: { yes: "Bra, och du har ryggen fri ändå", no: "Det behöver inte vara en risk" },
    g1_b: "Med 60 dagars doftgaranti byter du upp till två flaskor mot andra dofter om hen inte gillar doften. Du skickar inte tillbaka något.",
    g1_btn: "Skönt, fortsätt",
    g3_h: "Hinner den fram i tid?", g3_b: "Vi skickar inom 24 timmar på vardagar. Leveransen tar normalt 2–4 arbetsdagar. Under högtider kan leveransen ta längre tid.",
    g3_btn: "Perfekt",
    lgift_h: "Vi letar bland {N} dofter", lgift_ticks: ["Hens smak", "Tillfället", "Presentförslagen"],
    reviews_title: "Vad kunderna säger", reviews_summary: "{{rating}} av 5 · {{count}} omdömen", an_h: "Hämtar dina resultat",
  },
  en: {
    alc_h: "Ever bought a perfume that mostly smelled of alcohol?", alc: { often: "Yes, several times", once: "Once or twice", never: "No, never" },
    s1_h: { often: "You're not alone in that", once: "It happens more often than you'd think", never: "Good, that's how it should be" },
    s1_b: "A perfume's scent comes from its perfume oil. Ours have **20–30% perfume oil**, more than most designer perfumes (10–15%). That's why the scent lasts 12+ hours, and you need fewer sprays.",
    s1_btn: "Good to know", cont: "Continue",
    s2_h: "Your scent profile is set", s2_ticks: ["Scent family", "Character", "Feel"], s2_b: "Now let's fine-tune with notes.",
    rit_h: "What's your scent routine?", rit: { signature: "One signature scent, every day", variety: "Different scents for different moments", unsure: "Not sure yet" },
    sig_h: "The scent that stays", sig_b: "Lasts 12+ hours thanks to **20–30% perfume oil**. Plus a 60-day scent guarantee.",
    var_h: "We're matching your perfect scent wardrobe", var_ticks: ["Your scent profile", "Your notes", "Six scents for different moments"],
    s3_btn: "Sounds good", terms: "Terms",
    lme_h: "Matching your answers against {N} scents", lme_ticks: ["Your scent profile", "Your notes", "Your best match"],
    g2_h: "Luxury scent, smart price", g2_b: "**20–30% perfume oil**, more than most designer perfumes. That's why it lasts 12+ hours.",
    bb_h: "Would you give a scent you haven't smelled?", bb: { yes: "Yes, happily", no: "No, feels risky", idk: "Not sure" },
    g1_h: { yes: "Good, and you're covered anyway", no: "It doesn't have to be a risk" },
    g1_b: "With our 60-day scent guarantee you can swap up to two bottles for other scents if they don't love it. Nothing to send back.",
    g1_btn: "Good, continue",
    g3_h: "Will it arrive in time?", g3_b: "We ship within 24 hours on weekdays. Delivery usually takes 2–4 working days. Around holidays delivery can take longer.",
    g3_btn: "Perfect",
    lgift_h: "Searching {N} scents", lgift_ticks: ["Their taste", "The occasion", "Your gift ideas"],
    reviews_title: "What customers say", reviews_summary: "{{rating}} out of 5 · {{count}} reviews", an_h: "Getting your results",
  },
};
// small line icons for the stop screens (24x24, stroke currentColor), drawn inside <span class="mx-ic">
const ICON = {
  drop: '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  grid: '<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/>',
  diamond: '<path d="M6 4h12l3 5-9 11L3 9z"/><path d="M3 9h18"/>',
  swap: '<path d="M7 4L4 7l3 3M4 7h12M17 14l3 3-3 3M20 17H8"/>',
  parcel: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/>',
};
const svg = (k) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k]}</svg>`;
const TERMS_URL = "/policies/refund-policy";
// stop screens + loaders: question fade-up, icon badge, staggered ticks; prefers-reduced-motion turns the motion off
const CUSTOM_CSS = [
  ".cq-question{animation:cq-in .35s ease both}",
  ".mx-stop{text-align:center;max-width:34em;margin:0 auto}",
  ".mx-stop p{margin:0 0 8px}",
  ".mx-stop a{color:inherit;text-decoration:underline}",
  ".mx-ic{display:flex;align-items:center;justify-content:center;width:44px;height:44px;margin:0 auto 14px;border-radius:50%;background:var(--mx-accent,#9a5b1e);color:#fff}",
  ".mx-tick{display:inline-flex;flex-direction:column;gap:10px;margin:14px auto;padding:0;list-style:none;text-align:left}",
  ".mx-tick li{display:flex;align-items:center;gap:10px;font-weight:600;color:var(--mx-ink,#100f0d);animation:mx-up .4s ease both}",
  ".mx-tick li:before{content:\"\\2713\";display:grid;place-items:center;flex:none;width:22px;height:22px;border-radius:50%;background:var(--mx-accent,#9a5b1e);color:#fff;font-size:12px}",
  ".mx-tick li:nth-child(1){animation-delay:.15s}.mx-tick li:nth-child(2){animation-delay:.95s}.mx-tick li:nth-child(3){animation-delay:1.75s}",
  "@keyframes mx-up{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}",
  "@keyframes cq-in{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}",
  "@media (prefers-reduced-motion:reduce){.cq-question,.mx-tick li{animation:none}}",
].join("");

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

  // raw: { head, body } = ready HTML for the heading / text block (the caller escapes every string it interpolates);
  // reviews: a reviews block (carousel) before the button; autoMs: the screen moves on by itself (contract §7.1).
  function question(ref, title, { kicker, sub, raw = {}, reviews, autoMs, choices, type = "multiple_choice", prefs = {}, button = "", dest, rules = [], email } = {}) {
    const k = ref.replace(/^q-/, "");
    const blocks = [];
    if (kicker) blocks.push({ ref: `h-${k}-k`, type: "heading", preferences: { type: "heading", content: html(kicker), headingSize: "small", headingAlignment: "center" } });
    blocks.push({ ref: `h-${k}`, type: "heading", preferences: { type: "heading", content: raw.head || html(title), headingSize: "medium", headingAlignment: "center" } });
    if (sub) blocks.push({ ref: `t-${k}`, type: "text", preferences: { type: "text", content: html(sub), textAlignment: "center" } });
    if (raw.body) blocks.push({ ref: `t-${k}`, type: "text", preferences: { type: "text", content: raw.body, textAlignment: "center" } });
    if (choices) blocks.push({ ref: `b-${k}`, type: "choice", preferences: { type, multipleSelection: false, choices, ...prefs } });
    if (reviews) blocks.push({ ref: `rv-${k}`, type: "reviews", preferences: { type: "reviews" } });
    if (email) blocks.push({ ref: `e-${k.replace(/^em-/, "")}`, type: "input", preferences: email });
    blocks.push({ ref: `n-${k}`, type: "button", preferences: { type: "button", content: button } });
    const q = { ref, name: title, blocks, logic: { jumpLogic: rules, skipLogic: [], defaultDestinationRef: dest } };
    if (autoMs) q.preferences = { autoMs };
    return q;
  }
  const jump = (to, conditions) => ({ conditions, destinationRef: to });

  // ---- momentum screens (contract §7): stop screens = text only (icon + heading + body [+ reviews] + button), loaders auto-advance ----
  const M = MX[lang];
  const N = (s) => s.replace("{N}", String(NOS.length));
  const bold = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
  const stopHead = (title, icon) => `<div class="mx-stop">${icon ? `<span class="mx-ic">${svg(icon)}</span>` : ""}<p>${esc(title)}</p></div>`;
  const ticks = (items) => `<ul class="mx-tick">${items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
  const terms = ` <a href="${TERMS_URL}" target="_blank" rel="noopener">${esc(M.terms)}</a>`;
  const stop = (ref, title, { icon, body, ...rest }) => question(ref, title, { raw: { head: stopHead(title, icon), body: body && `<div class="mx-stop">${body}</div>` }, ...rest });
  const loader = (ref, title, items, dest) => stop(ref, title, { body: ticks(items), autoMs: 3000, button: M.cont, dest });
  // text choice, one pick; tag per answer ("idk" is tagged -unsure, e.g. c-bb-idk -> blindbuy-unsure)
  const pick = (ref, title, opts, tag, route) => question(ref, title, {
    ...route, choices: Object.keys(opts).map((x) => choice(`c-${ref.slice(2)}-${x}`, opts[x], { customerTags: [`${tag}-${x === "idk" ? "unsure" : x}`] })),
  });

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
    // gift: the gender jump moves to G2 (q-g2), which sits between gender and their perfume
    const route = p === "me" ? { dest: "q-fav-me-f", rules: [jump("q-fav-me-m", [is("b-g-me", "c-g-me-m")])] } : { dest: "q-g2", rules: [] };
    qs.push(question(`q-g-${p}`, tp("g_h", p), {
      sub: t("g_s"), type: "picture_choice", ...route,
      choices: ["f", "m"].map((g) => choice(`c-g-${p}-${g}`, t(`g_${g}`), {
        imageUrl: picUrl(PIC[`g-${g}`]), imageAltText: t(`g_${g}`),
        matches: byPop(okIn(g)).map((no) => ({ id: gid(no), match: 0, tier: 0 })),
      })),
    }));
  }
  qs.push(stop("q-g2", M.g2_h, {
    icon: "diamond", body: `<p>${bold(M.g2_b)}</p>`, button: M.cont,
    dest: "q-fav-gift-f", rules: [jump("q-fav-gift-m", [is("b-g-gift", "c-g-gift-m")])],
  }));

  // favourite perfume: one chip per gender-ok scent; pinned at 95, then the closest scents by note group (tier 1)
  for (const p of ["me", "gift"]) for (const g of ["f", "m"]) {
    const k = `fav-${p}-${g}`;
    qs.push(question(`q-${k}`, tp("fav_h", p), {
      sub: tp("fav_s", p), button: t("next"), dest: p === "me" ? "q-alc" : `q-sc-gift-${g}`,
      rules: p === "gift" ? [jump("q-bb", [variable("v-fav", "gte", 1)])] : [],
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

  // Q1 alcohol (self, after the favourite) -> S1 by answer -> the gendered style track
  qs.push(pick("q-alc", M.alc_h, M.alc, "alcohol", { dest: "q-s1-often", rules: [jump("q-s1-once", [is("b-alc", "c-alc-once")]), jump("q-s1-never", [is("b-alc", "c-alc-never")])] }));
  for (const x of Object.keys(M.alc)) qs.push(stop(`q-s1-${x}`, M.s1_h[x], {
    icon: "drop", body: `<p>${bold(M.s1_b)}</p>`, button: M.s1_btn,
    dest: "q-sc-me-f", rules: [jump("q-sc-me-m", [is("b-g-me", "c-g-me-m")])],
  }));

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
    qs.push(question(`q-${k}`, tp("fe_h", p), { type: "picture_choice", choices, dest: set === "me" ? "q-s2" : "q-bb" }));
  }
  qs.push(stop("q-s2", M.s2_h, { icon: "check", body: `${ticks(M.s2_ticks)}<p>${esc(M.s2_b)}</p>`, button: M.cont, dest: "q-no" }));

  // self path: liked notes (+2 on the profile list), disliked families (sink to the bottom, favourite stays)
  const GROUPS = Object.keys(SA.T.sv.notes);
  qs.push(question("q-no", t("no_h"), {
    sub: t("no_s"), button: t("next"), dest: "q-di",
    prefs: { multipleSelection: true, optional: true, maxSelected: GROUPS.length, skipLabel: t("skip") },
    choices: GROUPS.map((x) => choice(`c-no-${x}`, t("notes", x), { boost: { tier: 2, add: 2, ids: NOS.filter((n) => D.scents[n].groups.includes(x)).map(gid) } })),
  }));
  const DISK = Object.keys(DIS);
  qs.push(question("q-di", t("di_h"), {
    sub: t("di_s"), button: t("next"), dest: "q-rit",
    prefs: { multipleSelection: true, optional: true, maxSelected: DISK.length, skipLabel: t("nothing") },
    choices: DISK.map((x) => choice(`c-di-${x}`, t("dis", x), { demote: NOS.filter((n) => D.scents[n].groups.some((gr) => DIS[x].includes(gr))).map(gid) })),
  }));

  // Q2 ritual -> S3 (variety gets the set; signature / not sure the long-lasting stop) -> loader
  qs.push(pick("q-rit", M.rit_h, M.rit, "ritual", { dest: "q-s3-sig", rules: [jump("q-s3-variety", [is("b-rit", "c-rit-variety")])] }));
  qs.push(stop("q-s3-sig", M.sig_h, { icon: "clock", body: `<p>${bold(M.sig_b)}${terms}</p>`, reviews: true, button: M.s3_btn, dest: "q-l-me" }));
  // "variety" answer: a loading screen with the carousel instead of an offer; it replaces L on this path (no two loaders in a row)
  qs.push(stop("q-s3-variety", M.var_h, { body: ticks(M.var_ticks), reviews: true, autoMs: 5000, button: M.cont, dest: "q-em-me" }));
  qs.push(loader("q-l-me", N(M.lme_h), M.lme_ticks, "q-em-me"));

  // gift path: Q3 blind buy -> G1, occasion -> G3, how sure -> loader
  qs.push(pick("q-bb", M.bb_h, M.bb, "blindbuy", { dest: "q-g1-no", rules: [jump("q-g1-yes", [is("b-bb", "c-bb-yes")])] }));
  for (const x of ["yes", "no"]) qs.push(stop(`q-g1-${x}`, M.g1_h[x], {
    icon: "swap", body: `<p>${bold(M.g1_b)}${terms}</p>`, reviews: true, button: M.g1_btn, dest: "q-oc",
  }));
  qs.push(question("q-oc", t("oc_h"), {
    dest: "q-g3", choices: Object.keys(SA.T.sv.oc).map((x) => choice(`c-oc-${x}`, t("oc", x), { customerTags: [`occasion-${x}`] })),
  }));
  qs.push(stop("q-g3", M.g3_h, { icon: "parcel", body: `<p>${bold(M.g3_b)}</p>`, button: M.g3_btn, dest: "q-su" }));
  qs.push(question("q-su", t("su_h"), {
    dest: "q-l-gift",
    choices: ["yes", "no"].map((x) => choice(`c-su-${x}`, t(`su_${x}`), { description: t(`su_${x}_s`) })),
  }));
  qs.push(loader("q-l-gift", N(M.lgift_h), M.lgift_ticks, "q-em-gift"));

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
    best_quality: c(t("qual").replace("20%", "20–30%")), // results line: our range, not the standalone's 20%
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
    analyzing_title: c(M.an_h), // post-email screen; the momentum loader before it already "analyzed"
    analyzing_body: blank(),
    reviews_title: c(M.reviews_title),
    reviews_summary: c(M.reviews_summary),
    next: c(t("next")),
    back: c(t("back")),
    ada_previous_question: c(t("back")),
    picked_count: blank(), offer_label: blank(), offer_value: blank(), timer_note: blank(), pack_title: blank(), pack_sub: blank(),
  };
  if (lang === "sv") for (const k of ["x_of_y", "close", "sold_out", "count_in_cart", "proceed_to_cart", "swap", "picker_title", "picker_sub", "picker_search", "picker_matches", "picker_empty", "in_set"]) {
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
    design: { skin: "magyx", logoText: "MAGYX", fontUrl: SA.fontUrl, customCSS: CUSTOM_CSS },
    reviews: REVIEWS[lang],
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
        chips: (lang === "sv" ? s.notesSv : s.notes).filter(Boolean).slice(0, 4),
        vibe: lang === "sv" ? s.vibeSv : s.vibe,
        groups: s.groups.slice(),
      };
    }),
    cards: {
      bundle: {
        handle: CFG.setHandle, productId: String(setProduct.id).split("/").pop(), max: CFG.setSize,
        eligibleIds: NOS.filter((n) => SET_IDS.has(String(D.scents[n].pid))).map(gid),
        offer: {
          layout: "set", endsAt: CFG.offerEnd, checkout: false, guarantee: false, termsUrl: "/policies/refund-policy",
          bestSize: ["50", "100", "30"], more: 6, // standalone defaultSize() order; 6 more matches
          // set first: unsure giver, 2+ "don't know", wants variety, or would not blind-buy / isn't sure
          firstWhen: { match: "any", conditions: [is("b-su", "c-su-no"), variable("v-idk", "gte", 2), is("b-rit", "c-rit-variety"), is("b-bb", "c-bb-no"), is("b-bb", "c-bb-idk")] },
          sprintSeconds: 150, // contract §7.3: 2:30 sprint clock from the moment results show; old renderers keep endsAt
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
  // copy that names the catalog size ("one of our 95 scents") must match the scents actually in the quiz
  const count = strings.map(([at, s]) => [at, s.match(/\b(\d+) (dofter|scents)\b/)]).find(([, m]) => m && +m[1] !== def.scents.length);
  if (count) fail(`${lang}: ${count[0]} says ${count[1][1]} scents, the quiz has ${def.scents.length}`);
  const dash = strings.filter(([, s]) => s.includes("—"));
  if (dash.length) fail(`${lang}: em dash in ${dash[0][0]}: ${dash[0][1]}`);
  const pct = strings.filter(([, s]) => /\s%/.test(s));
  if (pct.length) fail(`${lang}: space before % in ${pct[0][0]}: ${pct[0][1]}`);
  // owner copy rules on everything the storefront shows (sources never leave the app)
  const shown = strings.filter(([at]) => !at.startsWith(`${lang}.sources.`));
  const BANNED = [/\bdupes?\b/i, /pengarna tillbaka/i, /money[- ]back/i, /trustpilot/i];
  for (const re of BANNED) {
    const hit = shown.find(([, s]) => re.test(s));
    if (hit) fail(`${lang}: "${re.source}" in ${hit[0]}: ${hit[1]}`);
  }
  // the perfume-oil share ("20–30% parfymolja / perfume oil") only next to the 12+ hours claim
  const oil = shown.find(([, s]) => /\d+% (parfymolja|perfume oil)/i.test(s) && !/12\+/.test(s));
  if (oil) fail(`${lang}: perfume oil % without the 12+ hours claim in ${oil[0]}`);
  if (def.scents.some((s) => !s.name || !s.vibe)) fail(`${lang}: a scent has no name or vibe`);
  if (/tryscent\.co/.test(JSON.stringify(def.content))) fail(`${lang}: the standalone footer line must not be carried over`);
}

// ---- QA flows (contract §5) with the standalone's own top 7 ----
// The momentum screens (contract §7) are not in the standalone: they go into its step order here, with the flow's own
// answers (m: alc often|once|never, rit signature|variety|unsure, bb yes|no|idk). Ranking does not change (tags only).
function momentum(r, S, m) {
  const x = { alc: "often", rit: "signature", bb: "yes", ...m }, answers = { ...r.answers }, out = [];
  for (const q of r.path) {
    if (q === "q-oc") { out.push("q-bb", `q-g1-${x.bb === "yes" ? "yes" : "no"}`); answers["b-bb"] = [`c-bb-${x.bb}`]; }
    out.push(q);
    if (q === "q-g-gift") out.push("q-g2");
    else if (/^q-fav-me-/.test(q)) { out.push("q-alc", `q-s1-${x.alc}`); answers["b-alc"] = [`c-alc-${x.alc}`]; }
    else if (/^q-fe-me-/.test(q)) out.push("q-s2");
    else if (q === "q-di") { out.push("q-rit", ...(x.rit === "variety" ? ["q-s3-variety"] : ["q-s3-sig", "q-l-me"])); answers["b-rit"] = [`c-rit-${x.rit}`]; }
    else if (q === "q-oc") out.push("q-g3");
    else if (q === "q-su") out.push("q-l-gift");
  }
  return { path: out, answers };
}
function flows(sv) {
  const firstChip = (p, g) => sv.questions.find((q) => q.ref === `q-fav-${p}-${g}`).blocks.find((b) => b.ref === `b-fav-${p}-${g}`).preferences.choices[0].ref.split("-").pop();
  const cases = {
    FLOW_A: { quiz: "doftguide", hash: "#quiz-doftguide=gift", m: { bb: "yes" }, S: { path: "gift", rel: "friend", g: "f", fav: firstChip("gift", "f"), oc: "christmas", sure: "yes" } },
    FLOW_B: { quiz: "doftguide", hash: "#quiz-doftguide=gift", m: { bb: "no" }, S: { path: "gift", rel: "partner", g: "m", sc: "sophisticated", mo: "dark", fe: "casual", oc: "birthday", sure: "yes", unk: { sc: 1, mo: 1 } } },
    FLOW_C: { quiz: "doftguide", hash: "#quiz-doftguide=me", m: { alc: "often", rit: "signature" }, S: { path: "me", g: "f", sc: "warm", mo: "playful", en: "soft", fe: "flirty", notes: ["vanilla", "musk"], dis: ["smoky"] } },
    FLOW_D: { quiz: "scent-finder", hash: "#quiz-scent-finder=me", m: { alc: "never", rit: "variety" }, S: { path: "me", g: "m", sc: "sophisticated", mo: "dark", fe: "classic", notes: ["citrus", "cedar-wood"], dis: [] } },
  };
  const out = {};
  for (const [k, f] of Object.entries(cases)) {
    const r = SA.toCompass(f.S), mo = momentum(r, f.S, f.m);
    out[k] = {
      quiz: f.quiz, hash: f.hash, state: f.S, momentum: f.m, path: mo.path, answers: mo.answers,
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
const MOMENTUM_REFS = /^q-(alc|s1-|s2$|rit$|s3-|l-|g2$|bb$|g1-|g3$)/;
const defs = { sv: build("sv"), en: build("en") };
for (const [lang, def] of Object.entries(defs)) {
  check(def, lang);
  const bytes = write(`magyx-gift-quiz.${lang}.json`, def);
  if (bytes > 500000) fail(`${lang}: ${bytes} bytes, over the 500 KB target`); // 95 scents; hard cap 900,000 chars, CDN gzips it
  const added = def.questions.filter((q) => MOMENTUM_REFS.test(q.ref)).length;
  console.log(`${lang}: questions ${def.questions.length} (${added} momentum screens), reviews ${def.reviews.items.length}, customCSS ${Buffer.byteLength(def.design.customCSS)} B, scents ${def.scents.length}, set-eligible ${def.cards.bundle.eligibleIds.length}, bytes ${bytes}`);
}
const FL = flows(defs.sv);
write("magyx-gift-quiz.flows.json", FL);
// dev/preview.html only: each scent's real tryscent.co product photo, so localhost shows the store's images (not shipped)
write("magyx-gift-quiz.images.json", Object.fromEntries(Object.values(D.scents).filter((s) => s.img).map((s) => [s.handle, s.img])));
for (const [k, f] of Object.entries(FL)) console.log(`${k} (${f.quiz}): ${f.path.join(" > ")}`);
