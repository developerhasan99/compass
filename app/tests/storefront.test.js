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

// links: #compass-links; market: #compass-quiz when it differs from `quiz` (null = no element); parts: extra elements
// root.querySelector finds; all: extra lists root.querySelectorAll finds; routes(url, opts): a fake response or undefined.
function boot({ quiz = sweden, context = {}, links = null, market, cat = catalog, hash = "", parts = {}, all = {}, routes = () => undefined, globals = {} } = {}) {
  const posts = [];
  const listeners = {}, docListeners = {}, timers = [], intervals = [];
  const el = (extra = {}) => ({
    innerHTML: "", textContent: "", style: { setProperty() {} }, classList: { add() {}, remove() {} },
    setAttribute() {}, getAttribute() { return null; }, addEventListener: (t, fn) => (listeners[t] = fn), appendChild() {}, ...extra,
  });
  const screen = el();
  const input = el({ value: "" });
  const error = el();
  const count = el(), next = el(), choices = [];
  const cards = [];
  const root = el({
    querySelector: (s) => (s in parts ? parts[s] : s === ".cq-screen" ? screen : s === ".cq-input" ? input : s === ".cq-error" ? error : s === ".cq-count" ? count : s === ".cq-next" ? next : null),
    // one stub card per element the selector's classes match (".a[data-handle], .b[data-handle]"), with an add button
    querySelectorAll: (s) => {
      if (s in all) return all[s];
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
    const routed = routes(url, opts);
    if (routed !== undefined) return routed;
    const m = url.match(/products\/(h\d)\.js$/);
    const json = m ? { title: m[1], featured_image: "//cdn/x.jpg", variants: [{ id: 999, title: "30ml", price: 16999, compare_at_price: 34900, available: true }] } : {};
    return { ok: true, json: async () => json };
  };
  const store = {};
  const ctx = {
    CompassContext: { quizId: "q1", marketId: "gid://shopify/Market/1", locale: "sv-SE", currency: "SEK", root: "/sv-se", endpoint: "/apps/compass/event", ...context },
    document: {
      getElementById: (id) => {
        if (id === "compass-links") return links ? { textContent: JSON.stringify(links) } : null;
        if (id === "compass-quiz") return market === null ? null : { textContent: JSON.stringify(market === undefined ? quiz : market) };
        return { textContent: JSON.stringify(cat) };
      },
      createElement: () => root,
      addEventListener: (t, fn) => (docListeners[t] = fn), dispatchEvent() {},
      body: { appendChild() {} }, documentElement: { classList: { add() {}, remove() {} } },
    },
    localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => (store[k] = v) },
    location: { hash, pathname: "/", search: context.search || "", href: "" },
    history: { replaceState(a, b, url) { const i = url.indexOf("#"); ctx.location.hash = i < 0 ? "" : url.slice(i); ctx.replaced = url; } },
    // short delays (auto-advance) run at once; long ones (the 10 s file timeout, toasts) wait in `timers`
    fetch, setTimeout: (fn, ms) => (ms >= 1000 ? timers.push(fn) : fn()), clearTimeout() {},
    setInterval: (fn) => intervals.push(fn), clearInterval: (i) => { if (i) intervals[i - 1] = null; },
    Intl, CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o?.detail; } },
    addEventListener() {}, Uint8Array, crypto: { getRandomValues: (a) => a.map(() => Math.floor(Math.random() * 256)) },
    ...globals,
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(asset("compass-engine.js"), ctx);
  vm.runInContext(asset("compass.js"), ctx);
  return { C: ctx.Compass, ctx, root, screen, input, posts, cards, store, choices, count, next, listeners, docListeners, timers, intervals };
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

// ---- gift quiz: linked quizzes (#quiz-<handle>), lazy quiz files, content variants, set results, consent ----
const G = (n) => `gid://shopify/Product/${100 + n}`;
const is = (blockRef, value) => ({ sourceType: "questionChoice", blockRef, operator: "is", value });
const FAV = { sourceType: "variable", variableRef: "v-fav", operator: "gte", value: 1 };
const giftQuiz = ({ eligible = [1, 2, 3, 4, 5, 6].map(G), checkout = false, endsAt = "2026-12-18 23:59:59" } = {}) => ({
  name: "Hitta rätt doft", handle: "doftguide",
  preferences: { matchCap: 95, matchShowAbove: 72 },
  design: { skin: "magyx", logoText: "MAGYX" },
  variables: [{ ref: "v-idk", name: "idk" }, { ref: "v-fav", name: "fav" }],
  content: {
    match_eyebrow: { value: "Din bästa match", variants: [{ when: { conditions: [is("b-rel", "c-rel-friend")] }, value: "Bästa matchen för din vän" }] },
    match_title: { value: "Det här är din doft", variants: [
      { when: { conditions: [is("b-start", "c-start-gift"), FAV] }, value: "För den som älskar {{inspired}}" },
      { when: { conditions: [FAV] }, value: "För dig som älskar {{inspired}}" },
      { when: { conditions: [is("b-start", "c-start-gift")] }, value: "Det här är presenten" }] },
    profile_pill: { value: "{{pills}}", variants: [{ when: { conditions: [FAV] }, blank: true }] },
    why_set_feel: { value: "Du vill känna dig {{feel}}.", variants: [{ when: { conditions: [FAV] }, blank: true }, { when: { conditions: [is("b-start", "c-start-gift")] }, value: "Gjord för någon som är {{feel}}." }] },
    why_set_vibe: { value: "Doften känns {{vibe}}.", variants: [{ when: { conditions: [is("b-start", "c-start-gift")] }, blank: true }] },
    set_title: { value: "Kan du inte välja? Ta alla tre" }, guarantee_line: { value: "60 dagars doftgaranti." }, terms_link: { value: "Villkor" },
    scent_no: { value: "Nr {{no}}" }, inspired_by: { value: "Inspirerad av" }, add_to_cart: { value: "Lägg i varukorgen" }, best_quality: { value: "Håller 12+ timmar." },
    match_pct: { value: "{{percent}}% match" }, was_prefix: { value: "ord." }, save_pct: { value: "Spara {{percent}}%" }, ends_in: { value: "Erbjudandet går ut om" },
    unit_d: { value: "Dag" }, picked_count: { value: "", blank: true }, offer_label: { value: "", blank: true },
  },
  questions: [
    { ref: "q-start", blocks: [{ ref: "b-start", type: "choice", preferences: { type: "multiple_choice", choices: [
      { ref: "c-start-me", label: "Till mig själv", link: "me", customerTags: ["quiz-self"] },
      { ref: "c-start-gift", label: "Som present", link: "gift", customerTags: ["quiz-gift"] }] } }],
      logic: { jumpLogic: [{ conditions: [is("b-start", "c-start-gift")], destinationRef: "q-rel" }], defaultDestinationRef: "q-g" } },
    { ref: "q-rel", blocks: [{ ref: "b-rel", type: "choice", preferences: { type: "multiple_choice", choices: [
      { ref: "c-rel-partner", label: "Min partner" }, { ref: "c-rel-friend", label: "En vän" }] } }], logic: { defaultDestinationRef: "q-g" } },
    { ref: "q-g", blocks: [{ ref: "b-g", type: "choice", preferences: { type: "picture_choice", choices: [
      { ref: "c-g-f", label: "Feminina", matches: [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ id: G(n), match: 0, tier: 0 })) },
      { ref: "c-g-m", label: "Maskulina", matches: [] }] } }], logic: { defaultDestinationRef: "q-fav" } },
    { ref: "q-fav", blocks: [{ ref: "b-fav", type: "choice", preferences: {
      type: "multiple_choice", multipleSelection: true, maxSelected: 1, optional: true, searchPlaceholder: "Sök parfym", initialCount: 2,
      moreLabel: "Visa alla", emptyText: "Inga träffar", skipLabel: "Vet inte, fortsätt",
      choices: [1, 2, 3].map((n) => ({ ref: `c-fav-${n}`, label: `Orig ${n}`, description: `House ${n}`, calculations: [{ variableRef: "v-fav", operation: "add", value: 1 }],
        matches: [{ id: G(n), match: 95, tier: 3, pin: true }], similar: { id: G(n), tier: 1, base: 78, span: 12 } })) } }],
      logic: { jumpLogic: [{ conditions: [FAV, is("b-start", "c-start-gift")], destinationRef: "q-su" }], defaultDestinationRef: "q-sc" } },
    { ref: "q-sc", blocks: [{ ref: "b-sc", type: "choice", preferences: { type: "picture_choice", choices: [
      { ref: "c-sc-warm", label: "Varm", pill: "Varm" }, { ref: "c-sc-fresh", label: "Fräsch", pill: "Fräsch" },
      { ref: "c-sc-idk", label: "Vet inte", asLink: true, calculations: [{ variableRef: "v-idk", operation: "add", value: 1 }] }] } }],
      logic: { defaultDestinationRef: "q-fe" } },
    { ref: "q-fe", blocks: [{ ref: "b-fe", type: "choice", preferences: { type: "picture_choice", choices: [
      { ref: "c-fe-flirty", label: "Lekfull och flörtig", why: { feel: "lekfull och flörtig" }, matches: [[4, 91], [3, 90], [6, 88], [2, 80]].map(([n, m]) => ({ id: G(n), match: m, tier: 2 })) },
      { ref: "c-fe-idk", label: "Vet inte", asLink: true, calculations: [{ variableRef: "v-idk", operation: "add", value: 1 }], matches: [[5, 85]].map(([n, m]) => ({ id: G(n), match: m, tier: 2 })) }] } }],
      logic: { jumpLogic: [{ conditions: [is("b-start", "c-start-gift")], destinationRef: "q-su" }], defaultDestinationRef: "q-em" } },
    { ref: "q-su", blocks: [{ ref: "b-su", type: "choice", preferences: { type: "multiple_choice", choices: [
      { ref: "c-su-yes", label: "Ganska säker" }, { ref: "c-su-no", label: "Inte så säker" }] } }], logic: { defaultDestinationRef: "q-em" } },
    { ref: "q-em", blocks: [
      { ref: "e-1", type: "input", preferences: { type: "email", optional: true, inputPlaceholder: "Din e-postadress", errorMessage: "Kontrollera e-postadressen.", consentLabel: "Ja, skicka mig erbjudanden.", skipLabel: "Hoppa över, visa resultatet" } },
      { ref: "n-em", type: "button", preferences: { content: "Visa resultatet" } }], logic: { defaultDestinationRef: "results" } },
  ],
  results: [{ ref: "r-main", preferences: { showBar: false, retakeQuiz: true }, sections: [{ ref: "rs", logic: {}, blocks: [{ ref: "sb", type: "slots",
    preferences: { recommendationSystem: "rank", slots: [{ maxRecommendedItems: 7, includedProductsIds: [], excludedProductsIds: [] }] } }] }] }],
  scents: [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({
    id: G(n), no: `02${n}`, name: `Doft ${n}`, inspired: { name: `Orig ${n}`, house: `House ${n}`, image: `https://cdn.shopify.com/s/files/dz-${n}.webp?v=1` },
    chips: ["vanilj", "amber", "mysk", "ros", "extra"], vibe: "mjuk och varm",
    groups: n % 2 ? ["vanilla", "amber"] : ["citrus"],
  })),
  cards: { bundle: { handle: "set6", productId: "77", max: 3, eligibleIds: eligible, offer: {
    layout: "set", endsAt, checkout, guarantee: false, termsUrl: "/policies/refund-policy", bestSize: ["50", "100", "30"], more: 4,
    firstWhen: { match: "any", conditions: [is("b-su", "c-su-no"), { sourceType: "variable", variableRef: "v-idk", operator: "gte", value: 2 }] } } } },
});
const giftCat = { collections: {}, products: Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].map((n) => [G(n), `g${n}`])) };
const SRC = "https://cdn.shopify.com/s/files/1/0001/files/compass-gift-0123456789ab.json";
const LINKS = [{ handle: "doftguide", id: "gift-sv", src: SRC, hash: "0123456789ab", retry: "Försök igen" }];
const fileOf = (def) => ({ version: 2, id: "gift-sv", handle: "doftguide", definition: def, catalog: giftCat });
// the gift quiz's products: 30/50/100 ml (soldOut: every size sold out), the set: 540 kr, was 1 050 kr
const giftRoutes = ({ def = giftQuiz(), soldOut = [], file = () => ({ ok: true, text: async () => JSON.stringify(fileOf(def)) }) } = {}) => (url) => {
  if (url === SRC) return file();
  if (/products\/set6\.js$/.test(url)) return { ok: true, json: async () => ({ title: "Set", variants: [{ id: 5, title: "Default Title", price: 54000, compare_at_price: 105000, available: true }] }) };
  const m = url.match(/products\/g(\d)\.js$/);
  if (!m) return undefined;
  const n = Number(m[1]), ok = !soldOut.includes(n);
  return { ok: true, json: async () => ({ title: `Product ${n}`, featured_image: `//cdn/g${n}.jpg`, variants: [
    { id: n * 10 + 1, title: "30ml", price: 16999, available: ok }, { id: n * 10 + 2, title: "50ml", price: 21499, available: ok },
    { id: n * 10 + 3, title: "100ml", price: 26999, available: ok }] }) };
};
// Boots the page with the Sweden market quiz and the gift quiz as a linked file, opens it and waits for the file.
async function bootGift({ def, hash = "", soldOut, file, parts, all, globals } = {}) {
  const b = boot({ links: LINKS, hash, parts, all, globals, routes: giftRoutes({ def, soldOut, file }) });
  if (!hash) b.C.open("doftguide");
  await flush(); await flush();
  return b;
}
const events = (posts) => posts.filter((p) => p.url === "/apps/compass/event").map((p) => p.body);
const walk = (C, picks) => picks.forEach(([block, choice]) => (choice ? C.choose(block, choice) : C.next()));
const cardOf = (cards, view) => cards.filter((c) => c.getAttribute("data-view") === view);

