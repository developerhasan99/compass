import { authenticate } from "../shopify.server";
import { gql } from "../services/gql.server";

// Builder preview: one product in the storefront's /products/<handle>.js shape (prices in cents, shop currency).
export const loader = async ({ request }) => {
  const { admin } = await authenticate.admin(request);
  const handle = new URL(request.url).searchParams.get("handle") || "";
  if (!/^[a-z0-9][a-z0-9-]{0,254}$/i.test(handle)) return Response.json(null, { status: 400 });
  const data = await gql(
    admin,
    `query($q:String!){ products(first:1, query:$q){ nodes {
      title handle featuredMedia { preview { image { url } } }
      variants(first:50){ nodes { legacyResourceId title price compareAtPrice availableForSale image { url } } } } } }`,
    { q: `handle:'${handle}'` },
  );
  const p = data.products.nodes.find((n) => n.handle === handle);
  if (!p) return Response.json(null, { status: 404 });
  const cents = (v) => (v == null ? null : Math.round(Number(v) * 100));
  return Response.json({
    title: p.title,
    featured_image: p.featuredMedia?.preview?.image?.url || "",
    variants: p.variants.nodes.map((v) => ({
      id: Number(v.legacyResourceId), title: v.title, price: cents(v.price), compare_at_price: cents(v.compareAtPrice),
      available: v.availableForSale, featured_image: v.image ? { src: v.image.url } : null,
    })),
  });
};
