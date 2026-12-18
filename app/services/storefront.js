// What publish() writes for the storefront, as a plan (pure, tested in app/tests/publish-index.test.js).
// Shopify caps a JSON metafield at 128 KB (Admin API 2026-04+), so the shop metafield compass.quizzes is a small index:
//   { version: 2, default, byMarket, quizzes: { id: <inline definition> | { src, hash } }, links: [{ handle, id, src, hash }], catalog }
// - quizzes: only the market / default quizzes, inline while the index fits (old renderers read only inline entries).
// - links: every quiz with a handle (#quiz-<handle>), always as a Shopify file the renderer fetches when opened.
// One file per quiz: { version: 2, id, handle, definition, catalog }, named compass-<id>-<hash12>.json (hash of the body),
// so an unchanged quiz keeps its file and Shopify's 1-year CDN cache never serves a stale version.
import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { referencedIds } from "./remap.js";

export const HANDLE_RE = /^[a-z0-9][a-z0-9-]{0,40}$/;
export const INDEX_BUDGET = 125_000; // bytes; Shopify's cap is 128 KB
export const INDEX_MAX = 128_000; // hard stop after the real file urls are in
const SRC_ROOM = 200; // bytes a file url takes once uploaded (urls are ~120)

export const bytes = (v) => Buffer.byteLength(typeof v === "string" ? v : JSON.stringify(v), "utf8");
const isInline = (e) => !!e && Array.isArray(e.questions);

// The part of the shop catalog one quiz uses: its collections (with their products) and its products.
export function catalogFor(def, catalog) {
  const collections = {}, products = {};
  const allC = catalog?.collections || {}, allP = catalog?.products || {};
  for (const id of referencedIds(def || {}).keys()) {
    if (Array.isArray(allC[id])) {
      collections[id] = allC[id];
      for (const p of allC[id]) if (allP[p]) products[p] = allP[p];
    } else if (allP[id]) products[id] = allP[id];
  }
  return { collections, products };
}

const merge = (list) => ({
  collections: Object.assign({}, ...list.map((c) => c.collections)),
  products: Object.assign({}, ...list.map((c) => c.products)),
});

// File entries of an index (v2): id → { hash, src, fileId }. A v1 index has none.
export function indexFiles(index) {
  const out = new Map();
  if (index?.version !== 2) return out;
  const take = (id, e) => {
    if (typeof id === "string" && e && !isInline(e) && typeof e.src === "string" && e.src) out.set(id, { hash: e.hash, src: e.src, fileId: e.fileId || null });
  };
  for (const [id, e] of Object.entries(index.quizzes || {})) take(id, e);
  for (const l of Array.isArray(index.links) ? index.links : []) take(l?.id, l);
  return out;
}

// quizzes = [{ id, handle, marketId, isDefault, definition }] (definitions as the storefront runs them, no sources);
// catalog = the shop catalog for all of them (resolveCatalog); current = the index on the shop now (reuse unchanged files).
// → { index, files: [{ id, name, body, hash, src, fileId }] }. A file with src null still needs uploading; its index
// entries carry src "" until fillFiles() puts the url in.
export function planStorefront({ quizzes, catalog, current, budget = INDEX_BUDGET }) {
  const live = quizzes.filter((q) => q.isDefault || q.marketId);
  const seen = new Set();
  const linked = quizzes.filter((q) => HANDLE_RE.test(q.handle || "") && !seen.has(q.handle) && seen.add(q.handle));
  const own = new Map(quizzes.map((q) => [q.id, catalogFor(q.definition, catalog)]));
  const prev = indexFiles(current);
  const files = new Map();
  const fileFor = (q) => {
    if (!files.has(q.id)) {
      const handle = HANDLE_RE.test(q.handle || "") ? q.handle : null;
      const body = JSON.stringify({ version: 2, id: q.id, handle, definition: q.definition, catalog: own.get(q.id) });
      const hash = createHash("sha256").update(body).digest("hex").slice(0, 12);
      const old = prev.get(q.id);
      const reuse = old && old.hash === hash ? old : null;
      files.set(q.id, { id: q.id, name: `compass-${q.id}-${hash}.json`, body, hash, src: reuse?.src || null, fileId: reuse?.fileId || null });
    }
    return files.get(q.id);
  };
  const stub = (f) => ({ src: f.src || "", hash: f.hash, ...(f.fileId ? { fileId: f.fileId } : {}) });

  const inline = new Set(live.map((q) => q.id));
  const build = () => {
    const index = {
      version: 2,
      default: quizzes.find((q) => q.isDefault)?.id ?? null,
      byMarket: Object.fromEntries(quizzes.filter((q) => q.marketId).map((q) => [q.marketId, q.id])),
      quizzes: Object.fromEntries(live.map((q) => [q.id, inline.has(q.id) ? q.definition : stub(fileFor(q))])),
      catalog: merge(live.filter((q) => inline.has(q.id)).map((q) => own.get(q.id))),
    };
    if (linked.length) index.links = linked.map((q) => ({ handle: q.handle, id: q.id, ...stub(fileFor(q)) }));
    return index;
  };
  const size = (index) => {
    const pending = [...Object.values(index.quizzes), ...(index.links || [])].filter((e) => !isInline(e) && !e.src).length;
    return bytes(index) + SRC_ROOM * pending;
  };

  linked.forEach(fileFor);
  let index = build();
  // Over budget: the largest inline quiz moves to its file (only new renderers can open it), until it fits.
  while (size(index) > budget) {
    const big = live.filter((q) => inline.has(q.id)).sort((a, b) => bytes(b.definition) - bytes(a.definition))[0];
    if (!big) throw new Error("Quizzes too large for the storefront index");
    inline.delete(big.id);
    fileFor(big);
    index = build();
  }
  return { index, files: [...files.values()] };
}

// Puts the uploaded files' url (and Shopify file id, for cleanup) into every index entry of that quiz.
export function fillFiles(index, files) {
  const byId = new Map(files.map((f) => [f.id, f]));
  const fill = (id, e) => {
    const f = byId.get(id);
    return f && e && !isInline(e) ? { ...e, src: f.src, hash: f.hash, ...(f.fileId ? { fileId: f.fileId } : {}) } : e;
  };
  const out = { ...index, quizzes: Object.fromEntries(Object.entries(index.quizzes).map(([id, e]) => [id, fill(id, e)])) };
  if (index.links) out.links = index.links.map((l) => fill(l.id, l));
  return out;
}
