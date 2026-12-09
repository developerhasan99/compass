// The storefront sets cart attribute `_compass=<responseId>` when a quiz product is added to cart.
// Response id from the `_compass` cart attribute (orders and checkouts carry it as note_attributes), or null.
export function quizResponseId(payload) {
  const attr = (payload?.note_attributes || []).find((a) => a.name === "_compass");
  return attr?.value ? String(attr.value).slice(0, 64) : null;
}

// Pure: orders/create webhook payload → QuizOrder row, or null if the order didn't come from a quiz.
export function quizOrderFromWebhook(shop, payload) {
  const responseId = quizResponseId(payload);
  if (!responseId) return null;
  return {
    id: payload.admin_graphql_api_id,
    shop,
    responseId,
    createdAt: new Date(payload.created_at),
    totalShop: payload.total_price_set?.shop_money?.amount ?? payload.total_price ?? "0",
  };
}
