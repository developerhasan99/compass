import { useState } from "react";
import { ActionList, Badge, BlockStack, Button, InlineStack, Popover, Text } from "@shopify/polaris";
import { ArrowDownIcon, ArrowUpIcon, DeleteIcon, DuplicateIcon, PlusIcon } from "@shopify/polaris-icons";
import { blankQuestion, cloneQuestion, dropRules, questionKind, questionTitle } from "../../services/quiz-builder";
import { useBuilder } from "./shared";

export const KINDS = [
  { value: "choice", label: "Single choice" },
  { value: "multiple", label: "Multiple choice" },
  { value: "picture", label: "Picture choice" },
  { value: "email", label: "Email" },
  { value: "info", label: "Text only" },
];
const KIND_LABEL = Object.fromEntries(KINDS.map((k) => [k.value, k.label]));

// Removing a question also removes every rule that jumps to it or reads its answers.
function removeQuestion(def, ref) {
  const q = def.questions.find((x) => x.ref === ref);
  const blockRefs = new Set((q?.blocks || []).map((b) => b.ref));
  def.questions = def.questions.filter((x) => x.ref !== ref);
  dropRules(def, (c) => blockRefs.has(c.blockRef));
  for (const x of def.questions) {
    const l = x.logic || (x.logic = {});
    l.jumpLogic = (l.jumpLogic || []).filter((r) => r.destinationRef !== ref);
    if (l.defaultDestinationRef === ref) l.defaultDestinationRef = "next";
  }
}

export default function QuestionList({ selected, onSelect }) {
  const { def, update } = useBuilder();
  const [adding, setAdding] = useState(false);
  const move = (i, d) =>
    update((x) => {
      const [q] = x.questions.splice(i, 1);
      x.questions.splice(i + d, 0, q);
    });
  const add = (kind) => {
    const q = blankQuestion(kind, kind === "email" ? "Where should we send your results?" : "New question");
    const at = Math.max(0, def.questions.findIndex((x) => x.ref === selected)) + 1;
    update((x) => x.questions.splice(at, 0, q));
    onSelect(q.ref);
    setAdding(false);
  };
  return (
    <BlockStack gap="200">
      {def.questions.map((q, i) => {
        const on = q.ref === selected;
        return (
          <div
            key={q.ref}
            role="button"
            tabIndex={0}
            aria-pressed={on}
            onClick={() => onSelect(q.ref)}
            onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && e.target === e.currentTarget && (e.preventDefault(), onSelect(q.ref))}
            style={{
              cursor: "pointer", padding: "8px 10px", borderRadius: 8,
              background: on ? "var(--p-color-bg-surface-selected)" : "var(--p-color-bg-surface)",
              border: `1px solid ${on ? "var(--p-color-border-emphasis)" : "var(--p-color-border)"}`,
            }}
          >
            <InlineStack align="space-between" blockAlign="start" wrap={false} gap="100">
              <BlockStack gap="050">
                <Text as="span" variant="bodySm" tone="subdued">{i + 1}. {KIND_LABEL[questionKind(q)]}</Text>
                <Text as="span" fontWeight="medium" breakWord>{questionTitle(q) || "(no text)"}</Text>
                {(q.logic?.jumpLogic || []).some((r) => r.conditions?.length) && <span><Badge tone="info">Has logic</Badge></span>}
              </BlockStack>
              {on && (
                <BlockStack gap="050">
                  <Button variant="tertiary" size="micro" icon={ArrowUpIcon} accessibilityLabel="Move up" disabled={i === 0} onClick={(e) => { e.stopPropagation(); move(i, -1); }} />
                  <Button variant="tertiary" size="micro" icon={ArrowDownIcon} accessibilityLabel="Move down" disabled={i === def.questions.length - 1} onClick={(e) => { e.stopPropagation(); move(i, 1); }} />
                  <Button variant="tertiary" size="micro" icon={DuplicateIcon} accessibilityLabel="Duplicate" onClick={(e) => {
                    e.stopPropagation();
                    const c = cloneQuestion(q);
                    update((x) => x.questions.splice(i + 1, 0, c));
                    onSelect(c.ref);
                  }} />
                  <Button variant="tertiary" size="micro" tone="critical" icon={DeleteIcon} accessibilityLabel="Delete" disabled={def.questions.length === 1} onClick={(e) => {
                    e.stopPropagation();
                    if (!confirm(`Delete "${questionTitle(q)}"? Rules that use it are removed too. Past responses keep their answers.`)) return;
                    update((x) => removeQuestion(x, q.ref));
                    onSelect(def.questions[i === 0 ? 1 : i - 1]?.ref);
                  }} />
                </BlockStack>
              )}
            </InlineStack>
          </div>
        );
      })}
      <Popover
        active={adding}
        onClose={() => setAdding(false)}
        activator={<Button icon={PlusIcon} fullWidth onClick={() => setAdding(true)}>Add question</Button>}
      >
        <ActionList items={KINDS.map((k) => ({ content: k.label, onAction: () => add(k.value) }))} />
      </Popover>
    </BlockStack>
  );
}
