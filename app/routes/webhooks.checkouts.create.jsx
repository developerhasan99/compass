// Marks the quiz run whose cart reached checkout. First checkout wins; Shopify's retries are no-ops.
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { quizResponseId } from "../services/attribution";

export const action = async ({ request }) => {
  const { shop, payload } = await authenticate.webhook(request);
  const id = quizResponseId(payload);
  if (id) await prisma.response.updateMany({ where: { id, shop, checkoutAt: null }, data: { checkoutAt: new Date() } });
  return new Response();
};
