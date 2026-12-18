import { Prisma } from "@prisma/client";
import prisma from "../db.server";
import { gql } from "./gql.server";
import { FIELD_RE, applyArchetypes, applyCards, applyRemap, isTextField, withoutConsentBox, linkSources, metafieldText, quizVariables, referencedIds, withSources } from "./remap";
import { blankQuiz, validate } from "./quiz-builder";
import { HANDLE_RE } from "./storefront";
import { writeStorefront } from "./files.server";

export const listQuizzes = (shop) => prisma.quiz.findMany({ where: { shop }, orderBy: { createdAt: "asc" } });

// RevenueHunt serves a quiz's full definition publicly; its shape is what our engine runs, so import = copy.
// ponytail: one-time migration helper, delete after cutover.
// sourceShop: the store RevenueHunt is installed on (defaults to this shop; set it when importing into a dev store).
export async function importRevenueHunt(shop, rhId, sourceShop) {
  if (!/^[A-Za-z0-9]{4,16}$/.test(rhId)) throw new Error("RevenueHunt quiz id looks wrong (e.g. TlxKVv)");
  const from = sourceShop || shop;
  if (!/^[a-z0-9-]+\.myshopify\.com$/.test(from)) throw new Error("Source store must look like name.myshopify.com");
  const url = `https://backend.revenuehunt.com/api/quizzes/${rhId}?myshopify_domain=${encodeURIComponent(from)}`;
  const res = await fetch(url);
  const def = await res.json().catch(() => null);
  if (!res.ok || !Array.isArray(def?.questions)) throw new Error(def?.error || `RevenueHunt returned ${res.status}`);
  return prisma.quiz.create({ data: { shop, name: def.name || rhId, definition: def, publishedAt: new Date() } });
}

export async function assignMarket(shop, id, marketId) {
  // A quiz that was never published would put its unfinished (or blank) definition live for the whole market.
  if (marketId && !(await prisma.quiz.findFirst({ where: { shop, id, publishedAt: { not: null } }, select: { id: true } })))
    throw new Error("Publish this quiz in the builder before giving it a market");
  // One quiz per market: free the market first. "default" = fallback quiz.
  if (marketId === "default") {
    await prisma.quiz.updateMany({ where: { shop }, data: { isDefault: false } });
    return prisma.quiz.updateMany({ where: { shop, id }, data: { isDefault: true, marketId: null } });
  }
  if (marketId) await prisma.quiz.updateMany({ where: { shop, marketId }, data: { marketId: null } });
  return prisma.quiz.updateMany({ where: { shop, id }, data: { marketId: marketId || null, isDefault: false } });
}

export const deleteQuiz = (shop, id) => prisma.quiz.deleteMany({ where: { shop, id } });

// Mapping applies to future publishes only; the definition itself stays as imported.
export async function setRemap(shop, id, from, to) {
  const q = await prisma.quiz.findFirst({ where: { shop, id } });
  if (!q) throw new Error("Quiz not found");
  const remap = { ...(q.remap || {}) };
  if (to && /^gid:\/\/shopify\/(Collection|Product)\/\d+$/.test(to)) remap[from] = to;
  else delete remap[from];
  return prisma.quiz.update({ where: { id }, data: { remap } });
}

// Link handle: the quiz opens on #quiz-<handle> next to the market quiz. Empty = no link. Live after the next publish.
export async function setHandle(shop, id, raw) {
  const handle = String(raw || "").trim().toLowerCase() || null;
  if (handle && !HANDLE_RE.test(handle)) throw new Error("Link handle: lowercase letters, numbers and dashes (max 41), e.g. doftguide");
  if (handle && (await prisma.quiz.findFirst({ where: { shop, handle, NOT: { id } }, select: { id: true } })))
    throw new Error(`Another quiz already uses the link handle "${handle}"`);
  try {
    return await prisma.quiz.updateMany({ where: { shop, id }, data: { handle } });
  } catch (e) {
    if (e?.code === "P2002") throw new Error(`Another quiz already uses the link handle "${handle}"`);
    throw e;
  }
}

// The handle goes live only through publish; if publish fails (e.g. no file access yet), the old handle is put back,
// so the admin never shows a link that isn't live and later publishes don't keep failing on it.
export async function setHandleAndPublish(admin, shop, id, raw) {
  const prev = (await prisma.quiz.findFirst({ where: { shop, id }, select: { handle: true } }))?.handle ?? null;
  await setHandle(shop, id, raw);
  try {
    return await publish(admin, shop);
  } catch (e) {
    await prisma.quiz.updateMany({ where: { shop, id }, data: { handle: prev } });
    throw e;
  }
}

export async function setLeads(shop, id, pushLeads, subscribeLeads) {
  return prisma.quiz.updateMany({ where: { shop, id }, data: { pushLeads, subscribeLeads: pushLeads && subscribeLeads } });
}

