/*
 * Compass quiz engine — the single source of quiz logic. Pure, no DOM, ES5-ish, zero deps.
 * Loaded on the storefront by the app embed (window.CompassEngine) and by the tests (vm).
 *
 * Quiz JSON = RevenueHunt's shape (questions[].blocks[].preferences.choices[], logic.jumpLogic,
 * results[].sections[].blocks[type=slots]) so their quizzes import 1:1.
 * Answers = { [choiceBlockRef]: [choiceRef, ...] }.
 * Catalog = { collections: { [collectionGid]: [productGid, ...] } } — resolved at publish time,
 * in collection sort order (that order breaks ties).
 */
(function (root) {
  var RESULTS = "results";

  function indexOf(quiz, ref) {
    for (var i = 0; i < quiz.questions.length; i++) if (quiz.questions[i].ref === ref) return i;
    return -1;
  }

  function eachChoice(quiz, fn) {
    quiz.questions.forEach(function (q) {
      q.blocks.forEach(function (b) {
        var choices = (b.preferences && b.preferences.choices) || [];
        choices.forEach(function (c) { fn(q, b, c); });
      });
    });
  }

  function picked(answers, blockRef) {
    return (answers && answers[blockRef]) || [];
  }

  function conditionMet(c, answers) {
    if (c.sourceType !== "questionChoice") return false; // only kind RevenueHunt quizzes here use
    var has = picked(answers, c.blockRef).indexOf(c.value) !== -1;
    if (c.operator === "is") return has;
    if (c.operator === "is_not") return !has;
    return false;
  }

  // Where to go after question `ref`, given the answers so far. Returns a question ref or RESULTS.
  function next(quiz, ref, answers) {
    var i = indexOf(quiz, ref);
    if (i < 0) return RESULTS;
    var logic = quiz.questions[i].logic || {};
    var rules = logic.jumpLogic || [];
    var dest = logic.defaultDestinationRef || "next";
    for (var r = 0; r < rules.length; r++) {
      var conds = rules[r].conditions || [];
      if (conds.length && conds.every(function (c) { return conditionMet(c, answers); })) {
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
    var left = 0;
    var ref = path[path.length - 1];
    while (ref !== RESULTS && left <= quiz.questions.length) {
      left++;
      ref = next(quiz, ref, answers);
    }
    return done / (done + left);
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

  function slotsBlocks(quiz) {
    var out = [];
    (quiz.results || []).slice(0, 1).forEach(function (r) {
      r.sections.forEach(function (s) {
        s.blocks.forEach(function (b) { if (b.type === "slots") out.push(b.preferences); });
      });
    });
    return out;
  }

  // Product ids per slot: [[gid, ...], ...] across all slots blocks of the first results page.
  // Compass extension: prefs.variableUpvotes = { [variableRef]: [collection/product gid, ...] }
  // gives the winning archetype's items +1 (plain upvotes otherwise, exactly like RevenueHunt).
  function recommend(quiz, answers, catalog) {
    var s = score(quiz, answers);
    var cols = (catalog && catalog.collections) || {};
    var used = {};
    var out = [];
    slotsBlocks(quiz).forEach(function (prefs) {
      var allowDup = quiz.results[0].preferences && quiz.results[0].preferences.allowDuplicatedRecommendations;
      (prefs.slots || []).forEach(function (slot) {
        var max = slot.maxRecommendedItems || 1;
        var excluded = slot.excludedProductsIds || [];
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
        list = list.filter(function (p) { return excluded.indexOf(p) === -1 && (allowDup || !used[p]); }).slice(0, max);
        list.forEach(function (p) { used[p] = true; });
        out.push(list);
      });
    });
    return { slots: out, scores: s.scores, tags: s.tags, winner: s.winner };
  }

  var api = { RESULTS: RESULTS, next: next, progress: progress, score: score, recommend: recommend };
  root.CompassEngine = api;
})(typeof window !== "undefined" ? window : globalThis);
