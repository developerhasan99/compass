import { useMemo } from "react";
import { flowGraph, RESULTS } from "../../services/quiz-builder";

const W = 200, H = 64, GX = 40, GY = 46; // node size and gaps (px)
const RULE = "#2c6ecb", DEF = "#8c9196", BAD = "#d72c0d";

// Map of the whole quiz: questions as boxes by depth, branches side by side, labelled arrows.
// Rule edges solid blue with the answer as label; "otherwise"/next edges grey dashed.
export default function FlowMap({ def, selected, onSelect }) {
  const g = useMemo(() => flowGraph(def), [def]);
  const pos = new Map(g.nodes.map((n) => [n.ref, { x: n.lane * (W + GX), y: n.layer * (H + GY), n }]));
  const width = g.lanes * (W + GX) - GX + 40;
  const height = Math.max(...g.nodes.map((n) => n.layer)) * (H + GY) + H;
  const index = new Map(def.questions.map((q, i) => [q.ref, i + 1]));

  // Edge geometry. Skips over more than one row, or upward loops, go around the right side of the boxes
  // so they never run through the questions in between.
  const route = (e) => {
    const a = pos.get(e.from), b = pos.get(e.to);
    if (!a || !b) return null;
    const back = b.y <= a.y;
    const skip = !back && b.y - a.y > H + GY && Math.abs(a.x - b.x) < W;
    if (back || skip) {
      const side = Math.max(a.x, b.x) + W + 12 + (e.nth % 3) * 7;
      const y1 = a.y + H / 2, y2 = b.y + H / 2;
      return { back, d: `M${a.x + W},${y1} C${side},${y1} ${side},${y1} ${side},${y1 + 14} L${side},${y2 - 14} C${side},${y2} ${side},${y2} ${b.x + W + 2},${y2}`,
        lx: side, ly: (y1 + y2) / 2 };
    }
    const x1 = a.x + W / 2 + (e.kind === "rule" ? 12 * (e.nth % 3) - 12 : 0), y1 = a.y + H, x2 = b.x + W / 2, y2 = b.y;
    return { back, d: `M${x1},${y1} C${x1},${y1 + GY * 0.8} ${x2},${y2 - GY * 0.8} ${x2},${y2 - 2}`, lx: (x1 + x2) / 2, ly: (y1 + y2) / 2 + e.nth * 18 - 9 };
  };

  // Several edges between the same two boxes: spread their labels.
  const seen = new Map();
  const edges = g.edges.map((e) => {
    const k = `${e.from}>${e.to}`;
    const nth = seen.get(k) || 0;
    seen.set(k, nth + 1);
    return { ...e, nth };
  });

  return (
    <div style={{ overflow: "auto", maxHeight: "72vh", padding: 12, background: "var(--p-color-bg-surface-secondary)", borderRadius: 12 }}>
      <div style={{ position: "relative", width, height, margin: "0 auto" }}>
        <svg width={width} height={height} style={{ position: "absolute", inset: 0, overflow: "visible" }} aria-hidden="true">
          <defs>
            {[["r", RULE], ["d", DEF], ["b", BAD]].map(([id, c]) => (
              <marker key={id} id={`arrow-${id}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0,0 L10,5 L0,10 z" fill={c} />
              </marker>
            ))}
          </defs>
          {edges.map((e, i) => {
            const r = route(e);
            if (!r) return null;
            const color = r.back ? BAD : e.kind === "rule" ? RULE : DEF;
            return (
              <path key={i} d={r.d} fill="none" stroke={color} strokeWidth="2" strokeDasharray={e.kind === "default" && !r.back ? "5 4" : undefined}
                markerEnd={`url(#arrow-${r.back ? "b" : e.kind === "rule" ? "r" : "d"})`} />
            );
          })}
        </svg>
        {edges.filter((e) => e.label).map((e, i) => {
          const r = route(e);
          if (!r) return null;
          const x = r.lx, y = r.ly;
          return (
            <span key={i} title={e.label} style={{
              position: "absolute", zIndex: 2, left: x, top: y, transform: "translate(-50%,-50%)", maxWidth: W, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
              fontSize: 11, lineHeight: "16px", padding: "0 6px", borderRadius: 8, background: "var(--p-color-bg-surface)",
              color: e.kind === "rule" ? RULE : "var(--p-color-text-secondary)", border: `1px solid ${e.kind === "rule" ? RULE : "var(--p-color-border)"}`,
            }}>{e.label}</span>
          );
        })}
        {g.nodes.map((n) => {
          const p = pos.get(n.ref);
          const on = n.ref === selected;
          const results = n.ref === RESULTS;
          return (
            <button key={n.ref} type="button" onClick={() => !results && onSelect(n.ref)} title={n.title}
              style={{
                position: "absolute", left: p.x, top: p.y, width: W, height: H, textAlign: "left", cursor: results ? "default" : "pointer",
                padding: "6px 10px", borderRadius: 10, font: "inherit", fontSize: 12, lineHeight: "16px", overflow: "hidden",
                background: results ? "#e3f1df" : on ? "var(--p-color-bg-surface-selected)" : "var(--p-color-bg-surface)",
                border: `${on ? 2 : 1}px ${n.reachable ? "solid" : "dashed"} ${n.loop ? BAD : on ? "var(--p-color-border-emphasis)" : "var(--p-color-border)"}`,
                boxShadow: on ? "0 0 0 3px rgba(44,110,203,.15)" : "none",
              }}>
              <div style={{ color: "var(--p-color-text-secondary)", fontSize: 11 }}>
                {results ? "End" : `Question ${index.get(n.ref)}`}{n.rules ? ` · ${n.rules} rule${n.rules > 1 ? "s" : ""}` : ""}
                {!n.reachable && <span style={{ color: BAD }}> · nobody reaches this</span>}
                {n.loop && <span style={{ color: BAD }}> · loops back</span>}
              </div>
              <div style={{ fontWeight: 600, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{n.title || "(no text)"}</div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
