import { useLoaderData } from "react-router";
import { BlockStack, Box, Button, Card, DataTable, EmptyState, InlineGrid, InlineStack, Layout, Page, Text } from "@shopify/polaris";
import { TitleBar } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import { loadRows, pickQuiz, productTitles, rangeFrom, shopFacts } from "../services/analytics.server";
import { daily, topProducts, totals } from "../services/quiz-analytics";
import { Filters } from "../components/filters";
import { TrendChart } from "../components/trend-chart";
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
  const series = daily(responses, orders, range.from, range.to, facts.ianaTimezone);
  return {
    quizzes,
    quizId: quiz.id,
    rangeId: range.id,
    currency: facts.currencyCode,
    now: totals(responses, orders),
    prev: totals(prevResponses, prevOrders),
    series,
    prevSeries: daily(prevResponses, prevOrders, range.prevFrom, range.prevTo, facts.ianaTimezone, series.length),
    top: top.map((p) => ({ ...p, title: titles[p.id] || p.id.split("/").pop() })),
  };
};

function Delta({ now, prev, percent }) {
  if (!prev) return <Text as="span" variant="bodySm" tone="subdued">No previous data</Text>;
  const d = percent ? now - prev : (now - prev) / prev;
  const label = percent ? `${d >= 0 ? "+" : ""}${(d * 100).toFixed(1)} pts` : `${d >= 0 ? "↑" : "↓"} ${Math.abs(d * 100).toFixed(1)}%`;
  return <Text as="span" variant="bodySm" fontWeight="medium" tone={d >= 0 ? "success" : "critical"}>{label} vs previous period</Text>;
}

const compact = (v) => new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(v);
const rateOf = (key) => (d) => (d.responses ? d[key] / d.responses : null); // no starts that day = gap, not 0%

/** One metric: headline number + change, then its daily line against the previous period. */
function ChartCard({ label, value, delta, note, series, prevSeries, pick, format }) {
  return (
    <Card>
      <BlockStack gap="300">
        <BlockStack gap="100">
          <Text as="h3" variant="headingSm">{label}</Text>
          <InlineStack gap="200" blockAlign="baseline" wrap>
            <Text as="p" variant="headingXl">{value}</Text>
            {delta}
          </InlineStack>
          {note && <Text as="span" variant="bodySm" tone="subdued">{note}</Text>}
        </BlockStack>
        <TrendChart days={series.map((d) => d.day)} now={series.map(pick)} prev={prevSeries.map(pick)} format={format} />
      </BlockStack>
    </Card>
  );
}

