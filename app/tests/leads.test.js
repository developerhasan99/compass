import test from "node:test";
import assert from "node:assert/strict";
import { LEAD_TAG, pushLead } from "../services/leads.server.js";

// Fake admin.graphql: answers the lookup with `existing`, records every mutation.
function fakeAdmin(existing) {
  const calls = [];
  return {
    calls,
    graphql: async (query, { variables }) => {
      calls.push({ query, variables });
      let data;
      if (query.includes("customerByIdentifier")) data = { customerByIdentifier: existing };
      else if (query.includes("customerCreate")) data = { customerCreate: { userErrors: [] } };
      else if (query.includes("tagsAdd")) data = { tagsAdd: { userErrors: [] } };
      else if (query.includes("customerEmailMarketingConsentUpdate")) data = { customerEmailMarketingConsentUpdate: { userErrors: [] } };
      return { json: async () => ({ data }) };
    },
  };
}
const mutations = (a) => a.calls.slice(1).map((c) => c.query.match(/\{\s*(\w+)\(/)[1]);

test("new email → customerCreate with answer tags + quiz-lead, no consent unless asked", async () => {
  const a = fakeAdmin(null);
  assert.equal(await pushLead(a, { email: "a@b.se", tags: ["archetype:sensual"] }), "created");
  assert.deepEqual(mutations(a), ["customerCreate"]);
  assert.deepEqual(a.calls[1].variables.i, { email: "a@b.se", tags: ["archetype:sensual", LEAD_TAG] });
});

test("new email + subscribe → created as SUBSCRIBED single opt-in", async () => {
  const a = fakeAdmin(null);
  await pushLead(a, { email: "a@b.se", tags: [], subscribe: { optInLevel: "SINGLE_OPT_IN" } });
  const c = a.calls[1].variables.i.emailMarketingConsent;
  assert.equal(c.marketingState, "SUBSCRIBED");
  assert.equal(c.marketingOptInLevel, "SINGLE_OPT_IN");
});

test("existing customer → tags added (never replaced), consent only from NOT_SUBSCRIBED", async () => {
  const a = fakeAdmin({ id: "gid://shopify/Customer/1", defaultEmailAddress: { marketingState: "NOT_SUBSCRIBED" } });
  assert.equal(await pushLead(a, { email: "a@b.se", tags: ["archetype:bold"], subscribe: { optInLevel: "SINGLE_OPT_IN" } }), "updated");
  assert.deepEqual(mutations(a), ["tagsAdd", "customerEmailMarketingConsentUpdate"]);
  assert.deepEqual(a.calls[1].variables.t, ["archetype:bold", LEAD_TAG]);
});

test("customer who unsubscribed or is pending is never re-subscribed", async () => {
  for (const state of ["UNSUBSCRIBED", "PENDING", "SUBSCRIBED"]) {
    const a = fakeAdmin({ id: "gid://shopify/Customer/1", defaultEmailAddress: { marketingState: state } });
    await pushLead(a, { email: "a@b.se", tags: [], subscribe: { optInLevel: "SINGLE_OPT_IN" } });
    assert.deepEqual(mutations(a), ["tagsAdd"], state);
  }
});

test("Shopify userErrors surface as an error", async () => {
  const a = fakeAdmin(null);
  a.graphql = async (q) => ({ json: async () => ({ data: q.includes("customerByIdentifier") ? { customerByIdentifier: null } : { customerCreate: { userErrors: [{ message: "Email is invalid" }] } } }) });
  await assert.rejects(pushLead(a, { email: "x@y", tags: [] }), /Email is invalid/);
});

test("email taken by a parallel run → looks the customer up again and adds tags", async () => {
  let lookups = 0;
  const calls = [];
  const a = {
    graphql: async (q) => {
      calls.push(q);
      let data;
      if (q.includes("customerByIdentifier")) data = { customerByIdentifier: lookups++ ? { id: "gid://shopify/Customer/2", defaultEmailAddress: { marketingState: "SUBSCRIBED" } } : null };
      else if (q.includes("customerCreate")) data = { customerCreate: { userErrors: [{ message: "Email has already been taken" }] } };
      else data = { tagsAdd: { userErrors: [] } };
      return { json: async () => ({ data }) };
    },
  };
  assert.equal(await pushLead(a, { email: "a@b.se", tags: ["x"] }), "updated");
  assert.equal(calls.filter((q) => q.includes("tagsAdd")).length, 1);
});
