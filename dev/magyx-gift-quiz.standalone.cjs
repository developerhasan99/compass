// Reads the standalone MAGYX gift quiz (index.html + src/data.js) without a browser, for dev/magyx-gift-quiz.gen.cjs and
// app/tests/gift-quiz.test.js: its copy/config literals and its own scoring code (steps, recommend), run in a vm.
// Contract: docs/GIFT-QUIZ-CONTRACT.md §1, §4.
const fs = require("fs"), path = require("path"), vm = require("vm");

// argument, else $GIFT_QUIZ_DIR, else ../magyx-gift-quiz next to the repo
const standaloneDir = (arg) => path.resolve(arg || process.env.GIFT_QUIZ_DIR || path.join(__dirname, "..", "..", "magyx-gift-quiz"));

function load(arg) {
  const dir = standaloneDir(arg);
  const html = fs.readFileSync(path.join(dir, "index.html"), "utf8");
  const cut = (re, what) => {
    const m = html.match(re);
    if (!m) throw new Error(`index.html: ${what} not found`);
    return m[1];
  };
  const lit = (src) => vm.runInNewContext(`(${src})`, {});
  const box = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(dir, "src", "data.js"), "utf8"), box);
  const D = box.window.QUIZ_DATA;
  if (!D || !D.scents || !D.profiles) throw new Error("src/data.js: window.QUIZ_DATA missing");

  const T = lit(cut(/\nvar T = (\{[\s\S]*?\n\})\[LANG\];/, "var T"));
  const DIS = lit(cut(/\nvar DIS = (\{[^\n]*\});/, "var DIS"));
  const PIC = lit(cut(/\nvar PIC = (\{[\s\S]*?\n\});/, "var PIC"));
  const FEEL_PIC = lit(cut(/\nvar FEEL_PIC = (function \(g, k\) \{[^\n]*?\});/, "var FEEL_PIC"));
  const CFG = lit(cut(/\nvar CFG = (\{[\s\S]*?\n\});/, "var CFG"));
  const fontUrl = cut(/<link href="(https:\/\/fonts\.googleapis\.com\/css2\?[^"]+)" rel="stylesheet">/, "font link").replace(/&amp;/g, "&");

  // the standalone's scoring + step order, verbatim: okGender, popularity, profileKey, overlap, recommend, steps
  const scoring = cut(/(\/\/ ---------- scoring ----------[\s\S]*?)\/\/ ---------- results ----------/, "scoring section");
  const steps = cut(/\n(function steps\(\) \{[\s\S]*?)\nfunction nextAfter/, "function steps");
  const ctx = vm.createContext({ D, DIS, S: null });
  vm.runInContext(`${scoring}\n${steps}`, ctx);

  // S = standalone state { path, rel, g, fav, sc, mo, en, fe, notes, dis, oc, sure, unk }
  const state = (s) => ({ unk: {}, path: null, rel: null, g: null, fav: null, sc: null, mo: null, en: null, fe: null, notes: [], dis: [], oc: null, sure: null, email: "", consent: false, ...s });
  const run = (s) => {
    ctx.S = state(s);
    return { steps: ctx.steps(), ranked: ctx.recommend(), profile: ctx.S.sc ? ctx.profileKey() : null };
  };
  const popularity = () => ctx.popularity();
  const okGender = (g, scent) => ((ctx.S = state({ g })), ctx.okGender(scent));

  // feel copy set: gift for anyone but a partner gets the softer labels (standalone feLabel)
  const feelSet = (s) => (s.path === "me" ? "me" : s.rel === "partner" ? "gift" : "giftsoft");

  // Standalone state → Compass answers + question path with the §1.2 refs (a "don't know" answer → the -idk choice).
  function toCompass(s) {
    const S = state(s), r = run(S), p = S.path, g = S.g, answers = {}, path = [];
    const at = (q, b, choices) => { path.push(q); if (b) answers[b] = choices; };
    for (const step of r.steps) {
      if (step === "start") at("q-start", "b-start", [`c-start-${p}`]);
      else if (step === "rel") at("q-rel", "b-rel", [`c-rel-${S.rel}`]);
      else if (step === "g") at(`q-g-${p}`, `b-g-${p}`, [`c-g-${p}-${g}`]);
      else if (step === "fav") at(`q-fav-${p}-${g}`, `b-fav-${p}-${g}`, S.fav ? [`c-fav-${p}-${g}-${S.fav}`] : []);
      else if (step === "sc" || step === "mo" || step === "en") at(`q-${step}-${p}-${g}`, `b-${step}-${p}-${g}`, [`c-${step}-${p}-${g}-${S.unk[step] ? "idk" : S[step]}`]);
      else if (step === "fe") {
        const k = `${feelSet(S)}-${r.profile}`;
        at(`q-fe-${k}`, `b-fe-${k}`, [`c-fe-${k}-${S.unk.fe ? "idk" : S.fe}`]);
      } else if (step === "no") at("q-no", "b-no", S.notes.map((x) => `c-no-${x}`));
      else if (step === "di") at("q-di", "b-di", S.dis.map((x) => `c-di-${x}`));
      else if (step === "oc") at("q-oc", "b-oc", [`c-oc-${S.oc}`]);
      else if (step === "su") at("q-su", "b-su", [`c-su-${S.sure}`]);
      else if (step === "em") at(`q-em-${p}`, null);
      else throw new Error(`unknown standalone step ${step}`);
    }
    return { answers, path, ranked: r.ranked };
  }

  return { dir, D, T, DIS, PIC, FEEL_PIC, CFG, fontUrl, run, popularity, okGender, feelSet, toCompass, state };
}

module.exports = { load, standaloneDir };
