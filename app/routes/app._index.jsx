import { useEffect, useState } from "react";
import { useFetcher, useLoaderData } from "react-router";
import { Badge, BlockStack, Button, Card, EmptyState, IndexTable, InlineStack, Page, Select, Text, TextField } from "@shopify/polaris";
import { TitleBar, useAppBridge } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import { gql } from "../services/gql.server";
import { assignMarket, deleteQuiz, importRevenueHunt, listQuizzes, publish, setRemap } from "../services/quizzes.server";
import { referencedIds } from "../services/remap";

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const [quizzes, m] = await Promise.all([
    listQuizzes(session.shop),
    gql(admin, `{ markets(first: 50) { nodes { id name } } }`).catch(() => ({ markets: { nodes: [] } })),
  ]);
  // Every gid a quiz points at, plus what it's mapped to: look them all up in this store.
  const refs = quizzes.map((q) => [...referencedIds(q.definition)].map(([id, labels]) => ({ id, labels: [...labels], to: q.remap?.[id] || null })));
  const gids = [...new Set(refs.flat().flatMap((r) => [r.id, r.to]).filter(Boolean))];
  const titles = {};
  for (let i = 0; i < gids.length; i += 100) {
    const d = await gql(admin, `query($ids:[ID!]!){ nodes(ids:$ids){ ... on Collection { id title } ... on Product { id title } } }`, { ids: gids.slice(i, i + 100) });
    d.nodes.forEach((n) => n?.id && (titles[n.id] = n.title));
  }
  return {
    markets: m.markets.nodes,
    quizzes: quizzes.map((q, i) => ({
      id: q.id,
      name: q.name,
      market: q.isDefault ? "default" : q.marketId || "",
      questions: q.definition.questions?.length ?? 0,
      updatedAt: q.updatedAt,
      // Unmapped + not in this store = the quiz recommends nothing for that answer.
      refs: refs[i].map((r) => ({ ...r, type: r.id.includes("/Product/") ? "product" : "collection", title: titles[r.to || r.id] || null })),
    })),
  };
};

export const action = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const form = await request.formData();
  const intent = form.get("intent");
  try {
    if (intent === "import") {
      const from = String(form.get("from") || "").trim().toLowerCase();
      await importRevenueHunt(session.shop, String(form.get("rhId")).trim(), from || undefined);
    }
    else if (intent === "market") await assignMarket(session.shop, form.get("id"), form.get("market"));
    else if (intent === "delete") await deleteQuiz(session.shop, form.get("id"));
    else if (intent === "remap") await setRemap(session.shop, form.get("id"), String(form.get("from")), String(form.get("to") || ""));
    // Any change reaches the storefront only through publish, so always republish.
    const r = await publish(admin, session.shop);
    return { ok: true, message: `Published ${r.quizzes} quiz(zes)` };
  } catch (e) {
    return { ok: false, message: e.message };
  }
};

