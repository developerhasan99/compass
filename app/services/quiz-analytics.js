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
  const n = responses.length;
  const count = (f) => responses.filter(f).length;
  // Funnel straight out of the quiz: every rate is ÷ quiz starts, so they read as one funnel.
  const leads = count((r) => r.email), carted = count((r) => r.cartedAt), checkouts = count((r) => r.checkoutAt);
  const ids = new Set(responses.map((r) => r.id));
  const buyers = new Set(orders.filter((o) => ids.has(o.responseId)).map((o) => o.responseId)).size;
  const rate = (x) => (n ? x / n : 0);
  return {
    leads, optInRate: rate(leads),
    carted, cartRate: rate(carted),
    checkouts, checkoutRate: rate(checkouts),
    buyers, purchaseRate: rate(buyers),
    responses: responses.length,
    completed,
    completionRate: responses.length ? completed / responses.length : 0,
    orders: orders.length,
    revenue,
    conversion: responses.length ? orders.length / responses.length : 0,
    aov: orders.length ? revenue / orders.length : 0,
  };
}

// Per day: run counts by the day the run started (so day rates = that day's starts), orders and revenue by order day.
// Walks calendar days in the shop's zone (24h steps skip or repeat a day at a DST change).
// n = fixed day count ending on `to`'s day, so the previous period lines up day for day with the current one.
export function daily(responses, orders, from, to, timeZone, n) {
  const days = new Map();
  const iso = (d) => d.toISOString().slice(0, 10);
  const last = new Date(dayKey(to, timeZone) + "T12:00:00Z");
  const first = n ? new Date(last.getTime() - (n - 1) * 864e5) : new Date(dayKey(from, timeZone) + "T12:00:00Z");
  for (const d = first; iso(d) <= iso(last); d.setUTCDate(d.getUTCDate() + 1)) {
    const day = iso(d);
    days.set(day, { day, responses: 0, completed: 0, leads: 0, carted: 0, checkouts: 0, buyers: 0, orders: 0, revenue: 0 });
  }
  const at = (d) => days.get(dayKey(d, timeZone));
  const bought = new Set(orders.map((o) => o.responseId));
  responses.forEach((r) => {
    const d = at(r.createdAt);
    if (!d) return;
    d.responses++;
    if (r.completedAt) d.completed++;
    if (r.email) d.leads++;
    if (r.cartedAt) d.carted++;
    if (r.checkoutAt) d.checkouts++;
    if (bought.has(r.id)) d.buyers++;
  });
  orders.forEach((o) => {
    const d = at(o.createdAt);
    if (d) { d.orders++; d.revenue += Number(o.totalShop || 0); }
  });
  return [...days.values()];
}

const emailBlock = (q) => q.blocks.find((b) => b.type === "input" && b.preferences?.type === "email");
const SEP = "::";

// Filter options: every choice of every choice question, value = "blockRef::choiceRef".
export function segmentOptions(def) {
  return def.questions.flatMap((q, i) => {
    const b = choiceBlock(q);
    return b ? b.preferences.choices.map((c) => ({ value: b.ref + SEP + c.ref, label: `${questionLabel(q, i)}: ${c.label}` })) : [];
  });
}

// Keep only runs that picked the choice (and their orders). Unknown or empty seg = everything.
export function applySegment(responses, orders, seg) {
  const s = String(seg || ""), i = s.indexOf(SEP);
  const block = i > 0 ? s.slice(0, i) : "", choice = i > 0 ? s.slice(i + SEP.length) : "";
  if (!block || !choice) return [responses, orders];
  const kept = responses.filter((r) => (r.answers?.[block] || []).includes(choice));
  const ids = new Set(kept.map((r) => r.id));
  return [kept, orders.filter((o) => ids.has(o.responseId))];
}

// One entry per question the runs reached, in quiz order: reach, exits, and per choice the orders and revenue it led to.
export function steps(def, responses, orders) {
  const byRun = {};
  for (const o of orders) {
    const m = (byRun[o.responseId] ||= { orders: 0, revenue: 0 });
    m.orders++;
    m.revenue += Number(o.totalShop || 0);
  }
  const starts = responses.length;
  const views = {}, exits = {};
  for (const r of responses) {
    for (const ref of new Set(r.path)) views[ref] = (views[ref] || 0) + 1;
    const last = r.path[r.path.length - 1];
    if (!r.completedAt && last) exits[last] = (exits[last] || 0) + 1;
  }
  return def.questions
    .map((q, i) => {
      const v = views[q.ref] || 0;
      if (!v) return null;
      const step = { ref: q.ref, n: i + 1, label: questionLabel(q, i), views: v, reachRate: v / starts, exits: exits[q.ref] || 0 };
      step.dropRate = step.exits / v;
      const b = choiceBlock(q);
      if (b) {
        const opt = Object.fromEntries(b.preferences.choices.map((c) => [c.ref, { label: c.label, picked: 0, converted: 0, orders: 0, revenue: 0 }]));
        let answered = 0;
        for (const r of responses) {
          const picked = (r.answers?.[b.ref] || []).filter((c) => c in opt);
          if (!picked.length) continue;
          answered++;
          const m = byRun[r.id];
          for (const c of picked) {
            opt[c].picked++;
            if (m) { opt[c].converted++; opt[c].orders += m.orders; opt[c].revenue += m.revenue; }
          }
        }
        // conversion = ordering runs ÷ runs that picked it (a run's orders count once per picked choice, so columns don't sum)
        return {
          ...step, kind: "choice", answered,
          options: Object.values(opt).map((o) => ({ ...o, share: answered ? o.picked / answered : 0, conversion: o.picked ? o.converted / o.picked : 0 })),
        };
      }
      if (emailBlock(q)) {
        const emails = responses.filter((r) => r.email && r.path.includes(q.ref)).length;
        return { ...step, kind: "email", emails, emailRate: emails / v };
      }
      return { ...step, kind: "info" };
    })
    .filter(Boolean);
}

// The funnel's tail after the last question. Only orders of these runs count, so Ordered can't exceed Started.
export function outcome(responses, allOrders) {
  const ids = new Set(responses.map((r) => r.id));
  const orders = allOrders.filter((o) => ids.has(o.responseId));
  return {
    starts: responses.length,
    results: responses.filter((r) => r.completedAt).length,
    carted: responses.filter((r) => r.cartedAt).length,
    checkouts: responses.filter((r) => r.checkoutAt).length,
    ordered: new Set(orders.map((o) => o.responseId)).size,
    revenue: orders.reduce((s, o) => s + Number(o.totalShop || 0), 0),
  };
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
