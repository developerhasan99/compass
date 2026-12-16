// Smoke test: real compass-engine.js + compass.js on a fake DOM, walking TryScent's Sweden quiz end to end.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const asset = (f) => readFileSync(new URL(`../../extensions/compass-theme/assets/${f}`, import.meta.url), "utf8");
const sweden = JSON.parse(readFileSync(new URL("./fixtures/sweden.json", import.meta.url), "utf8"));
const MEN = "gid://shopify/Collection/300524699718";
const gid = (n) => `gid://shopify/Product/${n}`;
const catalog = {
  collections: { [MEN]: [1, 2, 3, 4, 5, 6, 7].map(gid) },
  products: Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((n) => [gid(n), `h${n}`])),
};
const choiceBlock = (ref) => sweden.questions.find((q) => q.ref === ref).blocks.find((b) => b.preferences?.choices);

function boot({ quiz = sweden, context = {} } = {}) {
  const posts = [];
  const el = (extra = {}) => ({
    innerHTML: "", textContent: "", style: { setProperty() {} }, classList: { add() {}, remove() {} },
    setAttribute() {}, getAttribute() { return null; }, addEventListener() {}, appendChild() {}, ...extra,
  });
  const screen = el();
  const input = el({ value: "" });
  const error = el();
  const count = el(), next = el(), choices = [];
  const cards = [];
  const root = el({
    querySelector: (s) => (s === ".cq-screen" ? screen : s === ".cq-input" ? input : s === ".cq-error" ? error : s === ".cq-count" ? count : s === ".cq-next" ? next : null),
    // one stub card per element the selector's classes match (".a[data-handle], .b[data-handle]"), with an add button
    querySelectorAll: (s) => {
      if (s === '[data-act="choose"]') return choices;
      const want = [...s.matchAll(/\.([\w-]+)\[data-handle\]/g)].map((m) => m[1]);
      return [...screen.innerHTML.matchAll(/<div class="([^"]*)" (data-handle="[^"]+"[^>]*)>/g)]
        .filter(([, cls]) => want.some((w) => cls.split(" ").includes(w)))
        .map(([, cls, attrs]) => {
          const at = Object.fromEntries([...attrs.matchAll(/([\w-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
          const btn = el({ disabled: false, getAttribute: (a) => (a === "data-variant" ? "999" : null) });
          const card = el({ className: cls, getAttribute: (a) => at[a] ?? null, parentNode: { removeChild() {} }, querySelector: () => null, btn });
          btn.closest = () => card;
          cards.push(card);
          return card;
        });
    },
  });
  const fetch = async (url, opts = {}) => {
    posts.push({ url, body: opts.body ? JSON.parse(opts.body) : null });
    const m = url.match(/products\/(h\d)\.js$/);
    const json = m ? { title: m[1], featured_image: "//cdn/x.jpg", variants: [{ id: 999, title: "30ml", price: 16999, compare_at_price: 34900, available: true }] } : {};
    return { ok: true, json: async () => json };
  };
  const store = {};
  const ctx = {
    CompassContext: { quizId: "q1", marketId: "gid://shopify/Market/1", locale: "sv-SE", currency: "SEK", root: "/sv-se", endpoint: "/apps/compass/event", ...context },
    document: {
      getElementById: (id) => ({ textContent: JSON.stringify(id === "compass-quiz" ? quiz : catalog) }),
      createElement: () => root,
      addEventListener() {}, dispatchEvent() {},
      body: { appendChild() {} }, documentElement: { classList: { add() {}, remove() {} } },
    },
    localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => (store[k] = v) },
    location: { hash: "", pathname: "/", search: context.search || "", href: "" },
    fetch, setTimeout: (fn) => fn(), clearTimeout() {}, Intl, CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o?.detail; } },
    addEventListener() {}, Uint8Array, crypto: { getRandomValues: (a) => a.map(() => Math.floor(Math.random() * 256)) },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(asset("compass-engine.js"), ctx);
  vm.runInContext(asset("compass.js"), ctx);
  return { C: ctx.Compass, ctx, screen, input, posts, cards, store, choices, count, next };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

test("single choice keeps its question until advance and cancels on close or back", () => {
  const { C, ctx, screen, posts } = boot();
  let pending;
  ctx.setTimeout = (fn) => (pending = fn);
  ctx.clearTimeout = (fn) => { if (pending === fn) pending = null; };
  C.open();
  let paints = 0;
  Object.defineProperty(screen, "innerHTML", { set() { paints++; } });
  C.choose(choiceBlock("q-start").ref, "qbcc-male");
  assert.equal(paints, 0);
  C.close();
  assert.equal(pending, null);
  C.open();
  C.choose(choiceBlock("q-start").ref, "qbcc-male");
  pending();
  assert.equal(paints, 2, "one render on reopen and one on advance");
  C.choose(choiceBlock("q-m-1").ref, choiceBlock("q-m-1").preferences.choices[0].ref);
  C.back();
  assert.equal(pending, null);
  assert.equal(posts.length, 3, "start, advance and back");
});

test("men's path: fork, path progress, optional email, results, add to cart with attribution", async () => {
  const { C, screen, posts, cards } = boot();
  C.open();
  assert.match(screen.innerHTML, /Vilka dofter letar du efter just nu\?/);
  assert.equal(posts.filter((p) => p.url === "/apps/compass/event").length, 1, "start reported once");

  C.choose(choiceBlock("q-start").ref, "qbcc-male");
  assert.equal(C.state().path.at(-1), "q-m-1");
  assert.match(screen.innerHTML, /10% complete/);
  assert.doesNotMatch(screen.innerHTML, /data-act="next"/, "single choice auto-advances, no Next button");

  for (let i = 1; i <= 8; i++) C.choose(choiceBlock(`q-m-${i}`).ref, choiceBlock(`q-m-${i}`).preferences.choices[1].ref);
  assert.equal(C.state().path.at(-1), "q-a4be2a2e");
  assert.match(screen.innerHTML, /90% complete/);
  assert.match(screen.innerHTML, /data-act="next"/, "email step has a Next button");
  assert.match(screen.innerHTML, /type="email"[^>]*placeholder="Skriv din e-postadress här"/, "email input rendered");
  assert.doesNotMatch(screen.innerHTML, /Type your question text here/, "RevenueHunt placeholder text is hidden");

  C.next(); // email left empty: optional
  assert.equal(C.state().completed, true);
  assert.deepEqual([...C.state().recommended], [1, 2, 3, 4, 5].map(gid));
  const done = posts.filter((p) => p.url === "/apps/compass/event").at(-1).body;
  assert.equal(done.completed, true);
  assert.equal(done.scores["v-archetype-b"], 8);
  assert.ok(done.tags.includes("archetype:sensual"));

  await flush();
  assert.deepEqual(posts.filter((p) => p.url.endsWith(".js") && !p.body).map((p) => p.url), [1, 2, 3, 4, 5].map((n) => `/sv-se/products/h${n}.js`));
  await flush();
  assert.match(cards[0].innerHTML, /169,99/);
  assert.match(cards[0].innerHTML, /<s class="cq-was">/);
});

test("add to cart sets the _compass attribute once, then adds the variant", async () => {
  const { C, posts } = boot();
  C.open();
  // jump straight to results through a stored completed state
  C.choose(choiceBlock("q-start").ref, "qbcc-male");
  for (let i = 1; i <= 8; i++) C.choose(choiceBlock(`q-m-${i}`).ref, choiceBlock(`q-m-${i}`).preferences.choices[0].ref);
  C.next();
  await flush(); await flush();
  await C.add({ getAttribute: () => "999", closest: () => null, disabled: false, set textContent(v) { this.t = v; } });
  const cart = posts.filter((p) => p.url.includes("/cart/"));
  assert.deepEqual(cart.map((p) => p.url), ["/sv-se/cart/update.js", "/sv-se/cart/add.js"]);
  assert.equal(cart[0].body.attributes._compass, C.state().id);
  assert.deepEqual(cart[1].body.items, [{ id: 999, quantity: 1 }]);
  const events = posts.filter((p) => p.url === "/apps/compass/event");
  assert.equal(events.at(-1).body.carted, true, "add to cart is reported for the funnel");
  assert.equal(events.at(-2).body.carted, false);
});

test("after a retake, add to cart re-tags the cart with the new run", async () => {
  const { C, posts } = boot();
  const finish = () => {
    C.choose(choiceBlock("q-start").ref, "qbcc-male");
    for (let i = 1; i <= 8; i++) C.choose(choiceBlock(`q-m-${i}`).ref, choiceBlock(`q-m-${i}`).preferences.choices[0].ref);
    C.next();
  };
  const btn = () => ({ getAttribute: () => "999", closest: () => null, disabled: false, set textContent(v) { this.t = v; } });
  C.open();
  finish();
  await flush(); await flush();
  await C.add(btn());
  const first = C.state().id;
  C.retake();
  finish();
  await flush(); await flush();
  await C.add(btn());
  const tags = posts.filter((p) => p.url.endsWith("cart/update.js")).map((p) => p.body.attributes._compass);
  assert.deepEqual(tags, [first, C.state().id]);
  assert.notEqual(first, C.state().id);
});

test("going back and switching branch drops the other branch's answers from the score", () => {
  const { C, posts } = boot();
  C.open();
  C.choose(choiceBlock("q-start").ref, "qbcc-male");
  C.choose(choiceBlock("q-m-1").ref, choiceBlock("q-m-1").preferences.choices[1].ref);
  const before = posts.length;
  C.back(); C.back();
  const backs = posts.slice(before).map((p) => p.body.path);
  assert.deepEqual(backs.at(-1), ["q-start"], "back reports the shortened path");
  C.choose(choiceBlock("q-start").ref, "qbcc-female");
  assert.equal(C.state().path.at(-1), "q-f-2");
  const last = posts.at(-1).body;
  assert.deepEqual(Object.keys(last.answers), [choiceBlock("q-start").ref]);
});

test("resume: reopening after completion shows results, retake starts fresh", () => {
  const { C, store } = boot();
  C.open();
  C.choose(choiceBlock("q-start").ref, "qbcc-male");
  const id = C.state().id;
  assert.ok(store["compass:q1"].includes(id));
  C.retake();
  assert.notEqual(C.state().id, id);
  assert.deepEqual([...C.state().path], ["q-start"]);
});

test("builder preview: opens at the given question, never stores or reports", () => {
  const { C, screen, posts, store } = boot({ context: { preview: true, startRef: "q-m-3" } });
  C.open();
  assert.equal(C.state().path[0], "q-m-3");
  C.choose(choiceBlock("q-m-3").ref, choiceBlock("q-m-3").preferences.choices[0].ref);
  assert.equal(posts.filter((p) => p.url === "/apps/compass/event").length, 0);
  assert.deepEqual(Object.keys(store), []);
  assert.ok(screen.innerHTML.length > 0);
});

test("results: a hidden section is skipped and later slots keep their products", () => {
  const quiz = JSON.parse(JSON.stringify(sweden));
  const page = quiz.results[0];
  const slots = page.sections[0].blocks.find((b) => b.type === "slots");
  // Section 1 only for women (hidden for this man), section 2 = the original men's products.
  page.sections = [
    { ref: "rs-w", logic: { defaultShow: false, showLogic: [{ conditions: [{ sourceType: "questionChoice", blockRef: choiceBlock("q-start").ref, operator: "is", value: "qbcc-female" }] }] },
      blocks: [{ type: "heading", preferences: { content: "<p>Only for her</p>" } }, JSON.parse(JSON.stringify(slots))] },
    { ref: "rs-all", logic: { defaultShow: true, showLogic: [] }, blocks: [slots] },
  ];
  const { C, screen } = boot({ quiz, context: { preview: true, startRef: "results", answers: { [choiceBlock("q-start").ref]: ["qbcc-male"] } } });
  C.open();
  assert.doesNotMatch(screen.innerHTML, /Only for her/);
  assert.match(screen.innerHTML, /data-handle="h1"/);
});

test("top row: visible back button and question count; back from the results reopens the last question", () => {
  const { C, screen } = boot();
  C.open();
  assert.match(screen.innerHTML, /class="cq-step">1 \/ 10</, "first question counts as 1 of the path");
  assert.doesNotMatch(screen.innerHTML, /data-act="back"/, "nothing to go back to yet");
  C.choose(choiceBlock("q-start").ref, "qbcc-male");
  assert.match(screen.innerHTML, /class="cq-step">2 \/ 10</);
  assert.match(screen.innerHTML, /data-act="back"[^>]*>&#8592; Back</);
  for (let i = 1; i <= 8; i++) C.choose(choiceBlock(`q-m-${i}`).ref, choiceBlock(`q-m-${i}`).preferences.choices[1].ref);
  C.next();
  assert.equal(C.state().completed, true);
  assert.match(screen.innerHTML, /data-act="back"/, "results page has a back button");
  C.back();
  assert.equal(C.state().completed, false);
  assert.equal(C.state().path.at(-1), "q-a4be2a2e", "last question again, answers kept");
  assert.equal(C.state().path.length, 10);
});

// The tryscent.co Swedish copy: every results section has show-logic (one scent profile + one product block per path).
const magyx = JSON.parse(readFileSync(new URL("../../dev/magyx-scent-quiz.sv.json", import.meta.url), "utf8"));
for (const pick of ["first", "last"]) {
  test(`magyx quiz (${pick} answers): steady question count, results page with the profile and products`, () => {
    const ids = new Set(JSON.stringify(magyx).match(/gid:\/\/shopify\/Product\/\d+/g));
    const cat = { collections: {}, products: Object.fromEntries([...ids].map((g, i) => [g, `p${i}`])) };
    const { ctx, screen } = boot({ quiz: magyx });
    ctx.document.getElementById = (id) => ({ textContent: JSON.stringify(id === "compass-quiz" ? magyx : cat) });
    vm.runInContext(asset("compass.js"), ctx);
    const M = ctx.Compass;
    M.open();
    M.retake();
    const steps = [];
    for (let i = 0; i < 20 && !M.state().completed; i++) {
      // magyx look: no pill on the first question, "2 av 9" after that
      const m = screen.innerHTML.match(/class="cq-step">(\d+) [^<\d]+ (\d+)</);
      assert.equal(!!m, i > 0, `pill on question ${i + 1}`);
      if (m) steps.push(m.slice(1).map(Number));
      const q = magyx.questions.find((x) => x.ref === M.state().path.at(-1));
      const b = q.blocks.find((x) => x.preferences?.choices);
      if (b.preferences.multipleSelection) M.next();
      else M.choose(b.ref, b.preferences.choices.at(pick === "first" ? 0 : -1).ref);
    }
    assert.equal(M.state().completed, true);
    assert.deepEqual(steps.map((s) => s[0]), steps.map((_, i) => i + 2), "counts up one per question");
    assert.equal(steps.at(-1)[0], steps.at(-1)[1], "last question reads N / N");
    assert.ok(steps.every((s, i) => !i || s[1] <= steps[i - 1][1]), `total never grows: ${JSON.stringify(steps)}`);
    assert.match(screen.innerHTML, /cq-results"><div class="cq-heading[^"]*">/, "a scent profile heading is shown");
    assert.match(screen.innerHTML, /data-handle="p\d+"/, "product cards are shown");
  });
}

const finishMen = (C) => {
  C.open();
  C.choose(choiceBlock("q-start").ref, "qbcc-male");
  for (let i = 1; i <= 8; i++) C.choose(choiceBlock(`q-m-${i}`).ref, choiceBlock(`q-m-${i}`).preferences.choices[1].ref);
  C.next();
};

test("result cards: subtitle under the title, bundle button hands the top picks to the bundle page", async () => {
  const quiz = { ...sweden, cards: { subtitles: { [gid(2)]: "Söt · Dejtkväll" }, bundle: { handle: "6-x-50ml", productId: "77", max: 3, label: "" } } };
  const { C, ctx, screen, posts, cards } = boot({ quiz });
  finishMen(C);
  assert.match(screen.innerHTML, /data-act="bundle"[^>]*>Get all 3 in the bundle</);
  await flush(); await flush();
  const second = cards.find((c) => c.getAttribute("data-gid") === gid(2));
  assert.match(second.innerHTML, /<div class="cq-card-title">h2<\/div><div class="cq-card-sub">Söt · Dejtkväll<\/div>/);
  assert.doesNotMatch(cards.find((c) => c.getAttribute("data-gid") === gid(1)).innerHTML, /cq-card-sub/);
  await C.bundle();
  const tag = posts.filter((p) => p.url.endsWith("cart/update.js")).at(-1);
  assert.equal(tag.body.attributes._compass, C.state().id, "cart tagged for attribution before leaving");
  assert.equal(ctx.location.href, "/sv-se/products/6-x-50ml?compass_bundle=1,2,3");
});

test("result cards: no bundle linked = no bundle button", () => {
  const { C, screen } = boot();
  finishMen(C);
  assert.doesNotMatch(screen.innerHTML, /data-act="bundle"/);
});

test("bundle page: ?compass_bundle preselects the products in the theme's builder without its add helper", async () => {
  const selected = [];
  const store = {
    availableProducts: [{ id: 11 }, { id: 22 }, { id: 33 }], selectedProducts: selected,
    addRemoveProduct() { throw new Error("must not be called"); },
  };
  const intervals = [];
  const { ctx } = boot({ context: { search: "?compass_bundle=22,99,11,22" } });
  // boot() ran the script with no Alpine: run the prefill again with a store and a manual clock
  ctx.Alpine = { store: () => store };
  ctx.URLSearchParams = URLSearchParams;
  ctx.setInterval = (fn) => (intervals.push(fn), intervals.length);
  ctx.clearInterval = () => intervals.splice(0);
  vm.runInContext(asset("compass.js"), ctx);
  intervals[0]();
  assert.deepEqual(selected.map((p) => p.id), [22, 11], "unknown 99 skipped, duplicate 22 once, order kept");
});

// ---- magyx look (design.skin) + offer results (cards.bundle.offer) ----
test("magyx look: logo header, no pill or back on question 1, then 'x av y' pill, chips with a picked counter and skip", () => {
  const ids = new Set(JSON.stringify(magyx).match(/gid:\/\/shopify\/Product\/\d+/g));
  const cat = { collections: {}, products: Object.fromEntries([...ids].map((g, i) => [g, `p${i}`])) };
  const { ctx, screen, choices, count, next } = boot({ quiz: magyx });
  ctx.document.getElementById = (id) => ({ textContent: JSON.stringify(id === "compass-quiz" ? magyx : cat) });
  vm.runInContext(asset("compass.js"), ctx);
  const M = ctx.Compass;
  M.open();
  M.retake();
  assert.match(screen.innerHTML, /class="cq-logo" href="\/sv-se\/">MAGYX</);
  assert.doesNotMatch(screen.innerHTML, /cq-step|data-act="back"/);
  M.choose("qbc-gender", "c-gender-female");
  assert.match(screen.innerHTML, /class="cq-step">2 av \d+</);
  assert.match(screen.innerHTML, /data-act="back"/);
  M.choose("qbc-unisex-f", "c-unisex-f-no");
  assert.equal(M.state().path.at(-1), "q-notes");
  assert.match(screen.innerHTML, /class="cq-q-img"/, "notes photo under the title");
  assert.match(screen.innerHTML, /class="cq-chip"/);
  assert.match(screen.innerHTML, /data-act="next" hidden/, "Continue only after a pick");
  assert.match(screen.innerHTML, /data-act="skip"[^>]*>Hoppa över frågan</);
  const notes = magyx.questions.find((q) => q.ref === "q-notes").blocks.find((b) => b.preferences?.choices);
  const max = notes.preferences.maxSelected;
  const before = screen.innerHTML;
  for (const c of notes.preferences.choices) {
    choices.push({
      getAttribute: (key) => key === "data-block" ? notes.ref : c.ref,
      setAttribute(key, value) { this[key] = String(value); },
    });
  }
  notes.preferences.choices.slice(0, max).forEach((c) => M.choose(notes.ref, c.ref));
  assert.equal(screen.innerHTML, before, "selection never replaces the question");
  assert.equal(count.textContent, `${max} av ${max} valda`);
  assert.equal(next.hidden, false);
  assert.equal(choices.filter(c => c.disabled).length, choices.length - max);
  assert.equal(choices[0]["aria-pressed"], "true");
  notes.preferences.choices.slice(0, max).forEach((c) => M.choose(notes.ref, c.ref));
  assert.equal(choices[0]["aria-pressed"], "false");
  assert.equal(choices.some(c => c.disabled), false);
  assert.equal(next.hidden, true);
  assert.equal(count.textContent, "");
});

test("no skin: TryScent's quiz keeps its old header (no logo, step pill from question 1)", () => {
  const { C, screen } = boot();
  C.open();
  assert.doesNotMatch(screen.innerHTML, /class="cq-logo"|class="cq-chip"|cq-top cq-head/);
  assert.match(screen.innerHTML, /class="cq-step">1 \/ 10</);
});

const offerQuiz = (offer = {}) => ({
  ...sweden,
  design: { skin: "magyx", logoText: "MAGYX" },
  cards: { bundle: { handle: "set", max: 3, offer: { timerMinutes: 10, freeShippingFrom: 20000, giftFrom: 50000, ...offer } } },
});
// boot() with a findable deal tile and a bundle price
function bootOffer(quiz, price) {
  const b = boot({ quiz });
  const root = b.ctx.document.createElement();
  const parts = { ".cq-deal-price": { textContent: "" }, ".cq-perks": { innerHTML: "", style: { setProperty() {} } }, ".cq-timer-note": { textContent: "" } };
  const own = root.querySelector;
  root.querySelector = (s) => parts[s] || own(s);
  const fetch = b.ctx.fetch;
  b.ctx.fetch = async (url, opts) => (/products\/set\.js$/.test(url)
    ? { ok: true, json: async () => ({ title: "Set", variants: [{ id: 5, price, available: true }] }) }
    : fetch(url, opts));
  return { ...b, parts };
}

test("offer results: best match, deal tile with the set's price, only the perks the price reaches, no per-card cart", async () => {
  const { C, screen, parts, cards } = bootOffer(offerQuiz(), 30000);
  finishMen(C);
  assert.match(screen.innerHTML, /class="cq-best is-loading"[^>]*data-view="best"/);
  assert.equal((screen.innerHTML.match(/data-view="pick"/g) || []).length, 3);
  assert.match(screen.innerHTML, /data-act="bundle"/);
  assert.doesNotMatch(screen.innerHTML, /data-act="add"|cq-cartbar/);
  await flush(); await flush();
  const filled = cards.filter((c) => /cq-(best|pick)/.test(c.className));
  assert.equal(filled.length, 4, "best match + 3 set slots are filled");
  assert.ok(filled.every((c) => !/is-loading/.test(c.className)));
  assert.match(filled.find((c) => c.getAttribute("data-view") === "best").innerHTML, /cq-best-title/);
  assert.equal(filled.filter((c) => /data-act="swap"/.test(c.innerHTML)).length, 2, "swap on every slot but the best match");
  assert.match(parts[".cq-deal-price"].textContent, /300/);
  assert.match(parts[".cq-perks"].innerHTML, /Free shipping/, "300 reaches free shipping from 200");
  assert.match(parts[".cq-perks"].innerHTML, /60-day/);
  assert.doesNotMatch(parts[".cq-perks"].innerHTML, /cq-perk[^"]*">[^]*gift/i, "300 is under the gift from 500");
  assert.equal((parts[".cq-perks"].innerHTML.match(/class="cq-perk"/g) || []).length, 2);
});

test("offer results: quiz.scents adds Inspired by, the notes and a 'why' line from the shopper's answers", async () => {
  const q = offerQuiz();
  q.questions = q.questions.map((qq) => ({ ...qq, blocks: qq.blocks.map((b) => (b.preferences?.choices
    ? { ...b, preferences: { ...b.preferences, choices: b.preferences.choices.map((c) => ({ ...c, why: { trait: "you keep it fresh and easy" } })) } } : b)) }));
  q.scents = [1, 2, 3, 4, 5, 6, 7].map((n) => ({
    id: gid(n), no: String(200 + n), inspired: { name: `Designer ${n}`, house: "", image: `https://cdn.example/d${n}.jpg` },
    notes: { top: ["sea water", "calone"], heart: ["geranium"], base: ["cedarwood", "musk"] }, vibe: "cool and fresh", occ: "every day", groups: [],
  }));
  const { C, cards } = bootOffer(q, 30000);
  finishMen(C);
  await flush(); await flush();
  const best = cards.find((c) => c.getAttribute("data-view") === "best").innerHTML;
  assert.match(best, /class="cq-ib cq-ib--lg"><img src="https:\/\/cdn\.example\/d\d\.jpg"[^>]*>.*Inspired by<\/span><b>Designer \d<\/b>/);
  assert.match(best, /<p class="cq-why">You keep it fresh and easy\. No\. 20\d gets you there: sea water, cedarwood and geranium that keep you cool and fresh, made for every day\.<\/p>/);
  assert.match(best, /<div class="cq-pyr"><div class="cq-pyr-row"><span>Top<\/span><span>Sea water, Calone<\/span>/);
  const pick = cards.find((c) => c.getAttribute("data-view") === "pick" && c.getAttribute("data-slot") === "1").innerHTML;
  assert.match(pick, /class="cq-ib"><img/);
  assert.doesNotMatch(pick, /cq-why|cq-pyr/, "the set list shows the Inspired by line only");
});

test("offer results: swap replaces a slot and 'Check out now' carries the new set to the bundle page", async () => {
  const { C, ctx } = bootOffer(offerQuiz(), 60000);
  finishMen(C);
  const before = [...C.state().pack];
  const extra = [1, 2, 3, 4, 5, 6, 7].map(gid).find((g) => !before.includes(g));
  C.swap(0, extra);
  assert.deepEqual([...C.state().pack], before, "the best match can't be swapped");
  C.swap(1, before[2]);
  assert.deepEqual([...C.state().pack], before, "a scent already in the set can't go in twice");
  C.swap(1, extra);
  assert.deepEqual([...C.state().pack], [before[0], extra, before[2]]);
  await C.bundle();
  const n = (g) => g.split("/").pop();
  assert.equal(ctx.location.href, `/sv-se/products/set?compass_bundle=${[before[0], extra, before[2]].map(n).join(",")}&compass_checkout=1`);
});

test("bundle page: compass_checkout=1 + a full set runs the builder's add-and-checkout, then goes to checkout", () => {
  let calls = 0;
  const store = {
    bundleLength: 2, availableProducts: [{ id: 11 }, { id: 22 }, { id: 33 }], selectedProducts: [],
    doATCandCheckout() { calls++; this.addingToCart = true; },
  };
  const intervals = [];
  const { ctx } = boot({ context: { search: "?compass_bundle=22,11&compass_checkout=1" } });
  ctx.Alpine = { store: () => store };
  ctx.URLSearchParams = URLSearchParams;
  ctx.setInterval = (fn) => (intervals.push(fn), intervals.length);
  ctx.clearInterval = (i) => { intervals[i - 1] = null; };
  vm.runInContext(asset("compass.js"), ctx);
  intervals[0]();
  assert.equal(calls, 1);
  intervals[1]();
  assert.equal(ctx.location.href, "", "waits while the set is being added");
  store.addingToCart = false; store.selectedProducts = [];
  intervals[1]();
  assert.equal(ctx.location.href, "/checkout");
});

test("bundle page: without compass_checkout the set is only preselected", () => {
  let calls = 0;
  const store = { bundleLength: 2, availableProducts: [{ id: 11 }, { id: 22 }], selectedProducts: [], doATCandCheckout() { calls++; } };
  const intervals = [];
  const { ctx } = boot({ context: { search: "?compass_bundle=22,11" } });
  ctx.Alpine = { store: () => store };
  ctx.URLSearchParams = URLSearchParams;
  ctx.setInterval = (fn) => (intervals.push(fn), intervals.length);
  ctx.clearInterval = () => {};
  vm.runInContext(asset("compass.js"), ctx);
  intervals[0]();
  assert.equal(store.selectedProducts.length, 2);
  assert.equal(calls, 0);
});

test("offer results: a sold-out scent leaves the set and the next best one takes its slot", async () => {
  const first = bootOffer(offerQuiz(), 60000);
  finishMen(first.C);
  const soldOut = first.C.state().pack[1];
  const { C, ctx } = bootOffer(offerQuiz(), 60000);
  const fetch = ctx.fetch;
  ctx.fetch = async (url, opts) => (url.endsWith(`products/${catalog.products[soldOut]}.js`)
    ? { ok: true, json: async () => ({ title: "x", variants: [{ id: 1, price: 100, available: false }] }) }
    : fetch(url, opts));
  finishMen(C);
  await flush(); await flush(); await flush();
  const after = [...C.state().pack];
  assert.equal(after.length, 3);
  assert.ok(!after.includes(soldOut), "sold-out scent is out of the set");
  assert.equal(new Set(after).size, 3);
});
