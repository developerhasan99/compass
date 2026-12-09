import { BlockStack, Box, Button, Card, Checkbox, InlineStack, Select, Text, TextField } from "@shopify/polaris";
import { DeleteIcon, PlusIcon } from "@shopify/polaris-icons";
import { blankSection, blankSlots, newRef, toHtml } from "../../services/quiz-builder";
import { CopyField } from "./QuestionEditor";
import { RulesEditor } from "./RulePanel";
import { GidPicker, useBuilder } from "./shared";

function SlotsEditor({ prefs, edit }) {
  const fixed = prefs.recommendationSystem === "fixed";
  return (
    <BlockStack gap="300">
      <Select
        label="Products shown"
        options={[{ label: "Best match: products upvoted by the answers", value: "upvotes" }, { label: "Fixed: the same products for everyone", value: "fixed" }]}
        value={fixed ? "fixed" : "upvotes"}
        onChange={(v) => edit((p) => (p.recommendationSystem = v))}
      />
      {!fixed && (
        <TextField label="Minimum upvotes" type="number" min={1} value={String(prefs.minUpvotes || 1)} autoComplete="off"
          helpText="A product needs at least this many points from the answers to be shown."
          onChange={(v) => edit((p) => (p.minUpvotes = Math.max(1, Number(v) || 1)))} />
      )}
      {(prefs.slots || []).map((slot, i) => (
        <Box key={i} padding="300" background="bg-surface-secondary" borderRadius="200">
          <BlockStack gap="200">
            <InlineStack align="space-between" blockAlign="center">
              <Text as="span" fontWeight="semibold">Product group {i + 1}</Text>
              <Button icon={DeleteIcon} variant="tertiary" tone="critical" accessibilityLabel="Delete group" disabled={prefs.slots.length === 1}
                onClick={() => edit((p) => p.slots.splice(i, 1))} />
            </InlineStack>
            <CopyField label="Group heading (optional)" html={slot.heading} multiline={1} onChange={(v) => edit((p) => (p.slots[i].heading = v))} />
            {fixed ? (
              <GidPicker type="product" label="Products" ids={slot.includedProductsIds || []}
                onChange={(ids) => edit((p) => { p.slots[i].includedProductsIds = ids; p.slots[i].maxRecommendedItems = Math.max(1, ids.length); })} />
            ) : (
              <TextField label="Number of products" type="number" min={1} max={12} value={String(slot.maxRecommendedItems || 1)} autoComplete="off"
                onChange={(v) => edit((p) => (p.slots[i].maxRecommendedItems = Math.min(12, Math.max(1, Number(v) || 1))))} />
            )}
            <GidPicker type="product" label="Never show" ids={slot.excludedProductsIds || []} onChange={(ids) => edit((p) => (p.slots[i].excludedProductsIds = ids))} />
          </BlockStack>
        </Box>
      ))}
      <InlineStack>
        <Button variant="plain" icon={PlusIcon} onClick={() => edit((p) => p.slots.push({ maxRecommendedItems: 3, heading: "", description: "", includedProductsIds: [], excludedProductsIds: [] }))}>
          Add product group
        </Button>
      </InlineStack>
    </BlockStack>
  );
}

