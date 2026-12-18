// Pure helpers for quiz → store id mapping. A quiz imported from another store points at that
// store's collection/product gids; Quiz.remap ({fromGid: toGid}) swaps them at publish time.

// Every collection / product gid a quiz can recommend → labels of the choices / results that use it.
export function referencedIds(def) {
  const ids = new Map();
  const take = (a, label) =>
    (Array.isArray(a) ? a : []).forEach((x) => {
      if (typeof x !== "string") return;
      if (!ids.has(x)) ids.set(x, new Set());
      if (label) ids.get(x).add(label);
    });
  const arr = (v) => (Array.isArray(v) ? v : v && typeof v === "object" ? [v] : []);
  for (const q of def.questions || [])
    for (const b of q.blocks || [])
      for (const c of b.preferences?.choices || []) {
        take(c.upvotedCollectionsIds, c.label), take(c.upvotedProductsIds, c.label);
        // rank mode (CONTRACT §2.1): ranked lists, closest-scent anchor, note boosts, disliked families
        take(arr(c.matches).map((m) => m?.id), c.label);
        take([c.similar?.id], c.label);
        arr(c.boost).forEach((x) => take(x?.ids, c.label));
        take(c.demote, c.label);
      }
  take(arr(def.scents).map((s) => s?.id), "Scent list");
  take(def.cards?.bundle?.eligibleIds, "Set builder");
  for (const r of def.results || [])
    for (const s of r.sections || [])
      for (const b of s.blocks || []) {
        Object.entries(b.preferences?.variableUpvotes || {}).forEach(([v, a]) => take(a, `Result: ${v}`));
        for (const slot of b.preferences?.slots || []) take(slot.includedProductsIds, "Fixed results");
      }
  return ids;
}

// Variables the quiz scores (e.g. v-archetype-a) → the customer tags of the choices that add to them.
export function quizVariables(def) {
  const vars = new Map();
  for (const q of def.questions || [])
    for (const b of q.blocks || [])
      for (const c of b.preferences?.choices || [])
        for (const calc of c.calculations || []) {
          if (typeof calc.variableRef !== "string") continue;
          if (!vars.has(calc.variableRef)) vars.set(calc.variableRef, new Set());
          (c.customerTags || []).forEach((t) => vars.get(calc.variableRef).add(String(t).replace(/^archetype:/, "")));
        }
  return vars;
}

// Customer tags for a run, recomputed from the stored definition: the browser's own tag list is never trusted
// (the proxy is public). answers = { choiceBlockRef: [choiceRef] }.
export function answerTags(def, answers) {
  const tags = new Set();
  for (const q of def.questions || [])
    for (const b of q.blocks || []) {
      const picked = answers?.[b.ref];
      if (!Array.isArray(picked)) continue;
      for (const c of b.preferences?.choices || [])
        if (picked.includes(c.ref)) (c.customerTags || []).forEach((t) => typeof t === "string" && t && tags.add(t));
    }
  return [...tags];
}

// The quiz's email step decides marketing consent (RevenueHunt's shopifyConsentState / shopifyOptInLevel).
// null = the step doesn't ask for consent, so nobody gets subscribed.
export function emailConsent(def) {
  for (const q of def.questions || [])
    for (const b of q.blocks || []) {
      const p = b.preferences || {};
      if ((b.type === "email" || p.type === "email") && p.shopifyConsentState === "SUBSCRIBED")
        return { optInLevel: p.shopifyOptInLevel === "CONFIRMED_OPT_IN" ? "CONFIRMED_OPT_IN" : "SINGLE_OPT_IN" };
    }
  return null;
}

// Marketing consent for one run. An email step with a consent checkbox (preferences.consentLabel) subscribes only the
// visitor who ticked it (consent === true from the proxy); a step without one keeps the quiz-wide setting (emailConsent).
export function leadConsent(def, consent) {
  for (const q of def?.questions || [])
    for (const b of q.blocks || []) {
      const p = b.preferences || {};
      if ((b.type === "email" || p.type === "email") && typeof p.consentLabel === "string" && p.consentLabel.trim())
        return consent === true ? { optInLevel: (p.shopifyOptInLevel ?? b.shopifyOptInLevel) === "CONFIRMED_OPT_IN" ? "CONFIRMED_OPT_IN" : "SINGLE_OPT_IN" } : null;
    }
  return emailConsent(def || {});
}

// For the storefront of a quiz that doesn't subscribe leads: email steps lose their consent box (a tick would do nothing).
export function withoutConsentBox(def) {
  if (!(def?.questions || []).some((q) => (q.blocks || []).some((b) => b?.preferences?.consentLabel != null))) return def;
  return { ...def, questions: def.questions.map((q) => ({ ...q, blocks: (q.blocks || []).map((b) =>
    b?.preferences?.consentLabel != null ? { ...b, preferences: { ...b.preferences, consentLabel: undefined } } : b) })) };
}

