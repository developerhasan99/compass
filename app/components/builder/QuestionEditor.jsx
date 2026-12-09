import { useState } from "react";
import { BlockStack, Box, Button, Card, Checkbox, Divider, InlineStack, Select, Text, TextField } from "@shopify/polaris";
import { DeleteIcon, ArrowUpIcon, ArrowDownIcon, PlusIcon } from "@shopify/polaris-icons";
import { blankChoice, choiceBlock, dropRules, headingBlock, isEmailBlock, newRef, plain, questionKind, richMarkup, toHtml, variableList } from "../../services/quiz-builder";
import { KINDS } from "./QuestionList";
import { GidPicker, findQuestion, useBuilder } from "./shared";

// Heading / text copy: plain text by default; HTML only when the copy already carries markup (bold, links).
// The typed text is kept as-is (spaces, empty lines) and re-read only when the HTML changes from outside.
export function CopyField({ label, html, onChange, multiline = 2 }) {
  const [text, setText] = useState(() => plain(html));
  const [last, setLast] = useState(html);
  if (html !== last) {
    setLast(html);
    if (toHtml(text) !== html) setText(plain(html));
  }
  if (richMarkup(html)) return <TextField label={`${label} (HTML)`} value={html || ""} onChange={onChange} multiline={multiline} autoComplete="off" />;
  return <TextField label={label} value={text} onChange={(v) => { setText(v); onChange(toHtml(v)); }} multiline={multiline} autoComplete="off" />;
}

function setKind(q, kind) {
  const cb = choiceBlock(q);
  const i = q.blocks.findIndex((b) => b === cb || isEmailBlock(b));
  const button = q.blocks.findIndex((b) => b.type === "button");
  const at = i >= 0 ? i : button >= 0 ? button : q.blocks.length;
  if (["choice", "multiple", "picture"].includes(kind)) {
    if (cb) {
      cb.preferences.type = kind === "picture" ? "picture_choice" : "multiple_choice";
      cb.preferences.multipleSelection = kind === "multiple";
      return;
    }
    const b = { ref: newRef("qbc"), type: "choice", preferences: { type: kind === "picture" ? "picture_choice" : "multiple_choice", multipleSelection: kind === "multiple", choices: [blankChoice("Answer 1"), blankChoice("Answer 2")] } };
    q.blocks.splice(at, i >= 0 ? 1 : 0, b);
  } else if (kind === "email") {
    q.blocks.splice(at, i >= 0 ? 1 : 0, { ref: newRef("qbi"), type: "input", preferences: { type: "email", optional: true, inputPlaceholder: "Your email", shopifyConsentState: "" } });
  } else if (i >= 0) q.blocks.splice(i, 1);
}