export default function Quizzes() {
  const { quizzes, markets } = useLoaderData();
  const fetcher = useFetcher();
  const shopify = useAppBridge();
  const [rhId, setRhId] = useState("");
  const [from, setFrom] = useState("");
  const busy = fetcher.state !== "idle";
  const submit = (data) => fetcher.submit(data, { method: "post" });
  const pick = async (q, r) => {
    const sel = await shopify.resourcePicker({ type: r.type, multiple: false, action: "select", filter: { variants: false } });
    if (sel?.[0]) submit({ intent: "remap", id: q.id, from: r.id, to: sel[0].id });
  };

  useEffect(() => {
    if (fetcher.data) shopify.toast.show(fetcher.data.message, { isError: !fetcher.data.ok });
  }, [fetcher.data, shopify]);

  const marketOptions = [
    { label: "Not shown", value: "" },
    { label: "Default (any other market)", value: "default" },
    ...markets.map((m) => ({ label: m.name, value: m.id })),
  ];

  return (
    <Page title="Quizzes">
      <TitleBar title="Quizzes" />
      <BlockStack gap="400">
        <Card>
          <BlockStack gap="200">
            <Text as="h2" variant="headingMd">Import from RevenueHunt</Text>
            <InlineStack gap="200" blockAlign="end">
              <div style={{ flex: 1 }}>
                <TextField
                  label="RevenueHunt quiz id"
                  helpText="From the builder URL (builder-quiz-id=…), e.g. TlxKVv"
                  value={rhId}
                  onChange={setRhId}
                  autoComplete="off"
                />
              </div>
              <div style={{ flex: 1 }}>
                <TextField
                  label="Source store (optional)"
                  helpText="Where RevenueHunt is installed, if not this store"
                  placeholder="name.myshopify.com"
                  value={from}
                  onChange={setFrom}
                  autoComplete="off"
                />
              </div>
              <Button variant="primary" loading={busy} disabled={!rhId} onClick={() => submit({ intent: "import", rhId, from })}>
                Import
              </Button>
            </InlineStack>
          </BlockStack>
        </Card>
        <Card padding="0">
          {quizzes.length === 0 ? (
            <EmptyState heading="No quizzes yet" image="">
              <p>Import your RevenueHunt quizzes above to start.</p>
            </EmptyState>
          ) : (
            <IndexTable
              resourceName={{ singular: "quiz", plural: "quizzes" }}
              itemCount={quizzes.length}
              selectable={false}
              headings={[{ title: "Quiz" }, { title: "Questions" }, { title: "Market" }, { title: "" }]}
            >
              {quizzes.map((q, i) => (
                <IndexTable.Row id={q.id} key={q.id} position={i}>
                  <IndexTable.Cell>
                    <Text as="span" fontWeight="semibold">{q.name}</Text>
                  </IndexTable.Cell>
                  <IndexTable.Cell>{q.questions}</IndexTable.Cell>
                  <IndexTable.Cell>
                    <Select
                      label="Market"
                      labelHidden
                      options={marketOptions}
                      value={q.market}
                      disabled={busy}
                      onChange={(market) => submit({ intent: "market", id: q.id, market })}
                    />
                  </IndexTable.Cell>
                  <IndexTable.Cell>
                    <Button tone="critical" variant="plain" disabled={busy} onClick={() => confirm(`Delete "${q.name}"? Its responses stay.`) && submit({ intent: "delete", id: q.id })}>
                      Delete
                    </Button>
                  </IndexTable.Cell>
                </IndexTable.Row>
              ))}
            </IndexTable>
          )}
        </Card>
        {quizzes.filter((q) => q.refs.length).map((q) => (
          <Card key={q.id}>
            <BlockStack gap="300">
              <BlockStack gap="100">
                <Text as="h2" variant="headingMd">{q.name}: products to recommend</Text>
                <Text as="p" tone="subdued">Pick this store's collection or product for each answer. Saving republishes the quiz.</Text>
              </BlockStack>
              {q.refs.map((r) => (
                <InlineStack key={r.id} align="space-between" blockAlign="center" gap="200">
                  <BlockStack gap="050">
                    <Text as="span" fontWeight="semibold">{r.labels.join(", ") || r.id}</Text>
                    <InlineStack gap="200" blockAlign="center">
                      {r.title ? <Text as="span">{r.title}</Text> : <Badge tone="critical">Not in this store, so nothing is recommended</Badge>}
                      {r.to && <Badge>Mapped</Badge>}
                    </InlineStack>
                  </BlockStack>
                  <InlineStack gap="200">
                    {r.to && <Button variant="plain" disabled={busy} onClick={() => submit({ intent: "remap", id: q.id, from: r.id, to: "" })}>Reset</Button>}
                    <Button disabled={busy} onClick={() => pick(q, r)}>{r.type === "product" ? "Choose product" : "Choose collection"}</Button>
                  </InlineStack>
                </InlineStack>
              ))}
            </BlockStack>
          </Card>
        ))}
      </BlockStack>
    </Page>
  );
}