// Quiz.archetypes ({variableRef: [collectionGid]}) → variableUpvotes on the upvotes slots blocks of the first
// results page, where the engine gives the winning variable's items +1. Fixed-product blocks are left alone.
export function applyArchetypes(def, archetypes) {
  const map = Object.fromEntries(Object.entries(archetypes || {}).filter(([, ids]) => Array.isArray(ids) && ids.length));
  if (!Object.keys(map).length || !def.results?.length) return def;
  const out = JSON.parse(JSON.stringify(def));
  for (const s of out.results[0].sections || [])
    for (const b of s.blocks || [])
      if (b.type === "slots" && b.preferences && b.preferences.recommendationSystem !== "fixed")
        b.preferences.variableUpvotes = { ...(b.preferences.variableUpvotes || {}), ...map };
  return out;
}

// Whole-string match only, so one gid can never rewrite part of another.
export function applyRemap(def, remap) {
  const pairs = Object.entries(remap || {}).filter(([from, to]) => to && from !== to);
  if (!pairs.length) return def;
  const map = new Map(pairs);
  return JSON.parse(JSON.stringify(def), (_k, v) => (typeof v === "string" && map.has(v) ? map.get(v) : v));
}

// ---- result cards (Quiz.cards) ----
export const FIELD_RE = /^[A-Za-z0-9_-]{1,64}\.[A-Za-z0-9_-]{1,64}$/; // "namespace.key"
const TEXT_TYPES = /^(list\.)?(single_line_text_field|multi_line_text_field|number_integer|number_decimal)$|^rich_text_field$/;
export const isTextField = (type) => TEXT_TYPES.test(String(type || ""));
const SUB_MAX = 140;

// A metafield value → one short line of plain text ("" when the type isn't text).
export function metafieldText(type, value) {
  if (value == null || !isTextField(type)) return "";
  let s = String(value);
  try {
    if (type === "rich_text_field") {
      const parts = [];
      (function walk(n) {
        if (!n || typeof n !== "object") return;
        if (typeof n.value === "string") parts.push(n.value);
        (n.children || []).forEach(walk);
      })(JSON.parse(s));
      s = parts.join(" ");
    } else if (type.startsWith("list.")) s = JSON.parse(s).join(", ");
  } catch {
    return "";
  }
  s = s.replace(/\s+/g, " ").trim();
  return s.length > SUB_MAX ? s.slice(0, SUB_MAX - 1).trimEnd() + "…" : s;
}

// Quiz.cards → def.cards, the part the storefront reads: { subtitles: {productGid: text}, bundle: {handle, productId, max, label} }.
// fieldText = {productGid: {"ns.key": text}} for every product the quiz can show (resolveCatalog). A typed subtitle wins over
// the metafields; products the quiz can't show are dropped so the metafield stays small.
// The quiz file's own def.cards is the base: Quiz.cards subtitles replace its subtitles, a Quiz.cards bundle replaces the
// product (handle, productId, max, label) but keeps the file's offer and eligibleIds; nothing set here = the file's cards.
export function applyCards(def, cards, fieldText) {
  const fields = Array.isArray(cards?.fields) ? cards.fields : [];
  const own = cards?.subtitles || {};
  const subtitles = {};
  for (const id of Object.keys(fieldText || {})) {
    const typed = String(own[id] || "").trim();
    const auto = fields.map((f) => fieldText[id]?.[f]).filter(Boolean).join(" · ");
    if (typed || auto) subtitles[id] = typed || auto;
  }
  const b = cards?.bundle;
  const bundle = b?.handle && b?.productId
    ? { handle: b.handle, productId: String(b.productId).split("/").pop(), max: Math.min(Math.max(Number(b.max) || 6, 1), 12), label: String(b.label || "").slice(0, 80) }
    : null;
  if (!Object.keys(subtitles).length && !bundle) return def;
  const base = def.cards && typeof def.cards === "object" && !Array.isArray(def.cards) ? def.cards : {};
  const fileBundle = base.bundle && typeof base.bundle === "object" ? base.bundle : null;
  return {
    ...def,
    cards: {
      ...base,
      subtitles: Object.keys(subtitles).length ? subtitles : base.subtitles || {},
      bundle: bundle ? { ...(fileBundle || {}), ...bundle } : fileBundle,
    },
  };
}