function ChoiceEditor({ qRef, index }) {
  const { def, update } = useBuilder();
  const q = findQuestion(def, qRef);
  const block = choiceBlock(q);
  const c = block.preferences.choices[index];
  const vars = variableList(def);
  const edit = (fn) => update((x) => fn(choiceBlock(findQuestion(x, qRef)).preferences.choices[index], x));
  const n = block.preferences.choices.length;
  const pic = block.preferences.type === "picture_choice";
  return (
    <Box padding="300" background="bg-surface-secondary" borderRadius="200">
      <BlockStack gap="300">
        <InlineStack gap="200" blockAlign="end" wrap={false}>
          <div style={{ flex: 1 }}>
            <TextField label={`Answer ${index + 1}`} value={c.label || ""} onChange={(v) => edit((ch) => (ch.label = v))} autoComplete="off" />
          </div>
          <Button icon={ArrowUpIcon} accessibilityLabel="Move up" disabled={index === 0} onClick={() => update((x) => {
            const cs = choiceBlock(findQuestion(x, qRef)).preferences.choices;
            cs.splice(index - 1, 0, cs.splice(index, 1)[0]);
          })} />
          <Button icon={ArrowDownIcon} accessibilityLabel="Move down" disabled={index === n - 1} onClick={() => update((x) => {
            const cs = choiceBlock(findQuestion(x, qRef)).preferences.choices;
            cs.splice(index + 1, 0, cs.splice(index, 1)[0]);
          })} />
          <Button icon={DeleteIcon} tone="critical" accessibilityLabel="Delete answer" disabled={n === 1} onClick={() => {
            if (!confirm(`Delete "${c.label}"? Rules that use this answer are removed too.`)) return;
            update((x) => {
              const b = choiceBlock(findQuestion(x, qRef));
              b.preferences.choices.splice(index, 1);
              dropRules(x, (k) => k.blockRef === b.ref && k.value === c.ref);
            });
          }} />
        </InlineStack>
        {pic && (
          <InlineStack gap="200" blockAlign="center" wrap={false}>
            {c.imageUrl && <img src={c.imageUrl} alt="" style={{ width: 48, height: 48, objectFit: "cover", borderRadius: 6 }} />}
            <div style={{ flex: 1 }}>
              <TextField label="Image URL" value={c.imageUrl || ""} onChange={(v) => edit((ch) => (ch.imageUrl = v.trim()))} autoComplete="off" placeholder="https://cdn.shopify.com/…" />
            </div>
          </InlineStack>
        )}
        <GidPicker type="collection" label="Upvotes collections" ids={c.upvotedCollectionsIds || []} onChange={(ids) => edit((ch) => (ch.upvotedCollectionsIds = ids))} />
        <GidPicker type="product" label="Upvotes products" ids={c.upvotedProductsIds || []} onChange={(ids) => edit((ch) => (ch.upvotedProductsIds = ids))} />
        <BlockStack gap="150">
          {(c.calculations || []).map((calc, k) => (
            <InlineStack key={k} gap="200" blockAlign="end" wrap={false}>
              <div style={{ flex: 2 }}>
                <Select label={k === 0 ? "Score" : ""} labelHidden={k > 0} options={[{ label: "Choose archetype / score", value: "" }, ...vars.map((v) => ({ label: v.name, value: v.ref }))]}
                  value={calc.variableRef || ""} onChange={(v) => edit((ch) => (ch.calculations[k].variableRef = v))} />
              </div>
              <div style={{ flex: 1 }}>
                <Select label="Operation" labelHidden options={[{ label: "add", value: "add" }, { label: "subtract", value: "subtract" }]}
                  value={calc.operation || "add"} onChange={(v) => edit((ch) => (ch.calculations[k].operation = v))} />
              </div>
              <div style={{ width: 70 }}>
                <TextField label="Points" labelHidden type="number" value={String(calc.value ?? 1)} onChange={(v) => edit((ch) => (ch.calculations[k].value = Number(v)))} autoComplete="off" />
              </div>
              <Button icon={DeleteIcon} accessibilityLabel="Remove score" onClick={() => edit((ch) => ch.calculations.splice(k, 1))} />
            </InlineStack>
          ))}
          <InlineStack>
            <Button variant="plain" icon={PlusIcon} disabled={!vars.length} onClick={() => edit((ch) => (ch.calculations = [...(ch.calculations || []), { variableRef: vars[0].ref, operation: "add", value: 1 }]))}>
              {vars.length ? "Add score" : "Add score (create an archetype in Settings first)"}
            </Button>
          </InlineStack>
        </BlockStack>
        <TextField
          label="Customer tags"
          helpText="Comma separated. Added to the Shopify customer when leads are sent."
          value={(c.customerTags || []).join(", ")}
          onChange={(v) => edit((ch) => (ch.customerTags = v.split(",").map((t) => t.trim()).filter(Boolean)))}
          autoComplete="off"
        />
      </BlockStack>
    </Box>
  );
}

