import { useLoaderData, useSearchParams } from "react-router";
import { Badge, BlockStack, Card, DataTable, InlineStack, Layout, Page, Text } from "@shopify/polaris";
import { TitleBar } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { productTitles, shopFacts } from "../services/analytics.server";
import { readableAnswers } from "../services/quiz-analytics";
import { formatDate, formatMoney } from "../components/format";

export const loader = async ({ request, params }) => {
  const { admin, session } = await authenticate.admin(request);
  const r = await prisma.response.findFirst({ where: { id: params.id, shop: session.shop } });
  if (!r) throw new Response("Not found", { status: 404 });
  const [quiz, orders, facts, titles] = await Promise.all([
    prisma.quiz.findFirst({ where: { id: r.quizId, shop: session.shop } }),
    prisma.quizOrder.findMany({ where: { shop: session.shop, responseId: r.id } }),
    shopFacts(admin),
    productTitles(admin, r.recommended).catch(() => ({})),
  ]);
  return {
    r: { id: r.id, createdAt: r.createdAt, completedAt: r.completedAt, email: r.email, tags: r.tags, scores: r.scores, leadSyncedAt: r.leadSyncedAt },
    quizName: quiz?.name ?? "Deleted quiz",
    answers: quiz ? readableAnswers(quiz.definition, r) : [],
    products: r.recommended.map((id) => titles[id] || id.split("/").pop()),
    orders: orders.map((o) => ({ id: o.id.split("/").pop(), total: Number(o.totalShop), createdAt: o.createdAt })),
    currency: facts.currencyCode,
  };
};

export default function ResponseDetail() {
  const d = useLoaderData();
  const [params] = useSearchParams();
  const scores = Object.entries(d.r.scores || {}).sort((a, b) => b[1] - a[1]);
  return (
    <Page
      title={formatDate(d.r.createdAt)}
      subtitle={d.quizName}
      backAction={{ content: "Responses", url: `/app/responses?${params}` }}
      titleMetadata={d.r.completedAt ? <Badge tone="success">Completed</Badge> : <Badge>Dropped off</Badge>}
    >
      <TitleBar title="Response" />
      <Layout>
        <Layout.Section>
          <Card padding="0">
            <DataTable columnContentTypes={["text", "text"]} headings={["Question", "Answer"]} rows={d.answers.map((a) => [a.question, a.answer])} />
          </Card>
        </Layout.Section>
        <Layout.Section variant="oneThird">
          <BlockStack gap="400">
            <Card>
              <BlockStack gap="200">
                <Text as="h2" variant="headingSm">Customer</Text>
                <Text as="p">{d.r.email || "No email given"}</Text>
                {d.r.leadSyncedAt && <Badge tone="success">Sent to Shopify customers</Badge>}
                <InlineStack gap="100">{d.r.tags.map((t) => <Badge key={t}>{t}</Badge>)}</InlineStack>
              </BlockStack>
            </Card>
            <Card>
              <BlockStack gap="200">
                <Text as="h2" variant="headingSm">Scores</Text>
                {scores.length ? scores.map(([k, v], i) => (
                  <InlineStack key={k} align="space-between">
                    <Text as="span" fontWeight={i === 0 ? "bold" : "regular"}>{k}</Text>
                    <Text as="span">{v}</Text>
                  </InlineStack>
                )) : <Text as="p" tone="subdued">None</Text>}
              </BlockStack>
            </Card>
            <Card>
              <BlockStack gap="200">
                <Text as="h2" variant="headingSm">Recommended</Text>
                {d.products.length ? d.products.map((p, i) => <Text as="p" key={i}>{p}</Text>) : <Text as="p" tone="subdued">Nothing yet</Text>}
              </BlockStack>
            </Card>
            <Card>
              <BlockStack gap="200">
                <Text as="h2" variant="headingSm">Orders</Text>
                {d.orders.length ? d.orders.map((o) => (
                  <InlineStack key={o.id} align="space-between">
                    <Text as="span">#{o.id}</Text>
                    <Text as="span">{formatMoney(o.total, d.currency, { decimals: 2 })}</Text>
                  </InlineStack>
                )) : <Text as="p" tone="subdued">No order from this quiz run</Text>}
              </BlockStack>
            </Card>
          </BlockStack>
        </Layout.Section>
      </Layout>
    </Page>
  );
}