test("#quiz-doftguide=gift on load: the quiz file is fetched, a fresh run starts with the first question answered", async () => {
  const { C, posts, store, screen } = await bootGift({ hash: "#quiz-doftguide=gift" });
  assert.deepEqual(posts.filter((p) => p.url === SRC).length, 1, "one fetch of the quiz file");
  assert.deepEqual([...C.state().path], ["q-start", "q-rel"]);
  assert.deepEqual([...C.state().answers["b-start"]], ["c-start-gift"]);
  assert.match(screen.innerHTML, /Min partner/);
  const start = events(posts).at(-1);
  assert.equal(start.quizId, "gift-sv", "reported under the linked quiz's id");
  assert.deepEqual(start.answers, { "b-start": ["c-start-gift"] });
  assert.ok(store["compass:gift-sv"], "run stored per quiz");
  assert.equal(store["compass:q1"], undefined, "the market quiz's run is untouched");
});

test("#quiz-<handle>=<link>: the link part leaves the URL, so a reload or Back resumes the run", async () => {
  const a = await bootGift({ hash: "#quiz-doftguide=gift" });
  assert.equal(a.ctx.location.hash, "#quiz-doftguide");
  a.C.choose("b-rel", "c-rel-partner");
  const path = [...a.C.state().path];
  assert.equal(path.length, 3);
  const b = await bootGift({ hash: a.ctx.location.hash, globals: { localStorage: a.ctx.localStorage } });
  assert.deepEqual([...b.C.state().path], path, "same run after reload");
  assert.equal(b.C.state().id, a.C.state().id);
});

