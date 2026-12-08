import { useEffect } from "react";
import { useFetcher, useLoaderData, useNavigate, useSearchParams } from "react-router";
import { Badge, BlockStack, Card, EmptyState, IndexTable, Page, Pagination, Text } from "@shopify/polaris";
import { TitleBar, useAppBridge } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import { loadRows, pickQuiz, rangeFrom, shopFacts } from "../services/analytics.server";
import { csv } from "../services/quiz-analytics";
import { Filters } from "../components/filters";
import { formatDate, formatMoney } from "../components/format";

const PAGE = 50;

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const url = new URL(request.url);
  const range = rangeFrom(url);
  const { quiz, quizzes } = await pickQuiz(session.shop, url);
  if (!quiz) return { quizzes };
  const page = Math.max(1, Number(url.searchParams.get("page")) || 1);
  const [facts, [responses, orders]] = await Promise.all([shopFacts(admin), loadRows(session.shop, quiz.id, range.from, range.to)]);
  const ordered = Object.fromEntries(orders.map((o) => [o.responseId, Number(o.totalShop)]));
  return {
    quizzes,
    quizId: quiz.id,
    rangeId: range.id,
    currency: facts.currencyCode,
    page,
    total: responses.length,
    rows: responses.slice((page - 1) * PAGE, page * PAGE).map((r) => ({
      id: r.id, createdAt: r.createdAt, email: r.email, completed: !!r.completedAt,
      tags: r.tags.length, recommended: r.recommended.length, order: ordered[r.id] ?? null,
    })),
  };
};

// Export = the whole range as CSV text; the browser turns it into a download.
export const action = async ({ request }) => {
  const { session } = await authenticate.admin(request);
  const url = new URL(request.url);
  const range = rangeFrom(url);
  const { quiz } = await pickQuiz(session.shop, url);
  if (!quiz) return { csv: "" };
  const [responses, orders] = await loadRows(session.shop, quiz.id, range.from, range.to);
  const totals = Object.fromEntries(orders.map((o) => [o.responseId, String(o.totalShop)]));
  return { csv: csv(quiz.definition, responses, totals), name: `${quiz.name}-responses-${range.id}d.csv` };
};

export default function Responses() {
  const d = useLoaderData();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const exporter = useFetcher();
  const shopify = useAppBridge();

  useEffect(() => {
    if (!exporter.data?.csv) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + exporter.data.csv], { type: "text/csv;charset=utf-8" })); // BOM: Excel reads å/ä/ö
    a.download = exporter.data.name;
    a.click();
    URL.revokeObjectURL(a.href);
    shopify.toast.show("CSV exported");
  }, [exporter.data, shopify]);

  if (!d.quizId) {
    return (
      <Page title="Responses">
        <TitleBar title="Responses" />
        <Card><EmptyState heading="No quizzes yet" image=""><p>Import a quiz first.</p></EmptyState></Card>
      </Page>
    );
  }
  const pages = Math.max(1, Math.ceil(d.total / PAGE));
  const to = (page) => {
    const p = new URLSearchParams(params);
    p.set("page", page);
    navigate(`?${p}`);
  };
  return (
    <Page
      title="Responses"
      fullWidth
      primaryAction={{ content: "Export CSV", loading: exporter.state !== "idle", onAction: () => exporter.submit({}, { method: "post", action: `?${params}` }) }}
    >
      <TitleBar title="Responses" />
      <BlockStack gap="400">
        <Filters quizzes={d.quizzes} quizId={d.quizId} rangeId={d.rangeId} />
        <Card padding="0">
          <IndexTable
            resourceName={{ singular: "response", plural: "responses" }}
            itemCount={d.rows.length}
            selectable={false}
            emptyState={<EmptyState heading="No responses in this period" image="" />}
            headings={[{ title: "Date" }, { title: "Email" }, { title: "Status" }, { title: "Tags" }, { title: "Recommended" }, { title: "Order" }]}
          >
            {d.rows.map((r, i) => (
              <IndexTable.Row id={r.id} key={r.id} position={i} onClick={() => navigate(`/app/responses/${r.id}?${params}`)}>
                <IndexTable.Cell>{formatDate(r.createdAt)}</IndexTable.Cell>
                <IndexTable.Cell>{r.email || <Text as="span" tone="subdued">—</Text>}</IndexTable.Cell>
                <IndexTable.Cell>{r.completed ? <Badge tone="success">Completed</Badge> : <Badge>Dropped off</Badge>}</IndexTable.Cell>
                <IndexTable.Cell>{r.tags}</IndexTable.Cell>
                <IndexTable.Cell>{r.recommended} products</IndexTable.Cell>
                <IndexTable.Cell>{r.order != null ? formatMoney(r.order, d.currency, { decimals: 2 }) : "—"}</IndexTable.Cell>
              </IndexTable.Row>
            ))}
          </IndexTable>
        </Card>
        <InlinePager page={d.page} pages={pages} total={d.total} to={to} />
      </BlockStack>
    </Page>
  );
}

function InlinePager({ page, pages, total, to }) {
  return (
    <BlockStack inlineAlign="center" gap="100">
      <Pagination hasPrevious={page > 1} hasNext={page < pages} onPrevious={() => to(page - 1)} onNext={() => to(page + 1)} />
      <Text as="span" variant="bodySm" tone="subdued">Page {page} of {pages} · {total} responses</Text>
    </BlockStack>
  );
}
