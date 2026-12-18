/*
 * Compass storefront renderer. ES5-ish, zero deps. All quiz logic lives in compass-engine.js;
 * this file draws screens, handles input, fetches products and reports progress.
 *
 * Opens on any link ending in #quiz (or the #quiz hash on load). Full-screen overlay.
 * Data: #compass-quiz, #compass-catalog (from the shop metafield) and window.CompassContext (embed).
 * Several quizzes per page: #compass-links = [{ handle, id, src, hash, retry? }] (quizzes with their own handle).
 * #quiz-<handle> opens one, #quiz-<handle>=<link> starts a fresh run with the first question answered by the choice whose
 * `link` is <link> (#quiz=<link> = the same for the market quiz). A quiz given as { src } is fetched when it opens, from
 * Shopify's CDN or the store's own domain (never the app server); an inline definition (today's shape) renders directly.
 * Progress is posted to the app proxy fire-and-forget: if the app server is down the quiz still works.
 * window.Compass = { open(handle?, link?), close, choose, next, back, retake, state } (used by tests and theme code).
 *
 * Bundle hand-off: the results' bundle button opens the linked bundle product with ?compass_bundle=<product ids>;
 * prefillBundle() below preselects them in the theme's bundle builder (Alpine store "bundleBuilder") and fires
 * "compass:bundle-prefill" { ids } for themes with another builder.
 */
(function prefillBundle() {
  var raw;
  try { raw = new URLSearchParams(window.location.search).get("compass_bundle"); } catch (e) { return; }
  if (!raw) return;
  var ids = [];
  raw.split(",").forEach(function (x) {
    var n = parseInt(x, 10);
    if (n > 0 && ids.indexOf(n) === -1 && ids.length < 12) ids.push(n);
  });
  if (!ids.length) return;
  // compass_checkout=1: the visitor tapped "Check out now" on the results, so a full set goes on to checkout.
  var checkout = /(^|[?&])compass_checkout=1(&|$)/.test(window.location.search);
  try { document.dispatchEvent(new CustomEvent("compass:bundle-prefill", { detail: { ids: ids, checkout: checkout } })); } catch (e) {}
  var waited = 0;
  var timer = setInterval(function () {
    waited += 100;
    var store = null;
    try { store = window.Alpine && window.Alpine.store && window.Alpine.store("bundleBuilder"); } catch (e) {}
    if (store && store.availableProducts && store.availableProducts.length && store.selectedProducts) {
      clearInterval(timer);
      // Push the products straight in. Never call the theme's add/remove helper: on the last free slot it adds the
      // bundle to the cart and redirects to checkout, without the visitor tapping anything.
      var cap = Number(store.bundleSize || store.maxProducts || store.bundleLength) || 0;
      ids.forEach(function (id) {
        if (cap && store.selectedProducts.length >= cap) return;
        var already = store.selectedProducts.some(function (p) { return Number(p.id) === id; });
        var product = store.availableProducts.filter(function (p) { return Number(p.id) === id; })[0];
        if (product && !already) store.selectedProducts.push(product);
      });
      if (checkout && cap && store.selectedProducts.length === cap && typeof store.doATCandCheckout === "function") toCheckout(store);
    } else if (waited >= 10000) clearInterval(timer);
  }, 100);

  // The builder's own "add the set to the cart" step (it may open its cart drawer), then checkout once the set is in.
  function toCheckout(store) {
    store.doATCandCheckout();
    var t = 0;
    var watch = setInterval(function () {
      t += 100;
      if (store.cartError || t >= 15000) return clearInterval(watch);
      if (!store.addingToCart && !store.selectedProducts.length) {
        clearInterval(watch);
        window.location.href = "/checkout";
      }
    }, 100);
  }
})();

