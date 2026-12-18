import { useEffect, useState } from "react";
import { useFetcher, useLoaderData, useNavigate } from "react-router";
import { Badge, BlockStack, Button, Card, Checkbox, Divider, EmptyState, IndexTable, InlineStack, Page, Select, Text, TextField } from "@shopify/polaris";
import { TitleBar, useAppBridge } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import { gql } from "../services/gql.server";
import { assignMarket, createQuiz, deleteQuiz, duplicateQuiz, exportQuiz, importFile, importRevenueHunt, linkQuiz, listQuizzes, publish, setArchetype, setHandleAndPublish, setLeads, setRemap, storeReader } from "../services/quizzes.server";
import { quizVariables, referencedIds } from "../services/remap";
import { choiceBlock } from "../services/quiz-builder";

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const [quizzes, m] = await Promise.all([
    listQuizzes(session.shop),
    gql(admin, `{ markets(first: 50) { nodes { id name } } }`).catch(() => ({ markets: { nodes: [] } })),
  ]);
  // Every gid a quiz points at, plus what it runs with here (found automatically or picked by the admin): look them all up in this store.
  const getStore = storeReader(admin);
  const links = await Promise.all(quizzes.map((q) => linkQuiz(q, q.definition, getStore).catch(() => ({ remap: q.remap || {}, report: {} }))));
  const refs = quizzes.map((q, i) => [...referencedIds(q.definition)].map(([id, labels]) => ({
    id, labels: [...labels], to: links[i].remap[id] || null, manual: !!q.remap?.[id],
    link: q.remap?.[id] ? null : links[i].report[id] || null, source: q.definition.sources?.[id]?.title || null,
  })));
  const archetypeIds = quizzes.flatMap((q) => Object.values(q.archetypes || {}).flat());
  const gids = [...new Set(refs.flat().flatMap((r) => [r.id, r.to]).concat(archetypeIds).filter(Boolean))];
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
      hasDraft: !!q.draft,
      published: !!q.publishedAt,
      handle: q.handle || "",
      // First-question answers a link can pre-pick (#quiz-<handle>=<link>), from the published version.
      linkKeys: (choiceBlock(q.definition.questions?.[0])?.preferences?.choices || []).map((c) => c.link).filter((l) => typeof l === "string" && /^[a-z0-9-]{1,32}$/.test(l)),
      updatedAt: q.updatedAt,
      // Unmapped + not in this store = the quiz recommends nothing for that answer.
      refs: refs[i].map((r) => ({ ...r, type: r.id.includes("/Product/") ? "product" : "collection", title: titles[r.to || r.id] || null })),
      pushLeads: q.pushLeads,
      subscribeLeads: q.subscribeLeads,
      // Archetypes only change upvote-based results; a "fixed" results page shows the same products to everyone.
      upvotes: (q.definition.results?.[0]?.sections || []).some((s) => s.blocks.some((b) => b.type === "slots" && b.preferences?.recommendationSystem !== "fixed")),
      archetypes: [...quizVariables(q.definition)].map(([ref, tags]) => ({
        ref,
        tags: [...tags],
        collections: (q.archetypes?.[ref] || []).map((id) => ({ id, title: titles[id] || null })),
      })),
    })),
  };
};

export const action = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const form = await request.formData();
  const intent = form.get("intent");
  try {
    // New and copied quizzes have no market yet, so the storefront is unchanged: open the builder, no publish.
    if (intent === "create") return { ok: true, open: (await createQuiz(session.shop, form.get("name"))).id };
    if (intent === "duplicate") return { ok: true, open: (await duplicateQuiz(session.shop, form.get("id"))).id };
    if (intent === "importFile") {
      const { quiz, updated } = await importFile(session.shop, String(form.get("json") || ""));
      return { ok: true, open: quiz.id, message: updated ? `This file updated the draft of "${quiz.name}" (same link). Publish it in the builder.` : "" };
    }
    if (intent === "export") return { ok: true, file: await exportQuiz(admin, session.shop, form.get("id")) };
    if (intent === "import") {
      const from = String(form.get("from") || "").trim().toLowerCase();
      await importRevenueHunt(session.shop, String(form.get("rhId")).trim(), from || undefined);
    }
    else if (intent === "market") await assignMarket(session.shop, form.get("id"), form.get("market"));
    else if (intent === "delete") await deleteQuiz(session.shop, form.get("id"));
    else if (intent === "leads") await setLeads(session.shop, form.get("id"), form.get("push") === "true", form.get("subscribe") === "true");
    else if (intent === "archetype") await setArchetype(session.shop, form.get("id"), String(form.get("ref")), JSON.parse(String(form.get("ids") || "[]")));
    else if (intent === "remap") await setRemap(session.shop, form.get("id"), String(form.get("from")), String(form.get("to") || ""));
    // Any change reaches the storefront only through publish, so always republish.
    const r = intent === "handle" ? await setHandleAndPublish(admin, session.shop, form.get("id"), form.get("handle")) : await publish(admin, session.shop);
    return { ok: true, message: `Published ${r.quizzes} quiz(zes) (storefront index ${Math.ceil(r.bytes / 1000)} KB of 125)` };
  } catch (e) {
    return { ok: false, message: e.message };
  }
};

