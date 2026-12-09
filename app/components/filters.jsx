// Quiz + date-range filter bar shared by Analytics, Quiz steps and Responses. State lives in the URL (?quiz=&range=).
import { useNavigate, useSearchParams } from "react-router";
import { Button, ButtonGroup, InlineStack, Select } from "@shopify/polaris";

export const PRESETS = [
  { id: "7", label: "Last 7 days" },
  { id: "30", label: "Last 30 days" },
  { id: "90", label: "Last 90 days" },
];

export function Filters({ quizzes, quizId, rangeId }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const go = (k, v) => {
    const p = new URLSearchParams(params);
    p.set(k, v);
    p.delete("page");
    if (k === "quiz") p.delete("seg"); // answer filters belong to one quiz
    navigate(`?${p}`);
  };
  return (
    <InlineStack gap="300" blockAlign="center">
      <div style={{ minWidth: 220 }}>
        <Select label="Quiz" labelHidden options={quizzes.map((q) => ({ label: q.name, value: q.id }))} value={quizId} onChange={(v) => go("quiz", v)} />
      </div>
      <ButtonGroup variant="segmented">
        {PRESETS.map((p) => (
          <Button key={p.id} pressed={rangeId === p.id} onClick={() => go("range", p.id)}>{p.label}</Button>
        ))}
      </ButtonGroup>
    </InlineStack>
  );
}
