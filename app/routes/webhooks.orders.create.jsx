// Idempotent (upsert by order id) and no Admin API calls, so Shopify's retries are harmless.
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { quizOrderFromWebhook } from "../services/attribution";

export const action = async ({ request }) => {
  const { shop, payload } = await authenticate.webhook(request);
  const row = quizOrderFromWebhook(shop, payload);
  if (row) {
    const resp = await prisma.response.findUnique({ where: { id: row.responseId }, select: { quizId: true } });
    row.quizId = resp?.quizId ?? null;
    await prisma.quizOrder.upsert({ where: { id: row.id }, update: row, create: row });
  }
  return new Response();
};
