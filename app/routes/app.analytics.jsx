import { useState } from "react";
import { useLoaderData } from "react-router";
import { BlockStack, Box, Card, DataTable, EmptyState, InlineGrid, InlineStack, Layout, Page, ProgressBar, Text } from "@shopify/polaris";
import { TitleBar } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import { loadRows, pickQuiz, productTitles, rangeFrom, shopFacts } from "../services/analytics.server";
import { choices, daily, funnel, topProducts, totals } from "../services/quiz-analytics";
import { Filters } from "../components/filters";
import { formatMoney, formatNumber, formatPercent } from "../components/format";

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const url = new URL(request.url);
  const range = rangeFrom(url);
  const { quiz, quizzes } = await pickQuiz(session.shop, url);
  if (!quiz) return { quizzes };
  const [facts, [responses, orders], [prevResponses, prevOrders]] = await Promise.all([
    shopFacts(admin),
    loadRows(session.shop, quiz.id, range.from, range.to),
    loadRows(session.shop, quiz.id, range.prevFrom, range.prevTo, { full: false }),
  ]);
  const top = topProducts(responses);
  const titles = await productTitles(admin, top.map((p) => p.id)).catch(() => ({}));
  return {
    quizzes,
    quizId: quiz.id,
    rangeId: range.id,
    currency: facts.currencyCode,
    now: totals(responses, orders),
    prev: totals(prevResponses, prevOrders),
    series: daily(responses, orders, range.from, range.to, facts.ianaTimezone),
    funnel: funnel(quiz.definition, responses),
    choices: choices(quiz.definition, responses),
    top: top.map((p) => ({ ...p, title: titles[p.id] || p.id.split("/").pop() })),
  };
};

function Delta({ now, prev, percent }) {
  if (!prev) return <Text as="span" variant="bodySm" tone="subdued">No previous data</Text>;
  const d = percent ? now - prev : (now - prev) / prev;
  const label = percent ? `${d >= 0 ? "+" : ""}${(d * 100).toFixed(1)} pts` : `${d >= 0 ? "+" : ""}${(d * 100).toFixed(1)}%`;
  return <Text as="span" variant="bodySm" tone={d >= 0 ? "success" : "critical"}>{label} vs previous period</Text>;
}

function Metric({ label, value, children }) {
  return (
    <Card>
      <BlockStack gap="100">
        <Text as="span" tone="subdued">{label}</Text>
        <Text as="p" variant="headingLg">{value}</Text>
        {children}
      </BlockStack>
    </Card>
  );
}

