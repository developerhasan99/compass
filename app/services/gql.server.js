// Admin GraphQL call that fails with Shopify's actual message (the library's
// error only says "Review 'graphQLErrors' for details" and logs a huge object).
export const throttle = { tries: 3, waitMs: 2000 };

// Shopify refuses a call when the shop's API allowance is used up ("THROTTLED") and nothing has run: the allowance
// refills within seconds, so wait and ask again instead of failing a publish.
export async function gql(admin, query, variables, tries = throttle.tries) {
  try {
    return await once(admin, query, variables);
  } catch (e) {
    if (tries <= 1 || !(e instanceof Error) || !/throttled/i.test(e.message)) throw e;
    await new Promise((r) => setTimeout(r, throttle.waitMs));
    return gql(admin, query, variables, tries - 1);
  }
}

async function once(admin, query, variables) {
  let json;
  try {
    json = await (await admin.graphql(query, { variables })).json();
  } catch (e) {
    if (e instanceof Response) throw e; // auth redirects must pass through
    const errs = e?.body?.errors?.graphQLErrors ?? e?.errors?.graphQLErrors;
    throw new Error(errs ? errs.map((x) => x.message).join("; ") : String(e?.message ?? e));
  }
  if (json.errors) throw new Error(JSON.stringify(json.errors));
  return json.data;
}
