import { BlockStack, Box, Button, InlineStack, Select, Text, TextField } from "@shopify/polaris";
import { ArrowDownIcon, ArrowUpIcon, DeleteIcon, PlusIcon } from "@shopify/polaris-icons";
import { RESULTS, choiceBlock, questionTitle, variableList } from "../../services/quiz-builder";

const OPS = [
  { label: "more than", value: "gt" }, { label: "at least", value: "gte" }, { label: "less than", value: "lt" },
  { label: "at most", value: "lte" }, { label: "exactly", value: "eq" }, { label: "not", value: "neq" },
];

// Conditions can read any question with answers (RevenueHunt lets a rule look at earlier questions too).
function sources(def) {
  return def.questions
    .map((q, i) => ({ q, i, b: choiceBlock(q) }))
    .filter((x) => x.b)
    .map(({ q, i, b }) => ({ label: `Answer to ${i + 1}. ${questionTitle(q).slice(0, 50)}`, value: `q:${b.ref}`, block: b }));
}

function firstCondition(def, preferBlock) {
  const src = sources(def);
  const b = src.find((s) => s.block.ref === preferBlock)?.block || src[0]?.block;
  if (b) return { sourceType: "questionChoice", blockRef: b.ref, operator: "is", value: b.preferences.choices[0]?.ref };
  const v = variableList(def)[0];
  return v ? { sourceType: "winner", value: v.ref } : null;
}

function ConditionRow({ def, c, onChange, onRemove }) {
  const src = sources(def);
  const vars = variableList(def);
  const kindValue = c.sourceType === "questionChoice" ? `q:${c.blockRef}` : c.sourceType === "variable" ? "score" : "winner";
  const kinds = [
    ...src.map(({ label, value }) => ({ label, value })),
    ...(vars.length ? [{ label: "Score of an archetype", value: "score" }, { label: "Top archetype", value: "winner" }] : []),
  ];
  const setKind = (v) => {
    if (v.startsWith("q:")) {
      const b = src.find((s) => s.value === v).block;
      onChange({ sourceType: "questionChoice", blockRef: b.ref, operator: "is", value: b.preferences.choices[0]?.ref });
    } else if (v === "score") onChange({ sourceType: "variable", variableRef: vars[0].ref, operator: "gte", value: 1 });
    else onChange({ sourceType: "winner", value: vars[0].ref });
  };
  const block = src.find((s) => s.value === kindValue)?.block;
  return (
    <InlineStack gap="200" blockAlign="center" wrap={false}>
      <div style={{ flex: 3, minWidth: 0 }}>
        <Select label="Condition" labelHidden options={kinds} value={kindValue} onChange={setKind} />
      </div>
      {c.sourceType === "questionChoice" && (
        <>
          <div style={{ flex: 1 }}>
            <Select label="is" labelHidden options={[{ label: "is", value: "is" }, { label: "is not", value: "is_not" }]} value={c.operator} onChange={(v) => onChange({ ...c, operator: v })} />
          </div>
          <div style={{ flex: 2, minWidth: 0 }}>
            <Select label="Answer" labelHidden
              options={(block?.preferences.choices || []).map((ch) => ({ label: ch.label || "(no text)", value: ch.ref }))}
              value={c.value} onChange={(v) => onChange({ ...c, value: v })} />
          </div>
        </>
      )}
      {c.sourceType === "variable" && (
        <>
          <div style={{ flex: 2 }}>
            <Select label="Archetype" labelHidden options={vars.map((v) => ({ label: v.name, value: v.ref }))} value={c.variableRef} onChange={(v) => onChange({ ...c, variableRef: v })} />
          </div>
          <div style={{ flex: 1 }}>
            <Select label="Compare" labelHidden options={OPS} value={c.operator} onChange={(v) => onChange({ ...c, operator: v })} />
          </div>
          <div style={{ width: 64 }}>
            <TextField label="Points" labelHidden type="number" value={String(c.value ?? 0)} onChange={(v) => onChange({ ...c, value: Number(v) })} autoComplete="off" />
          </div>
        </>
      )}
      {c.sourceType === "winner" && (
        <div style={{ flex: 3 }}>
          <Select label="Archetype" labelHidden options={vars.map((v) => ({ label: `is ${v.name}`, value: v.ref }))} value={c.value} onChange={(v) => onChange({ ...c, value: v })} />
        </div>
      )}
      <Button icon={DeleteIcon} variant="tertiary" accessibilityLabel="Remove condition" onClick={onRemove} />
    </InlineStack>
  );
}

