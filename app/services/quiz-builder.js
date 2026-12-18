// Pure helpers for the quiz builder (client + server). Definitions keep RevenueHunt's shape (CLAUDE.md invariant);
// everything new is an optional extension the engine reads: rule.match, variable/winner conditions, def.variables.
import { quizVariables } from "./remap.js";

export const RESULTS = "results";

export function newRef(prefix) {
  const a = "abcdef0123456789";
  let s = "";
  for (let i = 0; i < 8; i++) s += a[Math.floor(Math.random() * a.length)];
  return `${prefix}-${s}`;
}

// ---- copy: the storefront renders merchant HTML; the builder edits plain text and writes <p> lines ----
export const plain = (html) =>
  String(html || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>\s*<p[^>]*>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
const escHtml = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const toHtml = (text) => {
  const lines = String(text || "").split("\n").map((l) => l.trim()).filter(Boolean);
  return lines.length ? lines.map((l) => `<p>${escHtml(l)}</p>`).join("") : "";
};
// Copy with markup beyond <p>/<br> (bold, links…) would lose it in the plain editor → edit it as HTML instead.
export const richMarkup = (html) => /<(?!\/?(p|br)\b)[a-z]/i.test(String(html || ""));

// ---- blanks ----
export function blankChoice(label = "") {
  return {
    ref: newRef("qbcc"), label, weight: 1, include: "regular", imageUrl: "", imageAltText: "",
    calculations: [], customerTags: [], upvotedProductsIds: [], upvotedCollectionsIds: [], excludedProductsIds: [],
  };
}

// kind: "choice" (single), "multiple", "picture", "email", "info" (text only + Next)
export function blankQuestion(kind = "choice", heading = "New question") {
  const blocks = [{ ref: newRef("qbh"), type: "heading", preferences: { type: "heading", content: toHtml(heading), headingSize: "medium", headingAlignment: "center" } }];
  if (kind === "email") {
    blocks.push({ ref: newRef("qbi"), type: "input", preferences: { type: "email", optional: true, inputPlaceholder: "Your email", shopifyConsentState: "" } });
  } else if (kind !== "info") {
    blocks.push({
      ref: newRef("qbc"),
      type: "choice",
      preferences: { type: kind === "picture" ? "picture_choice" : "multiple_choice", multipleSelection: kind === "multiple", choices: [blankChoice("Answer 1"), blankChoice("Answer 2")] },
    });
  }
  blocks.push({ ref: newRef("qbb"), type: "button", preferences: { type: "button", content: "" } });
  return { ref: newRef("q"), name: heading, blocks, logic: { jumpLogic: [], skipLogic: [], defaultDestinationRef: "next" } };
}

export function blankSection(blocks = []) {
  return { ref: newRef("rs"), logic: { showLogic: [], defaultShow: true }, blocks };
}

export function blankSlots() {
  return {
    ref: newRef("rb"),
    type: "slots",
    preferences: {
      type: "slots", recommendationSystem: "upvotes", minUpvotes: 1,
      slots: [{ maxRecommendedItems: 3, heading: "", description: "", includedProductsIds: [], excludedProductsIds: [] }],
    },
  };
}

export function blankQuiz(name) {
  return {
    name,
    preferences: { saveQuizProgress: true },
    design: {},
    content: {},
    variables: [],
    questions: [blankQuestion("choice", "Your first question"), blankQuestion("email", "Where should we send your results? (optional)")],
    results: [{
      ref: newRef("r"),
      preferences: { name: "Results", showBar: true, proceedTo: "cart", retakeQuiz: true, allowDuplicatedRecommendations: false },
      sections: [blankSection([
        { ref: newRef("rb"), type: "heading", preferences: { type: "heading", content: toHtml("Your top picks"), headingSize: "medium", headingAlignment: "center" } },
        blankSlots(),
      ])],
    }],
  };
}

// A copy of a question with fresh refs (analytics are keyed by ref, so a copy must never share them).
// Its own rules that point at its own choice block follow the new refs.
export function cloneQuestion(q) {
  const out = JSON.parse(JSON.stringify(q));
  const map = {};
  out.ref = newRef("q");
  out.name = `${q.name || "Question"} (copy)`;
  for (const b of out.blocks || []) {
    const old = b.ref;
    b.ref = newRef(b.ref?.split("-")[0] || "qb");
    map[old] = b.ref;
    for (const c of b.preferences?.choices || []) {
      const oc = c.ref;
      c.ref = newRef("qbcc");
      map[oc] = c.ref;
    }
  }
  for (const r of out.logic?.jumpLogic || [])
    for (const c of r.conditions || []) {
      if (map[c.blockRef]) c.blockRef = map[c.blockRef];
      if (c.blockRef && map[c.value]) c.value = map[c.value];
    }
  return out;
}

// Drop every jump rule and results show-rule with a condition matching pred(condition) (answer/question removed).
export function dropRules(def, pred) {
  const keep = (r) => !(r?.conditions || []).some((c) => c && pred(c));
  for (const q of def.questions || []) if (q.logic?.jumpLogic) q.logic.jumpLogic = q.logic.jumpLogic.filter(keep);
  for (const r of def.results || []) for (const s of r.sections || []) if (s.logic?.showLogic) s.logic.showLogic = s.logic.showLogic.filter(keep);
}

// ---- lookups ----
export const choiceBlock = (q) => (q?.blocks || []).find((b) => Array.isArray(b.preferences?.choices)) || null;
export const isEmailBlock = (b) => b?.type === "email" || (b?.type === "input" && b?.preferences?.type === "email");
export const headingBlock = (q) => (q?.blocks || []).find((b) => b.type === "heading") || null;
export const questionTitle = (q) => plain(headingBlock(q)?.preferences?.content) || q?.name || q?.ref || "";

export function questionKind(q) {
  const b = choiceBlock(q);
  if (b) return b.preferences.type === "picture_choice" ? "picture" : b.preferences.multipleSelection ? "multiple" : "choice";
  return (q?.blocks || []).some(isEmailBlock) ? "email" : "info";
}

// Variables the quiz scores: def.variables (named in the builder) + any used in calculations (imports name them by tag).
export function variableList(def) {
  const out = new Map();
  for (const v of def?.variables || []) if (v?.ref) out.set(v.ref, v.name || v.ref);
  for (const [ref, tags] of quizVariables(def || {})) if (!out.has(ref)) out.set(ref, [...tags].join(" / ") || ref);
  return [...out].map(([ref, name]) => ({ ref, name }));
}

// blockRef → { question, block, choices: Map(ref → choice) }
function choiceIndex(def) {
  const out = new Map();
  for (const q of def?.questions || []) {
    const b = choiceBlock(q);
    if (b) out.set(b.ref, { question: q, block: b, choices: new Map(b.preferences.choices.map((c) => [c.ref, c])) });
  }
  return out;
}

export function conditionLabel(def, c, idx = choiceIndex(def), vars = new Map(variableList(def).map((v) => [v.ref, v.name]))) {
  if (!c) return "?";
  if (c.sourceType === "questionChoice") {
    const label = idx.get(c.blockRef)?.choices.get(c.value)?.label || "missing answer";
    return c.operator === "is_not" ? `not ${label}` : label;
  }
  const OPS = { gt: ">", gte: "≥", lt: "<", lte: "≤", eq: "=", neq: "≠" };
  if (c.sourceType === "variable") return `${vars.get(c.variableRef) || c.variableRef} ${OPS[c.operator] || "?"} ${c.value}`;
  if (c.sourceType === "winner") return `Top: ${vars.get(c.value) || c.value}`;
  return "?";
}

export function ruleLabel(def, rule, idx, vars) {
  const parts = (rule?.conditions || []).map((c) => conditionLabel(def, c, idx, vars));
  return parts.join(rule?.match === "any" ? " or " : " and ") || "(no condition)";
}

// Where a destination ref lands: a question ref or RESULTS (mirrors the engine's `next`).
function resolve(def, i, dest) {
  const qs = def.questions;
  if (!dest || dest === "next") return i + 1 < qs.length ? qs[i + 1].ref : RESULTS;
  return qs.some((q) => q.ref === dest) ? dest : RESULTS;
}

// ---- flow map: nodes with a layer (row) and lane (column), edges labelled by rule ----
export function flowGraph(def) {
  const qs = def?.questions || [];
  const idx = choiceIndex(def);
  const vars = new Map(variableList(def).map((v) => [v.ref, v.name]));
  const edges = [];
  qs.forEach((q, i) => {
    const seen = new Set();
    for (const rule of q.logic?.jumpLogic || []) {
      if (!Array.isArray(rule?.conditions) || !rule.conditions.length) continue;
      const to = resolve(def, i, rule.destinationRef);
      edges.push({ from: q.ref, to, label: ruleLabel(def, rule, idx, vars), kind: "rule" });
      seen.add(to);
    }
    const to = resolve(def, i, q.logic?.defaultDestinationRef);
    edges.push({ from: q.ref, to, label: q.logic?.jumpLogic?.length ? "otherwise" : "", kind: "default" });
  });

  const out = new Map(qs.map((q) => [q.ref, []]));
  edges.forEach((e) => out.get(e.from)?.push(e.to));

  // Reachability from the first question.
  const reach = new Set();
  const stack = qs.length ? [qs[0].ref] : [];
  while (stack.length) {
    const r = stack.pop();
    if (reach.has(r) || r === RESULTS) continue;
    reach.add(r);
    stack.push(...(out.get(r) || []));
  }

  // Cycles (a jump that can come back to an earlier question loops forever on the storefront).
  const state = new Map(), cycle = new Set();
  const dfs = (r, trail) => {
    if (r === RESULTS) return;
    if (state.get(r) === 1) { trail.slice(trail.indexOf(r)).forEach((x) => cycle.add(x)); return; }
    if (state.get(r) === 2) return;
    state.set(r, 1);
    for (const n of out.get(r) || []) dfs(n, [...trail, r]);
    state.set(r, 2);
  };
  qs.forEach((q) => dfs(q.ref, []));

  // Layers: longest path from the start, so a merge sits below every branch that feeds it. Cycle edges ignored.
  const layer = new Map();
  if (qs.length) layer.set(qs[0].ref, 0);
  for (let pass = 0; pass < qs.length + 1; pass++) {
    let changed = false;
    for (const e of edges) {
      if (!layer.has(e.from) || cycle.has(e.from) && cycle.has(e.to)) continue;
      const l = layer.get(e.from) + 1;
      if (!layer.has(e.to) || layer.get(e.to) < l) { layer.set(e.to, l); changed = true; }
    }
    if (!changed) break;
  }
  const order = new Map(qs.map((q, i) => [q.ref, i]));
  const nodes = qs.map((q) => ({
    ref: q.ref, title: questionTitle(q), kind: questionKind(q),
    reachable: reach.has(q.ref), loop: cycle.has(q.ref),
    rules: (q.logic?.jumpLogic || []).filter((r) => r?.conditions?.length).length,
  }));
  nodes.push({ ref: RESULTS, title: "Results", kind: "results", reachable: true, loop: false, rules: 0 });
  // Unreachable questions get their own column on the right, in quiz order.
  const maxLayer = Math.max(0, ...[...layer.values()]);
  const lanes = new Map();
  for (const n of nodes) {
    n.layer = n.reachable ? layer.get(n.ref) ?? maxLayer : null;
  }
  const resultsLayer = Math.max(0, ...nodes.filter((n) => n.ref !== RESULTS && n.layer != null).map((n) => n.layer)) + 1;
  nodes.find((n) => n.ref === RESULTS).layer = resultsLayer;
  for (const n of [...nodes].sort((a, b) => (order.get(a.ref) ?? 1e9) - (order.get(b.ref) ?? 1e9))) {
    if (n.layer == null) continue;
    n.lane = lanes.get(n.layer) || 0;
    lanes.set(n.layer, n.lane + 1);
  }
  const width = Math.max(1, ...lanes.values());
  nodes.filter((n) => n.layer == null).forEach((n, i) => { n.layer = i; n.lane = width; n.detached = true; });
  return { nodes, edges, lanes: width + (nodes.some((n) => n.detached) ? 1 : 0), layers: resultsLayer + 1 };
}

// ---- validation: errors block save/publish, warnings are shown ----
// Same patterns as the storefront and the proxy (proxy.event.jsx REF, storefront.js HANDLE_RE): kept here so this file
// stays importable in the browser.
const REF_RE = /^[A-Za-z0-9_:/.-]{1,128}$/;
const HANDLE = /^[a-z0-9][a-z0-9-]{0,40}$/;
const ENDS_AT = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
const TERMS_URL = /^\/[A-Za-z0-9_/-]{1,100}$/;

export function validate(def) {
  const errors = [], warnings = [];
  const qs = def?.questions;
  if (!Array.isArray(qs) || !qs.length) return { errors: ["The quiz needs at least one question."], warnings };
  if (!Array.isArray(def.results) || !def.results.length) errors.push("The quiz needs a results page.");
  if (def.handle != null && !(typeof def.handle === "string" && HANDLE.test(def.handle)))
    errors.push(`The quiz file's handle "${def.handle}" isn't valid: lowercase letters, numbers and dashes (max 41).`);

  const refs = new Set();
  const dup = (r, what) => {
    if (!r) errors.push(`A ${what} has no id.`);
    else if (refs.has(r)) errors.push(`Duplicate id ${r} (${what}).`);
    else refs.add(r);
  };
  const idx = choiceIndex(def);
  const vars = new Set(variableList(def).map((v) => v.ref));
  const qRefs = new Set(qs.map((q) => q.ref));
  const resultRefs = new Set((def.results || []).map((r) => r.ref).filter(Boolean));

  const checkCondition = (c, where) => {
    if (!c || typeof c !== "object") return errors.push(`${where}: an empty condition.`);
    if (c.sourceType === "questionChoice") {
      const hit = idx.get(c.blockRef);
      if (!hit) errors.push(`${where}: a condition uses a question that no longer exists.`);
      else if (!hit.choices.has(c.value)) errors.push(`${where}: a condition uses an answer that no longer exists ("${questionTitle(hit.question)}").`);
      if (!["is", "is_not"].includes(c.operator)) errors.push(`${where}: unknown operator.`);
    } else if (c.sourceType === "variable") {
      if (!vars.has(c.variableRef)) warnings.push(`${where}: score "${c.variableRef}" isn't set by any answer.`);
      if (!["gt", "gte", "lt", "lte", "eq", "neq"].includes(c.operator)) errors.push(`${where}: unknown comparison.`);
      if (!Number.isFinite(Number(c.value))) errors.push(`${where}: the score to compare with must be a number.`);
    } else if (c.sourceType === "winner") {
      if (!vars.has(c.value)) warnings.push(`${where}: archetype "${c.value}" isn't set by any answer.`);
    } else errors.push(`${where}: unknown condition type.`);
  };

  // The engine and renderer iterate these without guards: reject a broken shape here.
  if (qs.some((q) => !q || !Array.isArray(q.blocks))) return { errors: ["A question is broken (no blocks)."], warnings };
  if ((def.results || []).some((r) => !Array.isArray(r?.sections) || r.sections.some((s) => !Array.isArray(s?.blocks))))
    return { errors: ["The results page is broken (no blocks)."], warnings };
  qs.forEach((q, i) => {
    dup(q.ref, "question");
    const title = `Question ${i + 1} ("${questionTitle(q)}")`;
    const inputs = (q.blocks || []).filter((b) => Array.isArray(b.preferences?.choices) || isEmailBlock(b));
    if (inputs.length > 1) errors.push(`${title}: one answer block per question.`);
    for (const b of q.blocks || []) {
      dup(b.ref, "block");
      const choices = b.preferences?.choices;
      if (Array.isArray(choices)) {
        if (!choices.length) errors.push(`${title}: add at least one answer.`);
        const own = new Set(); // answers are stored per block, so answer ids only need to be unique inside it
        choices.forEach((c) => {
          if (!c.ref || own.has(c.ref)) errors.push(`${title}: two answers share the id ${c.ref}.`);
          own.add(c.ref);
          if (!String(c.label || "").trim()) warnings.push(`${title}: an answer has no text.`);
        });
      }
    }
    if (!questionTitle(q).trim()) warnings.push(`${title}: no question text.`);
    for (const rule of q.logic?.jumpLogic || []) {
      if (rule?.conditions != null && !Array.isArray(rule.conditions)) { errors.push(`${title}: a rule's conditions aren't a list.`); continue; }
      if (!rule?.conditions?.length) { warnings.push(`${title}: a rule has no conditions and is ignored.`); continue; }
      rule.conditions.forEach((c) => checkCondition(c, title));
      const d = rule.destinationRef;
      if (!(d === "next" || d === RESULTS || qRefs.has(d) || resultRefs.has(d))) errors.push(`${title}: a rule jumps to a question that no longer exists.`);
    }
    const d = q.logic?.defaultDestinationRef;
    if (d && !(d === "next" || d === RESULTS || qRefs.has(d) || resultRefs.has(d))) errors.push(`${title}: "otherwise" goes to a question that no longer exists.`);
  });

  for (const r of def.results || [])
    for (const s of r.sections || [])
      for (const rule of s.logic?.showLogic || []) {
        if (rule?.conditions != null && !Array.isArray(rule.conditions)) errors.push("Results: a rule's conditions aren't a list.");
        else (rule?.conditions || []).forEach((c) => checkCondition(c, "Results"));
      }

  // Rules outside the questions: text variants (content[key].variants[].when) and the results offer.
  const checkRule = (rule, where) => {
    if (rule && typeof rule === "object" && rule.conditions != null && !Array.isArray(rule.conditions))
      return errors.push(`${where}: a rule's conditions aren't a list.`);
    if (!rule || typeof rule !== "object" || !Array.isArray(rule.conditions) || !rule.conditions.length)
      return warnings.push(`${where}: a rule has no conditions and is ignored.`);
    rule.conditions.forEach((c) => checkCondition(c, where));
  };
  for (const [k, entry] of Object.entries(def.content && typeof def.content === "object" ? def.content : {}))
    if (Array.isArray(entry?.variants)) entry.variants.forEach((v) => checkRule(v?.when, `Text "${k}"`));
  const offer = def.cards?.bundle?.offer;
  if (offer && typeof offer === "object") {
    if (offer.firstWhen != null) checkRule(offer.firstWhen, "Results offer");
    if (offer.signature != null) checkRule(offer.signature, "Results offer");
    if (offer.endsAt != null && !(typeof offer.endsAt === "string" && ENDS_AT.test(offer.endsAt)))
      warnings.push(`Results offer: the end date "${offer.endsAt}" isn't YYYY-MM-DD HH:MM:SS, so no countdown is shown.`);
    if (offer.termsUrl != null && !(typeof offer.termsUrl === "string" && TERMS_URL.test(offer.termsUrl)))
      warnings.push("Results offer: the terms link must be a path on this store (e.g. /policies/refund-policy); it isn't shown.");
  }
  const eligible = def.cards?.bundle?.eligibleIds;
  if (eligible != null && !(Array.isArray(eligible) && eligible.every((x) => typeof x === "string")))
    warnings.push("Results offer: the set's product list (eligibleIds) isn't a list of product ids; it is ignored.");

  // Ids the storefront reports to the app: one the proxy can't accept loses that answer in analytics and leads.
  const bad = [];
  const ref = (r) => r != null && !(typeof r === "string" && REF_RE.test(r)) && bad.push(String(r));
  for (const q of qs) {
    ref(q.ref);
    for (const b of q.blocks || []) {
      ref(b.ref);
      (b.preferences?.choices || []).forEach((c) => ref(c?.ref));
    }
  }
  (Array.isArray(def.variables) ? def.variables : []).forEach((v) => ref(v?.ref));
  for (const r of def.results || []) {
    ref(r.ref);
    for (const s of r.sections || []) (ref(s.ref), s.blocks.forEach((b) => ref(b?.ref)));
  }
  if (bad.length) warnings.push(`Some ids use characters the storefront can't report (letters, numbers, _ : / . - only): ${bad.slice(0, 5).join(", ")}${bad.length > 5 ? "…" : ""}.`);
  // The proxy stores up to 32 picks per block (app/routes/proxy.event.jsx).
  const picks = (p) => Math.min(Number(p.maxSelected) || Infinity, (p.choices || []).length);
  if (qs.some((q) => (q.blocks || []).some((b) => b?.preferences?.multipleSelection && picks(b.preferences) > 32)))
    warnings.push("A question allows more than 32 picks; analytics and leads keep only the first 32.");

  const g = flowGraph(def);
  const loops = g.nodes.filter((n) => n.loop).map((n) => `"${n.title}"`);
  if (loops.length) errors.push(`Logic loops back: ${loops.join(", ")} can repeat forever. Jumps must go forward.`);
  const lost = g.nodes.filter((n) => !n.reachable).map((n) => `"${n.title}"`);
  if (lost.length) warnings.push(`Nobody can reach ${lost.join(", ")}.`);
  return { errors: [...new Set(errors)], warnings: [...new Set(warnings)] };
}