// ids = this store's collection gids for one quiz variable (archetype); empty = remove.
// Result cards: subtitle fields, typed subtitles per product, the bundle the results hand off to. Bounded: the
// whole object ends up in the storefront metafield.
export async function setCards(shop, id, input) {
  const q = await prisma.quiz.findFirst({ where: { shop, id } });
  if (!q) throw new Error("Quiz not found");
  const fields = (Array.isArray(input?.fields) ? input.fields : []).filter((f) => typeof f === "string" && FIELD_RE.test(f)).slice(0, 4);
  const subtitles = {};
  for (const [gid, text] of Object.entries(input?.subtitles || {})) {
    const t = String(text || "").replace(/\s+/g, " ").trim().slice(0, 140);
    if (/^gid:\/\/shopify\/Product\/\d+$/.test(gid) && t) subtitles[gid] = t;
  }
  if (Object.keys(subtitles).length > 500) throw new Error("Too many typed subtitles (500 max)");
  const b = input?.bundle;
  const bundle = b && /^gid:\/\/shopify\/Product\/\d+$/.test(b.productId) && /^[a-z0-9][a-z0-9-]{0,254}$/i.test(b.handle || "")
    ? { productId: b.productId, handle: b.handle, title: String(b.title || "").slice(0, 200), max: Math.min(Math.max(parseInt(b.max, 10) || 6, 1), 12), label: String(b.label || "").trim().slice(0, 80) }
    : null;
  return prisma.quiz.update({ where: { id: q.id }, data: { cards: { fields, subtitles, bundle } } });
}

export async function setArchetype(shop, id, variableRef, ids) {
  const q = await prisma.quiz.findFirst({ where: { shop, id } });
  if (!q) throw new Error("Quiz not found");
  if (!quizVariables(q.definition).has(variableRef)) throw new Error("Unknown archetype");
  const archetypes = { ...(q.archetypes || {}) };
  const clean = (Array.isArray(ids) ? [...new Set(ids)] : []).filter((x) => /^gid:\/\/shopify\/Collection\/\d+$/.test(x)).slice(0, 20);
  if (clean.length) archetypes[variableRef] = clean;
  else delete archetypes[variableRef];
  return prisma.quiz.update({ where: { id: q.id }, data: { archetypes } });
}

// ---- one quiz, any store: find this store's products for a quiz made elsewhere (def.sources, see remap.js) ----
// On the Online Store now. Not onlineStoreUrl: Shopify leaves that empty for every product while the store has a password page.
const published = (p) => !!p.publishedAt && new Date(p.publishedAt) <= new Date();
// What this store sells on the Online Store right now; read once per request (reader) and only when a quiz needs it.
// ponytail: 2,000 products / 250 collections, page further if a store outgrows that.
async function storeItems(admin) {
  const products = [];
  let after = null;
  for (let page = 0; page < 20; page++) {
    const d = await gql(
      admin,
      `query($after:String){ products(first:100, after:$after, query:"status:active"){ pageInfo{ hasNextPage endCursor }
        nodes { id title handle publishedAt variants(first:5){ nodes { sku } } } } }`,
      { after },
    );
    for (const p of d.products.nodes)
      if (published(p)) products.push({ id: p.id, title: p.title, handle: p.handle, skus: p.variants.nodes.map((v) => v.sku).filter(Boolean) });
    if (!d.products.pageInfo.hasNextPage) break;
    after = d.products.pageInfo.endCursor;
  }
  const c = await gql(admin, `{ collections(first:250){ nodes { id title handle } } }`);
  return { products, collections: c.collections.nodes };
}
export function storeReader(admin) {
  let items;
  return () => (items ||= storeItems(admin));
}

// The ids one quiz runs with on this store: found automatically from its source entries, the admin's own picks on top.
// report = { sourceGid: "linked" | "picked" | "missing" }. A quiz without source entries costs no API call.
export async function linkQuiz(q, def, getStore) {
  if (!def?.sources || !Object.keys(def.sources).length) return { remap: q.remap || {}, report: {} };
  const { map, report } = linkSources(def, await getStore());
  return { remap: { ...map, ...(q.remap || {}) }, report };
}

// A quiz as a file another store can import: the live definition with this store's ids and a source entry for each.
export async function exportQuiz(admin, shop, id) {
  const q = await getQuiz(shop, id);
  const { remap } = await linkQuiz(q, q.definition, storeReader(admin));
  const def = applyRemap(q.definition, remap);
  const ids = [...referencedIds(def).keys()];
  const items = {};
  for (let i = 0; i < ids.length; i += 100) {
    const d = await gql(
      admin,
      `query($ids:[ID!]!){ nodes(ids:$ids){ ... on Collection { id title handle } ... on Product { id title handle variants(first:5){ nodes { sku } } } } }`,
      { ids: ids.slice(i, i + 100) },
    );
    for (const n of d.nodes) if (n?.id) items[n.id] = { title: n.title, handle: n.handle, skus: n.variants?.nodes.map((v) => v.sku).filter(Boolean) };
  }
  return { name: q.name, json: JSON.stringify(withSources(def, items), null, 1) + "\n" };
}

