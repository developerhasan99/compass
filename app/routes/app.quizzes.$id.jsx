import { useCallback, useEffect, useMemo, useState } from "react";
import { useFetcher, useLoaderData, useNavigate } from "react-router";
import { Badge, Banner, BlockStack, Card, List, Page, Tabs, Text } from "@shopify/polaris";
import { SaveBar, TitleBar, useAppBridge } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import { gql } from "../services/gql.server";
import { discardDraft, getQuiz, linkQuiz, publishDraft, resolveCatalog, saveDraft, storeReader } from "../services/quizzes.server";
import { applyArchetypes, applyRemap, referencedIds } from "../services/remap";
import { RESULTS, choiceBlock, validate } from "../services/quiz-builder";
import { Builder, findQuestion } from "../components/builder/shared";
import QuestionList from "../components/builder/QuestionList";
import QuestionEditor from "../components/builder/QuestionEditor";
import RulePanel from "../components/builder/RulePanel";
import FlowMap from "../components/builder/FlowMap";
import ResultsEditor from "../components/builder/ResultsEditor";
import { DesignEditor, SettingsEditor, TextsEditor } from "../components/builder/StyleEditors";
import Preview from "../components/builder/Preview";

// What the storefront would run: this store's ids swapped in, archetype collections merged (same as publish).
const live = (def, q) => applyArchetypes(applyRemap(def, q.remap), q.archetypes);

async function titlesFor(admin, ids) {
  const titles = {};
  for (let i = 0; i < ids.length; i += 100) {
    const d = await gql(admin, `query($ids:[ID!]!){ nodes(ids:$ids){ ... on Collection { id title } ... on Product { id title } } }`, { ids: ids.slice(i, i + 100) });
    d.nodes.forEach((n) => n?.id && (titles[n.id] = n.title));
  }
  return titles;
}

export const loader = async ({ request, params }) => {
  const { admin, session } = await authenticate.admin(request);
  const q = await getQuiz(session.shop, params.id);
  const def = q.draft ?? q.definition;
  // remap = what the quiz runs with here: this store's products found for a quiz made elsewhere + the admin's own picks.
  const { remap } = await linkQuiz(q, def, storeReader(admin)).catch(() => ({ remap: q.remap || {} }));
  const run = { remap, archetypes: q.archetypes || {} };
  const ids = [...referencedIds(def).keys()];
  const [titles, catalog, facts] = await Promise.all([
    titlesFor(admin, [...new Set(ids.flatMap((id) => [id, remap[id]]).filter(Boolean))]).catch(() => ({})),
    resolveCatalog(admin, [live(def, run)]).catch(() => ({ collections: {}, products: {} })),
    gql(admin, `{ shop { currencyCode } }`).catch(() => ({ shop: { currencyCode: "USD" } })),
  ]);
  // A product from the quiz's source store shows under the name of its match here, or its own name when not sold here.
  for (const id of ids) if (!titles[id]) titles[id] = titles[remap[id]] || (def.sources?.[id]?.title ? `${def.sources[id].title} (not sold here)` : undefined);
  return {
    quiz: { id: q.id, name: q.name, hasDraft: !!q.draft, published: !!q.publishedAt, ...run, updatedAt: q.updatedAt },
    def, titles, catalog, currency: facts.shop.currencyCode,
  };
};

