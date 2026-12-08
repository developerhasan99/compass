// Pure: orders/create webhook payload → QuizOrder row, or null if the order didn't come from a quiz.
// The storefront sets cart attribute `_compass=<responseId>` when a quiz product is added to cart.
export function quizOrderFromWebhook(shop, payload) {
  const attr = (payload.note_attributes || []).find((a) => a.name === "_compass");
  if (!attr?.value) return null;
  return {
    id: payload.admin_graphql_api_id,
    shop,
    responseId: String(attr.value).slice(0, 64),
    createdAt: new Date(payload.created_at),
    totalShop: payload.total_price_set?.shop_money?.amount ?? payload.total_price ?? "0",
  };
}
