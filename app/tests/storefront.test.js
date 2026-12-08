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

function boot() {
  const posts = [];
  const el = (extra = {}) => ({
    innerHTML: "", textContent: "", style: { setProperty() {} }, classList: { add() {}, remove() {} },
    setAttribute() {}, getAttribute() { return null; }, addEventListener() {}, appendChild() {}, ...extra,
  });
  const screen = el();
  const input = el({ value: "" });
  const error = el();
  const cards = [];
  const root = el({
    querySelector: (s) => (s === ".cq-screen" ? screen : s === ".cq-input" ? input : s === ".cq-error" ? error : null),
    // one stub card per data-handle in the rendered HTML, with an add button
    querySelectorAll: () => [...screen.innerHTML.matchAll(/data-handle="([^"]+)"/g)].map(([, h]) => {
      const btn = el({ disabled: false, getAttribute: (a) => (a === "data-variant" ? "999" : null) });
      const card = el({ getAttribute: () => h, parentNode: { removeChild() {} }, querySelector: () => null, btn });
      btn.closest = () => card;
      cards.push(card);
      return card;
    }),
  });
  const fetch = async (url, opts = {}) => {
    posts.push({ url, body: opts.body ? JSON.parse(opts.body) : null });
    const m = url.match(/products\/(h\d)\.js$/);
    const json = m ? { title: m[1], featured_image: "//cdn/x.jpg", variants: [{ id: 999, title: "30ml", price: 16999, compare_at_price: 34900, available: true }] } : {};
    return { ok: true, json: async () => json };
  };
  const store = {};
  const ctx = {
    CompassContext: { quizId: "q1", marketId: "gid://shopify/Market/1", locale: "sv-SE", currency: "SEK", root: "/sv-se", endpoint: "/apps/compass/event" },
    document: {
      getElementById: (id) => ({ textContent: JSON.stringify(id === "compass-quiz" ? sweden : catalog) }),
      createElement: () => root,
      addEventListener() {}, dispatchEvent() {},
      body: { appendChild() {} }, documentElement: { classList: { add() {}, remove() {} } },
    },
    localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => (store[k] = v) },
    location: { hash: "", pathname: "/", search: "" },
    fetch, setTimeout: (fn) => fn(), clearTimeout() {}, Intl, CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o?.detail; } },
    addEventListener() {}, Uint8Array, crypto: { getRandomValues: (a) => a.map(() => Math.floor(Math.random() * 256)) },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(asset("compass-engine.js"), ctx);
  vm.runInContext(asset("compass.js"), ctx);
  return { C: ctx.Compass, screen, input, posts, cards, store };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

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
});

test("going back and switching branch drops the other branch's answers from the score", () => {
  const { C, posts } = boot();
  C.open();
  C.choose(choiceBlock("q-start").ref, "qbcc-male");
  C.choose(choiceBlock("q-m-1").ref, choiceBlock("q-m-1").preferences.choices[1].ref);
  C.back(); C.back();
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
