import { createContext, useContext } from "react";
import { Badge, Button, InlineStack, Tag, Text } from "@shopify/polaris";
import { useAppBridge } from "@shopify/app-bridge-react";

// Builder state shared by every editor: the draft definition, an updater and the gid → title map.
// update(fn): fn gets a deep copy of the draft to mutate; the copy becomes the new draft.
export const Builder = createContext(null);
export const useBuilder = () => useContext(Builder);

export const findQuestion = (def, ref) => def.questions.find((q) => q.ref === ref);

// Collection / product chips with a picker. ids = gids; onChange(newIds).
export function GidPicker({ type, ids, onChange, label, multiple = true }) {
  const shopify = useAppBridge();
  const { titles, addTitles } = useBuilder();
  const pick = async () => {
    const sel = await shopify.resourcePicker({
      type, multiple, action: "select", filter: { variants: false },
      selectionIds: ids.map((id) => ({ id })),
    });
    if (!sel) return;
    addTitles(Object.fromEntries(sel.map((s) => [s.id, s.title])));
    onChange(sel.map((s) => s.id));
  };
  return (
    <InlineStack gap="200" blockAlign="center" wrap>
      {label && <Text as="span" tone="subdued">{label}</Text>}
      {ids.map((id) =>
        titles[id] ? (
          <Tag key={id} onRemove={() => onChange(ids.filter((x) => x !== id))}>{titles[id]}</Tag>
        ) : (
          <Badge key={id} tone="critical">Not in this store</Badge>
        ),
      )}
      <Button size="slim" onClick={pick}>{ids.length ? "Change" : type === "product" ? "Choose products" : "Choose collections"}</Button>
    </InlineStack>
  );
}

// Polaris has no colour input: a native swatch next to a hex field.
export function ColorField({ label, value, placeholder, onChange }) {
  const hex = /^#[0-9a-f]{6}$/i.test(value || "") ? value : /^#[0-9a-f]{6}$/i.test(placeholder || "") ? placeholder : "#ffffff";
  return (
    <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <input type="color" aria-label={label} value={hex} onChange={(e) => onChange(e.target.value)} style={{ width: 32, height: 32, border: "none", padding: 0, background: "none" }} />
      <span style={{ flex: 1 }}>
        <Text as="span" variant="bodySm">{label}</Text>
        <input
          aria-label={label}
          value={value || ""}
          placeholder={placeholder || "theme default"}
          onChange={(e) => onChange(e.target.value)}
          style={{ display: "block", width: "100%", font: "inherit", padding: "4px 6px", border: "1px solid #c9cccf", borderRadius: 6 }}
        />
      </span>
    </label>
  );
}