test("#quiz still opens the inline market quiz next to a linked quiz; each keeps its own run", async () => {
  const { C, posts, screen, store } = await bootGift();
  C.choose("b-start", "c-start-me");
  assert.deepEqual([...C.state().path], ["q-start", "q-g"]);
  C.open();
  assert.match(screen.innerHTML, /Vilka dofter letar du efter just nu\?/, "Sweden quiz");
  assert.equal(posts.filter((p) => p.url === SRC).length, 1, "the market quiz needs no file");
  C.choose(choiceBlock("q-start").ref, "qbcc-male");
  assert.equal(C.state().path.at(-1), "q-m-1");
  C.open("doftguide");
  assert.deepEqual([...C.state().path], ["q-start", "q-g"], "gift run resumed");
  assert.equal(posts.filter((p) => p.url === SRC).length, 1, "the file is cached for the page");
  C.open("doftguide", "gift");
  assert.deepEqual([...C.state().path], ["q-start", "q-rel"], "=gift link: a fresh run");
  assert.ok(store["compass:q1"].includes("q-m-1") && store["compass:gift-sv"].includes("q-rel"));
});

test("link clicks: #quiz-<handle>=<link> opens on click (capture, default prevented); an unknown handle is ignored", async () => {
  const { C, docListeners } = await bootGift();
  C.close();
  const click = (href) => {
    let prevented = false;
    docListeners.click({ target: { closest: (s) => (s === "a[href]" ? { getAttribute: () => href } : null) }, preventDefault: () => (prevented = true) });
    return prevented;
  };
  assert.equal(click("/pages/present#quiz-doftguide=me"), true);
  assert.deepEqual([...C.state().path], ["q-start", "q-g"]);
  assert.equal(click("#quiz-nope"), false);
  assert.equal(click("#quiz-doftguide=nolink"), true, "a link no choice carries opens the quiz normally");
  assert.deepEqual([...C.state().path], ["q-start", "q-g"], "resumed, not restarted");
  assert.equal(click("#quizzes"), false);
});

test("quiz file sources: only Shopify's CDN or a same-origin path; anything else never loads", () => {
  for (const src of ["https://evil.example/q.json", "//evil.example/q.json", "/\\evil.example/q.json", "http://cdn.shopify.com/s/files/q.json", "javascript:alert(1)"]) {
    const { C, posts } = boot({ links: [{ handle: "doftguide", id: "x", src, hash: "a" }] });
    assert.equal(C.open("doftguide"), false, src);
    assert.equal(posts.length, 0, src);
  }
  const { C } = boot({ links: [{ handle: "doftguide", id: "x", src: "/cdn/shop/files/compass-x-0123456789ab.json", hash: "a" }], routes: () => new Promise(() => {}) });
  assert.equal(C.open("doftguide"), true, "same-origin /cdn/shop/files path is fine");
});