// Collections → product ids (collection sort order = tie-break order), products → handles.
// Used by publish and by the builder preview, so both see the same results.
// fields ("ns.key"): product metafields to read for the result-card subtitles → fieldText {gid: {"ns.key": text}}.
// ponytail: first 250 products per collection, page through if a collection grows past that.
export async function resolveCatalog(admin, defs, fields = []) {
  const ids = [...new Set(defs.flatMap((d) => [...referencedIds(d).keys()]))];
  // products: gid → handle, so the storefront can fetch /products/<handle>.js (market price, availability).
  const collections = {}, products = {}, titles = {};
  for (let i = 0; i < ids.length; i += 100) {
    const data = await gql(
      admin,
      `query($ids:[ID!]!){ nodes(ids:$ids){
        ... on Collection { id products(first:250, sortKey: COLLECTION_DEFAULT){ nodes { id handle title status publishedAt } } }
        ... on Product { id handle title status publishedAt } } }`,
      { ids: ids.slice(i, i + 100) },
    );
    for (const n of data.nodes) {
      if (!n?.id) continue;
      // Only what a shopper can open: a draft, archived or unpublished product would take a result slot and show nothing.
      const sold = (n.products ? n.products.nodes : [n]).filter((p) => p.status === "ACTIVE" && published(p));
      for (const p of sold) (products[p.id] = p.handle), (titles[p.id] = p.title);
      if (n.products) collections[n.id] = sold.map((p) => p.id);
    }
  }
  const fieldText = await readFields(admin, Object.keys(products), fields);
  return { collections, products, titles, fieldText };
}

// Every product gets an entry (empty when no field is set), so applyCards knows which products the quiz can show.
async function readFields(admin, productIds, fields) {
  const list = [...new Set(fields)].filter((f) => FIELD_RE.test(f)).slice(0, 4);
  const out = Object.fromEntries(productIds.map((id) => [id, {}]));
  if (!list.length) return out;
  const vars = list.map((_, j) => `$n${j}:String!,$k${j}:String!`).join(",");
  const sel = list.map((_, j) => `f${j}: metafield(namespace:$n${j}, key:$k${j}){ type value }`).join(" ");
  const args = Object.fromEntries(list.flatMap((f, j) => [[`n${j}`, f.split(".")[0]], [`k${j}`, f.split(".")[1]]]));
  for (let i = 0; i < productIds.length; i += 100) {
    const data = await gql(admin, `query($ids:[ID!]!,${vars}){ nodes(ids:$ids){ ... on Product { id ${sel} } } }`, { ids: productIds.slice(i, i + 100), ...args });
    for (const n of data.nodes) {
      if (!n?.id) continue;
      list.forEach((f, j) => {
        const t = n[`f${j}`] && metafieldText(n[`f${j}`].type, n[`f${j}`].value);
        if (t) out[n.id][f] = t;
      });
    }
  }
  return out;
}

// Product metafield definitions the subtitle can use (text-like types only).
export async function productTextFields(admin) {
  const data = await gql(admin, `{ metafieldDefinitions(first:250, ownerType: PRODUCT){ nodes { namespace key name type { name } } } }`);
  return data.metafieldDefinitions.nodes
    .filter((d) => isTextField(d.type.name) && !d.namespace.startsWith("shopify"))
    .map((d) => ({ id: `${d.namespace}.${d.key}`, name: d.name, type: d.type.name }));
}

// Writes what the storefront needs, no app-server call to render: the index metafield compass.quizzes plus one Shopify
// file per quiz with a handle (storefront.js plans it, files.server.js writes it). Only quizzes something can open go out:
// a market, the default, or a handle (#quiz-<handle>). Reads `definition` only: drafts never reach the storefront.
export async function publish(admin, shop) {
  // shortcut: no lock; two publishes at the same moment (two admin tabs) can let the older one win. Fine for one admin.
  const getStore = storeReader(admin);
  const quizzes = [];
  for (const q of (await listQuizzes(shop)).filter((x) => x.publishedAt && (x.marketId || x.isDefault || HANDLE_RE.test(x.handle || "")))) {
    const { remap } = await linkQuiz(q, q.definition, getStore);
    // Source entries are for the app (matching, export): the storefront never needs them.
    quizzes.push({ ...q, definition: { ...applyArchetypes(applyRemap(q.definition, remap), q.archetypes), sources: undefined } });
  }
  const { collections, products } = await resolveCatalog(admin, quizzes.map((q) => q.definition));
  // Per quiz: its own products and fields, so one quiz's subtitles never leak into another's.
  for (const q of quizzes) {
    const c = q.cards || {};
    const needsProducts = c.fields?.length || Object.keys(c.subtitles || {}).length;
    const { fieldText } = needsProducts ? await resolveCatalog(admin, [q.definition], c.fields || []) : { fieldText: {} };
    q.definition = applyCards(q.definition, c, fieldText);
    if (!q.subscribeLeads) q.definition = withoutConsentBox(q.definition);
  }
  const out = await writeStorefront(admin, {
    quizzes: quizzes.map((q) => ({ id: q.id, handle: q.handle, marketId: q.marketId, isDefault: q.isDefault, definition: q.definition })),
    catalog: { collections, products },
  });
  return { quizzes: quizzes.length, collections: Object.keys(collections).length, files: out.files, bytes: out.bytes };
}

