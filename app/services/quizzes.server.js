import prisma from "../db.server";
import { gql } from "./gql.server";
import { applyArchetypes, applyRemap, quizVariables, referencedIds } from "./remap";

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
  return prisma.quiz.create({ data: { shop, name: def.name || rhId, definition: def } });
}

export async function assignMarket(shop, id, marketId) {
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

export async function setLeads(shop, id, pushLeads, subscribeLeads) {
  return prisma.quiz.updateMany({ where: { shop, id }, data: { pushLeads, subscribeLeads: pushLeads && subscribeLeads } });
}

// ids = this store's collection gids for one quiz variable (archetype); empty = remove.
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

// Writes shop metafield compass.quizzes: everything the storefront needs, no app-server call to render.
// Collections are resolved to product ids here (collection sort order = tie-break order).
// ponytail: first 250 products per collection, page through if a collection grows past that.
export async function publish(admin, shop) {
  const quizzes = (await listQuizzes(shop)).map((q) => ({ ...q, definition: applyArchetypes(applyRemap(q.definition, q.remap), q.archetypes) }));
  const ids = [...new Set(quizzes.flatMap((q) => [...referencedIds(q.definition).keys()]))];
  // products: gid → handle, so the storefront can fetch /products/<handle>.js (market price, availability).
  const collections = {}, products = {};
  for (let i = 0; i < ids.length; i += 100) {
    const data = await gql(
      admin,
      `query($ids:[ID!]!){ nodes(ids:$ids){
        ... on Collection { id products(first:250, sortKey: COLLECTION_DEFAULT){ nodes { id handle } } }
        ... on Product { id handle } } }`,
      { ids: ids.slice(i, i + 100) },
    );
    for (const n of data.nodes) {
      if (!n?.id) continue;
      if (n.products) {
        collections[n.id] = n.products.nodes.map((p) => p.id);
        n.products.nodes.forEach((p) => (products[p.id] = p.handle));
      } else products[n.id] = n.handle;
    }
  }
  const value = {
    version: 1,
    default: quizzes.find((q) => q.isDefault)?.id ?? null,
    byMarket: Object.fromEntries(quizzes.filter((q) => q.marketId).map((q) => [q.marketId, q.id])),
    quizzes: Object.fromEntries(quizzes.map((q) => [q.id, q.definition])),
    catalog: { collections, products },
  };
  const json = JSON.stringify(value);
  if (json.length > 1_900_000) throw new Error("Quizzes too large for one metafield (2 MB)");
  const { shop: s } = await gql(admin, `{ shop { id } }`);
  const out = await gql(
    admin,
    `mutation($m:[MetafieldsSetInput!]!){ metafieldsSet(metafields:$m){ userErrors{ field message } } }`,
    { m: [{ ownerId: s.id, namespace: "compass", key: "quizzes", type: "json", value: json }] },
  );
  const err = out.metafieldsSet.userErrors[0];
  if (err) throw new Error(err.message);
  return { quizzes: quizzes.length, collections: Object.keys(collections).length };
}