/** Where quiz starts end up, as bars sized against starts. */
function FunnelBars({ now }) {
  const rows = [
    ["Started the quiz", now.responses],
    ["Finished the quiz", now.completed],
    ["Left an email", now.leads],
    ["Added to cart", now.carted],
    ["Started checkout", now.checkouts],
    ["Placed an order", now.buyers],
  ];
  const base = now.responses || 1;
  return (
    <BlockStack gap="300">
      {rows.map(([label, n], i) => (
        <div key={label} style={{ display: "grid", gridTemplateColumns: "1fr auto", rowGap: 4 }}>
          <Text as="span" variant="bodyMd">{label}</Text>
          <Text as="span" variant="bodyMd">
            <b>{formatNumber(n)}</b> <span style={{ color: "var(--p-color-text-secondary)" }}>· {formatPercent(n / base)}</span>
          </Text>
          <div style={{ gridColumn: "1 / -1", height: 14, background: "var(--p-color-bg-surface-secondary)", borderRadius: 4, overflow: "hidden" }}>
            <div style={{ height: "100%", width: `${(n / base) * 100}%`, minWidth: n ? 3 : 0, borderRadius: 4, background: "#2c8fd0", opacity: 1 - i * 0.1 }} />
          </div>
        </div>
      ))}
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
  const { now, prev, currency, series } = d;
  const prevSeries = d.prevSeries || [];
  const num = (v, axis) => (axis ? compact(v) : formatNumber(v));
  const money = (v, axis) => (axis ? compact(v) : formatMoney(v, currency));
  const pct = (v, axis) => formatPercent(v, axis ? 0 : 1);
  const card = (props) => <ChartCard key={props.label} series={series} prevSeries={prevSeries} {...props} />;
  return (
    <Page title="Analytics" fullWidth>
      <TitleBar title="Analytics" />
      <BlockStack gap="400">
        <Filters quizzes={d.quizzes} quizId={d.quizId} rangeId={d.rangeId} />
        <InlineGrid columns={{ xs: 1, md: 2, lg: 3 }} gap="400">
          {card({ label: "Quiz responses", value: formatNumber(now.responses), delta: <Delta now={now.responses} prev={prev.responses} />, pick: (x) => x.responses, format: num })}
          {card({ label: "Orders from quiz", value: formatNumber(now.orders), delta: <Delta now={now.orders} prev={prev.orders} />, pick: (x) => x.orders, format: num })}
          {card({ label: "Revenue from quiz", value: formatMoney(now.revenue, currency), delta: <Delta now={now.revenue} prev={prev.revenue} />,
            note: `AOV ${formatMoney(now.aov, currency)}`, pick: (x) => x.revenue, format: money })}
          {card({ label: "Conversion rate", value: formatPercent(now.conversion), delta: <Delta now={now.conversion} prev={prev.conversion} percent />,
            note: "Orders ÷ quiz responses", pick: (x) => (x.responses ? x.orders / x.responses : null), format: pct })}
          {card({ label: "Completion rate", value: formatPercent(now.completionRate), delta: <Delta now={now.completionRate} prev={prev.completionRate} percent />,
            note: `Drop-off ${formatPercent(1 - now.completionRate)}`, pick: rateOf("completed"), format: pct })}
          {card({ label: "Leads", value: formatNumber(now.leads), delta: <Delta now={now.leads} prev={prev.leads} />, note: "Runs that left an email", pick: (x) => x.leads, format: num })}
        </InlineGrid>
        <Text as="h2" variant="headingMd">Quiz funnel</Text>
        <Card>
          <BlockStack gap="300">
            <Text as="p" tone="subdued">Every share is out of quiz starts, so the bars read as one funnel.</Text>
            <FunnelBars now={now} />
          </BlockStack>
        </Card>
        <InlineGrid columns={{ xs: 1, md: 2, lg: 4 }} gap="400">
          {[
            ["Opt-in rate", "optInRate", "leads", "left an email"],
            ["Add-to-cart rate", "cartRate", "carted", "added a product from results"],
            ["Checkout rate", "checkoutRate", "checkouts", "started checkout"],
            ["Purchase rate", "purchaseRate", "buyers", "placed an order"],
          ].map(([label, key, count, what]) =>
            card({ label, value: formatPercent(now[key]), delta: <Delta now={now[key]} prev={prev[key]} percent />,
              note: `Share of quiz starts that ${what}`, pick: rateOf(count), format: pct }),
          )}
        </InlineGrid>
        <Layout>
          <Layout.Section>
            <Card>
              <BlockStack gap="300">
                <Text as="h2" variant="headingMd">Per question</Text>
                <Text as="p" tone="subdued">
                  Who reached each question, where they left, what they picked and which answers led to orders. You can filter by any answer, e.g. only men.
                </Text>
                <InlineStack>
                  <Button url={`/app/steps?quiz=${d.quizId}&range=${d.rangeId}`}>Open quiz steps</Button>
                </InlineStack>
              </BlockStack>
            </Card>
          </Layout.Section>
          <Layout.Section variant="oneThird">
            <Card padding="0">
              <Box padding="400"><Text as="h2" variant="headingMd">Most recommended products</Text></Box>
              <DataTable columnContentTypes={["text", "numeric"]} headings={["Product", "Shown"]} rows={d.top.map((p) => [p.title, formatNumber(p.shown)])} />
            </Card>
          </Layout.Section>
        </Layout>
      </BlockStack>
    </Page>
  );
}