// Link handle: opens this quiz on its own links (#quiz-<handle>), next to the market quiz that #quiz opens.
function HandleField({ quiz, busy, onSave }) {
  const [value, setValue] = useState(quiz.handle);
  const clean = value.trim().toLowerCase();
  const valid = !clean || /^[a-z0-9][a-z0-9-]{0,40}$/.test(clean);
  const links = quiz.handle ? [`#quiz-${quiz.handle}`, ...quiz.linkKeys.map((k) => `#quiz-${quiz.handle}=${k}`)] : [];
  return (
    <BlockStack gap="100">
      <InlineStack gap="200" blockAlign="end">
        <div style={{ flex: 1 }}>
          <TextField
            label="Link handle"
            value={value}
            onChange={setValue}
            autoComplete="off"
            placeholder="e.g. doftguide"
            error={valid ? undefined : "Lowercase letters, numbers and dashes only"}
            helpText={quiz.published ? "Opens this quiz on links ending in #quiz-<handle>, next to the market quiz. Empty = no link. Saving republishes." : "Publish the quiz in the builder before its link works."}
          />
        </div>
        <Button loading={busy} disabled={!valid || clean === quiz.handle} onClick={() => onSave(clean)}>Save link</Button>
      </InlineStack>
      {links.length > 0 && (
        <InlineStack gap="200" blockAlign="center">
          <Text as="span" tone="subdued">Links:</Text>
          {links.map((l) => <Badge key={l}>{l}</Badge>)}
        </InlineStack>
      )}
    </BlockStack>
  );
}

