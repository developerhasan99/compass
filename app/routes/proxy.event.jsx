// Storefront → /apps/compass/event (Shopify App Proxy, signature checked by authenticate.public.appProxy).
// The browser sends the whole run state after every step; we overwrite the row, so retries/duplicates are harmless.
// Public endpoint: validate everything, store nothing we can't bound.
import { authenticate } from "../shopify.server";
import prisma from "../db.server";

const ID = /^[A-Za-z0-9_-]{8,64}$/;
const REF = /^[A-Za-z0-9_:\/.-]{1,128}$/;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}$/;
const refs = (a, max) => (Array.isArray(a) ? a.filter((x) => typeof x === "string" && REF.test(x)).slice(0, max) : []);

export const action = async ({ request }) => {
  const { session } = await authenticate.public.appProxy(request);
  if (!session) return new Response(null, { status: 401 });
  const shop = session.shop;

  let body;
  try {
    body = await request.json();
  } catch {
    return new Response(null, { status: 400 });
  }
  if (!ID.test(body?.id ?? "") || typeof body.quizId !== "string") return new Response(null, { status: 400 });

  const quiz = await prisma.quiz.findFirst({ where: { id: body.quizId, shop }, select: { id: true } });
  if (!quiz) return new Response(null, { status: 404 });

  const answers = {};
  for (const [k, v] of Object.entries(body.answers ?? {}).slice(0, 100)) if (REF.test(k)) answers[k] = refs(v, 20);
  const scores = {};
  for (const [k, v] of Object.entries(body.scores ?? {}).slice(0, 50)) if (REF.test(k) && Number.isFinite(v)) scores[k] = v;

  const row = {
    shop,
    quizId: quiz.id,
    marketId: REF.test(body.marketId ?? "") ? body.marketId : null,
    path: refs(body.path, 200),
    answers,
    scores,
    tags: refs(body.tags, 50),
    recommended: refs(body.recommended, 50),
    email: EMAIL.test(body.email ?? "") ? body.email.toLowerCase() : null,
    completedAt: body.completed ? new Date() : null,
  };
  await prisma.response.upsert({ where: { id: body.id }, update: row, create: { id: body.id, ...row } });
  return new Response(null, { status: 204 });
};