(function () {
  var ctx = window.CompassContext;
  var E = window.CompassEngine;
  if (!ctx || !E) return;
  var readJson = function (id) {
    try { var el = document.getElementById(id); return el ? JSON.parse(el.textContent) : null; } catch (e) { return null; }
  };
  var isDef = function (d) { return !!(d && Array.isArray(d.questions) && d.questions.length); };
  // A quiz file is fetched only from Shopify's CDN or a same-origin path ("/\x" and "//x" would leave the store).
  var srcOk = function (s) { return typeof s === "string" && (/^https:\/\/cdn\.shopify\.com\/s\/files\//.test(s) || /^\/(?![\/\\])/.test(s)); };
  var market = readJson("compass-quiz"), marketCatalog = readJson("compass-catalog") || {};
  var HANDLE = /^[a-z0-9][a-z0-9-]{0,40}$/;
  var links = readJson("compass-links");
  links = (Array.isArray(links) ? links : []).filter(function (l) { return l && HANDLE.test(l.handle || "") && typeof l.id === "string" && srcOk(l.src); });
  var hasMarket = ctx.quizId != null && (isDef(market) || !!(market && srcOk(market.src)));
  if (!hasMarket && !links.length) return;

  var ROOT = (ctx.root || "/").replace(/\/?$/, "/");
  // The open quiz (one at a time). use(inst) points these at a quiz; everything below reads them.
  var quiz, catalog, QID, KEY, DESIGN, SKIN, SCENTS;
  var DEFAULTS = {
    next: "Next", x_complete: "{{percent}}% complete", add_to_cart: "Add to cart", sold_out: "Sold out",
    retake_quiz: "Retake quiz", proceed_to_cart: "Continue to cart", bundle_cta: "Get all {{count}} in the bundle", proceed_to_checkout: "Proceed to checkout",
    count_in_cart: "{{count}} in cart", ada_previous_question: "Previous question", select_variant: "Select variant",
    back: "Back", x_of_y: "{{current}} / {{total}}",
    // design.skin + cards.bundle.offer screens
    picked_count: "{{count}} of {{max}} picked", skip_question: "Skip this question",
    analyzing_title: "Finding your perfect match", analyzing_body: "Matching your answers against every scent in our collection.",
    analyzing_done_title: "We found your perfect match", analyzing_done_body: "Your match and your set are ready, with a deal reserved for you.",
    analyzing_cta: "Reveal my match",
    match_eyebrow: "Your perfect match", best_match: "Best match", match_pct: "{{percent}}% match",
    offer_label: "Your set", offer_value: "{{count}} bottles picked for you", you_save: "You save {{amount}}",
    perk_shipping: "Free shipping", perk_guarantee: "60-day money-back", perk_guarantee_note: "guarantee",
    perk_gift: "Free mystery gift", perk_gift_note: "in your order",
    reserved_for: "Reserved for", checkout_now: "Check out now",
    timer_note: "Your set is reserved while the timer runs.", timer_note_gift: "Your set and your free mystery gift are reserved while the timer runs.",
    timer_done: "Check out now to lock in your set.", timer_done_gift: "Check out now to lock in your set and your free mystery gift.",
    pack_title: "Your {{count}} picks", pack_title_signature: "Your signature set", pack_sub: "Tap Swap on any bottle to choose another one.",
    swap: "Swap", picker_title: "Swap {{title}}", picker_sub: "Pick any product to put in its place.", picker_search: "Search",
    picker_matches: "Your matches", picker_empty: "Nothing found.", in_set: "{{title}} is in your set", close: "Close",
    // quiz.scents (Inspired by box, notes, the best match's "why" line)
    inspired_by: "Inspired by", notes_top: "Top", notes_heart: "Heart", notes_base: "Base", and: "and",
    why_feel: "You want to feel {{feel}}, and {{trait}}.", why_proof: "{{title}} gets you there: {{notes}} that keep you {{vibe}}{{occ}}.",
    why_occ: ", made for {{occ}}", why_picked: "And it carries the {{notes}} you picked.",
    // cards.bundle.offer.layout "set" (copy without a safe default stays empty, and its element is left out)
    profile_pill: "{{pills}}", scent_no: "No. {{no}}", view_product: "Read more", add_short: "Add", view_short: "View",
    match_pct_short: "{{percent}}%", save_pct: "Save {{percent}}%", ends_in: "Offer ends in",
    unit_d: "Days", unit_h: "Hrs", unit_m: "Min", unit_s: "Sec", set_cta: "Get the set", terms_link: "Terms", more_title: "More matches",
    // def.reviews (reviews carousel)
    reviews_title: "What customers say", reviews_summary: "{{rating}} out of 5 · {{count}} reviews",
  };
  var PLACEHOLDER = "Type your question text here"; // RevenueHunt's default text block, left in by mistake on live quizzes
  var root, state, prog;
  var analyzing = false; // the "analyzing" screen between the last answer and the results (skin only, never stored)
  var RAF = window.requestAnimationFrame ? function (f) { return window.requestAnimationFrame(f); } : null;

  // ---- instances: one per quiz id (definition, catalog, run state, overlay element) ----
  var insts = {}, cur = null;
  function instance(id, def, cat) {
    return insts[id] || (insts[id] = { id: id, quiz: def, catalog: cat && typeof cat === "object" ? cat : {}, state: null, root: null, prog: false });
  }
  function use(inst) {
    if (cur === inst) return;
    if (cur) { cur.state = state; cur.root = root; cur.prog = prog; }
    cur = inst;
    quiz = inst.quiz; catalog = inst.catalog; QID = inst.id; KEY = "compass:" + QID;
    // design.skin: a complete look shipped with the extension (compass.css .cq-skin-<name>), off for imported quizzes.
    DESIGN = quiz.design || {};
    SKIN = typeof DESIGN.skin === "string" && /^[a-z0-9-]+$/.test(DESIGN.skin) ? DESIGN.skin : "";
    SCENTS = {};
    (Array.isArray(quiz.scents) ? quiz.scents : []).forEach(function (s) { if (s && typeof s.id === "string") SCENTS[s.id] = s; });
    root = inst.root; state = inst.state; prog = inst.prog;
    analyzing = false; matchMap = null; shown = []; picker = null;
  }
  if (isDef(market)) instance(ctx.quizId, market, marketCatalog);

  // content[k] = { value, blank?, variants?: [{ when: rule, value?, blank? }] }: the first variant whose rule is met on this
  // path wins; blank = "" (the element is left out). Then value, then the English default.
  function T(k, vars) {
    var c = quiz.content && quiz.content[k];
    var s = null;
    if (c && Array.isArray(c.variants) && state) {
      var answers = pathAnswers(), sc = null;
      for (var i = 0; i < c.variants.length && s === null; i++) {
        var x = c.variants[i];
        if (!x || !x.when || !(x.blank === true || typeof x.value === "string")) continue;
        if (E.ruleMet(x.when, answers, sc || (sc = E.score(quiz, answers)))) s = x.blank === true ? "" : x.value;
      }
    }
    if (s === null) s = c && c.blank === true ? "" : (c && c.value) || DEFAULTS[k] || "";
    for (var v in vars || {}) s = s.split("{{" + v + "}}").join(vars[v]);
    return s;
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function rich(html) {
    // Merchant-authored HTML from their own admin; empty editor output renders nothing.
    var plain = String(html || "").replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim();
    return plain && plain !== PLACEHOLDER ? html : "";
  }
  // whole: a round amount without decimals ("540 kr"), as the set results show prices.
  function money(cents, whole) {
    var w = !!whole && cents % 100 === 0;
    var opts = { style: "currency", currency: ctx.currency };
    if (w) { opts.minimumFractionDigits = 0; opts.maximumFractionDigits = 0; }
    try {
      return new Intl.NumberFormat(ctx.locale, opts).format(cents / 100);
    } catch (e) {
      return (cents / 100).toFixed(w ? 0 : 2) + " " + (ctx.currency || "");
    }
  }
  function rid() {
    var a = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789", s = "";
    var r = window.crypto && crypto.getRandomValues ? crypto.getRandomValues(new Uint8Array(16)) : null;
    for (var i = 0; i < 16; i++) s += a[(r ? r[i] : Math.floor(Math.random() * 256)) % a.length];
    return s;
  }
  function question(ref) {
    for (var i = 0; i < quiz.questions.length; i++) if (quiz.questions[i].ref === ref) return quiz.questions[i];
    return null;
  }
  function choiceBlock(q) {
    for (var i = 0; i < q.blocks.length; i++) if (q.blocks[i].preferences && q.blocks[i].preferences.choices) return q.blocks[i];
    return null;
  }
  // RevenueHunt: { type: "input", preferences: { type: "email" } }
  function isEmail(b) {
    return b.type === "email" || (b.type === "input" && b.preferences && b.preferences.type === "email");
  }
  function emailBlock(q) {
    for (var i = 0; i < q.blocks.length; i++) if (isEmail(q.blocks[i])) return q.blocks[i];
    return null;
  }

  // ---- state (localStorage: resume + show last results, like RevenueHunt's saveQuizProgress) ----
  function fresh() {
    return { id: rid(), path: [quiz.questions[0].ref], answers: {}, email: "", consent: false, completed: false, recommended: [] };
  }
  // #quiz…=<link>: a new run with the first question answered by the choice carrying that `link` (null = no such choice).
  function linked(link) {
    var q = quiz.questions[0], b = choiceBlock(q);
    var c = b && (b.preferences.choices || []).filter(function (x) { return x && x.link === link; })[0];
    if (!c) return null;
    var st = fresh();
    st.answers[b.ref] = [c.ref];
    var dest = E.next(quiz, q.ref, st.answers);
    if (dest !== E.RESULTS) st.path.push(dest);
    return st;
  }
  // Builder preview (admin): never touches localStorage or the proxy, starts at the question being edited.
  var PREVIEW = !!ctx.preview;
  function load() {
    if (PREVIEW) {
      var st = fresh();
      if (ctx.startRef === E.RESULTS) {
        // Sample answers count only on the path, so put every question on it.
        st.completed = true;
        st.answers = ctx.answers || {};
        st.path = quiz.questions.map(function (q) { return q.ref; });
      }
      else if (ctx.startRef && question(ctx.startRef)) st.path = [ctx.startRef];
      return st;
    }
    try {
      var s = JSON.parse(localStorage.getItem(KEY));
      if (s && s.id && s.path && s.path.length && question(s.path[s.path.length - 1])) return s;
    } catch (e) {}
    return fresh();
  }
  function save() {
    if (PREVIEW) return;
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {}
  }
  // Only answers on the current path count (going back and switching branch must not keep the other branch's score).
  function pathAnswers() {
    var out = {};
    state.path.forEach(function (ref) {
      var b = choiceBlock(question(ref));
      if (b && state.answers[b.ref]) out[b.ref] = state.answers[b.ref];
    });
    return out;
  }
  // Marketing consent counts only when the box was ticked on an email step of the current path.
  function consented() {
    return state.consent === true && state.path.some(function (ref) {
      var b = question(ref) && emailBlock(question(ref));
      return !!(b && b.preferences && b.preferences.consentLabel);
    });
  }
  function report() {
    if (PREVIEW) return;
    var answers = pathAnswers();
    var s = E.score(quiz, answers);
    var body = {
      id: state.id, quizId: QID, marketId: ctx.marketId, path: state.path, answers: answers,
      scores: s.scores, tags: s.tags, email: state.email, consent: consented(), completed: state.completed, recommended: state.recommended, carted: !!state.carted,
    };
    try {
      fetch(ctx.endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), keepalive: true })
        .catch(function () {});
    } catch (e) {}
  }

  // ---- views ----
  function viewBlock(q, b) {
    var p = b.preferences || {};
    if (b.type === "heading" || b.type === "text") {
      var h = rich(p.content);
      var cls = b.type === "heading" ? "cq-heading cq-size-" + (p.headingSize || "medium") : "cq-text";
      return h ? '<div class="' + cls + " cq-align-" + (p.headingAlignment || p.textAlignment || "center") + '">' + h + "</div>" : "";
    }
    // Compass extension: a photo under the question title.
    if (b.type === "image") return p.imageUrl ? '<img class="cq-q-img" src="' + esc(p.imageUrl) + '" alt="' + esc(p.imageAltText) + '">' : "";
    if (b.type === "reviews") return viewReviews(false);
    if (p.choices && SKIN) return viewChoicesSkin(b, p);
    if (p.choices) {
      var picked = state.answers[b.ref] || [];
      var pic = p.type === "picture_choice";
      return '<div class="cq-choices ' + (pic ? "cq-pictures" : "cq-list") + '" role="group">' +
        p.choices.map(function (c) {
          var on = picked.indexOf(c.ref) !== -1;
          return '<button type="button" class="cq-choice' + (on ? " is-on" : "") + '" aria-pressed="' + on + '" data-act="choose" data-block="' +
            esc(b.ref) + '" data-choice="' + esc(c.ref) + '">' +
            (pic && c.imageUrl ? '<img class="cq-img" src="' + esc(c.imageUrl) + '" alt="' + esc(c.imageAltText || c.label) + '" loading="lazy">' : "") +
            '<span class="cq-choice-row"><span class="cq-radio' + (p.multipleSelection ? " cq-check" : "") + '"></span><span>' + esc(c.label) + "</span></span></button>";
        }).join("") + "</div>";
    }
    if (isEmail(b)) {
      // preferences.consentLabel: an unticked marketing-consent box under the input (Compass extension).
      return '<input class="cq-input" type="email" autocomplete="email" data-act="email" placeholder="' + esc(p.inputPlaceholder) +
        '" value="' + esc(state.email) + '">' +
        (p.consentLabel ? '<label class="cq-consent"><input type="checkbox" class="cq-consent-box"' + (state.consent ? " checked" : "") + "><span>" +
          esc(p.consentLabel) + "</span></label>" : "");
    }
    return ""; // button blocks: one Next button is rendered per question when needed
  }

  // ---- reviews carousel (def.reviews = { rating, count, items: [{ stars, text, name }] }, a Compass extension) ----
  function reviewItems() {
    var r = quiz.reviews;
    return (r && Array.isArray(r.items) ? r.items : []).filter(function (x) {
      return x && typeof x.text === "string" && x.text.trim() && typeof x.stars === "number" && x.stars % 1 === 0 && x.stars >= 1 && x.stars <= 5;
    });
  }
  function fmt(n, opts) {
    try { return new Intl.NumberFormat(ctx.locale, opts).format(n); } catch (e) { return opts ? n.toFixed(1) : String(n); }
  }
  // Cards scroll right to left; the second copy (aria-hidden) closes the loop, so screen readers hear each review once.
  function viewReviews(withTitle) {
    var items = reviewItems();
    if (!items.length) return "";
    var r = quiz.reviews, title = withTitle ? T("reviews_title") : "";
    var rated = typeof r.rating === "number" && r.rating > 0 && r.rating <= 5 && typeof r.count === "number" && r.count > 0 && r.count % 1 === 0;
    var sum = rated ? T("reviews_summary", { rating: fmt(r.rating, { minimumFractionDigits: 1, maximumFractionDigits: 1 }), count: fmt(r.count) }) : "";
    var loop = items;
    while (loop.length * 252 < 1000) loop = loop.concat(items); // one copy must outrun the strip, or a gap scrolls through
    var cards = function (copy) {
      return loop.map(function (x, i) {
        return '<figure class="cq-rv"' + (copy || i >= items.length ? ' aria-hidden="true"' : "") + '><span class="cq-rv-stars" aria-label="' + x.stars + '/5" role="img">' +
          new Array(x.stars + 1).join("★") + '</span><blockquote class="cq-rv-text">' + esc(x.text) + "</blockquote>" +
          (typeof x.name === "string" && x.name.trim() ? '<figcaption class="cq-rv-name">' + esc(x.name) + "</figcaption>" : "") + "</figure>";
      }).join("");
    };
    // Focusable so keyboard users can pause it (:focus-within), like hover does.
    return '<section class="cq-reviews">' + (title ? '<h2 class="cq-h2 cq-reviews-h">' + esc(title) + "</h2>" : "") +
      (sum ? '<p class="cq-reviews-sum"><span aria-hidden="true">★</span> ' + esc(sum) + "</p>" : "") +
      '<div class="cq-marquee" tabindex="0" role="region" aria-label="' + esc(title || sum || DEFAULTS.reviews_title) + '">' +
      '<div class="cq-marquee-track" style="--cq-dur:' + loop.length * 6 + 's">' + cards(false) + cards(true) + "</div></div></section>";
  }

  // Skin: multi-select = pill chips (the rest fade at the maximum); one-pick = cards with title, description and,
  // on wide screens, a longer line (choice.description / choice.body, Compass extensions). 5+ pictures = a row of tiles.
  // choice.asLink (Compass extension, e.g. "Don't know"): drawn after the options as a text link, not as an option.
  var mainChoices = function (p) { return p.choices.filter(function (c) { return c && !c.asLink; }); };
  function choiceKind(p) {
    if (p.multipleSelection) return "chips";
    if (p.type !== "picture_choice") return "text";
    return mainChoices(p).length > 4 ? "tiles" : "pics";
  }
  // maxSelected 1 chips swap the pick on tap, so none is ever disabled.
  var chipCap = function (p) { return p.maxSelected === 1 ? Infinity : p.maxSelected || 99; };
  var chipFind = { all: false, q: "" }; // search box + "show all" of the chips question on screen
  function viewChoicesSkin(b, p) {
    var picked = state.answers[b.ref] || [];
    var kind = choiceKind(p);
    var attrs = function (c, on) {
      return ' aria-pressed="' + on + '" data-act="choose" data-block="' + esc(b.ref) + '" data-choice="' + esc(c.ref) + '"';
    };
    var asLinks = p.choices.filter(function (c) { return c && c.asLink; }).map(function (c) {
      var on = picked.indexOf(c.ref) !== -1;
      return '<button type="button" class="cq-link cq-aslink' + (on ? " is-on" : "") + '"' + attrs(c, on) + ">" + esc(c.label) + "</button>";
    }).join("");
    if (kind === "chips") {
      // Block preferences searchPlaceholder / initialCount / moreLabel / emptyText (Compass extension): a long list
      // (e.g. every perfume) shows its first N chips, a "show all" link and a search over label + description.
      var full = picked.length >= chipCap(p), n = Number(p.initialCount) || 0;
      var list = mainChoices(p);
      return (p.searchPlaceholder ? '<input type="search" class="cq-chip-search" data-act="chip-search" autocomplete="off" placeholder="' +
          esc(p.searchPlaceholder) + '" aria-label="' + esc(p.searchPlaceholder) + '">' : "") +
        '<div class="cq-chips" role="group">' + list.map(function (c, i) {
          var on = picked.indexOf(c.ref) !== -1;
          return '<button type="button" class="cq-chip"' + attrs(c, on) + ' data-i="' + i + '" data-s="' + esc((c.label + " " + (c.description || "")).toLowerCase()) + '"' +
            (!on && full ? " disabled" : "") + (n && i >= n && !on ? " hidden" : "") + ">" + esc(c.label) +
            (c.description ? " <small>" + esc(c.description) + "</small>" : "") + "</button>";
        }).join("") + "</div>" +
        (p.emptyText ? '<p class="cq-chip-empty" hidden>' + esc(p.emptyText) + "</p>" : "") +
        (n && list.length > n && p.moreLabel ? '<button type="button" class="cq-link cq-chip-more" data-act="chip-more">' + esc(p.moreLabel) + "</button>" : "") + asLinks;
    }
    return '<div class="cq-choices cq-k-' + kind + '" role="group">' + mainChoices(p).map(function (c) {
      var on = picked.indexOf(c.ref) !== -1;
      return '<button type="button" class="cq-choice' + (on ? " is-on" : "") + '"' + attrs(c, on) + ">" +
        (c.imageUrl && kind !== "text" ? '<img class="cq-img" src="' + esc(c.imageUrl) + '" alt="" loading="eager">' : "") +
        '<span class="cq-choice-text"><strong class="cq-choice-title">' + esc(c.label) + "</strong>" +
        (c.description ? '<span class="cq-choice-desc">' + esc(c.description) + "</span>" : "") +
        (c.body ? '<span class="cq-choice-body">' + esc(c.body) + "</span>" : "") + "</span></button>";
    }).join("") + "</div>" + asLinks;
  }
  // Applies the search box / "show all" to the chips on screen (no re-render: picks stay as they are).
  function findChips() {
    var b = choiceBlock(question(state.path[state.path.length - 1]));
    if (!b || !root.querySelectorAll) return;
    var p = b.preferences, n = Number(p.initialCount) || 0, q = chipFind.q, hits = 0, total = 0;
    Array.prototype.forEach.call(root.querySelectorAll(".cq-chip"), function (c) {
      total++;
      var hit = !q || String(c.getAttribute("data-s") || "").indexOf(q) !== -1;
      if (hit) hits++;
      c.hidden = !hit || (!q && !chipFind.all && n > 0 && Number(c.getAttribute("data-i")) >= n && c.getAttribute("aria-pressed") !== "true");
    });
    var more = root.querySelector(".cq-chip-more"), empty = root.querySelector(".cq-chip-empty");
    if (more) more.hidden = !!(q || chipFind.all || total <= n);
    if (empty) empty.hidden = hits > 0;
  }

  function needsNext(q) {
    var b = choiceBlock(q);
    return !b || !!b.preferences.multipleSelection || !!emailBlock(q);
  }
  // q.preferences.autoMs (Compass extension): the screen moves on by itself after that long (500..10000 ms), no Next button.
  function autoMs(q) {
    var ms = q && q.preferences && q.preferences.autoMs;
    if (!q || choiceBlock(q) || emailBlock(q)) return 0; // a screen with something to answer never moves on by itself
    return typeof ms === "number" && ms > 0 && ms < Infinity ? Math.min(10000, Math.max(500, ms)) : 0;
  }

  // Top row on every screen: back (changes the last answer, also from the results page) and, on questions, progress.
  var CHEVRON = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>';
  function viewTop(withProgress) {
    if (SKIN) {
      // Skin header: round back button, logo in the middle, "3 of 9" pill (hidden on the first question).
      var done = state.path.length - 1;
      var canBack = !analyzing && (state.completed || done > 0);
      return '<div class="cq-top cq-head">' +
        (canBack ? '<button type="button" class="cq-back" data-act="back" aria-label="' + esc(T("ada_previous_question")) + '">' + CHEVRON + "</button>" : "<span></span>") +
        (DESIGN.logoText ? '<a class="cq-logo" href="' + esc(ROOT) + '">' + esc(DESIGN.logoText) + "</a>" : "<span></span>") +
        (withProgress && done > 0
          ? '<span class="cq-step">' + esc(T("x_of_y", { current: done + 1, total: done + E.remaining(quiz, state.path, pathAnswers()) })) + "</span>"
          : "<span></span>") + "</div>";
    }
    var backBtn = state.completed || state.path.length > 1
      ? '<button type="button" class="cq-back" data-act="back" aria-label="' + esc(T("ada_previous_question")) + '">&#8592; ' + esc(T("back")) + "</button>"
      : "<span></span>";
    var prog = "";
    if (withProgress) {
      var done = state.path.length - 1;
      var total = done + E.remaining(quiz, state.path, pathAnswers());
      var pct = Math.round((done / total) * 100);
      prog = '<div class="cq-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '" aria-label="' +
        esc(T("x_complete", { percent: pct })) + '"><span class="cq-step">' + esc(T("x_of_y", { current: done + 1, total: total })) + "</span>" +
        '<div class="cq-track"><div class="cq-fill" style="width:' + Math.max(pct, 3) + '%"></div></div></div>';
    }
    return '<div class="cq-top">' + backBtn + prog + "</div>";
  }

  function viewQuestion() {
    var ref = state.path[state.path.length - 1];
    var q = question(ref);
    var btn = null;
    q.blocks.forEach(function (b) { if (b.type === "button") btn = b.preferences && b.preferences.content; });
    var cb = choiceBlock(q), kind = cb ? choiceKind(cb.preferences) : "";
    var chips = SKIN && kind === "chips";
    var n = chips && (state.answers[cb.ref] || []).length;
    chipFind = { all: false, q: "" };
    var nextBtn = '<button type="button" class="cq-btn cq-next" data-act="next"' + (chips && !n ? " hidden" : "") + '>' + esc(btn || T("next")) + "</button>";
    var actions = needsNext(q) && !autoMs(q) ? nextBtn : "";
    if (chips) {
      // Count of picks, Continue once something is picked, and a skip link when the question is optional.
      var p = cb.preferences;
      actions = '<div class="cq-actions"><p class="cq-count">' + (n ? esc(T("picked_count", { count: n, max: p.maxSelected || "" })) : "") + "</p>" +
        nextBtn +
        (p.optional ? '<button type="button" class="cq-link" data-act="skip">' + esc(p.skipLabel || T("skip_question")) + "</button>" : "") + "</div>";
    }
    var eb = emailBlock(q);
    // Email block skipLabel (Compass extension): a link that drops the email and consent and moves on.
    if (eb && eb.preferences && eb.preferences.skipLabel) {
      actions = '<div class="cq-actions">' + actions + '<button type="button" class="cq-link" data-act="skip-email">' + esc(eb.preferences.skipLabel) + "</button></div>";
    }
    return viewTop(true) + '<div class="cq-body"><div class="cq-question' + (SKIN && kind ? " cq-q-" + kind : "") + '">' +
      q.blocks.map(function (b) { return viewBlock(q, b); }).join("") +
      '<div class="cq-error" role="alert"></div>' + actions +
      "</div></div>";
  }

  // ---- analyzing screen (skin, results[0].preferences.analyzing = { imageUrl, ms }) ----
  function analyzingPrefs() {
    var page = resultsPage();
    return SKIN && RAF && page && page.preferences && page.preferences.analyzing ? page.preferences.analyzing : null;
  }
  function viewAnalyzing() {
    var a = analyzingPrefs();
    return viewTop(false) + '<div class="cq-body"><div class="cq-analyzing">' +
      (a.imageUrl ? '<div class="cq-an-media"><img src="' + esc(a.imageUrl) + '" alt=""></div>' : "") +
      '<div class="cq-an-text"><strong class="cq-an-pct">0%</strong><span class="cq-an-bar"><span class="cq-an-fill"></span></span>' +
      '<h2 class="cq-title">' + esc(T("analyzing_title")) + '</h2><p class="cq-sub">' + esc(T("analyzing_body")) + "</p>" +
      '<button type="button" class="cq-btn cq-primary cq-an-cta" data-act="reveal" hidden>' + esc(T("analyzing_cta")) + "</button></div></div></div>";
  }
  function runAnalyzing() {
    var ms = Number(analyzingPrefs().ms) || 5000, t0 = Date.now();
    var q = function (s) { return root.querySelector(s); };
    var tick = function () {
      var pct = q(".cq-an-pct"), fill = q(".cq-an-fill");
      if (!analyzing || !pct || !fill) return;
      var p = Math.min(1, (Date.now() - t0) / ms);
      pct.textContent = Math.round(p * 100) + "%";
      fill.style.width = p * 100 + "%";
      if (p < 1) return RAF(tick);
      if (analyzingPrefs().auto) return reveal(); // analyzing.auto: straight to the results, no "done" screen
      q(".cq-analyzing .cq-title").textContent = T("analyzing_done_title");
      q(".cq-analyzing .cq-sub").textContent = T("analyzing_done_body");
      var cta = q(".cq-an-cta");
      cta.hidden = false;
      cta.focus();
    };
    RAF(tick);
  }
  function reveal() {
    analyzing = false;
    render();
  }

  function resultsPage() {
    return quiz.results && quiz.results[0];
  }

  function viewResults() {
    if (setOn()) return viewSetResults();
    if (offerOn()) return viewOfferResults();
    var page = resultsPage() || { sections: [], preferences: {} };
    var prefs = page.preferences || {};
    var slotIdx = 0;
    var slots = recommend().slots;
    shown = [];
    var html = viewTop(false) + '<div class="cq-body"><div class="cq-results">';
    var answers = pathAnswers();
    page.sections.forEach(function (s) {
      if (!E.showSection(quiz, s, answers)) {
        // Hidden section: its slots still occupy positions in recommend()'s list, keep the index aligned.
        s.blocks.forEach(function (b) { if (b.type === "slots") slotIdx += ((b.preferences && b.preferences.slots) || []).length; });
        return;
      }
      s.blocks.forEach(function (b) {
        if (b.type !== "slots") return (html += viewBlock(null, b));
        var p = b.preferences || {};
        (p.slots || []).forEach(function (slot) {
          var ids = slots[slotIdx++] || [];
          var head = rich(slot.heading), desc = rich(slot.description);
          html += '<div class="cq-slot">' + (head ? '<div class="cq-heading cq-size-small">' + head + "</div>" : "") +
            (desc ? '<div class="cq-text">' + desc + "</div>" : "") + '<div class="cq-cards">' +
            ids.map(function (gid) {
              var handle = catalog.products && catalog.products[gid];
              if (handle && shown.indexOf(gid) === -1) shown.push(gid);
              return handle ? '<div class="cq-card is-loading" data-handle="' + esc(handle) + '" data-gid="' + esc(gid) + '"></div>' : "";
            }).join("") + "</div></div>";
        });
      });
    });
    var b = bundleOffer();
    if (b && shown.length) {
      html += '<div class="cq-bundle"><button type="button" class="cq-btn cq-primary cq-bundle-btn" data-act="bundle">' +
        esc((b.label || T("bundle_cta")).split("{{count}}").join(String(Math.min(b.max, shown.length)))) + "</button></div>";
    }
    html += "</div></div>";
    if (prefs.showBar !== false) {
      html += '<div class="cq-bar">' +
        (prefs.retakeQuiz !== false ? '<button type="button" class="cq-btn" data-act="retake">&#8634; ' + esc(T("retake_quiz")) + "</button>" : "<span></span>") +
        '<a class="cq-btn cq-primary" href="' + (prefs.proceedTo === "checkout" ? "/checkout" : ROOT + "cart") + '">' +
        esc(T(prefs.proceedTo === "checkout" ? "proceed_to_checkout" : "proceed_to_cart")) + "</a></div>";
    }
    return html;
  }

  function recommend() {
    return E.recommend(quiz, pathAnswers(), catalog);
  }

  function bundleOffer() {
    var b = quiz.cards && quiz.cards.bundle;
    return b && b.handle ? {
      handle: b.handle, max: Number(b.max) || 6, label: b.label || "", offer: b.offer && typeof b.offer === "object" ? b.offer : null,
      eligible: Array.isArray(b.eligibleIds) ? b.eligibleIds : null, // products the bundle builder offers (none given = all)
    } : null;
  }

  // ---- offer results (cards.bundle.offer): best match, the set's price as one deal with a countdown, the set with
  // a swap picker, "Check out now" = bundle page prefilled + checkout. Without an offer the results stay as below. ----
  function offerOn() {
    var b = bundleOffer();
    return !!(b && b.offer && b.offer.layout !== "set");
  }
  function candidates() {
    var out = [];
    E.recommend(quiz, pathAnswers(), catalog, true).slots.forEach(function (s) {
      s.forEach(function (g) { if (out.indexOf(g) === -1 && !gone[g]) out.push(g); });
    });
    return out;
  }
  // The set: the first `max` recommendations, kept in the run state so swaps survive a refresh.
  function pack() {
    var max = bundleOffer().max;
    var p = (state.pack || []).filter(function (g) { return !gone[g] && catalog.products && catalog.products[g]; });
    var fresh = !p.length;
    if (p.length < max) candidates().forEach(function (g) { if (p.length < max && p.indexOf(g) === -1) p.push(g); });
    // A new set reads top-down by match % (highest = best match), like magyx.co; swaps keep their slot.
    if (fresh) {
      var m = E.matches(quiz, pathAnswers()), at = {};
      p.forEach(function (g, i) { at[g] = i; });
      p.sort(function (a, b) { return (m[b] || 0) - (m[a] || 0) || at[a] - at[b]; });
    }
    state.pack = p;
    return p;
  }
  function viewOfferResults() {
    var o = bundleOffer(), page = resultsPage() || { sections: [] };
    var answers = pathAnswers(), prof = "";
    page.sections.forEach(function (s) {
      if (!E.showSection(quiz, s, answers)) return;
      s.blocks.forEach(function (b) { if (b.type !== "slots") prof += viewBlock(null, b); });
    });
    var ids = pack();
    shown = ids.slice();
    matchMap = null;
    var sig = o.offer.signature && E.ruleMet(o.offer.signature, answers, E.score(quiz, answers));
    var slot = function (g, i, view) {
      var h = catalog.products[g];
      return '<div class="' + (view === "best" ? "cq-best" : "cq-pick" + (i === 0 ? " is-best" : "")) + ' is-loading" data-handle="' + esc(h) +
        '" data-gid="' + esc(g) + '" data-slot="' + i + '" data-view="' + view + '"></div>';
    };
    return viewTop(false) + '<div class="cq-body"><div class="cq-results cq-offer">' +
      '<section class="cq-res cq-res--match"><p class="cq-eyebrow">' + esc(T("match_eyebrow")) + '</p><div class="cq-prof">' + prof + "</div>" +
      (ids.length ? slot(ids[0], 0, "best") : "") + "</section>" +
      '<section class="cq-res cq-res--offer">' + viewDeal(o) +
      '<h2 class="cq-h2">' + esc(sig ? T("pack_title_signature") : T("pack_title", { count: ids.length })) + "</h2>" +
      '<p class="cq-sub">' + esc(T("pack_sub")) + '</p><div class="cq-pack">' + ids.map(function (g, i) { return slot(g, i, "pick"); }).join("") + "</div></section>" +
      '<p class="cq-retake"><button type="button" class="cq-link" data-act="retake">' + esc(T("retake_quiz")) + "</button></p></div></div>";
  }

  function productImg(product, w) {
    var variants = product.variants || [];
    var v = variants.filter(function (x) { return x.available; })[0] || variants[0];
    var img = (v && v.featured_image && v.featured_image.src) || product.featured_image || "";
    if (/^(https?:)?\/\//.test(img)) img += (img.indexOf("?") > 0 ? "&" : "?") + "width=" + w; // Shopify CDN resize
    return img;
  }
  var matchMap = null;
  function matchOf(gid) {
    if (!matchMap) matchMap = E.matches(quiz, pathAnswers());
    return matchMap[gid];
  }
  // ---- scent extras (quiz.scents = [{ id, no, inspired: {name, house, image}, notes: {top, heart, base}, vibe, occ, groups }],
  // a Compass extension): the "Inspired by" box, the notes, and the best match's line built from the shopper's own
  // answers (choice.why.feel / choice.why.trait), the way magyx.co writes it. No scents data = cards as before.
  // SCENTS (id → entry) is set by use(). ----
  function answeredChoices() {
    var out = [];
    state.path.forEach(function (ref) {
      var b = choiceBlock(question(ref)), picked = (b && state.answers[b.ref]) || [];
      if (b) (b.preferences.choices || []).forEach(function (c) { if (picked.indexOf(c.ref) > -1) out.push(c); });
    });
    return out;
  }
  function andList(xs) {
    return xs.length < 2 ? xs.join("") : xs.slice(0, -1).join(", ") + " " + T("and") + " " + xs[xs.length - 1];
  }
  var cap1 = function (t) { return t ? t.charAt(0).toUpperCase() + t.slice(1) : ""; };
  function whyLong(s) {
    var feel = "", trait = "", picked = [];
    answeredChoices().forEach(function (c) {
      var w = c.why || {};
      if (w.feel) feel = w.feel;
      if (w.trait) trait = w.trait; // the latest answer leads, like magyx.co
      if ((s.groups || []).indexOf(c.ref) > -1) picked.push(String(c.label || "").replace(/\s*\(.*\)/, "").toLowerCase());
    });
    // One note from each layer (opening, base, heart), skipping the ones the shopper already picked by name.
    var n = s.notes || {}, seen = {}, skip = picked.map(function (p) { return p.split(/[ /]/)[0]; });
    var proof = [(n.top || [])[0], (n.base || [])[0], (n.heart || [])[0]].concat((n.base || []).slice(1), (n.heart || []).slice(1)).filter(function (x) {
      if (!x || seen[x]) return false;
      seen[x] = 1;
      return !skip.some(function (k) { return k && x.toLowerCase().indexOf(k) > -1; });
    }).slice(0, 3);
    var out = [];
    if (feel && trait) out.push(T("why_feel", { feel: feel, trait: trait }));
    else if (trait) out.push(cap1(trait) + ".");
    if (proof.length && s.vibe) out.push(T("why_proof", { title: "No. " + s.no, notes: andList(proof), vibe: s.vibe, occ: s.occ ? T("why_occ", { occ: s.occ }) : "" }));
    if (picked.length) out.push(T("why_picked", { notes: andList(picked) }));
    return out.join(" ");
  }
  function viewInspired(s, lg) {
    var b = s && s.inspired;
    if (!b || !b.name) return "";
    return '<span class="cq-ib' + (lg ? " cq-ib--lg" : "") + '">' +
      (b.image ? '<img src="' + esc(b.image) + '" alt="' + esc(b.name) + '" loading="lazy">' : '<span class="cq-ib-ph" aria-hidden="true"></span>') +
      '<span class="cq-ib-text"><span class="cq-ib-k">' + esc(T("inspired_by")) + "</span><b>" + esc(b.name) + "</b>" +
      (b.house ? '<span class="cq-ib-house">' + esc(b.house) + "</span>" : "") + "</span></span>";
  }
  function viewNotes(s) {
    var n = (s && s.notes) || {};
    var row = function (k, ns) {
      return ns && ns.length ? '<div class="cq-pyr-row"><span>' + esc(T(k)) + "</span><span>" + esc(ns.slice(0, 5).map(cap1).join(", ")) + "</span></div>" : "";
    };
    var rows = row("notes_top", n.top) + row("notes_heart", n.heart) + row("notes_base", n.base);
    return rows ? '<div class="cq-pyr">' + rows + "</div>" : "";
  }
  function viewPick(product, gid, i) {
    var sub = quiz.cards && quiz.cards.subtitles && quiz.cards.subtitles[gid];
    var pct = matchOf(gid);
    var label = i === 0 ? T("best_match") : pct ? T("match_pct", { percent: pct }) : "";
    return '<img src="' + esc(productImg(product, 300)) + '" alt="' + esc(product.title) + '" loading="lazy">' +
      '<div class="cq-pick-info">' + (label ? '<span class="cq-pick-match">' + esc(label) + "</span>" : "") +
      "<strong>" + esc(product.title) + "</strong>" + viewInspired(SCENTS[gid]) + (sub ? '<span class="cq-pick-sub">' + esc(sub) + "</span>" : "") + "</div>" +
      (i > 0 ? '<button type="button" class="cq-swap" data-act="swap" data-slot="' + i + '" aria-label="' + esc(T("swap") + " " + product.title) + '">' + esc(T("swap")) + "</button>" : "");
  }
  function viewBest(product, gid) {
    var sub = quiz.cards && quiz.cards.subtitles && quiz.cards.subtitles[gid];
    var pct = matchOf(gid), s = SCENTS[gid], why = s ? whyLong(s) : "";
    return '<div class="cq-best-media">' + (pct ? '<span class="cq-badge">' + esc(T("match_pct", { percent: pct })) + "</span>" : "") +
      '<img src="' + esc(productImg(product, 600)) + '" alt="' + esc(product.title) + '"></div>' +
      '<div class="cq-best-info"><h3 class="cq-best-title">' + esc(product.title) + "</h3>" + (sub ? '<p class="cq-pick-sub">' + esc(sub) + "</p>" : "") +
      (s ? viewInspired(s, true) + (why ? '<p class="cq-why">' + esc(why) + "</p>" : "") + viewNotes(s) : "") + "</div>";
  }

  // Deal tile. Price and perks fill in once the bundle's price for this market is known (no claim before that).
  function viewDeal(o) {
    var min = Number(o.offer.timerMinutes) || 0;
    return '<div class="cq-timer cq-deal" role="timer"><span class="cq-timer-label">' + esc(T("offer_label")) + "</span>" +
      '<p class="cq-cta-price"><s class="cq-deal-was"></s><strong class="cq-deal-price"></strong></p><span class="cq-deal-save" hidden></span>' +
      '<p class="cq-value-note">' + esc(T("offer_value", { count: o.max })) + '</p><ul class="cq-perks"></ul>' +
      (min ? '<span class="cq-deal-clock"><span class="cq-deal-k">' + esc(T("reserved_for")) + '</span><strong class="cq-timer-clock" aria-hidden="true">' +
        (min < 10 ? "0" : "") + min + ":00.00</strong></span>" : "") +
      '<button type="button" class="cq-btn cq-primary cq-btn--cta" data-act="bundle">' + esc(T("checkout_now")) + "</button>" +
      '<span class="cq-timer-note"></span></div>';
  }
  var ICON = {
    ship: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h11v10H3z"/><path d="M14 9h4l3 3v4h-7"/><circle cx="7" cy="17.5" r="1.8"/><circle cx="17.5" cy="17.5" r="1.8"/></svg>',
    guarantee: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/></svg>',
    gift: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 11h16v10H4z"/><path d="M3 7h18v4H3z"/><path d="M12 7v14"/><path d="M12 7c-1.5-3-5-3.5-5-1.2C7 7 9.5 7 12 7zM12 7c1.5-3 5-3.5 5-1.2C17 7 14.5 7 12 7z"/></svg>',
  };
  // offer.freeShippingFrom / offer.giftFrom = the store's cart goals in this quiz's currency (cents); a perk shows only
  // when the set's price reaches it. offer.guarantee: false hides the money-back tile.
  function perks(o, price) {
    var x = o.offer, out = [];
    var perk = function (icon, title, note) {
      return '<li class="cq-perk">' + ICON[icon] + "<span>" + esc(title) + (note ? "<small>" + esc(note) + "</small>" : "") + "</span></li>";
    };
    var reach = function (from) { return from != null && from !== "" && price >= Number(from); };
    if (reach(x.freeShippingFrom)) out.push(perk("ship", T("perk_shipping")));
    if (x.guarantee !== false) out.push(perk("guarantee", T("perk_guarantee"), T("perk_guarantee_note")));
    if (reach(x.giftFrom)) out.push(perk("gift", T("perk_gift"), T("perk_gift_note")));
    return { html: out.join(""), n: out.length, gift: reach(x.giftFrom) };
  }
  function fillDeal() {
    var o = bundleOffer();
    var el = function (s) { return root.querySelector(s); };
    productJson(o.handle).then(function (p) {
      var v = (p.variants || []).filter(function (x) { return x.available; })[0] || (p.variants || [])[0];
      var price = v ? Number(v.price) : 0;
      var priceEl = el(".cq-deal-price"), list = el(".cq-perks"), note = el(".cq-timer-note");
      if (!priceEl) return; // results closed meanwhile
      if (price) priceEl.textContent = money(price);
      var was = v ? Number(v.compare_at_price) : 0, save = el(".cq-deal-save");
      if (price && was > price) {
        el(".cq-deal-was").textContent = money(was);
        if (save) { save.textContent = T("you_save", { amount: money(was - price) }); save.hidden = false; }
      }
      var pk = perks(o, price);
      if (list) { list.innerHTML = pk.html; list.style.setProperty("--n", String(pk.n)); }
      countdown(pk.gift, note);
    }).catch(function () {
      var list = el(".cq-perks");
      var pk = perks(o, 0);
      if (list) { list.innerHTML = pk.html; list.style.setProperty("--n", String(pk.n)); }
      countdown(false, el(".cq-timer-note"));
    });
  }
  // MM:SS.hh, every frame. The deadline survives refreshes; a fresh one starts once the old one is an hour over.
  function countdown(gift, note) {
    if (note) note.textContent = T(gift ? "timer_note_gift" : "timer_note");
    var min = Number(bundleOffer().offer.timerMinutes) || 0;
    var clock = root.querySelector(".cq-timer-clock");
    if (!min || !clock || !RAF) return;
    var key = "compass:offer:" + QID, end = 0;
    try { end = Number(localStorage.getItem(key)) || 0; } catch (e) {}
    if (!end || Date.now() - end > 3600e3) {
      end = Date.now() + min * 60e3;
      try { localStorage.setItem(key, String(end)); } catch (e) {}
    }
    var tick = function () {
      if (!clock.isConnected) return;
      var left = Math.max(0, end - Date.now());
      clock.textContent = mmss(left);
      if (!left) { if (note) note.textContent = T(gift ? "timer_done_gift" : "timer_done"); return; }
      RAF(tick);
    };
    tick();
  }

  // ---- swap picker: "Your matches" (the ranking past the set) + the offer's collection tabs + search ----
  var info = {}; // gid → { title, image, handle } for picker items
  var picker = null;
  function swapTo(slot, gid) {
    if (setOn()) {
      var s = setParts().set.slice();
      if (!(slot >= 0 && slot < s.length) || s.indexOf(gid) !== -1 || !setOk(gid)) return;
      s[slot] = gid;
      state.setPack = s;
      state.recommended = setRecommended();
      save();
      report();
      render();
      var got = info[gid];
      return toast(T("in_set", { title: got ? got.title : "" }));
    }
    var p = pack();
    if (!(slot > 0 && slot < p.length) || p.indexOf(gid) !== -1 || !catalog.products[gid]) return;
    p[slot] = gid;
    state.pack = p;
    state.recommended = p.slice();
    save();
    report();
    render();
    var it = info[gid];
    toast(T("in_set", { title: it ? it.title : "" }));
  }
  function toast(msg) {
    var t = root.querySelector(".cq-toast");
    if (!t) return;
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toast.t);
    toast.t = setTimeout(function () { t.hidden = true; }, 3200);
  }
  function openPicker(slot) {
    var o = bundleOffer().offer;
    var tabs = [{ id: "", label: T("picker_matches") }].concat(((o.picker && o.picker.tabs) || []).filter(function (t) {
      return t && /^[a-z0-9-]+$/.test(t.collection || "");
    }).map(function (t) { return { id: t.collection, label: t.label || t.collection }; }));
    var cg = (setOn() ? setParts().set : pack())[slot];
    var first = info[cg] || (SCENTS[cg] && SCENTS[cg].name ? { title: SCENTS[cg].name } : null);
    var dlg = document.createElement("dialog");
    dlg.className = "cq-picker";
    dlg.setAttribute("aria-label", T("picker_title", { title: first ? first.title : "" }));
    dlg.innerHTML = '<div class="cq-pk-head"><div><h2 class="cq-h2">' + esc(T("picker_title", { title: first ? first.title : "" })) + '</h2><p class="cq-sub">' +
      esc(T("picker_sub")) + '</p></div><button type="button" class="cq-pk-close" data-act="pick-close" aria-label="' + esc(T("close")) + '">&#215;</button></div>' +
      '<input type="search" class="cq-pk-search" data-act="pick-search" placeholder="' + esc(T("picker_search")) + '" aria-label="' + esc(T("picker_search")) + '">' +
      '<div class="cq-pk-tabs" role="tablist">' + tabs.map(function (t) {
        return '<button type="button" role="tab" class="cq-pk-tab" data-act="pick-tab" data-tab="' + esc(t.id) + '">' + esc(t.label) + "</button>";
      }).join("") + '</div><div class="cq-pk-grid"></div>';
    picker = { slot: slot, tab: "", query: "", dlg: dlg, tabs: tabs, lists: {} };
    dlg.addEventListener("close", function () { if (dlg.parentNode) dlg.parentNode.removeChild(dlg); if (picker && picker.dlg === dlg) picker = null; });
    dlg.addEventListener("click", function (e) { if (e.target === dlg) dlg.close(); });
    root.appendChild(dlg);
    tabList("").then(paintPicker);
    dlg.showModal();
  }
  // A tab's items: gids in the order the store/ranking gives them (fetched once per picker), with what the grid shows.
  function tabList(id) {
    if (picker.lists[id]) return picker.lists[id];
    var job;
    if (!id) {
      var ranked = candidates().filter(function (g) { return !setOn() || setOk(g); }); // the set takes only bundle scents
      job = Promise.all(ranked.slice(0, 24).map(function (g) {
        return productJson(catalog.products[g]).then(function (p) {
          // set results name scents like their tiles (the quiz's scent names), not by product title
          if (!inStock(p)) { gone[g] = true; return null; }
          info[g] = { title: setOn() ? scentName(g, p) : p.title, image: productImg(p, 300), handle: catalog.products[g] };
          return g;
        }, function () { gone[g] = true; return null; });
      })).then(function (a) { return a.filter(Boolean); });
    } else {
      job = fetch(ROOT + "collections/" + encodeURIComponent(id) + "/products.json?limit=250")
        .then(function (r) { if (!r.ok) throw r; return r.json(); })
        .then(function (j) {
          return (j.products || []).filter(inStock).map(function (p) {
            var g = "gid://shopify/Product/" + p.id;
            var src = p.images && p.images[0] && p.images[0].src;
            if (!info[g]) info[g] = { title: setOn() ? scentName(g, p) : p.title, image: src ? src + (src.indexOf("?") > 0 ? "&" : "?") + "width=300" : "", handle: p.handle };
            return g;
          });
        }).catch(function () { return []; });
    }
    return (picker.lists[id] = job);
  }
  function paintPicker() {
    if (!picker) return;
    var dlg = picker.dlg, q = picker.query.trim().toLowerCase();
    Array.prototype.forEach.call(dlg.querySelectorAll(".cq-pk-tab"), function (b) {
      b.setAttribute("aria-selected", String(!q && b.getAttribute("data-tab") === picker.tab));
    });
    var inSet = setOn() ? setParts().set : pack(), excluded = E.recommend(quiz, pathAnswers(), catalog).excluded;
    var ok = function (g) { return catalog.products[g] && !gone[g] && inSet.indexOf(g) === -1 && excluded.indexOf(g) === -1 && info[g] && (!setOn() || setOk(g)); };
    var done = function (items) {
      var grid = dlg.querySelector(".cq-pk-grid");
      grid.innerHTML = items.length ? items.map(function (g) {
        var it = info[g], pct = matchOf(g);
        return '<button type="button" class="cq-pk-item" data-act="pick-choose" data-gid="' + esc(g) + '">' +
          (it.image ? '<img src="' + esc(it.image) + '" alt="" loading="lazy">' : "<span></span>") + '<span class="cq-pk-info">' +
          (pct ? '<span class="cq-pick-match">' + esc(T("match_pct", { percent: pct })) + "</span>" : "") + "<strong>" + esc(it.title) + "</strong>" + viewInspired(SCENTS[g]) + "</span></button>";
      }).join("") : '<p class="cq-sub">' + esc(T("picker_empty")) + "</p>";
    };
    var tab = picker.tab;
    if (!q) return tabList(tab).then(function (a) { if (picker && picker.tab === tab && !picker.query.trim()) done(a.filter(ok)); });
    // Search runs over every tab (each loaded on the first search).
    Promise.all(picker.tabs.map(function (t) { return tabList(t.id); })).then(function (all) {
      if (!picker || picker.query.trim().toLowerCase() !== q) return;
      var seen = [];
      all.forEach(function (a) { a.forEach(function (g) { if (seen.indexOf(g) === -1 && ok(g) && info[g].title.toLowerCase().indexOf(q) !== -1) seen.push(g); }); });
      done(seen);
    });
  }
  function inStock(p) {
    return (p.variants || []).some(function (v) { return v.available; });
  }
  function productJson(handle) {
    return products[handle] || (products[handle] = fetch(ROOT + "products/" + encodeURIComponent(handle) + ".js")
      .then(function (r) { if (!r.ok) throw r; return r.json(); }));
  }

  function viewCard(product, gid) {
    var sub = quiz.cards && quiz.cards.subtitles && quiz.cards.subtitles[gid];
    var variants = product.variants || [];
    var v = variants.filter(function (x) { return x.available; })[0] || variants[0];
    var img = (v && v.featured_image && v.featured_image.src) || product.featured_image || "";
    if (/^(https?:)?\/\//.test(img)) img += (img.indexOf("?") > 0 ? "&" : "?") + "width=600"; // Shopify CDN resize
    return (img ? '<img class="cq-card-img" src="' + esc(img) + '" alt="' + esc(product.title) + '" loading="lazy">' : "") +
      '<div class="cq-card-title">' + esc(product.title) + "</div>" +
      (sub ? '<div class="cq-card-sub">' + esc(sub) + "</div>" : "") +
      '<div class="cq-card-price">' + viewPrice(v) + "</div>" +
      (variants.length > 1
        ? '<select class="cq-select" data-act="variant" aria-label="' + esc(T("select_variant")) + '">' +
          variants.map(function (x) {
            return '<option value="' + x.id + '"' + (x === v ? " selected" : "") + (x.available ? "" : " disabled") + ">" + esc(x.title) + "</option>";
          }).join("") + "</select>"
        : "") +
      '<button type="button" class="cq-btn cq-add" data-act="add" data-variant="' + (v ? v.id : "") + '"' + (v && v.available ? "" : " disabled") + ">" +
      esc(v && v.available ? T("add_to_cart") : T("sold_out")) + "</button>";
  }

  function viewPrice(v) {
    if (!v) return "";
    return '<span class="cq-now">' + esc(money(v.price)) + "</span>" +
      (v.compare_at_price > v.price ? ' <s class="cq-was">' + esc(money(v.compare_at_price)) + "</s>" : "");
  }

  // ---- set results (cards.bundle.offer.layout "set"): best match with size pills and add to cart, the set as one offer
  // (save %, a clock to offer.endsAt then to each local midnight, CTA to the bundle page), the guarantee line with its
  // terms link, more matches. Order: best then set, or set first when offer.firstWhen is met. ----
  function setOn() {
    var b = bundleOffer();
    return !!(b && b.offer && b.offer.layout === "set");
  }
  var showAbove = function () { return Number(quiz.preferences && quiz.preferences.matchShowAbove) || 0; };
  var sized = function (u, w) { return /^(https?:)?\/\//.test(u) ? u + (u.indexOf("?") > -1 ? "&" : "?") + "width=" + w : u; };
  // best = first candidate; set = the first `max` candidates in cards.bundle.eligibleIds (ranking order), or none;
  // more = the next offer.more candidates after the best (set membership ignored).
  var setOk = function (g) { var el = bundleOffer().eligible; return !!(catalog.products && catalog.products[g]) && !gone[g] && (!el || el.indexOf(g) !== -1); };
  function setParts() {
    var b = bundleOffer(), c = candidates().filter(function (g) { return catalog.products && catalog.products[g]; });
    var el = b.eligible;
    var set = c.filter(function (g) { return !el || el.indexOf(g) !== -1; }).slice(0, b.max);
    // the visitor's swaps (swapTo), while all of them are still sellable
    var mine = state.setPack;
    if (Array.isArray(mine) && mine.length === b.max && set.length >= b.max && mine.every(function (g, i) { return setOk(g) && mine.indexOf(g) === i; })) set = mine.slice();
    return { best: c[0] || null, set: set.length >= b.max ? set : [], more: c.slice(1, 1 + Math.max(0, Number(b.offer.more) || 0)) };
  }
  function setRecommended() {
    var p = setParts(), out = [];
    [p.best].concat(p.set, p.more).forEach(function (g) { if (g && out.indexOf(g) === -1) out.push(g); });
    return out;
  }
  // The profile pill: the answered choices' `pill` along the path; the "why" feel: the latest answer with why.feel.
  function pillText() {
    return answeredChoices().map(function (c) { return typeof c.pill === "string" ? c.pill : ""; }).filter(Boolean).join(" · ");
  }
  function lastFeel() {
    var f = "";
    answeredChoices().forEach(function (c) { if (c.why && typeof c.why.feel === "string" && c.why.feel) f = c.why.feel; });
    return f;
  }
  function viewSetResults() {
    var o = bundleOffer(), x = o.offer, parts = setParts(), answers = pathAnswers();
    shown = parts.set.slice();
    matchMap = null;
    var s = (parts.best && SCENTS[parts.best]) || {};
    var eyebrow = T("match_eyebrow"), title = T("match_title", { inspired: (s.inspired && s.inspired.name) || "" }), pill = T("profile_pill", { pills: pillText() });
    var slot = function (cls, g) {
      return '<div class="' + cls + ' is-loading" data-handle="' + esc(catalog.products[g]) + '" data-gid="' + esc(g) + '" data-view="' + cls.slice(3) + '"></div>';
    };
    var best = parts.best ? '<section class="cq-sbest-wrap">' + slot("cq-sbest", parts.best) + "</section>" : "";
    var set = parts.set.length ? viewSet(o, parts.set, slot) : "";
    var first = !!(x.firstWhen && E.ruleMet(x.firstWhen, answers, E.score(quiz, answers)));
    var terms = typeof x.termsUrl === "string" && /^\/[A-Za-z0-9_\/-]{1,100}$/.test(x.termsUrl) ? x.termsUrl : "";
    var line = T("guarantee_line"), link = terms ? T("terms_link") : "", more = T("more_title");
    return viewTop(false) + '<div class="cq-body"><div class="cq-results cq-setres">' +
      '<header class="cq-set-head">' + (eyebrow ? '<p class="cq-eyebrow">' + esc(eyebrow) + "</p>" : "") +
      (title ? '<h1 class="cq-title">' + esc(title) + "</h1>" : "") + (pill ? '<span class="cq-set-pill">' + esc(pill) + "</span>" : "") + "</header>" +
      (first ? set + best : best + set) +
      (line || link ? '<p class="cq-guar">' + ICON.guarantee + "<span>" + esc(line) + (link ? (line ? " " : "") + '<a href="' + esc(terms) +
        '" target="_blank" rel="noopener">' + esc(link) + "</a>" : "") + "</span></p>" : "") +
      viewReviews(true) +
      (parts.more.length ? (more ? '<h2 class="cq-h2 cq-more-h">' + esc(more) + "</h2>" : "") +
        '<div class="cq-more">' + parts.more.map(function (g) { return slot("cq-smore", g); }).join("") + "</div>" : "") +
      '<p class="cq-retake"><button type="button" class="cq-link" data-act="retake">' + esc(T("retake_quiz")) + "</button></p></div></div>";
  }
  function viewSet(o, ids, slot) {
    var h = T("set_title"), sub = T("set_sub"), vs = T("set_vs");
    return '<section class="cq-set">' + (h ? '<h2 class="cq-set-h">' + esc(h) + "</h2>" : "") + (sub ? '<p class="cq-set-sub">' + esc(sub) + "</p>" : "") +
      '<p class="cq-set-price"><b class="cq-set-now"></b><s class="cq-set-was"></s><em class="cq-set-save" hidden></em></p>' +
      (sprintSecs() ? viewSprint() : viewClock(o.offer)) + (vs ? '<p class="cq-set-vs">' + esc(vs) + "</p>" : "") +
      '<div class="cq-set-tiles">' + ids.map(function (g) { return slot("cq-stile", g); }).join("") + "</div>" +
      '<button type="button" class="cq-btn cq-set-cta" data-act="bundle">' + esc(T("set_cta", { count: ids.length })) + "</button></section>";
  }

  // Offer clock (standalone startClock): offer.endsAt "YYYY-MM-DD HH:MM:SS" in the visitor's local time, like the store's
  // top bar. Before it: count down to it. After it: count down to the next local midnight, day cell hidden. Invalid = no clock.
  function deadline(s) {
    if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s)) return null;
    var p = s.split(/\D+/), t = new Date(+p[0], p[1] - 1, +p[2], +p[3], +p[4], +p[5]).getTime();
    return isNaN(t) ? null : t;
  }
  function viewClock(x) {
    if (deadline(x.endsAt) === null) return "";
    var k = T("ends_in");
    return '<div class="cq-clock" role="timer">' + (k ? '<span class="cq-clock-k">' + esc(k) + "</span>" : "") + '<span class="cq-clock-cells">' +
      ["d", "h", "m", "s"].map(function (u) {
        return '<span class="cq-clock-cell" data-u="' + u + '"><b>00</b><small>' + esc(T("unit_" + u)) + "</small></span>";
      }).join("") + "</span></div>";
  }
  // Sprint clock (offer.sprintSeconds, 10..3600): replaces the offer clock with MM:SS.hh from state.sprintEnd, which
  // render() sets the first time the results are shown and back() / a new run clear, so each new result starts in full.
  function sprintSecs() {
    var s = bundleOffer().offer.sprintSeconds;
    return typeof s === "number" && s % 1 === 0 && s >= 10 && s <= 3600 ? s : 0;
  }
  var sprintLeft = function () { return Math.max(0, (Number(state.sprintEnd) || 0) - Date.now()); };
  function mmss(ms) {
    var pad = function (n) { return (n < 10 ? "0" : "") + n; };
    return pad(Math.floor(ms / 60e3)) + ":" + pad(Math.floor((ms % 60e3) / 1000)) + "." + pad(Math.floor((ms % 1000) / 10));
  }
  // Same look as the offer clock (minute and second cells), counting the sprint down.
  var sprintPart = function (ms, u) {
    var n = u === "m" ? Math.floor(ms / 60e3) : Math.floor((ms % 60e3) / 1000);
    return (n < 10 ? "0" : "") + n;
  };
  function viewSprint() {
    var k = T("ends_in"), left = sprintLeft();
    return '<div class="cq-clock cq-sprint' + (left ? "" : " is-done") + '" role="timer">' + (k ? '<span class="cq-clock-k">' + esc(k) + "</span>" : "") +
      '<span class="cq-clock-cells">' + ["m", "s"].map(function (u) {
        return '<span class="cq-clock-cell" data-u="' + u + '"><b class="cq-sprint-' + u + '">' + sprintPart(left, u) + "</b><small>" + esc(T("unit_" + u)) + "</small></span>";
      }).join("") + "</span></div>";
  }
  function startSprint() {
    var m = root.querySelector(".cq-sprint-m"), s = root.querySelector(".cq-sprint-s"), box = root.querySelector(".cq-sprint");
    if (!m || !s) return;
    var tick = function () {
      if (m.isConnected === false) return stopClock(); // results re-rendered or closed
      var left = sprintLeft();
      m.textContent = sprintPart(left, "m");
      s.textContent = sprintPart(left, "s");
      if (!left) {
        if (box && box.classList) box.classList.add("is-done");
        stopClock();
      }
    };
    tick();
    if (sprintLeft()) clockTimer = setInterval(tick, 250);
  }

  var clockTimer = null;
  function stopClock() {
    if (clockTimer) clearInterval(clockTimer);
    clockTimer = null;
  }
  function startClock() {
    stopClock();
    if (sprintSecs()) return startSprint();
    var el = root.querySelector(".cq-clock"), set = deadline(bundleOffer().offer.endsAt);
    if (!el || set === null) return;
    var cells = el.querySelectorAll("[data-u]");
    var tick = function () {
      if (el.isConnected === false) return stopClock(); // results re-rendered or closed
      var now = Date.now(), fixed = set > now, end = set;
      if (!fixed) { var m = new Date(now); m.setHours(24, 0, 0, 0); end = m.getTime(); }
      var left = Math.max(0, Math.floor((end - now) / 1000)), d = Math.floor(left / 86400);
      var v = { d: d, h: Math.floor(left / 3600) - (fixed ? d * 24 : 0), m: Math.floor(left / 60) % 60, s: left % 60 };
      Array.prototype.forEach.call(cells, function (c) {
        var u = c.getAttribute("data-u"), b = c.querySelector("b");
        c.hidden = u === "d" && !fixed;
        if (b && v[u] !== undefined) b.textContent = (v[u] < 10 ? "0" : "") + v[u];
      });
    };
    tick();
    clockTimer = setInterval(tick, 1000);
  }
  // The set's price row: the bundle product's first available variant; a compare-at price adds "was" and the save %.
  function fillSet() {
    startClock();
    var o = bundleOffer(), el = function (s) { return root.querySelector(s); };
    productJson(o.handle).then(function (p) {
      var v = (p.variants || []).filter(function (x) { return x.available; })[0] || (p.variants || [])[0];
      var now = el(".cq-set-now");
      if (!v || !now) return; // results closed meanwhile
      var price = Number(v.price), was = Number(v.compare_at_price) || 0;
      now.textContent = money(price, true);
      if (was > price) {
        var pre = T("was_prefix"), save = el(".cq-set-save"), pct = T("save_pct", { percent: Math.round((1 - price / was) * 100) });
        if (el(".cq-set-was")) el(".cq-set-was").textContent = (pre ? pre + " " : "") + money(was, true);
        if (save && pct) { save.textContent = pct; save.hidden = false; }
      }
    }).catch(function () {});
  }

  function scentName(gid, p) {
    var s = SCENTS[gid];
    return (s && typeof s.name === "string" && s.name) || p.title || "";
  }
  // Photo: the designer-compare photo (our bottle in front of the original) when the file has one, else the product photo
  // with the (already blurred) original bottle in the corner, else the product photo.
  function setPhoto(gid, p, w, eager) {
    var s = SCENTS[gid] || {}, lazy = eager ? "" : ' loading="lazy"', alt = ' alt="' + esc(scentName(gid, p)) + '"';
    if (typeof s.compare === "string" && s.compare) return '<img class="cq-sp" src="' + esc(sized(s.compare, w)) + '"' + alt + lazy + ">";
    var img = productImg(p, w), dz = s.inspired && typeof s.inspired.image === "string" && s.inspired.image;
    return (img ? '<img class="cq-sp" src="' + esc(img) + '"' + alt + lazy + ">" : "") + (dz ? '<img class="cq-dz" src="' + esc(sized(dz, 160)) + '" alt=""' + lazy + ">" : "");
  }
  // Default size: the first available variant whose title has offer.bestSize[i] (in that order), else the first available.
  function defaultVariant(p) {
    var ok = (p.variants || []).filter(function (v) { return v && v.available; });
    var pref = bundleOffer().offer.bestSize;
    pref = Array.isArray(pref) ? pref : [];
    for (var i = 0; i < pref.length; i++) {
      var n = String(pref[i]).replace(/[^A-Za-z0-9 ]/g, "");
      if (!n) continue;
      var re = new RegExp("(^|[^0-9])" + n + "([^0-9]|$)", "i");
      var hit = ok.filter(function (v) { return re.test(String(v.title || "")); })[0];
      if (hit) return hit;
    }
    return ok[0] || null;
  }
  var addLabel = function (v) { var a = T("add_to_cart"); return (a ? a + " · " : "") + money(v.price, true); };
  var pdp = function (gid) { return ROOT + "products/" + encodeURIComponent(catalog.products[gid] || ""); };
  function viewSetBest(p, gid) {
    var s = SCENTS[gid] || {}, ins = s.inspired || {}, pct = matchOf(gid), v = defaultVariant(p);
    var no = s.no ? T("scent_no", { no: s.no }) : "", ib = T("inspired_by"), qual = T("best_quality"), view = T("view_product");
    var feel = lastFeel(), vibe = typeof s.vibe === "string" ? s.vibe : "";
    var why = [feel ? T("why_set_feel", { feel: feel }) : "", vibe ? T("why_set_vibe", { vibe: vibe }) : ""].filter(Boolean).join(" ");
    var chips = (Array.isArray(s.chips) ? s.chips : []).filter(function (c) { return typeof c === "string" && c; }).slice(0, 4);
    var variants = p.variants || [];
    return '<div class="cq-sb-ph">' + setPhoto(gid, p, 720, true) +
      (pct > showAbove() ? '<span class="cq-badge">' + esc(T("match_pct", { percent: pct })) + "</span>" : "") + "</div>" +
      '<div class="cq-sb-info"><h2 class="cq-sb-nm">' + esc(scentName(gid, p)) + "</h2>" + (no ? '<p class="cq-sb-no">' + esc(no) + "</p>" : "") +
      (ins.name ? '<p class="cq-sb-insp">' + (ib ? esc(ib) + " " : "") + "<b>" + esc(ins.name) + "</b>" + (ins.house ? " · " + esc(ins.house) : "") + "</p>" : "") +
      (chips.length ? '<p class="cq-sb-chips">' + chips.map(function (c) { return "<span>" + esc(c) + "</span>"; }).join("") + "</p>" : "") +
      (why ? '<p class="cq-why">' + esc(why) + "</p>" : "") +
      (variants.length > 1 ? '<div class="cq-sizes" role="group">' + variants.map(function (x) {
        var on = x === v;
        return '<button type="button" class="cq-size' + (on ? " is-on" : "") + '" aria-pressed="' + on + '" data-act="size" data-variant="' + esc(x.id) + '"' +
          (x.available ? "" : " disabled") + ">" + esc(x.title) + "<small>" + esc(money(x.price, true)) + "</small></button>";
      }).join("") + "</div>" : "") +
      (v ? '<button type="button" class="cq-btn cq-sb-add" data-act="add" data-go="cart" data-variant="' + esc(v.id) + '">' + esc(addLabel(v)) + "</button>" : "") +
      (qual ? '<p class="cq-sb-qual">' + esc(qual) + "</p>" : "") +
      (view ? '<a class="cq-sb-view" href="' + esc(pdp(gid)) + '">' + esc(view) + "</a>" : "") + "</div>";
  }
  function viewSetTile(p, gid) {
    var ins = (SCENTS[gid] || {}).inspired || {}, i = setParts().set.indexOf(gid), name = scentName(gid, p);
    return '<div class="cq-st-ph">' + setPhoto(gid, p, 360) + "</div><b>" + esc(name) + "</b>" + (ins.name ? "<small>" + esc(ins.name) + "</small>" : "") +
      (i > -1 ? '<button type="button" class="cq-swap cq-st-swap" data-act="swap" data-slot="' + i + '" aria-label="' + esc(T("swap") + " " + name) + '">' + esc(T("swap")) + "</button>" : "");
  }
  function viewSetMore(p, gid) {
    var ins = (SCENTS[gid] || {}).inspired || {}, pct = matchOf(gid), v = defaultVariant(p), ib = T("inspired_by"), img = productImg(p, 400);
    var badge = pct > showAbove() ? T("match_pct_short", { percent: pct }) : "";
    return '<div class="cq-sm-ph">' + (img ? '<img src="' + esc(img) + '" alt="" loading="lazy">' : "") + (badge ? '<span class="cq-badge">' + esc(badge) + "</span>" : "") + "</div>" +
      '<div class="cq-sm-bd"><b class="cq-sm-t">' + esc(scentName(gid, p)) + "</b>" +
      (ins.name ? '<span class="cq-sm-i">' + (ib ? esc(ib) + " " : "") + esc(ins.name) + "</span>" : "") +
      (v ? '<span class="cq-sm-pr">' + esc(v.title) + " · " + esc(money(v.price, true)) + "</span>" : "") +
      '<span class="cq-sm-ac">' + (v ? '<button type="button" class="cq-sm-add" data-act="add" data-go="cart" data-variant="' + esc(v.id) + '">' + esc(T("add_short")) + "</button>" : "") +
      '<a class="cq-sm-view" href="' + esc(pdp(gid)) + '">' + esc(T("view_short")) + "</a></span></div>";
  }
  // Size pill on the best match: the add button takes that variant and its price.
  function pickSize(btn) {
    var card = btn.closest && btn.closest(".cq-sbest"), p = card && card.__product;
    var v = p && (p.variants || []).filter(function (x) { return String(x.id) === btn.getAttribute("data-variant"); })[0];
    if (!v || !v.available) return;
    Array.prototype.forEach.call(card.querySelectorAll(".cq-size"), function (b) {
      b.classList.toggle("is-on", b === btn);
      b.setAttribute("aria-pressed", String(b === btn));
    });
    var add = card.querySelector(".cq-sb-add");
    if (add) { add.setAttribute("data-variant", String(v.id)); add.textContent = addLabel(v); add.__count = 0; }
  }

  var products = {};
  var shown = []; // product gids on the results page, in display order (bundle hand-off order)
  var gone = {}; // gid → true when the product isn't sold in this market (its card was removed)
  function fillCards() {
    var cards = root.querySelectorAll(".cq-card[data-handle], .cq-best[data-handle], .cq-pick[data-handle], .cq-sbest[data-handle], .cq-stile[data-handle], .cq-smore[data-handle]");
    var mine = cur; // another quiz may be open by the time a product answers
    Array.prototype.forEach.call(cards, function (card) {
      var handle = card.getAttribute("data-handle"), gid = card.getAttribute("data-gid"), view = card.getAttribute("data-view");
      var set = view === "sbest" || view === "stile" || view === "smore";
      productJson(handle)
        .then(function (p) {
          // A sold-out scent can't go in the set (the bundle builder leaves it out and checkout stalls): next best instead.
          if ((view === "pick" || view === "best" || set) && !inStock(p)) throw p;
          info[gid] = { title: setOn() ? scentName(gid, p) : p.title, image: productImg(p, 300), handle: handle };
          if (set) {
            card.innerHTML = view === "sbest" ? viewSetBest(p, gid) : view === "stile" ? viewSetTile(p, gid) : viewSetMore(p, gid);
            card.className = String(card.className || "").replace(/\s*is-loading/, "");
            card.__product = p;
            return;
          }
          if (view === "pick" || view === "best") {
            card.innerHTML = view === "pick" ? viewPick(p, gid, Number(card.getAttribute("data-slot"))) : viewBest(p, gid);
            card.className = String(card.className || "").replace(/\s*is-loading/, "");
            return;
          }
          card.innerHTML = viewCard(p, gid);
          card.className = "cq-card";
          card.__product = p;
        })
        .catch(function () {
          if (gone[gid]) return;
          gone[gid] = true;
          if (cur !== mine) return;
          if (view === "pick" || view === "best") return state.completed && offerOn() && render(); // the next best one takes the slot
          if (set) return state.completed && setOn() && render();
          if (card.parentNode) card.parentNode.removeChild(card); // not sold in this market
        });
    });
  }

  function render() {
    clearTimeout(choose.t);
    stopClock();
    if (!root) return;
    if (analyzing && !(state.completed && analyzingPrefs())) analyzing = false;
    if (state.completed && !analyzing && setOn() && sprintSecs() && !state.sprintEnd) {
      state.sprintEnd = Date.now() + sprintSecs() * 1000;
      save();
    }
    root.querySelector(".cq-screen").innerHTML = !state.completed ? viewQuestion() : analyzing ? viewAnalyzing() : viewResults();
    if (analyzing) runAnalyzing();
    else if (state.completed) {
      fillCards();
      if (offerOn()) fillDeal();
      if (setOn()) fillSet();
    } else {
      var ms = autoMs(question(state.path[state.path.length - 1]));
      if (ms) choose.t = setTimeout(next, ms);
    }
    // Focus the screen, not a button: a focused choice looks pre-selected. Screen readers start from the top.
    var screen = root.querySelector(".cq-screen");
    if (screen.focus) screen.focus({ preventScroll: true });
  }

  function error(msg) {
    var el = root && root.querySelector(".cq-error");
    if (el) el.textContent = msg || "";
  }

  // ---- actions ----
  function choose(blockRef, choiceRef) {
    var q = question(state.path[state.path.length - 1]);
    var b = choiceBlock(q);
    if (!b || b.ref !== blockRef) return;
    var p = b.preferences;
    var sel = state.answers[blockRef] || [];
    if (p.multipleSelection) {
      var i = sel.indexOf(choiceRef);
      if (i >= 0) sel.splice(i, 1);
      else if (p.maxSelected === 1) sel = [choiceRef]; // one-pick chips: tapping another one swaps the pick
      else if (sel.length < (p.maxSelected || 99)) sel.push(choiceRef);
    } else {
      sel = [choiceRef];
    }
    state.answers[blockRef] = sel;
    save();
    error("");
    var chips = SKIN && p.multipleSelection;
    Array.prototype.forEach.call(root.querySelectorAll('[data-act="choose"]'), function (btn) {
      if (btn.getAttribute("data-block") !== blockRef) return;
      var on = sel.indexOf(btn.getAttribute("data-choice")) !== -1;
      btn.setAttribute("aria-pressed", on);
      if (chips) btn.disabled = !on && sel.length >= chipCap(p);
      else btn.classList.toggle("is-on", on);
    });
    if (chips) {
      var count = root.querySelector(".cq-count"), nx = root.querySelector(".cq-next");
      if (count) count.textContent = sel.length ? T("picked_count", { count: sel.length, max: p.maxSelected || "" }) : "";
      if (nx) nx.hidden = !sel.length;
    }
    if (!needsNext(q)) {
      clearTimeout(choose.t);
      choose.t = setTimeout(next, 250);
    }
  }

  function next() {
    var q = question(state.path[state.path.length - 1]);
    var b = choiceBlock(q);
    if (b) {
      var p = b.preferences, n = (state.answers[b.ref] || []).length;
      var min = p.optional ? 0 : p.minSelected || 1;
      if (n < min || n > (p.maxSelected || 99)) {
        return error((p.errorMessage || "").replace("{{minSelected}}", min).replace("{{maxSelected}}", p.maxSelected || ""));
      }
    }
    var eb = emailBlock(q);
    if (eb) {
      var input = root && root.querySelector(".cq-input");
      if (input) state.email = String(input.value || "").trim();
      var ok = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(state.email);
      if ((state.email && !ok) || (!state.email && !eb.preferences.optional)) return error(eb.preferences.errorMessage);
      if (eb.preferences.consentLabel) {
        var box = root && root.querySelector(".cq-consent-box");
        state.consent = !!(box && box.checked);
      }
    }
    advance(q);
  }
  function advance(q) {
    var dest = E.next(quiz, q.ref, pathAnswers());
    if (dest === E.RESULTS) {
      state.completed = true;
      state.pack = null; state.setPack = null;
      state.sprintEnd = null;
      if (setOn()) state.recommended = setRecommended();
      else if (offerOn()) state.recommended = pack().slice();
      else state.recommended = [].concat.apply([], recommend().slots);
      analyzing = !!analyzingPrefs();
    } else {
      state.path.push(dest);
    }
    save();
    report();
    render();
  }

  // From the results page back reopens the last question (its answer stays picked, so it can be changed).
  // Auto screens (autoMs) are stepped over: landing on one would only move forward again.
  function back() {
    if (state.completed) {
      state.completed = false;
      state.recommended = [];
      state.pack = null; state.setPack = null;
      state.sprintEnd = null;
      analyzing = false;
    } else if (state.path.length < 2) return;
    else state.path.pop();
    while (state.path.length > 1 && autoMs(question(state.path[state.path.length - 1]))) state.path.pop();
    save();
    report(); // keeps the stored path equal to what the visitor sees
    render();
  }

  // Skip link (skin, optional multi-select): no picks, move on.
  function skip() {
    var b = choiceBlock(question(state.path[state.path.length - 1]));
    if (b) state.answers[b.ref] = [];
    next();
  }
  // Email skipLabel link: no email, no consent, move on (also when the email is required).
  function skipEmail() {
    var q = question(state.path[state.path.length - 1]);
    if (!q || !emailBlock(q)) return;
    state.email = "";
    state.consent = false;
    error("");
    advance(q);
  }

  function retake() {
    analyzing = false;
    state = fresh();
    save();
    render();
  }

  var taggedId = null; // the run the cart attribute points to; a retake must re-tag
  function add(btn) {
    var card = btn.closest(".cq-card");
    var sel = card && card.querySelector(".cq-select");
    var variant = Number((sel && sel.value) || btn.getAttribute("data-variant"));
    if (!variant || btn.disabled) return;
    btn.disabled = true;
    var post = function (url, body) {
      return fetch(ROOT + url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
        .then(function (r) { if (!r.ok) throw r; return r.json(); });
    };
    // Attribution: the order webhook credits the quiz via this cart attribute.
    var id = state.id;
    return (taggedId === id ? Promise.resolve() : post("cart/update.js", { attributes: { _compass: id } }).then(function () { taggedId = id; }))
      .then(function () { return post("cart/add.js", { items: [{ id: variant, quantity: 1 }] }); })
      .then(function () {
        btn.__count = (btn.__count || 0) + 1;
        if (!state.carted) { state.carted = true; save(); report(); }
        btn.textContent = T("count_in_cart", { count: btn.__count });
        document.dispatchEvent(new CustomEvent("compass:added", { detail: { variantId: variant } }));
        // data-go="cart" (set results): on to the cart page, like the standalone quiz's add link.
        if (btn.getAttribute("data-go") === "cart" && !PREVIEW) window.location.href = ROOT + "cart";
      })
      .catch(function () { btn.textContent = T("sold_out"); })
      .then(function () { btn.disabled = false; });
  }

  // The top recommendations go to the bundle product page, prefilled there by prefillBundle(). The cart is tagged
  // first, so a bundle bought there is credited to this run like any other add to cart.
  function bundle() {
    var b = bundleOffer();
    if (!b) return;
    var ids = (setOn() ? setParts().set : b.offer ? pack() : shown).filter(function (g) { return !gone[g]; }).slice(0, b.max).map(function (g) { return g.split("/").pop(); });
    if (!ids.length) return;
    // offer.checkout === false: the bundle page only preselects the set; the visitor checks out there.
    var checkout = b.offer && b.offer.checkout !== false;
    var url = ROOT + "products/" + encodeURIComponent(b.handle) + "?compass_bundle=" + ids.join(",") + (checkout ? "&compass_checkout=1" : "");
    var go = function () { window.location.href = url; };
    document.dispatchEvent(new CustomEvent("compass:bundle", { detail: { handle: b.handle, productIds: ids } }));
    if (PREVIEW) return;
    return fetch(ROOT + "cart/update.js", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ attributes: { _compass: state.id } }) })
      .then(function () { taggedId = state.id; }, function () {})
      .then(go);
  }

  // ---- shell ----
  var fonts = {};
  function build() {
    root = document.createElement("div");
    cur.root = root;
    root.className = "cq-root";
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-modal", "true");
    root.innerHTML = '<button type="button" class="cq-close" data-act="close" aria-label="' + esc(T("close")) + '">&#215;</button><div class="cq-screen" tabindex="-1"></div>' +
      (SKIN ? '<div class="cq-toast" role="status" hidden></div>' : "");
    if (SKIN) root.classList.add("cq-skin-" + SKIN);
    var d = quiz.design || {};
    for (var k in d) if (typeof d[k] === "string" || typeof d[k] === "number") root.style.setProperty("--cq-" + k, String(d[k]));
    // design.fontUrl: the skin's web font (https stylesheet), loaded once per page.
    if (/^https:\/\//.test(d.fontUrl || "") && document.head && !fonts[d.fontUrl]) {
      fonts[d.fontUrl] = true;
      var font = document.createElement("link");
      font.rel = "stylesheet";
      font.href = d.fontUrl;
      document.head.appendChild(font);
    }
    if (d.customCSS) {
      var st = document.createElement("style");
      st.textContent = d.customCSS;
      root.appendChild(st);
    }
    root.addEventListener("click", function (e) {
      var t = e.target.closest && e.target.closest("[data-act]");
      if (!t) return;
      var act = t.getAttribute("data-act");
      if (act === "choose") choose(t.getAttribute("data-block"), t.getAttribute("data-choice"));
      else if (act === "next") next();
      else if (act === "back") back();
      else if (act === "retake") retake();
      else if (act === "close") close();
      else if (act === "add") add(t);
      else if (act === "bundle") bundle();
      else if (act === "skip") skip();
      else if (act === "skip-email") skipEmail();
      else if (act === "size") pickSize(t);
      else if (act === "chip-more") { chipFind.all = true; findChips(); }
      else if (act === "reveal") reveal();
      else if (act === "swap") openPicker(Number(t.getAttribute("data-slot")));
      else if (act === "pick-close") picker && picker.dlg.close();
      else if (act === "pick-tab" && picker) { picker.tab = t.getAttribute("data-tab") || ""; picker.query = ""; picker.dlg.querySelector(".cq-pk-search").value = ""; paintPicker(); }
      else if (act === "pick-choose" && picker) { var slot = picker.slot; picker.dlg.close(); swapTo(slot, t.getAttribute("data-gid")); }
    });
    root.addEventListener("input", function (e) {
      var act = e.target.getAttribute && e.target.getAttribute("data-act");
      if (act === "chip-search") { chipFind.q = String(e.target.value || "").trim().toLowerCase(); return findChips(); }
      if (!picker || act !== "pick-search") return;
      picker.query = e.target.value || "";
      paintPicker();
    });
    root.addEventListener("change", function (e) {
      if (!e.target.closest || !e.target.closest('[data-act="variant"]')) return;
      var card = e.target.closest(".cq-card");
      var v = (card.__product.variants || []).filter(function (x) { return String(x.id) === e.target.value; })[0];
      card.querySelector(".cq-card-price").innerHTML = viewPrice(v);
      var btn = card.querySelector(".cq-add");
      btn.disabled = !(v && v.available);
      btn.textContent = v && v.available ? T("add_to_cart") : T("sold_out");
    });
    root.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && !picker) close(); // with the picker open, Escape closes only the picker
      if (e.key === "Enter" && e.target.getAttribute && e.target.getAttribute("data-act") === "email") next();
    });
    document.body.appendChild(root);
  }

  // ---- quiz files ({ src }): fetched once per page when the quiz opens, 10 s timeout; a failed load can be retried ----
  var files = {};
  function loadFile(src) {
    if (files[src]) return files[src];
    var job = new Promise(function (resolve, reject) {
      var timer = setTimeout(function () { reject(new Error("timeout")); }, 10000);
      var done = function (f) { return function (x) { clearTimeout(timer); f(x); }; };
      fetch(src)
        .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.text(); })
        .then(function (txt) {
          var j = JSON.parse(txt); // the json file, or its text/plain fallback
          if (!j || !isDef(j.definition)) throw new Error("not a quiz file");
          return { definition: j.definition, catalog: j.catalog };
        })
        .then(done(resolve), done(reject));
    });
    files[src] = job;
    job.catch(function () { if (files[src] === job) delete files[src]; });
    return job;
  }

  // While a file loads: a spinner (and close). On failure: a retry button (icon + links[].retry when given) and close.
  var loader = null, want = null;
  function showLoader(failed, retryText) {
    if (!loader) {
      loader = document.createElement("div");
      loader.className = "cq-root cq-loader";
      loader.setAttribute("role", "dialog");
      loader.setAttribute("aria-modal", "true");
      loader.addEventListener("click", function (e) {
        var t = e.target.closest && e.target.closest("[data-act]");
        var act = t && t.getAttribute("data-act");
        if (act === "close") close();
        else if (act === "retry" && want) openQuiz(want.handle, want.link);
      });
      loader.addEventListener("keydown", function (e) { if (e.key === "Escape") close(); });
      document.body.appendChild(loader);
    }
    loader.innerHTML = '<button type="button" class="cq-close" data-act="close" aria-label="' + esc(quiz ? T("close") : DEFAULTS.close) + '">&#215;</button>' +
      '<div class="cq-load" aria-busy="' + !failed + '" aria-live="polite">' + (failed
        ? '<button type="button" class="cq-btn cq-retry" data-act="retry"' + (retryText ? "" : ' aria-label="&#8635;"') + '><span aria-hidden="true">&#8635;</span>' +
          (retryText ? " " + esc(retryText) : "") + "</button>"
        : '<span class="cq-spin"></span>') + "</div>";
    loader.classList.add("is-open");
    document.documentElement.classList.add("compass-open");
  }
  function hideLoader() {
    if (loader) loader.classList.remove("is-open");
  }

  // Opens the market quiz (no handle) or the linked quiz with that handle; link = the first answer's choice.link.
  function linkOf(handle) {
    return links.filter(function (l) { return l.handle === handle; })[0] || null;
  }
  function openQuiz(handle, link) {
    var entry = handle ? linkOf(handle) : hasMarket ? { id: ctx.quizId, src: market && market.src } : null;
    if (!entry) return false;
    if (insts[entry.id]) { show(insts[entry.id], link); return true; }
    var token = want = { handle: handle, link: link };
    hide();
    showLoader(false);
    loadFile(entry.src).then(function (f) {
      if (want !== token) return; // closed, or another quiz opened meanwhile
      show(instance(entry.id, f.definition, f.catalog), link);
    }, function () {
      if (want === token) showLoader(true, handle && typeof entry.retry === "string" ? entry.retry : "");
    });
    return true;
  }
  function show(inst, link) {
    want = null;
    hideLoader();
    if (cur && cur !== inst) hide(); // one quiz at a time
    use(inst);
    if (!root) build();
    var st = link ? linked(link) : null;
    if (st) { state = st; save(); prog = true; report(); } // a linked run is a new start
    // Drop "=<link>" from the URL so a reload or Back resumes this run instead of starting another.
    if (st && history.replaceState && /=[a-z0-9-]{1,32}$/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search + location.hash.replace(/=[a-z0-9-]{1,32}$/, ""));
    if (!state) state = load();
    if (!prog) { prog = true; if (!state.completed && state.path.length === 1) report(); } // a start counts once per page view
    document.documentElement.classList.add("compass-open");
    root.classList.add("is-open");
    quizCss(true);
    render();
  }
  function hide() {
    clearTimeout(choose.t);
    stopClock();
    if (root) root.classList.remove("is-open");
    quizCss(false);
  }
  // design.customCSS is a <style> inside the quiz's root, but CSS is page-wide: a closed quiz must not style the next one.
  function quizCss(on) {
    var st = root && root.querySelector("style");
    if (st) st.media = on ? "all" : "not all";
  }
  function close() {
    want = null;
    hide();
    hideLoader();
    document.documentElement.classList.remove("compass-open");
    if (HASH.test(location.hash) && history.replaceState) history.replaceState(null, "", location.pathname + location.search);
  }

  // #quiz / #quiz=<link> = market quiz; #quiz-<handle> / #quiz-<handle>=<link> = a linked quiz (unknown handle: ignored).
  var HASH = /#quiz(?:-([a-z0-9][a-z0-9-]{0,40}))?(?:=([a-z0-9-]{1,32}))?$/;
  function target(s) {
    var m = HASH.exec(String(s || ""));
    if (!m) return null;
    var handle = m[1] || "";
    return (handle ? linkOf(handle) : hasMarket) ? { handle: handle, link: m[2] || "" } : null;
  }
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a[href]");
    var t = a && target(a.getAttribute("href"));
    if (!t) return;
    e.preventDefault();
    openQuiz(t.handle, t.link);
  }, true);
  // A linked quiz's file starts loading when a pointer or finger reaches its link.
  var warm = function (e) {
    var a = e.target && e.target.closest && e.target.closest("a[href]");
    var t = a && target(a.getAttribute("href")), l = t && t.handle && linkOf(t.handle);
    if (l && !insts[l.id]) loadFile(l.src).catch(function () {});
  };
  document.addEventListener("pointerover", warm, true);
  document.addEventListener("touchstart", warm, { capture: true, passive: true });
  window.addEventListener("hashchange", function () {
    var t = target(location.hash);
    if (t) openQuiz(t.handle, t.link);
  });
  var start = target(location.hash);
  if (start) openQuiz(start.handle, start.link);

  window.Compass = {
    open: function (handle, link) { return openQuiz(typeof handle === "string" ? handle : "", typeof link === "string" ? link : ""); },
    close: close, choose: choose, next: next, back: back, retake: retake, add: add, bundle: bundle, skip: skip, swap: swapTo,
    state: function () { return state; },
  };
})();
