import { useEffect, useMemo, useState } from "react";
import { useFetcher, useLoaderData, useNavigate } from "react-router";
import { BlockStack, Button, Card, ChoiceList, IndexTable, InlineStack, Page, Text, TextField, Thumbnail } from "@shopify/polaris";
import { TitleBar, useAppBridge } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import { getQuiz, linkQuiz, productTextFields, publish, resolveCatalog, setCards, storeReader } from "../services/quizzes.server";
import { applyArchetypes, applyRemap } from "../services/remap";

// Result cards of one quiz: the line under each recommended product (store metafields or typed per product)
// and the bundle product the results can hand the picks over to. Saved to Quiz.cards, live after publish.
export const loader = async ({ request, params }) => {
  const { admin, session } = await authenticate.admin(request);
  const q = await getQuiz(session.shop, params.id);
  const cards = q.cards || {};
  // The live definition (not the draft): these are the products the storefront can show right now.
  const { remap } = await linkQuiz(q, q.definition, storeReader(admin)).catch(() => ({ remap: q.remap || {} }));
  const def = applyArchetypes(applyRemap(q.definition, remap), q.archetypes);
  const [options, catalog] = await Promise.all([
    productTextFields(admin).catch(() => []),
    resolveCatalog(admin, [def], cards.fields || []),
  ]);
  const products = Object.keys(catalog.products)
    .map((id) => ({ id, title: catalog.titles[id] || id, fields: catalog.fieldText[id] || {} }))
    .sort((a, b) => a.title.localeCompare(b.title));
  return { quiz: { id: q.id, name: q.name, published: !!q.publishedAt }, cards, options, products };
};

export const action = async ({ request, params }) => {
  const { admin, session } = await authenticate.admin(request);
  const form = await request.formData();
  try {
    await setCards(session.shop, params.id, JSON.parse(String(form.get("cards") || "{}")));
    const r = await publish(admin, session.shop);
    return { ok: true, message: `Saved. Published ${r.quizzes} quiz(zes)` };
  } catch (e) {
    return { ok: false, message: e.message };
  }
};

