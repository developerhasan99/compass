// Line chart for one metric over the range: this period solid, previous period dotted, hover tooltip.
// Plain SVG + Polaris tokens (no chart library). Text sits in HTML so it never stretches with the plot.
import { useState } from "react";

const NOW = "#2c8fd0";
const PREV = "#93c8ea";

// Gridline step of 1/2/5 × 10^n for about 4 bands, so axis labels are round numbers (0, 20, 40, 60%).
function axis(v) {
  if (v <= 0) return { top: 1, step: 0.25 };
  const raw = v / 4, p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * p).find((m) => m >= raw);
  return { top: Math.ceil(v / step - 1e-9) * step, step };
}

// Monotone cubic path through points (no overshoot below zero or above peaks). pts: [[x,y]] in 0..100.
function curve(pts) {
  if (pts.length < 2) return pts.length ? `M${pts[0][0]},${pts[0][1]}h0.01` : "";
  const n = pts.length, dx = [], m = [], t = [];
  for (let i = 0; i < n - 1; i++) { dx[i] = pts[i + 1][0] - pts[i][0]; m[i] = (pts[i + 1][1] - pts[i][1]) / dx[i]; }
  t[0] = m[0]; t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (3 * (dx[i - 1] + dx[i])) / ((2 * dx[i] + dx[i - 1]) / m[i - 1] + (dx[i] + 2 * dx[i - 1]) / m[i]);
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d += `C${pts[i][0] + h},${pts[i][1] + t[i] * h} ${pts[i + 1][0] - h},${pts[i + 1][1] - t[i + 1] * h} ${pts[i + 1][0]},${pts[i + 1][1]}`;
  }
  return d;
}

// null values (e.g. a rate on a day with no starts) break the line instead of drawing a fake 0.
function paths(values, n, max) {
  const out = [];
  let run = [];
  values.forEach((v, i) => {
    if (v == null) { if (run.length) out.push(run); run = []; return; }
    run.push([n > 1 ? (i / (n - 1)) * 100 : 50, 100 - (v / max) * 100]);
  });
  if (run.length) out.push(run);
  return out.map(curve);
}

const shortDay = (day) => new Date(day + "T12:00:00Z").toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });

/**
 * days: ["2026-12-01", ...]; now/prev: numbers or null per day (prev aligned by position);
 * format: value -> label.
 */
export function TrendChart({ days, now, prev = [], format, height = 150 }) {
  const [hover, setHover] = useState(null);
  const n = days.length;
  const { top: max, step } = axis(Math.max(0, ...now.filter((v) => v != null), ...prev.filter((v) => v != null)));
  const bands = Math.round(max / step);
  const ticks = Array.from({ length: bands + 1 }, (_, i) => (bands - i) * step);
  const xTicks = n ? [...new Set([0, Math.round((n - 1) / 4), Math.round((n - 1) / 2), Math.round((3 * (n - 1)) / 4), n - 1])] : [];
  const xPct = (i) => (n > 1 ? (i / (n - 1)) * 100 : 50);
  const yPct = (v) => 100 - (v / max) * 100;
  const move = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    setHover(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - box.left) / box.width) * (n - 1)))));
  };
  const h = hover;
  const label = { fontSize: 11, lineHeight: "14px", color: "var(--p-color-text-secondary)", whiteSpace: "nowrap" };
  return (
    <div>
      <div style={{ display: "flex", gap: 8 }}>
        <div style={{ position: "relative", width: 44, height, flex: "none" }}>
          {ticks.map((v, i) => (
            <span key={i} style={{ ...label, position: "absolute", right: 0, top: `${(i / bands) * 100}%`, transform: "translateY(-50%)" }}>{format(v, true)}</span>
          ))}
        </div>
        <div style={{ position: "relative", flex: 1, height, cursor: "crosshair" }} onMouseMove={move} onMouseLeave={() => setHover(null)}>
          {ticks.map((_, i) => (
            <div key={i} style={{ position: "absolute", left: 0, right: 0, top: `${(i / bands) * 100}%`, borderTop: `1px ${i === bands ? "solid" : "dashed"} var(--p-color-border-secondary)` }} />
          ))}
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" width="100%" height="100%" style={{ position: "absolute", inset: 0, overflow: "visible" }} aria-hidden="true">
            {paths(prev, n, max).map((d, i) => <path key={"p" + i} d={d} fill="none" stroke={PREV} strokeWidth="2" strokeDasharray="2 4" strokeLinecap="round" vectorEffect="non-scaling-stroke" />)}
            {paths(now, n, max).map((d, i) => <path key={"n" + i} d={d} fill="none" stroke={NOW} strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />)}
          </svg>
          {h != null && (
            <>
              <div style={{ position: "absolute", top: 0, bottom: 0, left: `${xPct(h)}%`, borderLeft: "1px solid var(--p-color-border)" }} />
              {[[prev[h], PREV], [now[h], NOW]].map(([v, c], i) => v != null && (
                <div key={i} style={{ position: "absolute", left: `${xPct(h)}%`, top: `${yPct(v)}%`, width: 8, height: 8, marginLeft: -4, marginTop: -4, borderRadius: "50%", background: c, boxShadow: "0 0 0 2px var(--p-color-bg-surface)" }} />
              ))}
              <div style={{ position: "absolute", top: -6, zIndex: 1, pointerEvents: "none", left: `${xPct(h)}%`, transform: `translateX(${h > (n - 1) / 2 ? "calc(-100% - 10px)" : "10px"})`,
                background: "var(--p-color-bg-surface)", border: "1px solid var(--p-color-border)", borderRadius: 8, boxShadow: "var(--p-shadow-300)", padding: "6px 10px", fontSize: 12, lineHeight: "18px", whiteSpace: "nowrap" }}>
                <div style={{ fontWeight: 600 }}>{shortDay(days[h])}</div>
                <div><span style={{ color: NOW }}>●</span> {now[h] == null ? "no starts" : format(now[h])}</div>
                {prev.length > 0 && <div style={{ color: "var(--p-color-text-secondary)" }}><span style={{ color: PREV }}>●</span> Previous: {prev[h] == null ? "no starts" : format(prev[h])}</div>}
              </div>
            </>
          )}
        </div>
      </div>
      <div style={{ position: "relative", height: 16, marginLeft: 52, marginTop: 6 }}>
        {xTicks.map((i) => (
          <span key={i} style={{ ...label, position: "absolute", left: `${xPct(i)}%`, transform: `translateX(${i === 0 ? "0" : i === n - 1 ? "-100%" : "-50%"})` }}>{shortDay(days[i])}</span>
        ))}
      </div>
      <div style={{ display: "flex", justifyContent: "center", gap: 16, marginTop: 8, ...label }}>
        <span><svg width="18" height="6" aria-hidden="true"><line x1="1" y1="3" x2="17" y2="3" stroke={NOW} strokeWidth="2" /></svg> This period</span>
        {prev.length > 0 && <span><svg width="18" height="6" aria-hidden="true"><line x1="1" y1="3" x2="17" y2="3" stroke={PREV} strokeWidth="2" strokeDasharray="2 3" strokeLinecap="round" /></svg> Previous period</span>}
      </div>
    </div>
  );
}