/** Daily responses as bars (green = day with quiz orders); plain divs + Polaris tokens, same approach as Ribbon. */
function DailyChart({ series, currency }) {
  const [hover, setHover] = useState(null);
  const max = Math.max(1, ...series.map((d) => d.responses));
  const W = 100 / series.length;
  const h = hover != null ? series[hover] : null;
  return (
    <BlockStack gap="300">
      <Text as="span" variant="bodySm" tone="subdued">
        {h ? `${h.day}: ${h.responses} responses · ${h.orders} orders · ${formatMoney(h.revenue, currency)}` : "Hover a day for details"}
      </Text>
      <div style={{ position: "relative", height: 180, borderBottom: "var(--p-border-width-025) solid var(--p-color-border)" }} onMouseLeave={() => setHover(null)}>
        {series.map((d, i) => (
          <div key={d.day} onMouseEnter={() => setHover(i)}
            style={{ position: "absolute", bottom: 0, left: `${i * W}%`, width: `${W}%`, height: "100%", display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
            <div style={{ width: "70%", maxWidth: 24, height: `${(d.responses / max) * 100}%`, minHeight: d.responses ? 2 : 0, borderRadius: "3px 3px 0 0",
              background: d.orders ? "var(--p-color-bg-fill-success)" : "var(--p-color-bg-fill-brand)", opacity: hover == null || hover === i ? 1 : 0.55 }} />
          </div>
        ))}
      </div>
      <InlineStack align="space-between">
        <Text as="span" variant="bodyXs" tone="subdued">{series[0]?.day}</Text>
        <Text as="span" variant="bodyXs" tone="subdued">Green = day with quiz orders</Text>
        <Text as="span" variant="bodyXs" tone="subdued">{series[series.length - 1]?.day}</Text>
      </InlineStack>
    </BlockStack>
  );
}

export default function Analytics() {
  const d = useLoaderData();
  if (!d.quizId) {
    return (
      <Page title="Analytics">
        <TitleBar title="Analytics" />
        <Card><EmptyState heading="No quizzes yet" image=""><p>Import a quiz first.</p></EmptyState></Card>
      </Page>
    );
  }
  const { now, prev, currency } = d;
  return (
    <Page title="Analytics" fullWidth>
      <TitleBar title="Analytics" />
      <BlockStack gap="400">
        <Filters quizzes={d.quizzes} quizId={d.quizId} rangeId={d.rangeId} />
        <InlineGrid columns={{ xs: 1, sm: 2, md: 5 }} gap="400">
          <Metric label="Quiz responses" value={formatNumber(now.responses)}><Delta now={now.responses} prev={prev.responses} /></Metric>
          <Metric label="Completion rate" value={formatPercent(now.completionRate)}>
            <Text as="span" variant="bodySm" tone="subdued">Drop-off {formatPercent(1 - now.completionRate)}</Text>
          </Metric>
          <Metric label="Orders from quiz" value={formatNumber(now.orders)}><Delta now={now.orders} prev={prev.orders} /></Metric>
          <Metric label="Revenue from quiz" value={formatMoney(now.revenue, currency)}><Delta now={now.revenue} prev={prev.revenue} /></Metric>
          <Metric label="Conversion rate" value={formatPercent(now.conversion)}>
            <Text as="span" variant="bodySm" tone="subdued">Orders ÷ responses · AOV {formatMoney(now.aov, currency)}</Text>
          </Metric>
        </InlineGrid>
        <Card>
          <BlockStack gap="300">
            <Text as="h2" variant="headingMd">Responses per day</Text>
            <DailyChart series={d.series} currency={currency} />
          </BlockStack>
        </Card>
        <Layout>
          <Layout.Section>
            <Card padding="0">
              <Box padding="400"><Text as="h2" variant="headingMd">Drop-off by question</Text></Box>
              <DataTable
                columnContentTypes={["text", "numeric", "numeric", "numeric"]}
                headings={["Question", "Views", "Left here", "Drop-off"]}
                rows={d.funnel.map((s) => [s.label, formatNumber(s.views), formatNumber(s.exits), formatPercent(s.dropRate)])}
              />
            </Card>
          </Layout.Section>
          <Layout.Section variant="oneThird">
            <Card padding="0">
              <Box padding="400"><Text as="h2" variant="headingMd">Most recommended products</Text></Box>
              <DataTable columnContentTypes={["text", "numeric"]} headings={["Product", "Shown"]} rows={d.top.map((p) => [p.title, formatNumber(p.shown)])} />
            </Card>
          </Layout.Section>
        </Layout>
        <Card>
          <BlockStack gap="500">
            <Text as="h2" variant="headingMd">Selected choices</Text>
            {d.choices.length === 0 && <Text as="p" tone="subdued">No answers in this period.</Text>}
            <InlineGrid columns={{ xs: 1, md: 2 }} gap="600">
              {d.choices.map((q) => (
                <BlockStack key={q.ref} gap="200">
                  <Text as="h3" variant="headingSm">{q.label}</Text>
                  <Text as="span" variant="bodySm" tone="subdued">{formatNumber(q.answered)} answers</Text>
                  {q.options.map((o) => (
                    <BlockStack key={o.label} gap="100">
                      <InlineStack align="space-between" wrap={false} gap="200">
                        <Text as="span" variant="bodySm">{o.label}</Text>
                        <Text as="span" variant="bodySm" tone="subdued">{formatPercent(o.share)}</Text>
                      </InlineStack>
                      <ProgressBar progress={o.share * 100} size="small" />
                    </BlockStack>
                  ))}
                </BlockStack>
              ))}
            </InlineGrid>
          </BlockStack>
        </Card>
      </BlockStack>
    </Page>
  );
}