export default function ResultsEditor() {
  const { def, update } = useBuilder();
  const page = def.results?.[0];
  if (!page) {
    return (
      <Card>
        <Button onClick={() => update((x) => (x.results = [{ ref: newRef("r"), preferences: { showBar: true, proceedTo: "cart", retakeQuiz: true }, sections: [blankSection([blankSlots()])] }]))}>
          Add a results page
        </Button>
      </Card>
    );
  }
  const prefs = page.preferences || {};
  const editPage = (fn) => update((x) => fn(x.results[0]));
  return (
    <BlockStack gap="400">
      <Card>
        <BlockStack gap="300">
          <Text as="h3" variant="headingSm">Bottom bar</Text>
          <Checkbox label="Show the bottom bar" checked={prefs.showBar !== false} onChange={(v) => editPage((r) => (r.preferences = { ...r.preferences, showBar: v }))} />
          <Checkbox label="Retake button" checked={prefs.retakeQuiz !== false} disabled={prefs.showBar === false} onChange={(v) => editPage((r) => (r.preferences = { ...r.preferences, retakeQuiz: v }))} />
          <Select label="Main button goes to" disabled={prefs.showBar === false}
            options={[{ label: "Cart", value: "cart" }, { label: "Checkout", value: "checkout" }]}
            value={prefs.proceedTo === "checkout" ? "checkout" : "cart"} onChange={(v) => editPage((r) => (r.preferences = { ...r.preferences, proceedTo: v }))} />
          <Checkbox label="The same product can appear in more than one group" checked={!!prefs.allowDuplicatedRecommendations}
            onChange={(v) => editPage((r) => (r.preferences = { ...r.preferences, allowDuplicatedRecommendations: v }))} />
        </BlockStack>
      </Card>
      {page.sections.map((s, si) => {
        const editSection = (fn) => editPage((r) => fn(r.sections[si]));
        const rules = s.logic?.showLogic || [];
        const conditional = s.logic?.defaultShow === false || rules.length > 0;
        return (
          <Card key={s.ref || si}>
            <BlockStack gap="300">
              <InlineStack align="space-between" blockAlign="center">
                <Text as="h3" variant="headingSm">Block {si + 1}</Text>
                <Button icon={DeleteIcon} variant="tertiary" tone="critical" accessibilityLabel="Delete block" disabled={page.sections.length === 1}
                  onClick={() => confirm("Delete this block?") && editPage((r) => r.sections.splice(si, 1))} />
              </InlineStack>
              <Select label="Show this block"
                options={[{ label: "To everyone", value: "all" }, { label: "Only if…", value: "if" }]}
                value={conditional ? "if" : "all"}
                onChange={(v) => editSection((sec) => (sec.logic = v === "all" ? { defaultShow: true, showLogic: [] } : { defaultShow: false, showLogic: rules }))} />
              {conditional && (
                <RulesEditor def={def} rules={rules} destinations={null}
                  onChange={(nr) => editSection((sec) => (sec.logic = { defaultShow: false, showLogic: nr }))} />
              )}
              {s.blocks.map((b, bi) => {
                const editBlock = (fn) => editSection((sec) => fn(sec.blocks[bi].preferences || (sec.blocks[bi].preferences = {})));
                return (
                  <Box key={b.ref || bi} padding="300" borderWidth="025" borderColor="border" borderRadius="200">
                    <BlockStack gap="200">
                      <InlineStack align="space-between" blockAlign="center">
                        <Text as="span" tone="subdued">{b.type === "slots" ? "Products" : b.type === "heading" ? "Heading" : "Text"}</Text>
                        <Button icon={DeleteIcon} variant="tertiary" accessibilityLabel="Remove" onClick={() => editSection((sec) => sec.blocks.splice(bi, 1))} />
                      </InlineStack>
                      {b.type === "slots" ? (
                        <SlotsEditor prefs={b.preferences || {}} edit={editBlock} />
                      ) : b.type === "heading" || b.type === "text" ? (
                        <CopyField label={b.type === "heading" ? "Heading" : "Text"} html={b.preferences?.content} onChange={(v) => editBlock((p) => (p.content = v))} />
                      ) : (
                        <Text as="p" tone="subdued">This block type isn&apos;t shown by Compass.</Text>
                      )}
                    </BlockStack>
                  </Box>
                );
              })}
              <InlineStack gap="200">
                <Button size="slim" icon={PlusIcon} onClick={() => editSection((sec) => sec.blocks.push({ ref: newRef("rb"), type: "heading", preferences: { type: "heading", content: toHtml("Heading"), headingSize: "medium", headingAlignment: "center" } }))}>Heading</Button>
                <Button size="slim" icon={PlusIcon} onClick={() => editSection((sec) => sec.blocks.push({ ref: newRef("rb"), type: "text", preferences: { type: "text", content: "", textAlignment: "center" } }))}>Text</Button>
                <Button size="slim" icon={PlusIcon} onClick={() => editSection((sec) => sec.blocks.push(blankSlots()))}>Products</Button>
              </InlineStack>
            </BlockStack>
          </Card>
        );
      })}
      <InlineStack>
        <Button icon={PlusIcon} onClick={() => editPage((r) => r.sections.push(blankSection([blankSlots()])))}>Add block</Button>
      </InlineStack>
    </BlockStack>
  );
}
