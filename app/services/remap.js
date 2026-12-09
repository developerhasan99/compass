// Pure helpers for quiz → store id mapping. A quiz imported from another store points at that
// store's collection/product gids; Quiz.remap ({fromGid: toGid}) swaps them at publish time.

// Every collection / product gid a quiz can recommend → labels of the choices / results that use it.
export function referencedIds(def) {
  const ids = new Map();
  const take = (a, label) =>
    (a || []).forEach((x) => {
      if (typeof x !== "string") return;
      if (!ids.has(x)) ids.set(x, new Set());
      if (label) ids.get(x).add(label);
    });
  for (const q of def.questions || [])
    for (const b of q.blocks || [])
      for (const c of b.preferences?.choices || []) take(c.upvotedCollectionsIds, c.label), take(c.upvotedProductsIds, c.label);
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
  return { ...def, cards: { subtitles, bundle } };
}