export const action = async ({ request, params }) => {
  const { admin, session } = await authenticate.admin(request);
  const form = await request.formData();
  const intent = form.get("intent");
  try {
    if (intent === "discard") {
      await discardDraft(session.shop, params.id);
      return { ok: true, message: "Draft discarded" };
    }
    if (intent === "catalog") {
      const q = await getQuiz(session.shop, params.id);
      const def = JSON.parse(String(form.get("def")));
      const { remap } = await linkQuiz(q, def, storeReader(admin)).catch(() => ({ remap: q.remap || {} }));
      return { catalog: await resolveCatalog(admin, [live(def, { remap, archetypes: q.archetypes })]) };
    }
    const def = JSON.parse(String(form.get("def") || "null"));
    const saved = await saveDraft(session.shop, params.id, def, form.get("name"));
    if (!saved.ok) return { ok: false, message: saved.errors[0], errors: saved.errors };
    if (intent === "publish") {
      const r = await publishDraft(admin, session.shop, params.id);
      return { ok: true, published: true, message: `Published: ${r.quizzes} quiz(zes) live` };
    }
    return { ok: true, saved: true, message: "Draft saved. Customers still see the published version." };
  } catch (e) {
    if (e instanceof Response) throw e;
    return { ok: false, message: e.message };
  }
};

// The preview's catalog lookup must not reload the whole page (3 Admin API calls) on every picker change.
export const shouldRevalidate = ({ formData, defaultShouldRevalidate }) =>
  formData?.get("intent") === "catalog" ? false : defaultShouldRevalidate;

const TABS = [
  { id: "questions", content: "Questions" },
  { id: "logic", content: "Logic flow" },
  { id: "results", content: "Results" },
  { id: "design", content: "Design" },
  { id: "texts", content: "Texts" },
  { id: "settings", content: "Settings" },
];

// Sample answers for the results preview: the first answer of every question.
const sampleAnswers = (def) => Object.fromEntries(def.questions.map(choiceBlock).filter(Boolean).map((b) => [b.ref, [b.preferences.choices[0]?.ref].filter(Boolean)]));