export default function ResultCards() {
  const { quiz, cards, options, products } = useLoaderData();
  const fetcher = useFetcher();
  const shopify = useAppBridge();
  const navigate = useNavigate();
  const [fields, setFields] = useState(cards.fields || []);
  const [subtitles, setSubtitles] = useState(cards.subtitles || {});
  const [bundle, setBundle] = useState(cards.bundle || null);
  const busy = fetcher.state !== "idle";

  useEffect(() => {
    if (fetcher.data) shopify.toast.show(fetcher.data.message, { isError: !fetcher.data.ok });
  }, [fetcher.data, shopify]);

  const optionName = useMemo(() => Object.fromEntries(options.map((o) => [o.id, o.name])), [options]);
  // Preview of the automatic line, in the order the fields were picked (the loader only read the saved fields).
  const auto = (p) => fields.map((f) => p.fields[f]).filter(Boolean).join(" · ");

  const pickBundle = async () => {
    const sel = await shopify.resourcePicker({ type: "product", multiple: false, action: "select", filter: { variants: false }, selectionIds: bundle ? [{ id: bundle.productId }] : [] });
    if (sel?.[0]) setBundle({ max: 6, label: "", ...bundle, productId: sel[0].id, handle: sel[0].handle, title: sel[0].title, image: sel[0].images?.[0]?.originalSrc || "" });
  };
  const save = () => fetcher.submit({ cards: JSON.stringify({ fields, subtitles, bundle }) }, { method: "post" });

  return (
    <Page
      title={`Result cards: ${quiz.name}`}
      backAction={{ content: "Quizzes", onAction: () => navigate("/app") }}
      primaryAction={{ content: "Save and publish", onAction: save, loading: busy }}
    >
      <TitleBar title="Result cards" />
      <BlockStack gap="400">
        {!quiz.published && (
          <Text as="p" tone="subdued">This quiz isn&apos;t published yet: the settings are saved and go live with its first publish.</Text>
        )}
        <Card>
          <BlockStack gap="300">
            <Text as="h2" variant="headingMd">Line under each product</Text>
            <Text as="p" tone="subdued">
              Pick the product fields that make up the line, in the order they should appear (joined with ·). Fields added later
              show in the table after you save. A line typed below replaces the fields for that product.
            </Text>
            {options.length === 0 ? (
              <Text as="p" tone="subdued">This store has no text product metafields. Type the lines in the table below.</Text>
            ) : (
              <ChoiceList
                title="Product fields"
                titleHidden
                allowMultiple
                choices={options.map((o) => ({ label: `${o.name} (${o.id})`, value: o.id }))}
                selected={fields}
                onChange={(sel) => setFields([...fields.filter((f) => sel.includes(f)), ...sel.filter((f) => !fields.includes(f))].slice(0, 4))}
              />
            )}
            {fields.length > 0 && <Text as="p">Order: {fields.map((f) => optionName[f] || f).join(" · ")}</Text>}
          </BlockStack>
        </Card>
        <Card padding="0">
          <IndexTable
            resourceName={{ singular: "product", plural: "products" }}
            itemCount={products.length}
            selectable={false}
            headings={[{ title: `Products this quiz can recommend (${products.length})` }, { title: "From the fields" }, { title: "Your line (optional)" }]}
          >
            {products.map((p, i) => (
              <IndexTable.Row id={p.id} key={p.id} position={i}>
                <IndexTable.Cell>
                  <Text as="span">{p.title}</Text>
                  <Text as="p" tone="subdued" variant="bodySm">{p.id.split("/").pop()}</Text>
                </IndexTable.Cell>
                <IndexTable.Cell>
                  <Text as="span" tone="subdued">{auto(p) || "–"}</Text>
                </IndexTable.Cell>
                <IndexTable.Cell>
                  <div style={{ minWidth: 260 }}>
                    <TextField
                      label="Line"
                      labelHidden
                      autoComplete="off"
                      maxLength={140}
                      value={subtitles[p.id] || ""}
                      onChange={(v) => setSubtitles((s) => ({ ...s, [p.id]: v }))}
                    />
                  </div>
                </IndexTable.Cell>
              </IndexTable.Row>
            ))}
          </IndexTable>
        </Card>
        <Card>
          <BlockStack gap="300">
            <Text as="h2" variant="headingMd">Bundle offer</Text>
            <Text as="p" tone="subdued">
              Visitors can still add each product on its own. With a bundle product linked, the results also show a button that
              opens that product page with the recommended products already picked in its bundle builder.
            </Text>
            {bundle ? (
              <BlockStack gap="300">
                <InlineStack gap="300" blockAlign="center">
                  {bundle.image && <Thumbnail source={bundle.image} alt={bundle.title} size="small" />}
                  <Text as="span" fontWeight="semibold">{bundle.title}</Text>
                  <Text as="span" tone="subdued">/products/{bundle.handle}</Text>
                  <Button variant="plain" onClick={pickBundle}>Change</Button>
                  <Button variant="plain" tone="critical" onClick={() => setBundle(null)}>Remove</Button>
                </InlineStack>
                <InlineStack gap="300">
                  <TextField
                    label="Products passed to the bundle"
                    type="number"
                    min={1}
                    max={12}
                    autoComplete="off"
                    value={String(bundle.max || 6)}
                    onChange={(v) => setBundle({ ...bundle, max: v })}
                    helpText="The top-ranked recommendations, in results order."
                  />
                  <TextField
                    label="Button text"
                    autoComplete="off"
                    maxLength={80}
                    placeholder="Get all {{count}} in the bundle"
                    value={bundle.label || ""}
                    onChange={(v) => setBundle({ ...bundle, label: v })}
                    helpText="{{count}} = number of products passed. Empty = the quiz's own text."
                  />
                </InlineStack>
              </BlockStack>
            ) : (
              <InlineStack>
                <Button onClick={pickBundle}>Link bundle product</Button>
              </InlineStack>
            )}
          </BlockStack>
        </Card>
      </BlockStack>
    </Page>
  );
}
