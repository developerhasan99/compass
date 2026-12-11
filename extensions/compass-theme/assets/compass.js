/*
 * Compass storefront renderer. ES5-ish, zero deps. All quiz logic lives in compass-engine.js;
 * this file draws screens, handles input, fetches products and reports progress.
 *
 * Opens on any link ending in #quiz (or the #quiz hash on load). Full-screen overlay.
 * Data: #compass-quiz, #compass-catalog (from the shop metafield) and window.CompassContext (embed).
 * Progress is posted to the app proxy fire-and-forget: if the app server is down the quiz still works.
 * window.Compass = { open, close, choose, next, back, retake, state } (used by tests and theme code).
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
  try { document.dispatchEvent(new CustomEvent("compass:bundle-prefill", { detail: { ids: ids } })); } catch (e) {}
  var waited = 0;
  var timer = setInterval(function () {
    waited += 100;
    var store = null;
    try { store = window.Alpine && window.Alpine.store && window.Alpine.store("bundleBuilder"); } catch (e) {}
    if (store && store.availableProducts && store.availableProducts.length && store.selectedProducts) {
      clearInterval(timer);
      // Push the products straight in. Never call the theme's add/remove helper: on the last free slot it adds the
      // bundle to the cart and redirects to checkout, without the visitor tapping anything.
      ids.forEach(function (id) {
        var cap = Number(store.bundleSize || store.maxProducts) || 0;
        if (cap && store.selectedProducts.length >= cap) return;
        var already = store.selectedProducts.some(function (p) { return Number(p.id) === id; });
        var product = store.availableProducts.filter(function (p) { return Number(p.id) === id; })[0];
        if (product && !already) store.selectedProducts.push(product);
      });
    } else if (waited >= 10000) clearInterval(timer);
  }, 100);
})();

(function () {
  var ctx = window.CompassContext;
  var E = window.CompassEngine;
  var quiz, catalog;
  try {
    quiz = JSON.parse(document.getElementById("compass-quiz").textContent);
    catalog = JSON.parse(document.getElementById("compass-catalog").textContent) || {};
  } catch (e) {
    return;
  }
  if (!ctx || !E || !quiz || !quiz.questions || !quiz.questions.length) return;

  var ROOT = (ctx.root || "/").replace(/\/?$/, "/");
  var KEY = "compass:" + ctx.quizId;
  var DEFAULTS = {
    next: "Next", x_complete: "{{percent}}% complete", add_to_cart: "Add to cart", sold_out: "Sold out",
    retake_quiz: "Retake quiz", proceed_to_cart: "Continue to cart", bundle_cta: "Get all {{count}} in the bundle", proceed_to_checkout: "Proceed to checkout",
    count_in_cart: "{{count}} in cart", ada_previous_question: "Previous question", select_variant: "Select variant",
    back: "Back", x_of_y: "{{current}} / {{total}}",
  };
  var PLACEHOLDER = "Type your question text here"; // RevenueHunt's default text block, left in by mistake on live quizzes
  var root, state, prog;

  function T(k, vars) {
    var c = quiz.content && quiz.content[k];
    var s = (c && c.value) || DEFAULTS[k] || "";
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
  function money(cents) {
    try {
      return new Intl.NumberFormat(ctx.locale, { style: "currency", currency: ctx.currency }).format(cents / 100);
    } catch (e) {
      return (cents / 100).toFixed(2) + " " + (ctx.currency || "");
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
    return { id: rid(), path: [quiz.questions[0].ref], answers: {}, email: "", completed: false, recommended: [] };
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
  function report() {
    if (PREVIEW) return;
    var s = E.score(quiz, pathAnswers());
    var body = {
      id: state.id, quizId: ctx.quizId, marketId: ctx.marketId, path: state.path, answers: pathAnswers(),
      scores: s.scores, tags: s.tags, email: state.email, completed: state.completed, recommended: state.recommended, carted: !!state.carted,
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
      return '<input class="cq-input" type="email" autocomplete="email" data-act="email" placeholder="' + esc(p.inputPlaceholder) +
        '" value="' + esc(state.email) + '">';
    }
    return ""; // button blocks: one Next button is rendered per question when needed
  }

  function needsNext(q) {
    var b = choiceBlock(q);
    return !b || !!b.preferences.multipleSelection || !!emailBlock(q);
  }

  // Top row on every screen: back (changes the last answer, also from the results page) and, on questions, progress.
  function viewTop(withProgress) {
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
    return viewTop(true) + '<div class="cq-body"><div class="cq-question">' +
      q.blocks.map(function (b) { return viewBlock(q, b); }).join("") +
      '<div class="cq-error" role="alert"></div>' +
      (needsNext(q) ? '<button type="button" class="cq-btn cq-next" data-act="next">' + esc(btn || T("next")) + "</button>" : "") +
      "</div></div>";
  }

  function resultsPage() {
    return quiz.results && quiz.results[0];
  }

  function viewResults() {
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
    return b && b.handle ? { handle: b.handle, max: Number(b.max) || 6, label: b.label || "" } : null;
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

  var products = {};
  var shown = []; // product gids on the results page, in display order (bundle hand-off order)
  var gone = {}; // gid → true when the product isn't sold in this market (its card was removed)
  function fillCards() {
    var cards = root.querySelectorAll(".cq-card[data-handle]");
    Array.prototype.forEach.call(cards, function (card) {
      var handle = card.getAttribute("data-handle");
      (products[handle] || (products[handle] = fetch(ROOT + "products/" + encodeURIComponent(handle) + ".js")
        .then(function (r) { if (!r.ok) throw r; return r.json(); })))
        .then(function (p) {
          card.innerHTML = viewCard(p, card.getAttribute("data-gid"));
          card.className = "cq-card";
          card.__product = p;
        })
        .catch(function () {
          gone[card.getAttribute("data-gid")] = true;
          if (card.parentNode) card.parentNode.removeChild(card); // not sold in this market
        });
    });
  }

  function render() {
    if (!root) return;
    root.querySelector(".cq-screen").innerHTML = state.completed ? viewResults() : viewQuestion();
    if (state.completed) fillCards();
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
    var cur = state.answers[blockRef] || [];
    if (p.multipleSelection) {
      var i = cur.indexOf(choiceRef);
      if (i >= 0) cur.splice(i, 1);
      else if (cur.length < (p.maxSelected || 99)) cur.push(choiceRef);
      state.answers[blockRef] = cur;
      save();
      render();
    } else {
      state.answers[blockRef] = [choiceRef];
      save();
      if (needsNext(q)) return render();
      render(); // show the selection, then move on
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
    }
    var dest = E.next(quiz, q.ref, pathAnswers());
    if (dest === E.RESULTS) {
      state.completed = true;
      var r = recommend();
      state.recommended = [].concat.apply([], r.slots);
    } else {
      state.path.push(dest);
    }
    save();
    report();
    render();
  }

  // From the results page back reopens the last question (its answer stays picked, so it can be changed).
  function back() {
    if (state.completed) {
      state.completed = false;
      state.recommended = [];
    } else if (state.path.length < 2) return;
    else state.path.pop();
    save();
    report(); // keeps the stored path equal to what the visitor sees
    render();
  }

  function retake() {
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
      })
      .catch(function () { btn.textContent = T("sold_out"); })
      .then(function () { btn.disabled = false; });
  }

  // The top recommendations go to the bundle product page, prefilled there by prefillBundle(). The cart is tagged
  // first, so a bundle bought there is credited to this run like any other add to cart.
  function bundle() {
    var b = bundleOffer();
    if (!b) return;
    var ids = shown.filter(function (g) { return !gone[g]; }).slice(0, b.max).map(function (g) { return g.split("/").pop(); });
    if (!ids.length) return;
    var url = ROOT + "products/" + encodeURIComponent(b.handle) + "?compass_bundle=" + ids.join(",");
    var go = function () { window.location.href = url; };
    document.dispatchEvent(new CustomEvent("compass:bundle", { detail: { handle: b.handle, productIds: ids } }));
    if (PREVIEW) return;
    return fetch(ROOT + "cart/update.js", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ attributes: { _compass: state.id } }) })
      .then(function () { taggedId = state.id; }, function () {})
      .then(go);
  }

  // ---- shell ----
  function build() {
    root = document.createElement("div");
    root.className = "cq-root";
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-modal", "true");
    root.innerHTML = '<button type="button" class="cq-close" data-act="close" aria-label="Close">&#215;</button><div class="cq-screen" tabindex="-1"></div>';
    var d = quiz.design || {};
    for (var k in d) if (typeof d[k] === "string" || typeof d[k] === "number") root.style.setProperty("--cq-" + k, String(d[k]));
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
      if (e.key === "Escape") close();
      if (e.key === "Enter" && e.target.getAttribute && e.target.getAttribute("data-act") === "email") next();
    });
    document.body.appendChild(root);
  }

  function open() {
    if (!root) build();
    if (!state) state = load();
    if (!prog) { prog = true; if (!state.completed && state.path.length === 1) report(); } // a start counts once per page view
    document.documentElement.classList.add("compass-open");
    root.classList.add("is-open");
    render();
  }

  function close() {
    if (!root) return;
    root.classList.remove("is-open");
    document.documentElement.classList.remove("compass-open");
    if (location.hash === "#quiz" && history.replaceState) history.replaceState(null, "", location.pathname + location.search);
  }

  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a[href]");
    if (!a || !/#quiz$/.test(a.getAttribute("href"))) return;
    e.preventDefault();
    open();
  }, true);
  window.addEventListener("hashchange", function () { if (location.hash === "#quiz") open(); });
  if (location.hash === "#quiz") open();

  window.Compass = {
    open: open, close: close, choose: choose, next: next, back: back, retake: retake, add: add, bundle: bundle,
    state: function () { return state; },
  };
})();
