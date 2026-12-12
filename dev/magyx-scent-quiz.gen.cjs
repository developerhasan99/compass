// One-off: magyx.co /pages/scent-quiz (custom app) -> Compass quiz definition that runs on any of the owner's stores.
// Scoring is magyx.co's own (scent-quiz-score.js), precomputed per profile x feel into upvotes.
// Products are magyx.co's ids plus def.sources (scent number per id): on another store Compass finds the same scent by that
// number at publish (app/services/remap.js linkSources) and skips the scents the store doesn't sell.
// usage: node dev/magyx-scent-quiz.gen.cjs <scent-quiz-data.js> <scent-quiz-score.js> <page.html> <out.json>
//   inputs: the two data files + HTML of https://www.magyx.co/pages/scent-quiz
const fs = require("fs");
const [dataF, scoreF, htmlF, outF] = process.argv.slice(2);
global.window = {};
eval(fs.readFileSync(dataF, "utf8"));
eval(fs.readFileSync(scoreF, "utf8"));
const D = window.SQ_DATA, S = window.ScentScore || module.exports, Q = D.quiz.questions;

// ---- images: the page serves img/x.jpg as theme asset scent-quiz-x.jpg ----
const html = fs.readFileSync(htmlF, "utf8");
const img = (path, g) => {
  const name = path.replace(/^img\//, "").replace("{g}", g === "female" ? "female" : "male");
  const m = html.match(new RegExp(`"${name.replace(".", "\\.")}":\\s*"([^"]+)"`));
  if (!m) throw new Error("no image for " + path);
  return "https:" + m[1].replace(/\\\//g, "/");
};

// ---- products: magyx.co gids; sources = how another store recognises each one (fragrance number, 057 == 57) ----
const norm = (n) => String(Number(String(n).replace(/\D/g, "")));
const gidOf = (p) => `gid://shopify/Product/${p.id}`;
const products = D.catalog.products;
const sources = Object.fromEntries(products.map((p) => [gidOf(p), {
  type: "product", code: norm(p.number), handle: p.handle,
  title: `${p.title} – No. ${p.number}` + (p.inspiredBy?.name ? ` (inspired by ${p.inspiredBy.name})` : ""),
}]));

// ---- builders (Compass/RevenueHunt shape, deterministic refs) ----
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const html_ = (...lines) => lines.filter(Boolean).map((l) => `<p>${esc(l)}</p>`).join("");
const heading = (ref, text, size = "medium") => ({ ref, type: "heading", preferences: { type: "heading", content: html_(text), headingSize: size, headingAlignment: "center" } });
const text = (ref, ...lines) => ({ ref, type: "text", preferences: { type: "text", content: html_(...lines), textAlignment: "center" } });
const choice = (ref, label, extra = {}) => ({
  ref, label, weight: 1, include: "regular", imageUrl: "", imageAltText: "", calculations: [], customerTags: [],
  upvotedProductsIds: [], upvotedCollectionsIds: [], excludedProductsIds: [], ...extra,
});
function question(key, title, { sub, image, choices, picture, multi, max, dest, rules = [], button = "" }) {
  const blocks = [heading(`qbh-${key}`, title)];
  if (sub) blocks.push(text(`qbt-${key}`, sub));
  if (image) blocks.push({ ref: `qbi-${key}`, type: "image", preferences: { type: "image", imageUrl: image, imageAltText: "" } });
  blocks.push({
    ref: `qbc-${key}`, type: "choice",
    preferences: {
      type: picture ? "picture_choice" : "multiple_choice", multipleSelection: !!multi, choices,
      ...(multi ? { optional: true, maxSelected: max, errorMessage: `Pick up to ${max}.` } : {}),
    },
  });
  blocks.push({ ref: `qbb-${key}`, type: "button", preferences: { type: "button", content: button } });
  return { ref: `q-${key}`, name: title, blocks, logic: { jumpLogic: rules, skipLogic: [], defaultDestinationRef: dest } };
}
const is = (key, id) => ({ sourceType: "questionChoice", blockRef: `qbc-${key}`, operator: "is", value: `c-${key}-${id}` });
const jump = (to, ...conditions) => ({ conditions, destinationRef: to });
// description / body: the card's second line and its longer line on wide screens (Compass extensions, design.skin).
const pic = (key, a, g) => choice(`c-${key}-${a.id}`, a.title, {
  imageUrl: img(a.image, g), imageAltText: a.title, ...why(key, g, a),
  ...(a.description ? { description: a.description } : {}), ...(a.body ? { body: a.body } : {}),
});
const G = { female: "f", male: "m" };

// ---- profiles: female = scents.mood.energy, male = scents.(mood|energy) ----
const profiles = [];
for (const k of Object.keys(D.profiles.female)) {
  const [scents, mood, energy] = k.split(".");
  profiles.push({ g: "female", k, a: { scents, mood, energy }, conds: [is("scents-f", scents), is("mood-f", mood), is("energy-f", energy)] });
}
for (const k of Object.keys(D.profiles.male)) {
  const [scents, second] = k.split(".");
  const a = scents === "sophisticated" ? { scents, mood: second } : { scents, energy: second };
  profiles.push({ g: "male", k, a, conds: [is("gender", "male"), is("scents-m", scents), scents === "sophisticated" ? is("mood-m", second) : is("energy-m", second)] });
}
for (const p of profiles) if (p.g === "female") p.conds.unshift(is("gender", "female"));
const slug = (p) => `${G[p.g]}-${p.k.replace(/\./g, "-")}`;

// Ranked list per profile x feel with magyx's own scorer: top 12 (unisex allowed) + top 8 strictly gendered,
// so "feminine/masculine only" (results section excludes unisex) still has 6+ to show.
// Also the scorer's own "% match" per scent (choice.matches, shown on the results' cards).
const catalog = { ...D.catalog, products };
// magyx's scale runs 72..99; the store never claims more than 95%, so the same curve is squeezed into 72..95 (order kept).
const cap95 = (m) => Math.round(72 + ((Math.min(99, m) - 72) * 23) / 27);
// "why" phrases (magyx personality): feel answers say how the shopper wants to feel, scents/mood/energy answers a trait.
const P = D.quiz.personality;
const why = (key, g, a) => {
  const k = key.split("-")[0];
  if (k === "feel") return P.feel[g]?.[a.id] ? { why: { feel: P.feel[g][a.id] } } : {};
  const t = ["scents", "mood", "energy"].includes(k) && P.trait[g]?.[`${k}.${a.id}`];
  return t ? { why: { trait: t } } : {};
};
const want = { female: "women", male: "men" };
function ranked(p, feel) {
  const r = S.recommend({ gender: p.g, unisex: "yes", ...p.a, habit: "shifter", feel, notes: [] }, catalog, D.profiles, D.quiz, null);
  const all = r.all.map((x) => x);
  const top = all.slice(0, 12);
  const strict = all.filter((x) => x.gender.includes(want[p.g])).slice(0, 8);
  const keep = [...new Set([...top, ...strict])].sort((a, b) => all.indexOf(a) - all.indexOf(b));
  return { ids: keep.map(gidOf), matches: keep.map((x) => ({ id: gidOf(x), match: cap95(x.match) })) };
}

// ---- questions (array order = tie-break order in the engine: feel lists before notes, so rank breaks ties) ----
const qs = [];
const per = (g) => (Array.isArray(Q.unisex.answers) ? Q.unisex.answers : Q.unisex.answers[g]);
qs.push(question("gender", Q.gender.title, {
  picture: true, choices: Q.gender.answers.map((a) => pic("gender", a, a.id)), dest: "q-unisex-f",
  rules: [jump("q-unisex-m", is("gender", "male"))],
}));
for (const g of ["female", "male"]) {
  const key = `unisex-${G[g]}`;
  qs.push(question(key, Q.unisex.title, { picture: true, choices: per(g).map((a) => pic(key, a, g)), dest: "q-notes" }));
}
for (const g of ["female", "male"]) {
  const key = `scents-${G[g]}`;
  const rules = g === "male" ? [jump("q-energy-m", is(key, "sporty"))] : [];
  qs.push(question(key, Q.scents.title, { picture: true, choices: Q.scents.answers[g].map((a) => pic(key, a, g)), dest: g === "female" ? "q-mood-f" : "q-mood-m", rules }));
}
for (const g of ["female", "male"]) {
  const key = `mood-${G[g]}`;
  qs.push(question(key, Q.mood.title, { picture: true, choices: Q.mood.answers[g].map((a) => pic(key, a, g)), dest: g === "female" ? "q-energy-f" : "q-habit-m" }));
}
for (const g of ["female", "male"]) {
  const key = `energy-${G[g]}`;
  qs.push(question(key, Q.energy.title, { picture: true, choices: Q.energy.answers[g].map((a) => pic(key, a, g)), dest: `q-habit-${G[g]}` }));
}
for (const g of ["female", "male"]) {
  const key = `habit-${G[g]}`;
  qs.push(question(key, Q.habit.title, { picture: true, choices: Q.habit.answers.map((a) => pic(key, a, g)), dest: "q-age" }));
}
// Age: magyx asks a typed number (Compass has no number input) and never uses it for scoring -> ranges.
const ages = ["Under 25", "25-34", "35-44", "45-54", "55+", Q.age.skip];
qs.push(question("age", Q.age.title, {
  sub: Q.age.subtitle, dest: "results",
  choices: ages.map((l, i) => choice(`c-age-${i}`, l)),
  rules: profiles.map((p) => jump(`q-feel-${slug(p)}`, ...p.conds)),
}));
// Feel: one copy per profile, so each answer knows the full profile and carries its precomputed ranking.
for (const p of profiles) {
  const key = `feel-${slug(p)}`;
  qs.push(question(key, Q.feel.title, {
    picture: true, dest: "results",
    choices: Q.feel.answers[p.g].map((a) => pic(key, a, p.g)).map((c, i) => {
      const r = ranked(p, Q.feel.answers[p.g][i].id);
      return { ...c, weight: 3, upvotedProductsIds: r.ids, matches: r.matches };
    }),
  }));
}
// Notes: picked notes add +1 to every scent where that note group is strong (same 0.3 cut magyx uses for "hits").
qs.push(question("notes", Q.notes.title, {
  sub: Q.notes.subtitle, image: img(Q.notes.image), multi: true, max: Q.notes.max, button: "Continue", dest: "q-scents-f",
  rules: [jump("q-scents-m", is("gender", "male"))],
  choices: Q.notes.answers.map((a) => choice(`c-notes-${a.id}`, a.title, {
    upvotedProductsIds: products.filter((p) => (p.noteGroups[a.id] || 0) >= 0.3).map(gidOf),
  })),
}));

// ---- results: profile intro (one section per profile) + 4 product sections (gender x unisex) ----
const sections = [];
for (const p of profiles) {
  const pr = D.profiles[p.g][p.k];
  sections.push({
    ref: `rs-${slug(p)}`, logic: { showLogic: [{ conditions: p.conds }], defaultShow: false },
    blocks: [heading(`rbh-${slug(p)}`, `Scent profile: ${pr.name}`, "large"), text(`rbt-${slug(p)}`, pr.tagline, pr.description, pr.chips.join(" · "))],
  });
}
for (const g of ["female", "male"]) for (const u of ["yes", "no"]) {
  const ok = (x) => x.gender.includes(want[g]) || (u === "yes" && x.gender.includes("unisex"));
  sections.push({
    ref: `rs-picks-${G[g]}-${u}`, logic: { showLogic: [{ conditions: [is("gender", g), is(`unisex-${G[g]}`, u)] }], defaultShow: false },
    blocks: [{
      ref: `rb-picks-${G[g]}-${u}`, type: "slots",
      preferences: {
        type: "slots", recommendationSystem: "upvotes", minUpvotes: 1,
        slots: [{ maxRecommendedItems: 6, heading: html_("Your 6 scents"), description: html_("Six scents in your profile, with room to switch it up."),
          includedProductsIds: [], excludedProductsIds: products.filter((x) => !ok(x)).map(gidOf) }],
      },
    }],
  });
}

// magyx.co's look (design.skin) and its own copy for the skin's screens; the bundle offer itself is per store (cards).
const UI_EN = {
  x_of_y: "{{current}} of {{total}}",
  analyzing_title: D.quiz.analyzingUS.title, analyzing_body: D.quiz.analyzingUS.body,
  analyzing_done_title: D.quiz.analyzingUS.doneTitle, analyzing_done_body: D.quiz.analyzingUS.doneBody, analyzing_cta: D.quiz.analyzingUS.cta,
  offer_label: "Your scent wardrobe", offer_value: "{{count}} × 50 ml bottles picked for you", you_save: "You save {{amount}}",
  pack_title: "Your {{count}} scents", pack_sub: "Tap Swap on any bottle to choose another scent.",
  picker_sub: "Pick another scent for your set.", picker_search: "Search a scent or perfume", picker_empty: "No scents found.",
};
const def = {
  name: "Find your scent (from magyx.co)",
  preferences: { saveQuizProgress: true },
  design: { skin: "magyx", logoText: "MAGYX", fontUrl: "https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" },
  content: Object.fromEntries(Object.entries(UI_EN).map(([k, value]) => [k, { value, category: "general" }])),
  variables: [],
  sources,
  questions: qs,
  results: [{
    ref: "r-main",
    preferences: {
      name: "Results", showBar: true, proceedTo: "cart", retakeQuiz: true, allowDuplicatedRecommendations: false,
      analyzing: { imageUrl: img("img/analyzing.jpg"), ms: 5000 },
    },
    sections,
  }],
  // Per scent: the original it is inspired by, its notes, and the bits of the "why" line that belong to the scent.
  scents: products.map((p) => ({
    id: gidOf(p), no: p.number,
    inspired: { name: p.inspiredBy?.name || "", house: p.inspiredBy?.house || "", image: p.inspiredBy?.image || "" },
    notes: p.notes, vibe: P.vibe[S.primary(p.familyVec)] || "", occ: P.occasion[p.occasion.find((o) => P.occasion[o])] || "",
    groups: Q.notes.answers.filter((a) => (p.noteGroups[a.id] || 0) >= 0.3).map((a) => `c-notes-${a.id}`),
  })),
};
fs.writeFileSync(outF, JSON.stringify(def, null, 1) + "\n");
console.log(`questions ${qs.length}, products ${products.length}, bytes ${JSON.stringify(def).length}`);
