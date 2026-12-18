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
    var conds = rule && Array.isArray(rule.conditions) ? rule.conditions : [];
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
    var used = {}, ranked = null;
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
        } else if (prefs.recommendationSystem === "rank") {
          ranked = ranked || rank(quiz, answers).ids; // votes are not used in rank mode
          list = ranked.slice();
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

  // Compass extension: a ranked list the quiz file brings (recommendationSystem "rank"). Picked choices offer products:
  //   choice.matches = [{ id, match: 0..100, tier?, pin? }]  (tier: higher always ranks first; pin: never demoted)
  //   choice.similar = { id, tier, base, span }  every quiz.scents[] entry gets round(base + span * shared groups share)
  //   choice.boost   = { tier?, add, ids } | [...]  adds to products already offered (only at that tier when given)
  //   choice.demote  = [id, ...]  sinks these below the rest (pinned ones stay)
  // → { ids: best first, match: { gid: % capped at preferences.matchCap }, pinned: { gid: true } }
  function rank(quiz, answers) {
    var kept = Object.create(null), ids = [], pinned = {}, demoted = Object.create(null), boosts = [], seq = 0;
    var arr = function (x) { return Array.isArray(x) ? x : []; };
    var groups = Object.create(null), scents = arr(quiz.scents).filter(function (s) { return s && typeof s.id === "string"; });
    scents.forEach(function (s) { groups[s.id] = arr(s.groups); });
    var offer = function (id, n, tier, pin) {
      if (typeof id !== "string" || !(n >= 0)) return; // NaN and negatives are skipped
      seq++;
      if (pin) pinned[id] = true;
      var k = kept[id];
      if (!k) ids.push(id);
      if (!k || tier > k.tier || (tier === k.tier && n > k.score)) kept[id] = { tier: tier, score: n, seq: seq };
    };
    eachChoice(quiz, function (q, b, c) {
      if (!c || picked(answers, b.ref).indexOf(c.ref) === -1) return;
      arr(c.matches).forEach(function (m) {
        if (m) offer(m.id, Number(m.match), Number(m.tier) | 0, m.pin === true);
      });
      var sim = c.similar;
      if (sim && typeof sim.id === "string" && groups[sim.id]) {
        var a = groups[sim.id], base = Number(sim.base) || 0, span = Number(sim.span) || 0, tier = Number(sim.tier) | 0;
        scents.forEach(function (s) {
          if (s.id === sim.id) return;
          var g = groups[s.id], n = 0;
          a.forEach(function (x) { if (g.indexOf(x) !== -1) n++; });
          offer(s.id, Math.round(base + span * (n / Math.max(1, Math.min(a.length, g.length)))), tier, false);
        });
      }
      (Array.isArray(c.boost) ? c.boost : c.boost ? [c.boost] : []).forEach(function (x) { if (x) boosts.push(x); });
      arr(c.demote).forEach(function (id) { if (typeof id === "string") demoted[id] = true; });
    });
    boosts.forEach(function (x) {
      var add = Number(x.add) || 0, has = x.tier !== undefined && x.tier !== null;
      arr(x.ids).forEach(function (id) {
        var k = typeof id === "string" && kept[id];
        if (k && (!has || Number(x.tier) === k.tier)) k.score += add;
      });
    });
    ids.sort(function (a, b) { var x = kept[a], y = kept[b]; return y.tier - x.tier || y.score - x.score || x.seq - y.seq; });
    var sink = function (id) { return demoted[id] && !pinned[id]; };
    ids = ids.filter(function (id) { return !sink(id); }).concat(ids.filter(sink));
    var cap = Math.min(100, Math.max(1, Number(quiz.preferences && quiz.preferences.matchCap) || 100));
    var match = {};
    ids.forEach(function (id) { var n = Math.min(cap, Math.round(kept[id].score)); if (n > 0) match[id] = n; });
    return { ids: ids, match: match, pinned: pinned };
  }

  // { gid: match % } of the picked choices' matches (highest per product). Files without tier/similar/boost/matchCap get
  // exactly the old result: max % per id, rounded, capped at 100.
  function matches(quiz, answers) {
    return rank(quiz, answers).match;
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

  var api = { RESULTS: RESULTS, next: next, progress: progress, remaining: remaining, score: score, recommend: recommend, rank: rank, matches: matches, showSection: showSection, ruleMet: ruleMet };
  root.CompassEngine = api;
})(typeof window !== "undefined" ? window : globalThis);