export default function QuestionEditor({ qRef }) {
  const { def, update } = useBuilder();
  const q = findQuestion(def, qRef);
  if (!q) return null;
  const kind = questionKind(q);
  const edit = (fn) => update((x) => fn(findQuestion(x, qRef), x));
  const heading = headingBlock(q);
  const text = q.blocks.find((b) => b.type === "text");
  const button = q.blocks.find((b) => b.type === "button");
  const cb = choiceBlock(q);
  const email = q.blocks.find(isEmailBlock);
  return (
    <BlockStack gap="400">
      <Card>
        <BlockStack gap="300">
          <Select label="Question type" options={KINDS} value={kind} onChange={(v) => {
            if (cb && !["choice", "multiple", "picture"].includes(v) && !confirm("Changing the type removes this question's answers and the rules that use them.")) return;
            update((d) => {
              const x = findQuestion(d, qRef);
              const old = choiceBlock(x)?.ref;
              setKind(x, v);
              if (old && !choiceBlock(x)) dropRules(d, (k) => k.blockRef === old);
            });
          }} />
          <CopyField label="Question" html={heading?.preferences?.content} onChange={(v) => edit((x) => {
            let h = x.blocks.find((b) => b.type === "heading");
            if (!h) x.blocks.unshift((h = { ref: newRef("qbh"), type: "heading", preferences: { type: "heading", headingSize: "medium", headingAlignment: "center" } }));
            h.preferences.content = v;
            x.name = plain(v).slice(0, 80) || x.name;
          })} />
          <CopyField label="Text under the question (optional)" html={text?.preferences?.content} onChange={(v) => edit((x) => {
            let t = x.blocks.find((b) => b.type === "text");
            if (!t) {
              const at = x.blocks.findIndex((b) => b.type === "heading") + 1;
              x.blocks.splice(at, 0, (t = { ref: newRef("qbt"), type: "text", preferences: { type: "text", textAlignment: "center" } }));
            }
            t.preferences.content = v;
          })} />
          {(kind === "multiple" || email || kind === "info") && (
            <TextField label="Next button" placeholder="Default (Texts tab)" value={button?.preferences?.content || ""} autoComplete="off" onChange={(v) => edit((x) => {
              let b = x.blocks.find((bb) => bb.type === "button");
              if (!b) x.blocks.push((b = { ref: newRef("qbb"), type: "button", preferences: { type: "button" } }));
              b.preferences.content = v;
            })} />
          )}
          {cb && (
            <InlineStack gap="400">
              <Checkbox label="Answer is optional" checked={!!cb.preferences.optional} onChange={(v) => edit((x) => (choiceBlock(x).preferences.optional = v))} />
              <Text as="span" tone="subdued">{kind === "multiple" ? "Shows a Next button." : "Moves on as soon as an answer is picked."}</Text>
            </InlineStack>
          )}
          {cb && (
            <TextField label="Error message" helpText="Shown when no answer is picked." value={cb.preferences.errorMessage || ""} autoComplete="off"
              onChange={(v) => edit((x) => (choiceBlock(x).preferences.errorMessage = v))} />
          )}
          {email && (
            <>
              <Divider />
              <TextField label="Email placeholder" value={email.preferences.inputPlaceholder || ""} autoComplete="off" onChange={(v) => edit((x) => (x.blocks.find(isEmailBlock).preferences.inputPlaceholder = v))} />
              <TextField label="Error message" helpText="Shown when the email is invalid, or missing when required." value={email.preferences.errorMessage || ""} autoComplete="off"
                onChange={(v) => edit((x) => (x.blocks.find(isEmailBlock).preferences.errorMessage = v))} />
              <Checkbox label="Email is optional" checked={!!email.preferences.optional} onChange={(v) => edit((x) => (x.blocks.find(isEmailBlock).preferences.optional = v))} />
              <Select
                label="Email marketing consent"
                helpText="Used only when the quiz sends leads to Shopify customers with subscription on (Quizzes page)."
                options={[
                  { label: "Don't subscribe", value: "" },
                  { label: "Subscribe (single opt-in)", value: "SINGLE_OPT_IN" },
                  { label: "Subscribe (confirmed opt-in)", value: "CONFIRMED_OPT_IN" },
                ]}
                value={email.preferences.shopifyConsentState === "SUBSCRIBED" ? email.preferences.shopifyOptInLevel || "SINGLE_OPT_IN" : ""}
                onChange={(v) => edit((x) => {
                  const p = x.blocks.find(isEmailBlock).preferences;
                  p.shopifyConsentState = v ? "SUBSCRIBED" : "";
                  p.shopifyOptInLevel = v || undefined;
                })}
              />
            </>
          )}
        </BlockStack>
      </Card>
      {cb && (
        <Card>
          <BlockStack gap="300">
            <Text as="h3" variant="headingSm">Answers</Text>
            {cb.preferences.choices.map((c, i) => <ChoiceEditor key={c.ref} qRef={qRef} index={i} />)}
            <InlineStack>
              <Button icon={PlusIcon} onClick={() => edit((x) => choiceBlock(x).preferences.choices.push(blankChoice(`Answer ${cb.preferences.choices.length + 1}`)))}>Add answer</Button>
            </InlineStack>
          </BlockStack>
        </Card>
      )}
    </BlockStack>
  );
}
