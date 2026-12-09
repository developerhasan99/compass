// Quiz steps: one card per question with reach, exits, picks, and the orders each answer led to. ?seg filters to one answer.
import { useState } from "react";
import { useLoaderData, useNavigate, useSearchParams } from "react-router";
import { Badge, BlockStack, Card, DataTable, EmptyState, InlineStack, Page, Select, Text } from "@shopify/polaris";
import { TitleBar } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { loadRows, pickQuiz, rangeFrom, shopFacts } from "../services/analytics.server";
import { applySegment, outcome, segmentOptions, steps } from "../services/quiz-analytics";
import { Filters } from "../components/filters";
import { formatMoney, formatNumber, formatPercent } from "../components/format";

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const url = new URL(request.url);
  const range = rangeFrom(url);
  const { quiz, quizzes } = await pickQuiz(session.shop, url);
  if (!quiz) return { quizzes };
  const segments = segmentOptions(quiz.definition);
  const seg = segments.some((s) => s.value === url.searchParams.get("seg")) ? url.searchParams.get("seg") : "";
  const [facts, [runs]] = await Promise.all([shopFacts(admin), loadRows(session.shop, quiz.id, range.from, range.to)]);
  // Orders by run, not by order date: a run in range keeps its later orders, older runs' orders stay out.
  const runOrders = await prisma.quizOrder.findMany({
    where: { shop: session.shop, responseId: { in: runs.map((r) => r.id) } },
    select: { id: true, responseId: true, createdAt: true, totalShop: true },
  });
  const [responses, orders] = applySegment(runs, runOrders, seg);
  return {
    quizzes,
    quizId: quiz.id,
    rangeId: range.id,
    currency: facts.currencyCode,
    seg,
    segments,
    steps: steps(quiz.definition, responses, orders),
    outcome: outcome(responses, orders),
  };
};

const KIND = { choice: "Question", email: "Email", info: "Info" };

/** Reach per step as horizontal bars: Start → questions → Results → Added to cart → Ordered. */
function FunnelBars({ bars }) {
  const [hover, setHover] = useState(null);
  const max = Math.max(1, bars[0]?.count || 0);
  return (
    <BlockStack gap="150">
      {bars.map((b, i) => (
        <div key={b.key} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}
          style={{ display: "grid", gridTemplateColumns: "minmax(140px, 260px) 1fr 120px", gap: 12, alignItems: "center" }}>
          <Text as="span" variant="bodySm" truncate>{b.label}</Text>
          <div style={{ height: 14, background: "var(--p-color-bg-surface-secondary)", borderRadius: 3 }}>
            <div style={{ width: `${(b.count / max) * 100}%`, minWidth: b.count ? 2 : 0, height: "100%", borderRadius: 3,
              background: b.tail ? "var(--p-color-bg-fill-success)" : "var(--p-color-bg-fill-brand)", opacity: hover == null || hover === i ? 1 : 0.55 }} />
          </div>
          <Text as="span" variant="bodySm" tone="subdued" alignment="end">
            {hover === i ? formatNumber(b.count) : formatPercent(b.count / max)}
          </Text>
        </div>
      ))}
    </BlockStack>
  );
}

function StepCard({ s, currency }) {
  return (
    <Card>
      <BlockStack gap="300">
        <InlineStack gap="200" blockAlign="center">
          <Text as="h3" variant="headingSm">Step {s.n} · {s.label}</Text>
          <Badge tone={s.kind === "email" ? "info" : undefined}>{KIND[s.kind]}</Badge>
        </InlineStack>
        <Text as="p" tone="subdued">
          Reached {formatNumber(s.views)} ({formatPercent(s.reachRate)} of starts) · left here {formatNumber(s.exits)} ({formatPercent(s.dropRate)} drop-off)
          {s.kind === "email" && ` · emails captured ${formatNumber(s.emails)} (${formatPercent(s.emailRate)})`}
        </Text>
        {s.kind === "choice" && (
          <DataTable
            columnContentTypes={["text", "numeric", "numeric", "numeric", "numeric", "numeric"]}
            headings={["Answer", "Picked", "Share", "Orders", "Revenue", "Conversion"]}
            rows={s.options.map((o) => [o.label, formatNumber(o.picked), formatPercent(o.share), formatNumber(o.orders), formatMoney(o.revenue, currency), formatPercent(o.conversion)])}
          />
        )}
      </BlockStack>
    </Card>
  );
}

export default function Steps() {
  const d = useLoaderData();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  if (!d.quizId) {
    return (
      <Page title="Quiz steps">
        <TitleBar title="Quiz steps" />
        <Card><EmptyState heading="No quizzes yet" image=""><p>Import a quiz first.</p></EmptyState></Card>
      </Page>
    );
  }
  const setSeg = (v) => {
    const p = new URLSearchParams(params);
    if (v) p.set("seg", v); else p.delete("seg");
    navigate(`?${p}`);
  };
  const o = d.outcome;
  const bars = [
    { key: "start", label: "Started", count: o.starts },
    ...d.steps.map((s) => ({ key: s.ref, label: `${s.n}. ${s.label}`, count: s.views })),
    { key: "results", label: "Saw results", count: o.results, tail: true },
    { key: "cart", label: "Added to cart", count: o.carted, tail: true },
    { key: "checkout", label: "Started checkout", count: o.checkouts, tail: true },
    { key: "order", label: "Ordered", count: o.ordered, tail: true },
  ];
  return (
    <Page title="Quiz steps" fullWidth backAction={{ content: "Analytics", url: `/app/analytics?quiz=${d.quizId}&range=${d.rangeId}` }}>
      <TitleBar title="Quiz steps" />
      <BlockStack gap="400">
        <InlineStack gap="300" blockAlign="center">
          <Filters quizzes={d.quizzes} quizId={d.quizId} rangeId={d.rangeId} />
          <div style={{ minWidth: 280 }}>
            <Select label="Show runs where" labelInline options={[{ label: "All runs", value: "" }, ...d.segments]} value={d.seg} onChange={setSeg} />
          </div>
        </InlineStack>
        <Card>
          <BlockStack gap="300">
            <InlineStack align="space-between">
              <Text as="h2" variant="headingMd">Funnel</Text>
              <Text as="span" variant="bodySm" tone="subdued">
                {formatNumber(o.ordered)} ordering runs · {formatMoney(o.revenue, d.currency)} · hover a bar for the count
              </Text>
            </InlineStack>
            {o.starts ? <FunnelBars bars={bars} /> : <Text as="p" tone="subdued">No runs in this period.</Text>}
          </BlockStack>
        </Card>
        {d.steps.map((s) => <StepCard key={s.ref} s={s} currency={d.currency} />)}
      </BlockStack>
    </Page>
  );
}