// rules: [{ match?, conditions[], destinationRef? }]. destinations = null → show-logic (no "then go to").
// onChange(newRules). preferBlock = the block new conditions start from (the question being edited).
export function RulesEditor({ def, rules, onChange, destinations, preferBlock, thenLabel = "then go to" }) {
  const set = (i, r) => onChange(rules.map((x, k) => (k === i ? r : x)));
  const canAdd = !!firstCondition(def, preferBlock);
  return (
    <BlockStack gap="300">
      {rules.map((r, i) => (
        <Box key={i} padding="300" background="bg-surface-secondary" borderRadius="200">
          <BlockStack gap="200">
            <InlineStack align="space-between" blockAlign="center">
              <InlineStack gap="200" blockAlign="center">
                <Text as="span" fontWeight="semibold">{i === 0 ? "If" : "Else if"}</Text>
                {(r.conditions || []).length > 1 && (
                  <Select label="Match" labelHidden options={[{ label: "all of these", value: "all" }, { label: "any of these", value: "any" }]}
                    value={r.match === "any" ? "any" : "all"} onChange={(v) => set(i, { ...r, match: v })} />
                )}
              </InlineStack>
              <InlineStack gap="100">
                <Button icon={ArrowUpIcon} variant="tertiary" accessibilityLabel="Move rule up" disabled={i === 0}
                  onClick={() => { const n = [...rules]; n.splice(i - 1, 0, n.splice(i, 1)[0]); onChange(n); }} />
                <Button icon={ArrowDownIcon} variant="tertiary" accessibilityLabel="Move rule down" disabled={i === rules.length - 1}
                  onClick={() => { const n = [...rules]; n.splice(i + 1, 0, n.splice(i, 1)[0]); onChange(n); }} />
                <Button icon={DeleteIcon} variant="tertiary" tone="critical" accessibilityLabel="Delete rule" onClick={() => onChange(rules.filter((_, k) => k !== i))} />
              </InlineStack>
            </InlineStack>
            {(r.conditions || []).map((c, k) => (
              <ConditionRow key={k} def={def} c={c}
                onChange={(nc) => set(i, { ...r, conditions: r.conditions.map((x, j) => (j === k ? nc : x)) })}
                onRemove={() => set(i, { ...r, conditions: r.conditions.filter((_, j) => j !== k) })} />
            ))}
            <InlineStack align="space-between" blockAlign="center" gap="200">
              <Button variant="plain" icon={PlusIcon} onClick={() => set(i, { ...r, conditions: [...(r.conditions || []), firstCondition(def, preferBlock)] })}>
                {r.match === "any" ? "Or" : "And"} condition
              </Button>
              {destinations && (
                <InlineStack gap="200" blockAlign="center">
                  <Text as="span">{thenLabel}</Text>
                  <Select label="Destination" labelHidden options={destinations} value={r.destinationRef || RESULTS} onChange={(v) => set(i, { ...r, destinationRef: v })} />
                </InlineStack>
              )}
            </InlineStack>
          </BlockStack>
        </Box>
      ))}
      <InlineStack>
        <Button icon={PlusIcon} disabled={!canAdd}
          onClick={() => onChange([...rules, { match: "all", conditions: [firstCondition(def, preferBlock)], ...(destinations ? { destinationRef: RESULTS } : {}) }])}>
          Add rule
        </Button>
      </InlineStack>
    </BlockStack>
  );
}

export const destinationOptions = (def, fromRef) => [
  ...def.questions.filter((q) => q.ref !== fromRef).map((q) => ({ label: `${def.questions.indexOf(q) + 1}. ${questionTitle(q).slice(0, 60)}`, value: q.ref })),
  { label: "Results", value: RESULTS },
];

// The logic of one question: ordered jump rules, then "otherwise".
export default function RulePanel({ def, qRef, update }) {
  const i = def.questions.findIndex((q) => q.ref === qRef);
  const q = def.questions[i];
  if (!q) return null;
  const logic = q.logic || {};
  const dests = destinationOptions(def, qRef);
  const nextLabel = def.questions[i + 1] ? `Next question (${i + 2}. ${questionTitle(def.questions[i + 1]).slice(0, 40)})` : "Next (Results)";
  const edit = (fn) => update((x) => {
    const qq = x.questions.find((o) => o.ref === qRef);
    qq.logic = qq.logic || { jumpLogic: [], skipLogic: [], defaultDestinationRef: "next" };
    fn(qq.logic);
  });
  return (
    <BlockStack gap="300">
      <Text as="h3" variant="headingSm">{i + 1}. {questionTitle(q)}</Text>
      <Text as="p" tone="subdued">Rules run top to bottom; the first one that matches decides where the visitor goes.</Text>
      <RulesEditor def={def} rules={logic.jumpLogic || []} destinations={dests} preferBlock={choiceBlock(q)?.ref}
        onChange={(rules) => edit((l) => (l.jumpLogic = rules))} />
      <InlineStack gap="200" blockAlign="center">
        <Text as="span" fontWeight="semibold">{(logic.jumpLogic || []).length ? "Otherwise go to" : "Always go to"}</Text>
        <Select label="Otherwise" labelHidden
          options={[{ label: nextLabel, value: "next" }, ...dests]}
          value={logic.defaultDestinationRef || "next"}
          onChange={(v) => edit((l) => (l.defaultDestinationRef = v))} />
      </InlineStack>
    </BlockStack>
  );
}
