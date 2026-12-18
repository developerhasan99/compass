// Storefront → /apps/compass/event (Shopify App Proxy, signature checked by authenticate.public.appProxy).
// The browser sends the whole run state after every step; we overwrite the row, so retries/duplicates are harmless.
// Public endpoint: validate everything, store nothing we can't bound.
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { pushLead } from "../services/leads.server";
import { answerTags, leadConsent } from "../services/remap";

// Leads come from a public endpoint: cap how many one store can push per minute, so a script can't flood Customers.
const LEADS_PER_MINUTE = 30;

const ID = /^[A-Za-z0-9_-]{8,64}$/;
const REF = /^[A-Za-z0-9_:\/.-]{1,128}$/;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}$/;
const refs = (a, max) => (Array.isArray(a) ? a.filter((x) => typeof x === "string" && REF.test(x)).slice(0, max) : []);

export const action = async ({ request }) => {
  const { session, admin } = await authenticate.public.appProxy(request);
  if (!session) return new Response(null, { status: 401 });
  const shop = session.shop;

  let body;
  try {
    body = await request.json();
  } catch {
    return new Response(null, { status: 400 });
  }
  if (!ID.test(body?.id ?? "") || typeof body.quizId !== "string") return new Response(null, { status: 400 });

  const quiz = await prisma.quiz.findFirst({ where: { id: body.quizId, shop }, select: { id: true, pushLeads: true, subscribeLeads: true } });
  if (!quiz) return new Response(null, { status: 404 });

  const answers = {};
  for (const [k, v] of Object.entries(body.answers ?? {}).slice(0, 100)) if (REF.test(k)) answers[k] = refs(v, 32); // a multi-select block may allow up to 32 picks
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
  };
  const now = new Date();
  await prisma.response.upsert({
    where: { id: body.id },
    update: row,
    create: { id: body.id, ...row, completedAt: body.completed ? now : null, cartedAt: body.carted === true ? now : null },
  });
  // Completion time = first report that says completed; later reports (going back, add to cart) never move it.
  if (body.completed) await prisma.response.updateMany({ where: { id: body.id, shop, completedAt: null }, data: { completedAt: now } });
  // First add to cart only: never cleared by later snapshots, never moved by repeats.
  if (body.carted === true) await prisma.response.updateMany({ where: { id: body.id, shop, cartedAt: null }, data: { cartedAt: new Date() } });

  // Lead → Shopify customer, once per run: the claim (leadSyncedAt null → now) wins for exactly one event.
  // Tags are recomputed from the stored quiz (never the browser's list); consent follows the quiz's email step: with a
  // consent checkbox only a visitor who ticked it (consent: true, nothing else counts) is subscribed.
  if (quiz.pushLeads && row.email && body.completed && admin) {
    const recent = await prisma.response.count({ where: { shop, leadSyncedAt: { gt: new Date(Date.now() - 60_000) } } });
    if (recent >= LEADS_PER_MINUTE) {
      console.error(`[compass] lead push skipped for ${shop} response ${body.id}: over ${LEADS_PER_MINUTE}/min`);
      return new Response(null, { status: 204 });
    }
    const claim = await prisma.response.updateMany({ where: { id: body.id, shop, leadSyncedAt: null }, data: { leadSyncedAt: new Date() } });
    if (claim.count === 1) {
      try {
        const { definition } = await prisma.quiz.findUnique({ where: { id: quiz.id }, select: { definition: true } });
        const subscribe = quiz.subscribeLeads ? leadConsent(definition, body.consent === true) : null;
        await pushLead(admin, { email: row.email, tags: answerTags(definition, row.answers), subscribe });
      } catch (e) {
        await prisma.response.updateMany({ where: { id: body.id, shop }, data: { leadSyncedAt: null } });
        console.error(`[compass] lead push failed for ${shop} response ${body.id}: ${e.message}`);
      }
    }
  }
  return new Response(null, { status: 204 });
};