export default function QuizBuilder() {
  const data = useLoaderData();
  const shopify = useAppBridge();
  const navigate = useNavigate();
  const saver = useFetcher();
  const cat = useFetcher();
  const [def, setDef] = useState(data.def);
  const [name, setName] = useState(data.quiz.name);
  const [dirty, setDirty] = useState(false);
  const [tab, setTab] = useState(0);
  const [selected, setSelected] = useState(data.def.questions[0]?.ref);
  const [titles, setTitles] = useState(data.titles);

  // State that follows outside events, adjusted during render (React's "derive on change" pattern):
  // a finished save clears dirty; fresh loader data replaces local state when nothing is unsaved.
  // Edits typed while a save/publish was running stay dirty: only the exact version sent counts as saved.
  const [sent, setSent] = useState(null);
  const [seen, setSeen] = useState({ saver: saver.data, data });
  if (saver.data !== seen.saver || data !== seen.data) {
    const saved = saver.data !== seen.saver && saver.data?.ok && sent === JSON.stringify(def) + "\u0000" + name;
    setSeen({ saver: saver.data, data });
    if (saved) setDirty(false);
    if (data !== seen.data && (!dirty || saved)) {
      setDef(data.def);
      setName(data.quiz.name);
      setTitles((t) => ({ ...t, ...data.titles }));
    }
  }
  const catalog = cat.data?.catalog || data.catalog;

  const update = useCallback((fn) => {
    setDef((d) => {
      const copy = structuredClone(d);
      fn(copy);
      return copy;
    });
    setDirty(true);
  }, []);
  const addTitles = useCallback((t) => setTitles((x) => ({ ...x, ...t })), []);
  const ctx = useMemo(() => ({ def, update, titles, addTitles }), [def, update, titles, addTitles]);
  const check = useMemo(() => validate(def), [def]);
  const busy = saver.state !== "idle";

  // Newly picked collections need their products for the preview: re-resolve when the referenced ids change.
  const refsKey = useMemo(() => [...referencedIds(def).keys()].sort().join(","), [def]);
  useEffect(() => {
    const have = cat.data?.catalog || data.catalog;
    const ids = [...referencedIds(live(def, data.quiz)).keys()];
    if (ids.every((id) => id in have.collections || id in have.products)) return;
    const t = setTimeout(() => cat.submit({ intent: "catalog", def: JSON.stringify(def) }, { method: "post" }), 600);
    return () => clearTimeout(t);
  }, [refsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!saver.data) return;
    shopify.toast.show(saver.data.message, { isError: !saver.data.ok });
  }, [saver.data, shopify]);

  const submit = (intent) => {
    setSent(JSON.stringify(def) + "\u0000" + name);
    saver.submit({ intent, def: JSON.stringify(def), name }, { method: "post" });
  };
  const reset = () => { setDef(data.def); setName(data.quiz.name); setDirty(false); };
  const preview = useMemo(() => live(def, data.quiz), [def, data.quiz]);
  const current = TABS[tab].id;
  const startRef = current === "results" ? RESULTS : findQuestion(def, selected) ? selected : def.questions[0]?.ref;
  const answers = useMemo(() => (current === "results" ? sampleAnswers(def) : undefined), [current, def]);

  const editor = {
    questions: (
      <div style={{ display: "grid", gridTemplateColumns: "250px minmax(0,1fr)", gap: 16, alignItems: "start" }}>
        <QuestionList selected={selected} onSelect={setSelected} />
        <QuestionEditor qRef={selected} />
      </div>
    ),
    logic: (
      <BlockStack gap="400">
        <FlowMap def={def} selected={selected} onSelect={setSelected} />
        <Card><RulePanel def={def} qRef={selected} update={update} /></Card>
      </BlockStack>
    ),
    results: <ResultsEditor />,
    design: <DesignEditor />,
    texts: <TextsEditor />,
    settings: <SettingsEditor name={name} setName={(v) => { setName(v); setDirty(true); }} />,
  }[current];

  return (
    <Builder.Provider value={ctx}>
      <Page fullWidth backAction={{ content: "Quizzes", onAction: () => navigate("/app") }} title={name}
        titleMetadata={dirty ? <Badge tone="attention">Unsaved</Badge> : !data.quiz.published ? <Badge>Not published yet</Badge> : data.quiz.hasDraft ? <Badge tone="info">Draft, not published</Badge> : <Badge tone="success">Published</Badge>}>
        <TitleBar title={name}>
          <button variant="primary" disabled={busy || check.errors.length > 0} onClick={() => submit("publish")}>Publish</button>
          {data.quiz.hasDraft && !dirty && (
            <button disabled={busy} onClick={() => confirm("Throw away the draft and go back to the published version?") && saver.submit({ intent: "discard" }, { method: "post" })}>
              Discard draft
            </button>
          )}
        </TitleBar>
        <SaveBar id="quiz-save" open={dirty}>
          <button variant="primary" onClick={() => submit("save")} disabled={busy || check.errors.length > 0}>Save draft</button>
          <button onClick={reset}>Discard</button>
        </SaveBar>
        <BlockStack gap="400">
          {check.errors.length > 0 && (
            <Banner tone="critical" title="Fix these before saving">
              <List>{check.errors.map((e) => <List.Item key={e}>{e}</List.Item>)}</List>
            </Banner>
          )}
          {check.warnings.length > 0 && (
            <Banner tone="warning" title={`${check.warnings.length} thing${check.warnings.length > 1 ? "s" : ""} to check`}>
              <List>{check.warnings.slice(0, 6).map((e) => <List.Item key={e}>{e}</List.Item>)}</List>
            </Banner>
          )}
          <Tabs tabs={TABS} selected={tab} onSelect={setTab} />
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 420px", gap: 20, alignItems: "start" }}>
            <div>{editor}</div>
            <div style={{ position: "sticky", top: 16 }}>
              <Preview def={preview} catalog={catalog} startRef={startRef} answers={answers} currency={data.currency} />
              {current === "results" && <Text as="p" tone="subdued" variant="bodySm">Results shown for the first answer to every question.</Text>}
            </div>
          </div>
        </BlockStack>
      </Page>
    </Builder.Provider>
  );
}