test("lazy load failure (network, non-2xx, bad JSON, not a quiz, 10 s timeout): retry button, a retry loads it", async () => {
  const fails = [
    () => Promise.reject(new TypeError("Failed to fetch")),
    () => ({ ok: false, status: 404, text: async () => "" }),
    () => ({ ok: true, text: async () => "{nope" }),
    () => ({ ok: true, text: async () => JSON.stringify({ version: 2, definition: { questions: [] } }) }),
    () => new Promise(() => {}), // never answers: the timeout fires
  ];
  for (const fail of fails) {
    let n = 0;
    const { C, root, listeners, timers, posts } = await bootGift({ file: () => (n++ ? { ok: true, text: async () => JSON.stringify(fileOf(giftQuiz())) } : fail()) });
    timers.forEach((t) => t());
    await flush();
    assert.match(root.innerHTML, /aria-busy="false"/);
    assert.match(root.innerHTML, /data-act="retry"[^>]*><span aria-hidden="true">&#8635;<\/span> Försök igen<\/button>/);
    assert.match(root.innerHTML, /data-act="close"/);
    assert.equal(C.state(), undefined, "no quiz open");
    listeners.click({ target: { closest: () => ({ getAttribute: () => "retry" }) } });
    await flush(); await flush();
    assert.equal(posts.filter((p) => p.url === SRC).length, 2, "fetched again");
    assert.deepEqual([...C.state().path], ["q-start"]);
  }
});

test("loading: the overlay opens at once with a spinner; closing it while loading never opens the quiz", async () => {
  let answer;
  const { C, root } = boot({ links: LINKS, routes: giftRoutes({ file: () => new Promise((r) => (answer = r)) }) });
  C.open("doftguide");
  assert.match(root.innerHTML, /class="cq-load" aria-busy="true"[^>]*><span class="cq-spin"><\/span>/);
  C.close();
  answer({ ok: true, text: async () => JSON.stringify(fileOf(giftQuiz())) });
  await flush(); await flush();
  assert.equal(C.state(), undefined);
});

test("question UI: one-pick chips swap the pick, search + show-all markup, description, 'Don't know' as a link, skip label", async () => {
  const { C, screen } = await bootGift();
  walk(C, [["b-start", "c-start-me"], ["b-g", "c-g-f"]]);
  const h = screen.innerHTML;
  assert.match(h, /class="cq-chip-search" data-act="chip-search"[^>]*placeholder="Sök parfym"/);
  assert.match(h, /data-choice="c-fav-1"[^>]*>Orig 1 <small>House 1<\/small>/);
  assert.match(h, /data-choice="c-fav-3" data-i="2" data-s="orig 3 house 3" hidden>/, "past initialCount: hidden");
  assert.match(h, /data-act="chip-more">Visa alla</);
  assert.match(h, /class="cq-chip-empty" hidden>Inga träffar</);
  assert.match(h, /data-act="skip">Vet inte, fortsätt</);
  C.choose("b-fav", "c-fav-1");
  C.choose("b-fav", "c-fav-2");
  assert.deepEqual([...C.state().answers["b-fav"]], ["c-fav-2"]);
  C.skip();
  assert.equal(C.state().path.at(-1), "q-sc");
  assert.match(screen.innerHTML, /<\/div><button type="button" class="cq-link cq-aslink" aria-pressed="false" data-act="choose" data-block="b-sc" data-choice="c-sc-idk">Vet inte</);
  assert.equal((screen.innerHTML.match(/class="cq-choice"/g) || []).length, 2, "the link is not a card");
});

test("chip search filters by label + description, show all reveals the rest, no hit shows the empty text", async () => {
  const chip = (i, s) => ({ hidden: i >= 2, attrs: { "data-i": String(i), "data-s": s, "aria-pressed": "false" }, getAttribute(a) { return this.attrs[a]; } });
  const chips = [chip(0, "orig 1 house 1"), chip(1, "orig 2 house 2"), chip(2, "orig 3 house 3")];
  const more = { hidden: false }, empty = { hidden: true };
  const { C, listeners } = await bootGift({ parts: { ".cq-chip-more": more, ".cq-chip-empty": empty }, all: { ".cq-chip": chips } });
  walk(C, [["b-start", "c-start-me"], ["b-g", "c-g-f"]]);
  const type = (v) => listeners.input({ target: { value: v, getAttribute: () => "chip-search" } });
  type("HOUSE 3");
  assert.deepEqual(chips.map((c) => c.hidden), [true, true, false]);
  assert.equal(more.hidden, true);
  type("zzz");
  assert.deepEqual([chips.every((c) => c.hidden), empty.hidden], [true, false]);
  type("");
  assert.deepEqual(chips.map((c) => c.hidden), [false, false, true]);
  listeners.click({ target: { closest: () => ({ getAttribute: () => "chip-more" }) } });
  assert.deepEqual([chips.map((c) => c.hidden), more.hidden], [[false, false, false], true]);
});

test("email step: consent box and skip link; report sends consent only when ticked on the path's email step", async () => {
  const box = { checked: true };
  const { C, screen, posts, input } = await bootGift({ parts: { ".cq-consent-box": box } });
  walk(C, [["b-start", "c-start-me"], ["b-g", "c-g-f"]]);
  C.skip();
  walk(C, [["b-sc", "c-sc-warm"], ["b-fe", "c-fe-flirty"]]);
  assert.match(screen.innerHTML, /<label class="cq-consent"><input type="checkbox" class="cq-consent-box"><span>Ja, skicka mig erbjudanden\.<\/span><\/label>/);
  assert.match(screen.innerHTML, /data-act="next">Visa resultatet<\/button><button type="button" class="cq-link" data-act="skip-email">Hoppa över, visa resultatet</);
  input.value = "anna@example.se";
  C.next();
  let done = events(posts).at(-1);
  assert.deepEqual([done.completed, done.email, done.consent], [true, "anna@example.se", true]);
  C.back();
  assert.equal(events(posts).at(-1).consent, true, "still on the path");
  C.back();
  assert.equal(events(posts).at(-1).consent, false, "email step left the path");
  C.choose("b-fe", "c-fe-flirty");
  box.checked = false;
  input.value = "anna@example.se";
  C.next();
  assert.equal(events(posts).at(-1).consent, false, "unticked");
});

test("email skip link: drops email and consent and shows the results", async () => {
  const { C, posts, listeners } = await bootGift({ parts: { ".cq-consent-box": { checked: true } } });
  walk(C, [["b-start", "c-start-me"], ["b-g", "c-g-f"]]);
  C.skip();
  walk(C, [["b-sc", "c-sc-warm"], ["b-fe", "c-fe-flirty"]]);
  C.state().email = "x@y.se";
  C.state().consent = true;
  listeners.click({ target: { closest: () => ({ getAttribute: () => "skip-email" }) } });
  const done = events(posts).at(-1);
  assert.deepEqual([done.completed, done.email, done.consent], [true, "", false]);
});

test("Sweden reports consent: false (no consent box on its email step)", () => {
  const { C, posts } = boot();
  finishMen(C);
  assert.equal(events(posts).at(-1).consent, false);
});

test("set results, self path: eyebrow, title, profile pill, best (product photo, inspired-by line, sizes, why) before the set, guarantee, more", async () => {
  const { C, screen, cards, posts } = await bootGift();
  walk(C, [["b-start", "c-start-me"], ["b-g", "c-g-f"]]);
  C.skip();
  walk(C, [["b-sc", "c-sc-warm"], ["b-fe", "c-fe-flirty"], ["e-1"]]);
  assert.equal(C.state().completed, true);
  const h = screen.innerHTML;
  assert.match(h, /<p class="cq-eyebrow">Din bästa match<\/p><h1 class="cq-title">Det här är din doft<\/h1><span class="cq-set-pill">Varm<\/span>/);
  assert.ok(h.indexOf('class="cq-sbest') < h.indexOf('class="cq-set"'), "best before the set");
  assert.match(h, /<h2 class="cq-set-h">Kan du inte välja\? Ta alla tre<\/h2>/);
  assert.match(h, /<p class="cq-guar"><svg[^]*<span>60 dagars doftgaranti\. <a href="\/policies\/refund-policy" target="_blank" rel="noopener">Villkor<\/a><\/span><\/p>/);
  assert.match(h, /class="cq-clock" role="timer"><span class="cq-clock-k">Erbjudandet går ut om<\/span>/);
  // ranking: feel list 4, 3, 6, 2 then the gender top-up 1, 5, 7, 8
  assert.deepEqual([...h.matchAll(/class="cq-sbest is-loading" data-handle="(g\d)"/g)].map((m) => m[1]), ["g4"]);
  assert.deepEqual([...h.matchAll(/class="cq-stile is-loading" data-handle="(g\d)"/g)].map((m) => m[1]), ["g4", "g3", "g6"], "first 3 eligible in ranking order");
  assert.deepEqual([...h.matchAll(/class="cq-smore is-loading" data-handle="(g\d)"/g)].map((m) => m[1]), ["g3", "g6", "g2", "g1"], "next 4 after the best");
  assert.deepEqual([...C.state().recommended], [4, 3, 6, 2, 1].map(G), "best + set + more, unique");
  await flush(); await flush();
  const best = cardOf(cards, "sbest")[0].innerHTML;
  assert.match(best, /<div class="cq-sb-ph"><img class="cq-sp" src="\/\/cdn\/g4\.jpg\?width=720" alt="Doft 4"><span class="cq-badge">/, "the store's product photo only");
  assert.match(best, /<span class="cq-badge">91% match<\/span>/);
  assert.match(best, /<h2 class="cq-sb-nm">Doft 4<\/h2><p class="cq-sb-no">Nr 024<\/p><p class="cq-dmeta"><span class="cq-dthumb" aria-hidden="true"><img src="https:\/\/cdn\.shopify\.com\/s\/files\/dz-4\.webp\?v=1&amp;width=96" alt="" loading="lazy"><\/span><span class="cq-dmeta-t">Inspirerad av: <b>Orig 4<\/b><\/span><\/p>/, "store line: blurred original + Inspirerad av: name");
  assert.match(best, /<p class="cq-sb-chips"><span>vanilj<\/span><span>amber<\/span><span>mysk<\/span><span>ros<\/span><\/p>/, "max 4 chips");
  assert.match(best, /<p class="cq-why">Du vill känna dig lekfull och flörtig\. Doften känns mjuk och varm\.<\/p>/);
  assert.match(best, /class="cq-size is-on" aria-pressed="true" data-act="size" data-variant="42">50ml<small>214,99[\s ]kr<\/small>/, "50 ml first by bestSize");
  assert.match(best, /data-act="add" data-go="cart" data-variant="42">Lägg i varukorgen · 214,99[\s ]kr<\/button><p class="cq-sb-qual">Håller 12\+ timmar\.<\/p><a class="cq-sb-view" href="\/sv-se\/products\/g4">Read more<\/a>/);
  const tile = cardOf(cards, "stile")[1].innerHTML;
  assert.match(tile, /<div class="cq-st-ph"><img class="cq-sp" src="\/\/cdn\/g3\.jpg\?width=360" alt="Doft 3" loading="lazy"><\/div><b>Doft 3<\/b><p class="cq-dmeta"><span class="cq-dthumb" aria-hidden="true"><img src="https:\/\/cdn\.shopify\.com\/s\/files\/dz-3\.webp\?v=1&amp;width=96"[^>]*><\/span><span class="cq-dmeta-t">Inspirerad av: <b>Orig 3<\/b><\/span><\/p>/, "product photo, then the inspired-by line");
  assert.doesNotMatch(tile, /cq-dz/);
  const more = cardOf(cards, "smore");
  assert.match(more[0].innerHTML, /<span class="cq-badge">90%<\/span>/);
  assert.match(more[0].innerHTML, /<b class="cq-sm-t">Doft 3<\/b><p class="cq-dmeta">[^]*Inspirerad av: <b>Orig 3<\/b>/);
  assert.match(more[2].innerHTML, /<span class="cq-badge">80%<\/span>/);
  assert.doesNotMatch(more[3].innerHTML, /cq-badge/, "a top-up (no match %) shows no badge");
  assert.match(more[0].innerHTML, /<span class="cq-sm-pr">50ml · 214,99[\s ]kr<\/span><span class="cq-sm-ac"><button type="button" class="cq-sm-add" data-act="add" data-go="cart" data-variant="32">Add<\/button><a class="cq-sm-view" href="\/sv-se\/products\/g3">View<\/a>/);
  assert.equal(posts.filter((p) => p.url.endsWith("set6.js")).length, 1, "set price fetched");
});

const finishSelf = (C) => {
  walk(C, [["b-start", "c-start-me"], ["b-g", "c-g-f"]]);
  C.skip();
  walk(C, [["b-sc", "c-sc-warm"], ["b-fe", "c-fe-flirty"], ["e-1"]]);
};
const order = (h) => (h.indexOf('class="cq-set"') < h.indexOf('class="cq-sbest') ? "set first" : "best first");

test("gift with a favourite: gift wording, no pill, no why line, favourite first at 95%, set CTA without compass_checkout", async () => {
  const { C, ctx, screen, cards, posts } = await bootGift({ hash: "#quiz-doftguide=gift" });
  walk(C, [["b-rel", "c-rel-friend"], ["b-g", "c-g-f"], ["b-fav", "c-fav-1"]]);
  C.next();
  assert.equal(C.state().path.at(-1), "q-su", "a known favourite skips the style questions");
  walk(C, [["b-su", "c-su-yes"], ["e-1"]]);
  const h = screen.innerHTML;
  assert.match(h, /<p class="cq-eyebrow">Bästa matchen för din vän<\/p><h1 class="cq-title">För den som älskar Orig 1<\/h1><\/header>/, "no pill");
  assert.equal(order(h), "best first");
  // favourite, then the closest scents (shared groups) in scents order
  assert.deepEqual([...h.matchAll(/class="cq-stile is-loading" data-handle="(g\d)"/g)].map((m) => m[1]), ["g1", "g3", "g5"]);
  await flush(); await flush();
  const best = cardOf(cards, "sbest")[0].innerHTML;
  assert.match(best, /<span class="cq-badge">95% match<\/span>/);
  assert.doesNotMatch(best, /cq-why/, "FAV blanks the feel part, GIFT blanks the vibe part");
  assert.match(best, /<img class="cq-sp" src="\/\/cdn\/g1\.jpg\?width=720" alt="Doft 1"><span class="cq-badge">/);
  await C.bundle();
  assert.equal(ctx.location.href, "/sv-se/products/set6?compass_bundle=101,103,105");
  assert.equal(posts.filter((p) => p.url.endsWith("cart/update.js")).at(-1).body.attributes._compass, C.state().id);
  assert.deepEqual(events(posts).at(-1).tags, ["quiz-gift"]);
});

test("offer.checkout true keeps compass_checkout=1 on the set CTA", async () => {
  const { C, ctx } = await bootGift({ def: giftQuiz({ checkout: true }) });
  finishSelf(C);
  await C.bundle();
  assert.match(ctx.location.href, /\?compass_bundle=104,103,106&compass_checkout=1$/);
});

test("set first for an unsure giver: 'not that sure', or two 'Don't know' answers; gift why line has no vibe part", async () => {
  const a = await bootGift({ hash: "#quiz-doftguide=gift" });
  walk(a.C, [["b-rel", "c-rel-partner"], ["b-g", "c-g-f"]]);
  a.C.skip();
  walk(a.C, [["b-sc", "c-sc-warm"], ["b-fe", "c-fe-flirty"], ["b-su", "c-su-no"], ["e-1"]]);
  assert.equal(order(a.screen.innerHTML), "set first");
  assert.match(a.screen.innerHTML, /<h1 class="cq-title">Det här är presenten<\/h1><span class="cq-set-pill">Varm<\/span>/);
  await flush(); await flush();
  assert.match(cardOf(a.cards, "sbest")[0].innerHTML, /<p class="cq-why">Gjord för någon som är lekfull och flörtig\.<\/p>/);

  const b = await bootGift({ hash: "#quiz-doftguide=gift" });
  walk(b.C, [["b-rel", "c-rel-partner"], ["b-g", "c-g-f"]]);
  b.C.skip();
  walk(b.C, [["b-sc", "c-sc-idk"], ["b-fe", "c-fe-idk"], ["b-su", "c-su-yes"], ["e-1"]]);
  assert.equal(order(b.screen.innerHTML), "set first");
  assert.doesNotMatch(b.screen.innerHTML, /cq-set-pill/, "'Don't know' answers carry no pill: no pill at all");
  await flush(); await flush();
  assert.doesNotMatch(cardOf(b.cards, "sbest")[0].innerHTML, /cq-why/, "no feel picked, gift has no vibe part");

  const c = await bootGift({ hash: "#quiz-doftguide=gift" });
  walk(c.C, [["b-rel", "c-rel-partner"], ["b-g", "c-g-f"]]);
  c.C.skip();
  walk(c.C, [["b-sc", "c-sc-idk"], ["b-fe", "c-fe-flirty"], ["b-su", "c-su-yes"], ["e-1"]]);
  assert.equal(order(c.screen.innerHTML), "best first", "one 'Don't know' is not enough");
});

test("set hidden when fewer than `max` candidates are in eligibleIds; the CTA has nothing to send", async () => {
  const { C, ctx, screen } = await bootGift({ def: giftQuiz({ eligible: [G(1), G(2)] }) });
  finishSelf(C);
  assert.doesNotMatch(screen.innerHTML, /class="cq-set"|data-act="bundle"/);
  assert.match(screen.innerHTML, /class="cq-sbest is-loading"/);
  await C.bundle();
  assert.equal(ctx.location.href, "");
});

test("offer clock: to offer.endsAt (visitor-local), then to each next local midnight without the day cell; stops on close", async () => {
  let now = new Date(2026, 11, 17, 22, 0, 0).getTime();
  class FakeDate extends Date {
    constructor(...a) { super(...(a.length ? a : [now])); }
    static now() { return now; }
  }
  const cells = ["d", "h", "m", "s"].map((u) => ({ hidden: false, b: { textContent: "00" }, getAttribute: () => u, querySelector() { return this.b; } }));
  const clock = { isConnected: true, querySelectorAll: () => cells };
  const { C, intervals } = await bootGift({ parts: { ".cq-clock": clock }, globals: { Date: FakeDate } });
  finishSelf(C);
  const read = () => cells.map((c) => (c.hidden ? "-" : c.b.textContent)).join(":");
  const i = intervals.findLastIndex(Boolean);
  const tick = intervals[i];
  assert.equal(read(), "01:01:59:59", "1 day 1:59:59 to 18.12 23:59:59");
  now += 61_000; tick();
  assert.equal(read(), "01:01:58:58");
  now = new Date(2026, 11, 19, 20, 30, 15).getTime(); tick();
  assert.equal(read(), "-:03:29:45", "deadline passed: to midnight, day cell hidden");
  now = new Date(2026, 11, 20, 0, 0, 1).getTime(); tick();
  assert.equal(read(), "-:23:59:59", "a new day, a new countdown");
  C.close();
  assert.equal(intervals[i], null, "interval cleared on close");
  C.open("doftguide");
  const j = intervals.findLastIndex(Boolean);
  clock.isConnected = false;
  intervals[j]();
  assert.equal(intervals[j], null, "a detached clock stops itself");
});

test("offer clock: an invalid endsAt shows no clock", async () => {
  const { C, screen } = await bootGift({ def: giftQuiz({ endsAt: "18 december" }) });
  finishSelf(C);
  assert.doesNotMatch(screen.innerHTML, /cq-clock/);
  assert.match(screen.innerHTML, /class="cq-set"/);
});

test("set price row: whole amounts, 'was' price and the save % from the bundle product", async () => {
  const now = { textContent: "" }, was = { textContent: "" }, save = { textContent: "", hidden: true };
  const { C } = await bootGift({ parts: { ".cq-set-now": now, ".cq-set-was": was, ".cq-set-save": save } });
  finishSelf(C);
  await flush(); await flush();
  assert.match(now.textContent, /^540[\s ]kr$/);
  assert.match(was.textContent, /^ord\. 1[\s ]050[\s ]kr$/);
  assert.deepEqual([save.textContent, save.hidden], ["Spara 49%", false]);
});

test("best match: a size pill moves the add button to that variant; add to cart tags the cart, adds it and goes to the cart", async () => {
  const { C, ctx, cards, posts, listeners } = await bootGift();
  finishSelf(C);
  await flush(); await flush();
  const attrs = (o) => ({ attrs: o, getAttribute(a) { return this.attrs[a] ?? null; }, setAttribute(a, v) { this.attrs[a] = String(v); }, classList: { toggle() {} } });
  const addBtn = { ...attrs({ "data-go": "cart", "data-variant": "42" }), disabled: false, textContent: "", closest: () => null };
  const sizes = [41, 42, 43].map((id) => attrs({ "data-act": "size", "data-variant": String(id) }));
  const card = { __product: cardOf(cards, "sbest")[0].__product, querySelectorAll: () => sizes, querySelector: () => addBtn };
  sizes.forEach((b) => (b.closest = (s) => (s === ".cq-sbest" ? card : b)));
  listeners.click({ target: sizes[2] });
  assert.deepEqual(sizes.map((b) => b.attrs["aria-pressed"]), ["false", "false", "true"]);
  assert.equal(addBtn.attrs["data-variant"], "43");
  assert.match(addBtn.textContent, /^Lägg i varukorgen · 269,99[\s ]kr$/);
  await C.add(addBtn);
  const cart = posts.filter((p) => p.url.includes("/cart/"));
  assert.deepEqual(cart.map((p) => p.url), ["/sv-se/cart/update.js", "/sv-se/cart/add.js"]);
  assert.deepEqual(cart[1].body.items, [{ id: 43, quantity: 1 }]);
  assert.equal(ctx.location.href, "/sv-se/cart");
});

test("set results: a sold-out best match drops out, the next one moves up in best, set and more", async () => {
  const { C, screen } = await bootGift({ soldOut: [4] });
  finishSelf(C);
  await flush(); await flush(); await flush();
  const h = screen.innerHTML;
  assert.deepEqual([...h.matchAll(/class="cq-sbest[^"]*" data-handle="(g\d)"/g)].map((m) => m[1]), ["g3"]);
  assert.deepEqual([...h.matchAll(/class="cq-stile[^"]*" data-handle="(g\d)"/g)].map((m) => m[1]), ["g3", "g6", "g2"]);
  assert.doesNotMatch(h, /data-handle="g4"/);
});

test("analyzing.auto: the results appear when the time is up, without a 'done' screen or button", async () => {
  let now = Date.now();
  class FakeDate extends Date { static now() { return now; } }
  const frames = [];
  const def = giftQuiz();
  def.results[0].preferences.analyzing = { ms: 1600, auto: true };
  const { C, screen } = await bootGift({ def, globals: { Date: FakeDate, requestAnimationFrame: (f) => frames.push(f) },
    parts: { ".cq-an-pct": { textContent: "" }, ".cq-an-fill": { style: {} } } });
  finishSelf(C);
  assert.match(screen.innerHTML, /class="cq-analyzing"/);
  now += 800;
  frames.shift()();
  assert.match(screen.innerHTML, /class="cq-analyzing"/, "still analyzing halfway");
  now += 900;
  frames.shift()();
  assert.match(screen.innerHTML, /class="cq-results cq-setres"/);
});

// ---- momentum extensions: auto-advance screens, reviews carousel, sprint clock ----
const REVIEWS = { rating: 4.3, count: 1234, items: [
  { stars: 5, text: "Smells like the original.", name: "Anna" },
  { stars: 4, text: "<b>Wow</b> & more", name: "<i>Bo</i>" },
  { stars: 5, text: "Lasts all day.", name: "" },
  { stars: "5", text: "bad stars", name: "x" }, { stars: 3, text: "  ", name: "y" }] };
// Self path: ... q-fe → q-proof (reviews + Next) → q-load (auto, 2.5 s) → q-em → results.
const momentumQuiz = ({ reviews = REVIEWS, sprintSeconds } = {}) => {
  const def = giftQuiz();
  if (reviews) def.reviews = reviews;
  if (sprintSeconds !== undefined) def.cards.bundle.offer.sprintSeconds = sprintSeconds;
  def.questions.find((q) => q.ref === "q-fe").logic.defaultDestinationRef = "q-proof";
  const em = def.questions.findIndex((q) => q.ref === "q-em");
  def.questions.splice(em, 0,
    { ref: "q-proof", blocks: [{ ref: "h-proof", type: "heading", preferences: { content: "<p>Loved by thousands</p>" } },
      { ref: "rv-1", type: "reviews", preferences: { type: "reviews" } }, { ref: "n-proof", type: "button", preferences: { content: "Fortsätt" } }],
      logic: { defaultDestinationRef: "q-load" } },
    { ref: "q-load", preferences: { autoMs: 2500 }, blocks: [{ ref: "h-load", type: "heading", preferences: { content: "<p>Matching…</p>" } },
      { ref: "n-load", type: "button", preferences: { content: "Next" } }], logic: { defaultDestinationRef: "q-em" } });
  return def;
};
const toProof = (C) => {
  walk(C, [["b-start", "c-start-me"], ["b-g", "c-g-f"]]);
  C.skip();
  walk(C, [["b-sc", "c-sc-warm"], ["b-fe", "c-fe-flirty"]]);
};
const step = (h) => Number((h.match(/class="cq-step">(\d+) \//) || [])[1]);

test("auto screen: no Next button, moves on after autoMs, counts as a step; Back from the next screen skips it", async () => {
  const def = momentumQuiz();
  const { C, screen, timers } = await bootGift({ def, file: () => ({ ok: true, text: async () => JSON.stringify(fileOf(def)) }) });
  toProof(C);
  assert.equal(C.state().path.at(-1), "q-proof");
  const proofStep = step(screen.innerHTML);
  assert.match(screen.innerHTML, /data-act="next">Fortsätt</, "a reviews screen is a normal stop screen");
  const before = timers.length;
  C.next();
  assert.equal(C.state().path.at(-1), "q-load");
  assert.doesNotMatch(screen.innerHTML, /data-act="next"/, "auto screen draws no Next button");
  assert.equal(step(screen.innerHTML), proofStep + 1, "the auto screen counts as a step");
  assert.equal(timers.length, before + 1, "one timer armed");
  timers.at(-1)();
  assert.equal(C.state().path.at(-1), "q-em", "moved on by itself");
  C.back();
  assert.equal(C.state().path.at(-1), "q-proof", "Back steps over the auto screen");
  assert.match(screen.innerHTML, /data-act="next">Fortsätt</);
});

test("autoMs: clamped to 500..10000 ms, anything that is not a positive number is not auto", async () => {
  for (const [ms, wait] of [[2500, 2500], [50, 500], [99999, 10000], [0, 0], ["2500", 0], [null, 0], [-1, 0]]) {
    const def = momentumQuiz();
    def.questions.find((q) => q.ref === "q-load").preferences.autoMs = ms;
    const delays = [];
    // the quiz's own 250 ms auto-advance runs at once; anything longer is recorded and held
    const setTimeout = (fn, d) => (d < 500 ? fn() : delays.push(d));
    const { C, screen } = await bootGift({ def, globals: { setTimeout }, file: () => ({ ok: true, text: async () => JSON.stringify(fileOf(def)) }) });
    toProof(C);
    delays.length = 0; // drop the quiz file's 10 s load timeout
    C.next();
    assert.equal(C.state().path.at(-1), "q-load");
    assert.equal(/data-act="next"/.test(screen.innerHTML), !wait, String(ms));
    assert.equal(delays.includes(wait), !!wait, String(ms));
  }
});

test("reviews block: the cards twice (copy aria-hidden), stars, escaped text, summary, no Trustpilot; nothing without def.reviews", async () => {
  const def = momentumQuiz();
  const { C, screen } = await bootGift({ def, file: () => ({ ok: true, text: async () => JSON.stringify(fileOf(def)) }) });
  toProof(C);
  const h = screen.innerHTML;
  assert.doesNotMatch(h, /cq-reviews-h/, "no title on a question screen");
  assert.match(h, /<p class="cq-reviews-sum"><span aria-hidden="true">★<\/span> 4,3 out of 5 · 1[\s ]234 reviews<\/p>/);
  // 3 valid items are repeated to 6 so one copy outruns the strip; 6 cards × 6 s
  assert.match(h, /<div class="cq-marquee-track" style="--cq-dur:36s">/, "3 valid items, looped to 6, × 6 s");
  assert.equal((h.match(/<figure class="cq-rv">/g) || []).length, 3, "invalid items left out; each review read once");
  assert.equal((h.match(/<figure class="cq-rv" aria-hidden="true">/g) || []).length, 9);
  assert.match(h, /<span class="cq-rv-stars" aria-label="4\/5" role="img">★★★★<\/span><blockquote class="cq-rv-text">&lt;b&gt;Wow&lt;\/b&gt; &amp; more<\/blockquote><figcaption class="cq-rv-name">&lt;i&gt;Bo&lt;\/i&gt;<\/figcaption>/);
  assert.match(h, /Lasts all day\.<\/blockquote><\/figure>/, "no name = no caption");
  assert.doesNotMatch(h, /trustpilot/i);

  for (const reviews of [null, { rating: 4.3, count: 10, items: [] }, { items: [{ stars: 6, text: "x" }] }]) {
    const d = momentumQuiz({ reviews });
    const b = await bootGift({ def: d, file: () => ({ ok: true, text: async () => JSON.stringify(fileOf(d)) }) });
    toProof(b.C);
    assert.doesNotMatch(b.screen.innerHTML, /cq-reviews/, JSON.stringify(reviews));
  }
  const d = momentumQuiz({ reviews: { rating: "4.3", items: REVIEWS.items } });
  const b = await bootGift({ def: d, file: () => ({ ok: true, text: async () => JSON.stringify(fileOf(d)) }) });
  toProof(b.C);
  assert.match(b.screen.innerHTML, /class="cq-reviews"/);
  assert.doesNotMatch(b.screen.innerHTML, /cq-reviews-sum/, "no valid rating and count = no summary");
});

test("set results: best match, reviews with their title, then the set and its guarantee line, then more matches", async () => {
  const def = giftQuiz();
  def.reviews = REVIEWS;
  const { C, screen } = await bootGift({ def });
  finishSelf(C);
  const h = screen.innerHTML;
  const at = (s) => h.indexOf(s);
  assert.ok(at('class="cq-sbest-wrap"') > -1 && at('class="cq-sbest-wrap"') < at('class="cq-reviews"'));
  assert.ok(at('class="cq-reviews"') < at('class="cq-set"') && at('class="cq-set"') < at('class="cq-guar"'));
  assert.ok(at('class="cq-guar"') < at('class="cq-h2 cq-more-h"'));
  assert.match(h, /<section class="cq-reviews"><h2 class="cq-h2 cq-reviews-h">What customers say<\/h2><p class="cq-reviews-sum">/);
  const plain = await bootGift();
  finishSelf(plain.C);
  assert.doesNotMatch(plain.screen.innerHTML, /cq-reviews/, "no def.reviews: results as before");
});

test("sprint clock: the offer clock's minute/second cells from the first results view, kept on re-render, fresh after back + finish, stops at zero", async () => {
  let now = new Date(2026, 11, 18, 12, 0, 0).getTime();
  class FakeDate extends Date {
    constructor(...a) { super(...(a.length ? a : [now])); }
    static now() { return now; }
  }
  const added = [];
  const m = { textContent: "", isConnected: true }, sec = { textContent: "" }, box = { classList: { add: (c) => added.push(c), remove() {} } };
  const def = giftQuiz();
  def.cards.bundle.offer.sprintSeconds = 150;
  const { C, screen, store, intervals } = await bootGift({ def, globals: { Date: FakeDate },
    parts: { ".cq-sprint-m": m, ".cq-sprint-s": sec, ".cq-sprint": box } });
  const live = () => intervals.filter(Boolean).length;
  finishSelf(C);
  const h = screen.innerHTML;
  assert.match(h, /<div class="cq-clock cq-sprint" role="timer"><span class="cq-clock-k">Erbjudandet går ut om<\/span><span class="cq-clock-cells"><span class="cq-clock-cell" data-u="m"><b class="cq-sprint-m">02<\/b><small>[^<]*<\/small><\/span><span class="cq-clock-cell" data-u="s"><b class="cq-sprint-s">30<\/b>/);
  assert.doesNotMatch(h, /data-u="[dh]"/, "minutes and seconds only");
  assert.equal(C.state().sprintEnd, now + 150_000);
  assert.ok(store["compass:gift-sv"].includes(`"sprintEnd":${now + 150_000}`), "saved, so a refresh keeps counting");
  assert.deepEqual([m.textContent, sec.textContent], ["02", "30"]);
  now += 30_250;
  intervals.findLast(Boolean)();
  assert.deepEqual([m.textContent, sec.textContent], ["01", "59"]);

  C.close();
  C.open("doftguide");
  assert.equal(C.state().sprintEnd, now - 30_250 + 150_000, "same deadline after a re-render");
  assert.match(screen.innerHTML, /cq-sprint-m">01<[^]*cq-sprint-s">59</);
  assert.equal(live(), 1, "one clock runs");

  C.back();
  assert.equal(C.state().sprintEnd, null, "leaving the results drops the deadline");
  now += 120_000;
  C.next();
  assert.equal(C.state().sprintEnd, now + 150_000, "a new result starts a full 2:30");
  assert.match(screen.innerHTML, /cq-sprint-m">02<[^]*cq-sprint-s">30</);

  now += 151_000;
  C.close(); C.open("doftguide");
  assert.match(screen.innerHTML, /class="cq-clock cq-sprint is-done"[^]*cq-sprint-m">00<[^]*cq-sprint-s">00</);
  assert.deepEqual([m.textContent, sec.textContent], ["00", "00"]);
  assert.deepEqual(added, ["is-done"]);
  assert.equal(live(), 0, "stopped at zero");
  C.retake();
  assert.equal(C.state().sprintEnd, undefined, "a retake starts without a deadline");
});

test("sprint clock: a detached clock stops itself; off when sprintSeconds is invalid", async () => {
  let now = 1_000_000;
  class FakeDate extends Date { static now() { return now; } }
  const m = { textContent: "", isConnected: true }, sec = { textContent: "" };
  const def = giftQuiz();
  def.cards.bundle.offer.sprintSeconds = 90;
  const { C, intervals } = await bootGift({ def, globals: { Date: FakeDate }, parts: { ".cq-sprint-m": m, ".cq-sprint-s": sec } });
  finishSelf(C);
  const i = intervals.findLastIndex(Boolean);
  now += 1_500;
  intervals[i]();
  assert.deepEqual([m.textContent, sec.textContent], ["01", "28"]);
  m.isConnected = false;
  intervals[i]();
  assert.equal(intervals[i], null, "a detached clock stops itself");

  for (const s of [5, 3601, 90.5, "90"]) {
    const d = giftQuiz();
    d.cards.bundle.offer.sprintSeconds = s;
    const b = await bootGift({ def: d });
    finishSelf(b.C);
    assert.match(b.screen.innerHTML, /class="cq-clock" role="timer"><span class="cq-clock-k">Erbjudandet går ut om<\/span><span class="cq-clock-cells">/, String(s));
    assert.doesNotMatch(b.screen.innerHTML, /cq-sprint/);
    assert.equal(b.C.state().sprintEnd, null, "no deadline when off");
  }
});

test("set results: a swap button on every tile; a swap keeps its slot, takes only bundle scents, goes to the bundle page; Back drops it", async () => {
  const { C, ctx, screen, cards } = await bootGift();
  finishSelf(C);
  await flush(); await flush();
  const tiles = () => [...screen.innerHTML.matchAll(/class="cq-stile[^"]*" data-handle="(g\d)"/g)].map((x) => x[1]);
  assert.deepEqual(tiles(), ["g4", "g3", "g6"]);
  assert.deepEqual(cardOf(cards, "stile").map((t) => (t.innerHTML.match(/class="cq-swap cq-st-swap" data-act="swap" data-slot="(\d)"/) || [])[1]), ["0", "1", "2"]);
  C.swap(1, G(4));
  C.swap(1, G(7));
  C.swap(5, G(2));
  assert.deepEqual(tiles(), ["g4", "g3", "g6"], "no duplicate, nothing outside eligibleIds, no slot past the set");
  C.swap(1, G(2));
  assert.deepEqual(tiles(), ["g4", "g2", "g6"], "the swap keeps its slot");
  assert.deepEqual([...C.state().setPack], [4, 2, 6].map(G));
  await C.bundle();
  assert.equal(ctx.location.href, "/sv-se/products/set6?compass_bundle=104,102,106");
  C.back();
  C.next();
  assert.deepEqual(tiles(), ["g4", "g3", "g6"], "a new result starts from the ranking");
});
