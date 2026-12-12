import { useState } from "react";
import { BlockStack, Button, Card, InlineGrid, InlineStack, Text, TextField } from "@shopify/polaris";
import { DeleteIcon, PlusIcon } from "@shopify/polaris-icons";
import css from "../../../extensions/compass-theme/assets/compass.css?raw";
import { variableList } from "../../services/quiz-builder";
import { ColorField, useBuilder } from "./shared";

// Token defaults straight from the storefront CSS (var(--cq-x, default)), so placeholders never drift.
const DEFAULTS = Object.fromEntries([...css.matchAll(/var\(--cq-([a-zA-Z]+),\s*([^)]+)\)/g)].map((m) => [m[1], m[2].trim()]));
const GROUPS = [
  ["Quiz", ["quizBackgroundColor", "questionHeadingColor", "questionTextColor"]],
  ["Answers", ["choiceBackgroundColor", "choiceTextColor", "choiceSelectedBackgroundColor", "choiceSelectedTextColor", "choiceSelectedIconColor"]],
  ["Buttons", ["buttonBackgroundColor", "buttonTextColor", "buttonBackgroundColorHover", "buttonTextColorHover"]],
  ["Email field", ["inputBackgroundColor", "inputBorderColor", "inputTextColor", "inputPlaceholderColor", "inputErrorColor"]],
  ["Progress bar", ["navigationBackgroundColor", "navigationBorderColor", "navigationTextColor", "navigationProgressBarColor"]],
  ["Results", ["productCollectionCardBackgroundColor", "resultsCardTitleColor", "resultsCardTextColor", "resultsCardPriceColor"]],
];
const nice = (k) => k.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase()).replace(/ Color$/, "").replace("Product Collection Card", "Card");

export function DesignEditor() {
  const { def, update } = useBuilder();
  const d = def.design || {};
  const set = (k, v) => update((x) => {
    x.design = x.design || {};
    if (v) x.design[k] = v;
    else delete x.design[k];
  });
  return (
    <BlockStack gap="400">
      {GROUPS.map(([title, keys]) => (
        <Card key={title}>
          <BlockStack gap="300">
            <Text as="h3" variant="headingSm">{title}</Text>
            <InlineGrid columns={{ xs: 1, md: 2 }} gap="300">
              {keys.map((k) => <ColorField key={k} label={nice(k)} value={d[k]} placeholder={DEFAULTS[k]} onChange={(v) => set(k, v.trim())} />)}
            </InlineGrid>
          </BlockStack>
        </Card>
      ))}
      <Card>
        <TextField label="Custom CSS" helpText="Applied inside the quiz only. Selectors start with .cq-" multiline={6} monospaced autoComplete="off"
          value={d.customCSS || ""} onChange={(v) => set("customCSS", v)} />
      </Card>
    </BlockStack>
  );
}

// The UI strings the storefront renderer uses (compass.js DEFAULTS), per quiz = per language.
const TEXTS = [
  ["next", "Next button", "Next"],
  ["x_of_y", "Question count ({{current}}, {{total}} = numbers)", "{{current}} / {{total}}"],
  ["x_complete", "Progress, for screen readers ({{percent}} = number)", "{{percent}}% complete"],
  ["back", "Back button", "Back"],
  ["add_to_cart", "Add to cart", "Add to cart"],
  ["sold_out", "Sold out", "Sold out"],
  ["count_in_cart", "After adding ({{count}} = number)", "{{count}} in cart"],
  ["select_variant", "Size / variant picker label", "Select variant"],
  ["retake_quiz", "Retake button", "Retake quiz"],
  ["proceed_to_cart", "Continue to cart", "Continue to cart"],
  ["proceed_to_checkout", "Continue to checkout", "Proceed to checkout"],
  ["ada_previous_question", "Back button, for screen readers", "Previous question"],
];

export function TextsEditor() {
  const { def, update } = useBuilder();
  const c = def.content || {};
  return (
    <Card>
      <BlockStack gap="300">
        <Text as="p" tone="subdued">Write these in the quiz&apos;s language. Empty = the English default.</Text>
        <InlineGrid columns={{ xs: 1, md: 2 }} gap="300">
          {TEXTS.map(([k, label, dflt]) => (
            <TextField key={k} label={label} placeholder={dflt} value={c[k]?.value || ""} autoComplete="off"
              onChange={(v) => update((x) => {
                x.content = x.content || {};
                if (v) x.content[k] = { ...(x.content[k] || {}), value: v };
                else delete x.content[k];
              })} />
          ))}
        </InlineGrid>
      </BlockStack>
    </Card>
  );
}

const slug = (s) => String(s).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30);

// Name + archetypes (scores). Renaming keeps the ref, so rules, scores and archetype collections stay linked.
export function SettingsEditor({ name, setName }) {
  const { def, update } = useBuilder();
  const [newName, setNewName] = useState("");
  const vars = variableList(def);
  const named = new Set((def.variables || []).map((v) => v.ref));
  const used = (ref) => def.questions.some((q) => q.blocks.some((b) => (b.preferences?.choices || []).some((c) => (c.calculations || []).some((k) => k.variableRef === ref))));
  const add = () => {
    const ref = `v-${slug(newName) || `archetype-${vars.length + 1}`}`;
    if (vars.some((v) => v.ref === ref)) return;
    update((x) => (x.variables = [...(x.variables || []), { ref, name: newName.trim() }]));
    setNewName("");
  };
  return (
    <BlockStack gap="400">
      <Card>
        <TextField label="Quiz name" helpText="Only you see this." value={name} onChange={setName} autoComplete="off" />
      </Card>
      <Card>
        <BlockStack gap="300">
          <Text as="h3" variant="headingSm">Archetypes (scores)</Text>
          <Text as="p" tone="subdued">Answers add points to an archetype. Logic can jump on a score or on the top archetype, and results blocks can show per archetype.</Text>
          {vars.map((v) => (
            <InlineStack key={v.ref} gap="200" blockAlign="end" wrap={false}>
              <div style={{ flex: 1 }}>
                <TextField label={v.ref} value={v.name} autoComplete="off"
                  onChange={(nv) => update((x) => {
                    const list = (x.variables = x.variables || []);
                    const hit = list.find((k) => k.ref === v.ref);
                    if (hit) hit.name = nv;
                    else list.push({ ref: v.ref, name: nv });
                  })} />
              </div>
              <Button icon={DeleteIcon} tone="critical" accessibilityLabel="Delete archetype" disabled={used(v.ref) || !named.has(v.ref)}
                onClick={() => update((x) => (x.variables = (x.variables || []).filter((k) => k.ref !== v.ref)))} />
            </InlineStack>
          ))}
          <InlineStack gap="200" blockAlign="end">
            <div style={{ flex: 1 }}><TextField label="New archetype" value={newName} onChange={setNewName} autoComplete="off" placeholder="e.g. Sensual" /></div>
            <Button icon={PlusIcon} disabled={!newName.trim()} onClick={add}>Add</Button>
          </InlineStack>
        </BlockStack>
      </Card>
    </BlockStack>
  );
}
