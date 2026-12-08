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

// Whole-string match only, so one gid can never rewrite part of another.
export function applyRemap(def, remap) {
  const pairs = Object.entries(remap || {}).filter(([from, to]) => to && from !== to);
  if (!pairs.length) return def;
  const map = new Map(pairs);
  return JSON.parse(JSON.stringify(def), (_k, v) => (typeof v === "string" && map.has(v) ? map.get(v) : v));
}
