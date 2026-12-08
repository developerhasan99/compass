// Pure quiz analytics: rows in, numbers out (client + server safe, unit-tested).
// ponytail: aggregates in JS over the range's rows (~2K/month for TryScent); move to SQL past ~50K rows per range.

const strip = (html) => String(html || "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

export function questionLabel(q, i) {
  const heading = q.blocks.find((b) => b.type === "heading");
  return q.name || strip(heading?.preferences?.content) || `Question ${i + 1}`;
}

const choiceBlock = (q) => q.blocks.find((b) => b.preferences?.choices);

const dayKey = (d, timeZone) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: timeZone || "UTC", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(d));

export function totals(responses, orders) {
  const completed = responses.filter((r) => r.completedAt).length;
  const revenue = orders.reduce((s, o) => s + Number(o.totalShop || 0), 0);
  return {
    responses: responses.length,
    completed,
    completionRate: responses.length ? completed / responses.length : 0,
    orders: orders.length,
    revenue,
    conversion: responses.length ? orders.length / responses.length : 0,
    aov: orders.length ? revenue / orders.length : 0,
  };
}

export function daily(responses, orders, from, to, timeZone) {
  const days = new Map();
  for (let t = new Date(from).getTime(); t <= new Date(to).getTime(); t += 864e5) {
    days.set(dayKey(t, timeZone), { day: dayKey(t, timeZone), responses: 0, orders: 0, revenue: 0 });
  }
  const at = (d) => days.get(dayKey(d, timeZone));
  responses.forEach((r) => at(r.createdAt) && at(r.createdAt).responses++);
  orders.forEach((o) => {
    const d = at(o.createdAt);
    if (d) { d.orders++; d.revenue += Number(o.totalShop || 0); }
  });
  return [...days.values()];
}

// Per question: how many saw it, how many left there (last question seen, never completed).
export function funnel(def, responses) {
  const views = {}, exits = {};
  for (const r of responses) {
    for (const ref of new Set(r.path)) views[ref] = (views[ref] || 0) + 1;
    const last = r.path[r.path.length - 1];
    if (!r.completedAt && last) exits[last] = (exits[last] || 0) + 1;
  }
  return def.questions
    .map((q, i) => ({ ref: q.ref, label: questionLabel(q, i), views: views[q.ref] || 0, exits: exits[q.ref] || 0 }))
    .filter((s) => s.views)
    .map((s) => ({ ...s, dropRate: s.exits / s.views }));
}

// Per choice question: share of each choice among responses that answered it.
export function choices(def, responses) {
  return def.questions
    .map((q, i) => {
      const b = choiceBlock(q);
      if (!b) return null;
      const counts = Object.fromEntries(b.preferences.choices.map((c) => [c.ref, 0]));
      let answered = 0;
      for (const r of responses) {
        const picked = r.answers?.[b.ref];
        if (!picked?.length) continue;
        answered++;
        picked.forEach((c) => c in counts && counts[c]++);
      }
      return {
        ref: q.ref,
        label: questionLabel(q, i),
        answered,
        options: b.preferences.choices.map((c) => ({ label: c.label, count: counts[c.ref], share: answered ? counts[c.ref] / answered : 0 })),
      };
    })
    .filter((q) => q && q.answered);
}

export function topProducts(responses, n = 10) {
  const count = {};
  responses.forEach((r) => (r.recommended || []).forEach((id) => (count[id] = (count[id] || 0) + 1)));
  return Object.entries(count)
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([id, shown]) => ({ id, shown }));
}

// Human-readable answers: [{ question, answer }] along the response's path.
export function readableAnswers(def, r) {
  return r.path
    .map((ref) => def.questions.findIndex((q) => q.ref === ref))
    .filter((i) => i >= 0)
    .map((i) => {
      const q = def.questions[i];
      const b = choiceBlock(q);
      const picked = (b && r.answers?.[b.ref]) || [];
      const labels = picked.map((c) => b.preferences.choices.find((x) => x.ref === c)?.label ?? c);
      return { ref: q.ref, question: questionLabel(q, i), answer: labels.join(", ") || (b ? "—" : r.email || "—") };
    });
}

export function csv(def, responses, orderTotals = {}) {
  const qs = def.questions.map((q, i) => ({ q, label: questionLabel(q, i), b: choiceBlock(q) })).filter((x) => x.b);
  const head = ["Date", "Response ID", "Email", "Completed", "Tags", "Scores", "Recommended", "Order total", ...qs.map((x) => x.label)];
  const rows = responses.map((r) => [
    new Date(r.createdAt).toISOString(),
    r.id,
    r.email || "",
    r.completedAt ? "yes" : "no",
    (r.tags || []).join(" "),
    Object.entries(r.scores || {}).map(([k, v]) => `${k}=${v}`).join(" "),
    (r.recommended || []).map((g) => g.split("/").pop()).join(" "),
    orderTotals[r.id] ?? "",
    ...qs.map((x) => (r.answers?.[x.b.ref] || []).map((c) => x.b.preferences.choices.find((y) => y.ref === c)?.label ?? c).join("; ")),
  ]);
  const cell = (v) => {
    const s = String(v ?? "");
    return /[",\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; // also defuses spreadsheet formulas
  };
  return [head, ...rows].map((row) => row.map(cell).join(",")).join("\n");
}