// ---- the same quiz on another store (def.sources) ----
// A quiz file carries def.sources = { gid: { type, code, title, handle, skus } } for everything it recommends (written by
// Export and by dev/*.gen.cjs). On a store where those gids don't exist, the same item is found by what the owner's stores
// share: the scent number (SKU "469w05", else title "… No. 469"), then SKU, handle, title. Nothing here is per store.
const SKU_CODE = /^0*(\d{1,4})[wmu](?![a-z])/i; // 469w05, 270m_24; not "50ML-469" (a size, not a scent number)
const SKU_PLAIN = /^\d{1,4}[wmu]\d{0,3}$/i; // 469w, 469w05 = the regular bottle; 469w05I (Intense) and 469w05-3PK are not
const TITLE_CODE = /(?:\bNo|\bNr|\bN[°º])\s*\.?\s*(\d{1,4})[a-z]?(?![a-z0-9])/gi;
const PACK = /\d\s*[x×]\s*\d|\b[x×]\s*\d|\d\s*-?\s*pack\b|\dpk\b/i; // 3 x 50 ml, x 3, 3-pack, …-3PK

// p = { title, skus } → { code: "469" | null, pack, plain }.
const list = (v) => (Array.isArray(v) ? v : []); // a hand-edited quiz file can hold anything
export function productKey(p) {
  const skus = list(p?.skus).filter(Boolean).map(String);
  let code = null;
  for (const s of skus) {
    const m = s.match(SKU_CODE);
    if (m) { code = String(Number(m[1])); break; }
  }
  if (!code) {
    // "Chanel No. 5 – No. 077": the product's own number is the longest (padded) one, the last on a tie.
    let best = null;
    for (const m of String(p?.title || "").matchAll(TITLE_CODE)) if (!best || m[1].length >= best.length) best = m[1];
    if (best) code = String(Number(best));
  }
  return { code, pack: PACK.test(p?.title || "") || skus.some((s) => PACK.test(s)), plain: skus.some((s) => SKU_PLAIN.test(s)) };
}

const words = (s) => new Set(String(s || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean));
function overlap(a, b) {
  const A = words(a), B = words(b);
  let n = 0;
  A.forEach((w) => B.has(w) && n++);
  return n / (A.size + B.size - n || 1);
}
const same = (a, b) => !!a && !!b && String(a).toLowerCase() === String(b).toLowerCase();
const tail = (gid) => Number(String(gid).split("/").pop()) || 0;

// store = { products: [{ id, title, handle, skus }], collections: [{ id, title, handle }] }: what this store sells now.
// → { map: { fromGid: toGid }, report: { fromGid: "linked" | "picked" | "missing" } } for every id the quiz recommends that has
// a source entry and isn't this store's own. "picked" = several look-alikes here, the closest one was taken.
export function linkSources(def, store) {
  const sources = def?.sources || {};
  const products = store?.products || [], collections = store?.collections || [];
  const own = new Set([...products, ...collections].map((x) => x.id));
  const keyed = products.map((p) => ({ p, k: productKey(p) }));
  const map = {}, report = {};
  for (const id of referencedIds(def || {}).keys()) {
    const src = sources[id];
    if (!src || typeof src !== "object" || own.has(id)) continue;
    let found;
    if (id.includes("/Collection/")) {
      found = collections.filter((c) => same(c.handle, src.handle));
      if (!found.length) found = collections.filter((c) => same(c.title, src.title));
    } else {
      const sk = productKey(src);
      const code = src.code != null ? String(Number(src.code)) : sk.code;
      const skus = list(src.skus).map((s) => String(s).toLowerCase());
      const sameSku = (x) => list(x.p.skus).some((s) => s && skus.includes(String(s).toLowerCase()));
      const tiers = [
        (x) => code && x.k.code === code && x.k.pack === sk.pack,
        sameSku,
        (x) => same(x.p.handle, src.handle),
        (x) => same(x.p.title, src.title),
      ];
      let hit = [];
      for (const t of tiers) if ((hit = keyed.filter(t)).length) break;
      // Several listings of one scent: the very same SKU first (an Intense stays an Intense), else the regular bottle.
      if (hit.some(sameSku)) hit = hit.filter(sameSku);
      else if (hit.some((x) => x.k.plain)) hit = hit.filter((x) => x.k.plain);
      found = hit.map((x) => x.p);
    }
    if (!found.length) { report[id] = "missing"; continue; }
    found.sort((a, b) => overlap(b.title, src.title) - overlap(a.title, src.title) || tail(a.id) - tail(b.id));
    map[id] = found[0].id;
    report[id] = found.length > 1 ? "picked" : "linked";
  }
  return { map, report };
}

// Export: the definition plus a source entry for everything it recommends, so another store can find the same items.
// items = { gid: { title, handle, skus } } for the ids that exist in this store; ids from elsewhere keep the entry they came with.
export function withSources(def, items) {
  const sources = {};
  for (const id of referencedIds(def).keys()) {
    const it = items?.[id];
    if (!it) { if (def.sources?.[id]) sources[id] = def.sources[id]; continue; }
    const type = id.includes("/Collection/") ? "collection" : "product";
    const code = type === "product" ? productKey(it).code : null;
    sources[id] = { type, ...(code ? { code } : {}), title: it.title, handle: it.handle, ...(it.skus?.length ? { skus: it.skus } : {}) };
  }
  return { ...def, sources };
}
