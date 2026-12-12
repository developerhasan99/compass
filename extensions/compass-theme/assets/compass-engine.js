/*
 * Compass quiz engine — the single source of quiz logic. Pure, no DOM, ES5-ish, zero deps.
 * Loaded on the storefront by the app embed (window.CompassEngine) and by the tests (vm).
 *
 * Quiz JSON = RevenueHunt's shape (questions[].blocks[].preferences.choices[], logic.jumpLogic,
 * results[].sections[].blocks[type=slots]) so their quizzes import 1:1.
 * Answers = { [choiceBlockRef]: [choiceRef, ...] }.
 * Catalog = { collections: { [collectionGid]: [productGid, ...] }, products: { [productGid]: handle } } — resolved at
 * publish time, in collection sort order (that order breaks ties). With `products` given, a product this store doesn't
 * sell is never recommended: the next best one takes its place (a quiz made on another store keeps working).
 */
(function (root) {
  var RESULTS = "results";

  function indexOf(quiz, ref) {
    for (var i = 0; i < quiz.questions.length; i++) if (quiz.questions[i].ref === ref) return i;
    return -1;
  }

  function eachChoice(quiz, fn) {
    quiz.questions.forEach(function (q) {
      (q.blocks || []).forEach(function (b) {
        var choices = (b.preferences && b.preferences.choices) || [];
        choices.forEach(function (c) { fn(q, b, c); });
      });
    });
  }

  function picked(answers, blockRef) {
    return (answers && answers[blockRef]) || [];
  }

  // c.sourceType: "questionChoice" (RevenueHunt) | "variable" (score compare) | "winner" (top archetype). Compass adds the last two.
  function conditionMet(c, answers, s) {
    if (!c) return false;
    if (c.sourceType === "questionChoice") {
      var has = picked(answers, c.blockRef).indexOf(c.value) !== -1;
      if (c.operator === "is") return has;
      if (c.operator === "is_not") return !has;
      return false;
    }
    if (c.sourceType === "variable") {
      var v = (s.scores[c.variableRef] || 0), n = Number(c.value) || 0;
      switch (c.operator) {
        case "gt": return v > n;
        case "gte": return v >= n;
        case "lt": return v < n;
        case "lte": return v <= n;
        case "eq": return v === n;
        case "neq": return v !== n;
      }
      return false;
    }
    if (c.sourceType === "winner") return s.winner !== null && s.winner === c.value;
    return false;
  }

  // A rule = conditions joined by ALL (default, RevenueHunt) or ANY (rule.match === "any").
  function ruleMet(rule, answers, s) {
    var conds = (rule && rule.conditions) || [];
    if (!conds.length) return false;
    var test = function (c) { return conditionMet(c, answers, s); };
    return rule.match === "any" ? conds.some(test) : conds.every(test);
  }

  // Where to go after question `ref`, given the answers so far. Returns a question ref or RESULTS.
  function next(quiz, ref, answers) {
    var i = indexOf(quiz, ref);
    if (i < 0) return RESULTS;
    var logic = quiz.questions[i].logic || {};
    var rules = logic.jumpLogic || [];
    var dest = logic.defaultDestinationRef || "next";
    var s = rules.length ? score(quiz, answers) : null;
    for (var r = 0; r < rules.length; r++) {
      if (ruleMet(rules[r], answers, s)) {
        dest = rules[r].destinationRef;
        break;
      }
    }
    if (dest === "next") return i + 1 < quiz.questions.length ? quiz.questions[i + 1].ref : RESULTS;
    return indexOf(quiz, dest) >= 0 ? dest : RESULTS;
  }

  // 0..1 along the visitor's own path (RevenueHunt divides by ALL questions, so branched quizzes jump).
  // path = refs shown so far, last one is the current question.
  function progress(quiz, path, answers) {
    if (!path.length) return 0;
    var done = path.length - 1;
    return done / (done + remaining(quiz, path, answers));
  }

  // Questions still to see on this path, the current one included. An answered question follows its route; an
  // unanswered fork counts its longest route still possible (rules already ruled out by earlier answers drop), so
  // the total doesn't grow mid-quiz when a branch adds a question.
  function remaining(quiz, path, answers) {
    var n = quiz.questions.length;
    var s = score(quiz, answers);
    var answered = function (b) { return picked(answers, b).length > 0; };
    var possible = function (rule) {
      var conds = (rule && rule.conditions) || [];
      if (!conds.length) return false;
      if (rule.match === "any") return true;
      return conds.every(function (c) { return c.sourceType !== "questionChoice" || !answered(c.blockRef) || conditionMet(c, answers, s); });
    };
    var to = function (i, dest) {
      if (dest === "next") return i + 1 < n ? quiz.questions[i + 1].ref : RESULTS;
      return indexOf(quiz, dest) >= 0 ? dest : RESULTS;
    };
    var memo = {};
    var len = function (ref, depth) {
      var i = indexOf(quiz, ref);
      if (i < 0 || depth > n) return 0;
      if (memo[ref] !== undefined) return memo[ref];
      var q = quiz.questions[i];
      var open = (q.blocks || []).some(function (b) { return b.preferences && b.preferences.choices && !answered(b.ref); });
      if (!open) return (memo[ref] = 1 + len(next(quiz, ref, answers), depth + 1));
      var logic = q.logic || {};
      var dests = [to(i, logic.defaultDestinationRef || "next")];
      (logic.jumpLogic || []).forEach(function (r) { if (possible(r)) dests.push(to(i, r.destinationRef)); });
      var best = 0;
      dests.forEach(function (d) { best = Math.max(best, len(d, depth + 1)); });
      return (memo[ref] = 1 + best);
    };
    return len(path[path.length - 1], 0) || 1;
  }

  function score(quiz, answers) {
    var scores = {}, tags = [], votes = {};
    eachChoice(quiz, function (q, b, c) {
      if (picked(answers, b.ref).indexOf(c.ref) === -1) return;
      (c.calculations || []).forEach(function (calc) {
        var v = scores[calc.variableRef] || 0;
        var n = Number(calc.value) || 0;
        scores[calc.variableRef] = calc.operation === "subtract" ? v - n : calc.operation === "multiply" ? v * n : v + n;
      });
      (c.customerTags || []).forEach(function (t) { if (tags.indexOf(t) === -1) tags.push(t); });
      var w = Number(c.weight) || 1;
      (c.upvotedProductsIds || []).concat(c.upvotedCollectionsIds || []).forEach(function (id) {
        votes[id] = (votes[id] || 0) + w;
      });
    });
    var winner = null;
    Object.keys(scores).forEach(function (k) { if (winner === null || scores[k] > scores[winner]) winner = k; });
    return { scores: scores, tags: tags, votes: votes, winner: winner };
  }

  // Slots blocks of the first results page, in order, with their section's visibility for these answers.
  function slotsBlocks(quiz, answers) {
    var out = [];
    (quiz.results || []).slice(0, 1).forEach(function (r) {
      (r.sections || []).forEach(function (s) {
        var shown = showSection(quiz, s, answers);
        (s.blocks || []).forEach(function (b) { if (b.type === "slots") out.push({ prefs: b.preferences || {}, shown: shown }); });
      });
    });
    return out;
  }

  // Product ids per slot: [[gid, ...], ...] across all slots blocks of the first results page.
  // Compass extension: prefs.variableUpvotes = { [variableRef]: [collection/product gid, ...] }
  // gives the winning archetype's items +1 (plain upvotes otherwise, exactly like RevenueHunt).
  // uncut: every eligible product per slot, best first (the results' swap picker); excluded = ids the shown slots exclude.
  function recommend(quiz, answers, catalog, uncut) {
    var s = score(quiz, answers);
    var cols = (catalog && catalog.collections) || {};
    var known = catalog && catalog.products;
    var used = {};
    var out = [], excludedAll = [];
    slotsBlocks(quiz, answers).forEach(function (sb) {
      var prefs = sb.prefs;
      var allowDup = quiz.results[0].preferences && quiz.results[0].preferences.allowDuplicatedRecommendations;
      (prefs.slots || []).forEach(function (slot) {
        if (!sb.shown) return out.push([]); // hidden section: keeps its position, takes no products
        var max = uncut ? Infinity : slot.maxRecommendedItems || 1;
        var excluded = slot.excludedProductsIds || [];
        excludedAll = excludedAll.concat(excluded);
        var list;
        if (prefs.recommendationSystem === "fixed") {
          list = (slot.includedProductsIds || []).slice();
        } else {
          var points = {}, order = [];
          var add = function (id, n) {
            var ids = cols[id] || (id.indexOf("/Product/") > 0 ? [id] : []);
            ids.forEach(function (p) {
              if (!(p in points)) { points[p] = 0; order.push(p); }
              points[p] += n;
            });
          };
          Object.keys(s.votes).forEach(function (id) { add(id, s.votes[id]); });
          var bonus = (prefs.variableUpvotes && s.winner && prefs.variableUpvotes[s.winner]) || [];
          bonus.forEach(function (id) { add(id, 1); });
          var min = prefs.minUpvotes || 1;
          list = order
            .filter(function (p) { return points[p] >= min; })
            .sort(function (a, b) { return points[b] - points[a] || order.indexOf(a) - order.indexOf(b); });
        }
        list = list.filter(function (p) { return excluded.indexOf(p) === -1 && (allowDup || !used[p]) && (!known || known[p]); }).slice(0, max);
        list.forEach(function (p) { used[p] = true; });
        out.push(list);
      });
    });
    return { slots: out, scores: s.scores, tags: s.tags, winner: s.winner, excluded: excludedAll };
  }

  // Compass extension: choice.matches = [{ id: productGid, match: 0..100 }] (a match % the quiz file brings, e.g. from the
  // store's own scorer). Picked choices on these answers → { gid: highest % }. Nothing is computed here.
  function matches(quiz, answers) {
    var out = {};
    eachChoice(quiz, function (q, b, c) {
      if (picked(answers, b.ref).indexOf(c.ref) === -1) return;
      (c.matches || []).forEach(function (m) {
        var n = Number(m && m.match);
        if (m && typeof m.id === "string" && n > 0 && !(out[m.id] >= n)) out[m.id] = Math.min(100, Math.round(n));
      });
    });
    return out;
  }

  // Results section visibility (RevenueHunt's section.logic): shown when any showLogic rule is met, else defaultShow.
  function showSection(quiz, section, answers) {
    var logic = (section && section.logic) || {};
    var rules = logic.showLogic || [];
    if (rules.length) {
      var s = score(quiz, answers);
      for (var r = 0; r < rules.length; r++) if (ruleMet(rules[r], answers, s)) return true;
    }
    return logic.defaultShow !== false;
  }

  var api = { RESULTS: RESULTS, next: next, progress: progress, remaining: remaining, score: score, recommend: recommend, matches: matches, showSection: showSection, ruleMet: ruleMet };
  root.CompassEngine = api;
})(typeof window !== "undefined" ? window : globalThis);
