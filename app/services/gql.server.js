// Admin GraphQL call that fails with Shopify's actual message (the library's
// error only says "Review 'graphQLErrors' for details" and logs a huge object).
export async function gql(admin, query, variables) {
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