// ---- builder: drafts, create, duplicate ----
const MAX_JSON = 900_000; // chars; a published quiz with a handle or over the index budget goes out as its own file

export async function getQuiz(shop, id) {
  const q = await prisma.quiz.findFirst({ where: { shop, id } });
  if (!q) throw new Response("Quiz not found", { status: 404 });
  return q;
}

export async function createQuiz(shop, name) {
  const n = String(name || "").trim().slice(0, 100) || "New quiz";
  return prisma.quiz.create({ data: { shop, name: n, definition: blankQuiz(n) } });
}

// No market: one quiz per market, so the copy waits for its own (e.g. a translated version).
export async function duplicateQuiz(shop, id) {
  const q = await getQuiz(shop, id);
  // The copy starts unpublished with the source's latest edits as its draft: it goes live only via Publish.
  return prisma.quiz.create({
    data: {
      shop, name: `${q.name} (copy)`.slice(0, 100), definition: q.definition, draft: q.draft ?? q.definition,
      remap: q.remap, archetypes: q.archetypes, cards: q.cards, pushLeads: q.pushLeads, subscribeLeads: q.subscribeLeads,
    },
  });
}

// A quiz file (the definition JSON, e.g. dev/magyx-scent-quiz.json): lands unpublished with the file as its draft, like a duplicate.
// A file with a handle (def.handle) that a quiz of this shop already has updates THAT quiz's draft instead (same id, so
// settings, link and analytics stay); the owner publishes it. → { quiz, updated }
export async function importFile(shop, text) {
  let def;
  try { def = JSON.parse(text); } catch { throw new Error("That file isn't quiz JSON"); }
  const { errors } = checkDraft(def);
  if (errors.length) throw new Error(errors[0]);
  const handle = typeof def.handle === "string" && HANDLE_RE.test(def.handle) ? def.handle : null;
  if (handle) {
    const same = await prisma.quiz.findFirst({ where: { shop, handle } });
    if (same) return { quiz: await prisma.quiz.update({ where: { id: same.id }, data: { draft: def } }), updated: true };
  }
  const name = String(def.name || "").trim().slice(0, 100) || "Imported quiz";
  return { quiz: await prisma.quiz.create({ data: { shop, name, definition: def, draft: def, handle } }), updated: false };
}

function checkDraft(def) {
  if (!def || typeof def !== "object" || Array.isArray(def)) throw new Error("Draft is not a quiz");
  if (JSON.stringify(def).length > MAX_JSON) throw new Error("Quiz is too large");
  return validate(def);
}

// Errors block the save: a draft that can't run must never become publishable by accident.
export async function saveDraft(shop, id, def, name) {
  const q = await getQuiz(shop, id);
  const { errors, warnings } = checkDraft(def);
  if (errors.length) return { ok: false, errors, warnings };
  const data = { draft: def };
  const n = String(name || "").trim().slice(0, 100);
  if (n) data.name = n;
  await prisma.quiz.update({ where: { id: q.id }, data });
  return { ok: true, errors, warnings };
}

export async function publishDraft(admin, shop, id) {
  const q = await getQuiz(shop, id);
  const next = q.draft ?? q.definition;
  const { errors } = checkDraft(next);
  if (errors.length) throw new Error(errors[0]);
  // Prisma: a nullable Json column is cleared with DbNull, not null.
  await prisma.quiz.update({ where: { id: q.id }, data: { definition: next, draft: Prisma.DbNull, publishedAt: new Date() } });
  try {
    return await publish(admin, shop);
  } catch (e) {
    // Storefront still has the old version: put the edits back into the draft so nothing is lost.
    await prisma.quiz.update({ where: { id: q.id }, data: { definition: q.definition, draft: q.draft ?? Prisma.DbNull, publishedAt: q.publishedAt } });
    throw e;
  }
}

export const discardDraft = (shop, id) => prisma.quiz.updateMany({ where: { shop, id }, data: { draft: Prisma.DbNull } });