export default function Quizzes() {
  const { quizzes, markets } = useLoaderData();
  const fetcher = useFetcher();
  const shopify = useAppBridge();
  const navigate = useNavigate();
  const [rhId, setRhId] = useState("");
  const [newName, setNewName] = useState("");
  const [from, setFrom] = useState("");
  const [allRefs, setAllRefs] = useState({});
  const busy = fetcher.state !== "idle";
  const submit = (data) => fetcher.submit(data, { method: "post" });
  const pick = async (q, r) => {
    const sel = await shopify.resourcePicker({ type: r.type, multiple: false, action: "select", filter: { variants: false } });
    if (sel?.[0]) submit({ intent: "remap", id: q.id, from: r.id, to: sel[0].id });
  };

  const pickArchetype = async (q, a) => {
    const sel = await shopify.resourcePicker({ type: "collection", multiple: true, action: "select", selectionIds: a.collections.map((c) => ({ id: c.id })) });
    if (sel) submit({ intent: "archetype", id: q.id, ref: a.ref, ids: JSON.stringify(sel.map((c) => c.id)) });
  };

  useEffect(() => {
    if (fetcher.data?.open) {
      if (fetcher.data.message) shopify.toast.show(fetcher.data.message);
      navigate(`/app/quizzes/${fetcher.data.open}`);
      return;
    }
    if (fetcher.data?.file) {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([fetcher.data.file.json], { type: "application/json" }));
      a.download = `${fetcher.data.file.name.replace(/[^\w-]+/g, "-") || "quiz"}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000); // some browsers cancel a download whose link is gone at once
      return;
    }
    if (fetcher.data) shopify.toast.show(fetcher.data.message, { isError: !fetcher.data.ok });
  }, [fetcher.data, shopify, navigate]);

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
            <Text as="h2" variant="headingMd">Create a quiz</Text>
            <InlineStack gap="200" blockAlign="end">
              <div style={{ flex: 1 }}>
                <TextField label="Name" helpText="Only you see it. Assign a market below once it's published." value={newName} onChange={setNewName} autoComplete="off" placeholder="e.g. Scent quiz – Norway" />
              </div>
              <Button variant="primary" loading={busy} disabled={!newName.trim()} onClick={() => submit({ intent: "create", name: newName })}>Create and edit</Button>
            </InlineStack>
          </BlockStack>
        </Card>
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
              <Button loading={busy} disabled={!rhId} onClick={() => submit({ intent: "import", rhId, from })}>
                Import
              </Button>
            </InlineStack>
            <InlineStack gap="200" blockAlign="center">
              <Text as="span" tone="subdued">Or import a quiz file (.json), e.g. one exported from another store. Its products are matched to this store by scent number:</Text>
              <input
                type="file"
                accept=".json,application/json"
                disabled={busy}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) submit({ intent: "importFile", json: await file.text() });
                }}
              />
            </InlineStack>
          </BlockStack>
        </Card>
        <Card padding="0">
          {quizzes.length === 0 ? (
            <EmptyState heading="No quizzes yet" image="">
              <p>Create a quiz or import one from RevenueHunt above.</p>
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
                    <InlineStack gap="200" blockAlign="center">
                      <Text as="span" fontWeight="semibold">{q.name}</Text>
                      {q.hasDraft && <Badge tone="info">Unpublished changes</Badge>}
                    </InlineStack>
                  </IndexTable.Cell>
                  <IndexTable.Cell>{q.questions}</IndexTable.Cell>
                  <IndexTable.Cell>
                    <Select
                      label="Market"
                      labelHidden
                      options={q.published ? marketOptions : [{ label: "Publish first", value: "" }]}
                      value={q.market}
                      disabled={busy || !q.published}
                      onChange={(market) => submit({ intent: "market", id: q.id, market })}
                    />
                  </IndexTable.Cell>
                  <IndexTable.Cell>
                    <InlineStack gap="300" wrap={false}>
                    <Button variant="plain" onClick={() => navigate(`/app/quizzes/${q.id}`)}>Edit</Button>
                    <Button variant="plain" onClick={() => navigate(`/app/cards/${q.id}`)}>Result cards</Button>
                    <Button variant="plain" disabled={busy} onClick={() => submit({ intent: "duplicate", id: q.id })}>Duplicate</Button>
                    <Button variant="plain" disabled={busy} onClick={() => submit({ intent: "export", id: q.id })}>Export</Button>
                    <Button tone="critical" variant="plain" disabled={busy} onClick={() => confirm(`Delete "${q.name}"? Its responses stay.`) && submit({ intent: "delete", id: q.id })}>
                      Delete
                    </Button>
                    </InlineStack>
                  </IndexTable.Cell>
                </IndexTable.Row>
              ))}
            </IndexTable>
          )}
        </Card>
        {quizzes.map((q) => (
          <Card key={`${q.id}-leads`}>
            <BlockStack gap="300">
              <Text as="h2" variant="headingMd">{q.name}: link, leads and archetypes</Text>
              <HandleField key={`${q.id}:${q.handle}`} quiz={q} busy={busy} onSave={(handle) => submit({ intent: "handle", id: q.id, handle })} />
              <Divider />
              <Checkbox
                label="Send quiz emails to Shopify customers"
                helpText="On the results page, the email becomes a customer (or an existing one is found) with the answer tags and quiz-lead."
                checked={q.pushLeads}
                disabled={busy}
                onChange={(v) => submit({ intent: "leads", id: q.id, push: String(v), subscribe: String(q.subscribeLeads) })}
              />
              <Checkbox
                label="Also subscribe them to email marketing"
                helpText="An email step with a consent checkbox subscribes only visitors who tick it. Without a checkbox it uses the step's consent setting (from RevenueHunt); if the step doesn't ask for consent, nobody is subscribed. Customers who unsubscribed are never changed."
                checked={q.subscribeLeads}
                disabled={busy || !q.pushLeads}
                onChange={(v) => submit({ intent: "leads", id: q.id, push: "true", subscribe: String(v) })}
              />
              {q.upvotes && q.archetypes.length > 0 && (
                <>
                  <Divider />
                  <BlockStack gap="100">
                    <Text as="h3" variant="headingSm">Archetype collections</Text>
                    <Text as="p" tone="subdued">
                      Products in the winning archetype&apos;s collections get one extra point on the results page, so they rank above the rest. Pick a collection for each gender if both tracks use the same archetype.
                    </Text>
                  </BlockStack>
                  {q.archetypes.map((a) => (
                    <InlineStack key={a.ref} align="space-between" blockAlign="center" gap="200">
                      <BlockStack gap="050">
                        <Text as="span" fontWeight="semibold">{a.tags.join(" / ") || a.ref}</Text>
                        <InlineStack gap="100">
                          {a.collections.length
                            ? a.collections.map((c) => c.title ? <Badge key={c.id}>{c.title}</Badge> : <Badge key={c.id} tone="critical">Not in this store</Badge>)
                            : <Text as="span" tone="subdued">No collection: this answer doesn&apos;t change the products</Text>}
                        </InlineStack>
                      </BlockStack>
                      <InlineStack gap="200">
                        {a.collections.length > 0 && <Button variant="plain" disabled={busy} onClick={() => submit({ intent: "archetype", id: q.id, ref: a.ref, ids: "[]" })}>Reset</Button>}
                        <Button disabled={busy} onClick={() => pickArchetype(q, a)}>Choose collections</Button>
                      </InlineStack>
                    </InlineStack>
                  ))}
                </>
              )}
            </BlockStack>
          </Card>
        ))}
        {quizzes.filter((q) => q.refs.length).map((q) => {
          // Rows that need a look: nothing found here, or one of several look-alikes was taken. The rest stay folded on long lists.
          const check = (r) => !r.title || r.link === "picked";
          const found = q.refs.filter((r) => r.link === "linked" || r.link === "picked").length;
          const missing = q.refs.filter((r) => !r.title).length;
          const folded = q.refs.length > 12 && !allRefs[q.id];
          return (
          <Card key={q.id}>
            <BlockStack gap="300">
              <BlockStack gap="100">
                <Text as="h2" variant="headingMd">{q.name}: products to recommend</Text>
                <Text as="p" tone="subdued">
                  {found > 0 && `${found} of ${q.refs.length} were found in this store automatically (same scent number). `}
                  {missing > 0 && `${missing} ${missing === 1 ? "isn't" : "aren't"} sold here: the quiz skips ${missing === 1 ? "it" : "them"} and shows the next best match. `}
                  Pick this store&apos;s collection or product to change one. Saving republishes the quiz.
                </Text>
              </BlockStack>
              {q.refs.filter((r) => !folded || check(r)).map((r) => (
                <InlineStack key={r.id} align="space-between" blockAlign="center" gap="200">
                  <BlockStack gap="050">
                    <Text as="span" fontWeight="semibold">{r.source || r.labels.join(", ") || r.id}</Text>
                    <InlineStack gap="200" blockAlign="center">
                      {r.title ? <Text as="span">{r.title}</Text> : <Badge tone="critical">{r.link === "missing" ? "Not sold in this store, so the quiz skips it" : "Not in this store, so nothing is recommended"}</Badge>}
                      {r.manual && <Badge>Chosen by you</Badge>}
                      {r.link === "linked" && <Badge tone="success">Found automatically</Badge>}
                      {r.link === "picked" && <Badge tone="attention">Several look-alikes here, please check</Badge>}
                    </InlineStack>
                  </BlockStack>
                  <InlineStack gap="200">
                    {r.manual && <Button variant="plain" disabled={busy} onClick={() => submit({ intent: "remap", id: q.id, from: r.id, to: "" })}>Reset</Button>}
                    <Button disabled={busy} onClick={() => pick(q, r)}>{r.type === "product" ? "Choose product" : "Choose collection"}</Button>
                  </InlineStack>
                </InlineStack>
              ))}
              {q.refs.length > 12 && (
                <InlineStack>
                  <Button variant="plain" onClick={() => setAllRefs((s) => ({ ...s, [q.id]: !s[q.id] }))}>
                    {folded ? `Show all ${q.refs.length}` : "Show only the ones to check"}
                  </Button>
                </InlineStack>
              )}
            </BlockStack>
          </Card>
          );
        })}
      </BlockStack>
    </Page>
  );
}
