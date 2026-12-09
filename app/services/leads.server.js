// Quiz lead → Shopify customer. Adds tags (never replaces the customer's own) and, only when asked,
// subscribes to email marketing — never overrides a customer who unsubscribed or is pending confirmation.
import { gql } from "./gql.server.js";

export const LEAD_TAG = "quiz-lead";

const SUBSCRIBED = (optInLevel) => ({
  marketingState: "SUBSCRIBED",
  marketingOptInLevel: optInLevel || "SINGLE_OPT_IN",
  consentUpdatedAt: new Date().toISOString(),
});

function check(payload) {
  const err = payload?.userErrors?.[0];
  if (err) throw new Error(err.message);
  return payload;
}

// subscribe = null (no consent) or { optInLevel } from the quiz's email step. Returns "created" | "updated".
export async function pushLead(admin, { email, tags = [], subscribe = null }, retried = false) {
  const allTags = [...new Set([...tags, LEAD_TAG])];
  const { customerByIdentifier: c } = await gql(
    admin,
    `query($e:String!){ customerByIdentifier(identifier:{emailAddress:$e}){ id defaultEmailAddress{ marketingState } } }`,
    { e: email },
  );
  if (!c) {
    const input = { email, tags: allTags };
    if (subscribe) input.emailMarketingConsent = SUBSCRIBED(subscribe.optInLevel);
    const out = await gql(admin, `mutation($i:CustomerInput!){ customerCreate(input:$i){ userErrors{ field message } } }`, { i: input });
    const err = out.customerCreate?.userErrors?.[0];
    // Two runs with the same new email at once: the other one created it first → update it instead.
    if (err && /taken/i.test(err.message) && !retried) return pushLead(admin, { email, tags, subscribe }, true);
    check(out.customerCreate);
    return "created";
  }
  check((await gql(admin, `mutation($id:ID!,$t:[String!]!){ tagsAdd(id:$id, tags:$t){ userErrors{ field message } } }`, { id: c.id, t: allTags })).tagsAdd);
  if (subscribe && c.defaultEmailAddress?.marketingState === "NOT_SUBSCRIBED") {
    const out = await gql(
      admin,
      `mutation($i:CustomerEmailMarketingConsentUpdateInput!){ customerEmailMarketingConsentUpdate(input:$i){ userErrors{ field message } } }`,
      { i: { customerId: c.id, emailMarketingConsent: SUBSCRIBED(subscribe.optInLevel) } },
    );
    check(out.customerEmailMarketingConsentUpdate);
  }
  return "updated";
}
