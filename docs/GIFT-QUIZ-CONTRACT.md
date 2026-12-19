# Gift quiz in Compass: build contract

Single source of truth for the GENERATOR, RENDERER and SERVER builders. Goal: the standalone MAGYX "for me / as a gift"
quiz (`../magyx-gift-quiz/index.html` + `src/data.js`, called "standalone" below) runs inside Compass on tryscent.co
(globisoft, Sweden, SEK), next to the live market quiz, with the same results.

Rules that apply to everyone:
- Every new key is **optional**. A quiz file without them (the live "Sweden" quiz, `app/tests/fixtures/sweden.json`,
  `dev/magyx-scent-quiz*.json`) behaves exactly as today. Existing tests stay green.
- RevenueHunt shape stays; only keys are added. Engine never throws on bad data (wrong type = key ignored).
- No store, market, currency, language, product id, date or price in code. All of it lives in the quiz file.
- Customer copy: no em dashes, no space before `%`, brand "MagyX" in text, "inspired by" wording only, no
  "tryscent.co" footer line.
- Refs (questions, blocks, choices, variables) match `/^[A-Za-z0-9_:\/.-]{1,128}$/` (proxy REF regex).

---

## 1. Quiz file (GENERATOR writes it, everyone reads it)

Output: `dev/magyx-gift-quiz.sv.json` and `dev/magyx-gift-quiz.en.json` (same refs and ranking data, different copy),
built by `node dev/magyx-gift-quiz.gen.cjs <standaloneDir>` (`<standaloneDir>` = `C:/Users/adrwa/Documents/dev/magyx-gift-quiz`,
passed as argument, never hardcoded). Inputs: `src/data.js` (`window.QUIZ_DATA`), `index.html` (read `T.sv`, `T.en`,
`DIS`, `PIC`, `CFG` by evaluating those literals in a `vm`, never by copying them by hand), `scripts/set-builder-ids.json`,
`scripts/tryscent-co-products.json` (set product id + scent titles/handles for `sources`).
Prints questions count, bytes, and fails (exit 1) on: a ref breaking the REF regex, an em dash or `\s%` in any string,
a Swedish/English string missing, and on the owner copy rules of §7.4. Target size: under 500 KB per file (draft cap is
900,000 chars; 400 KB until the momentum screens of §7, 430 KB until all 95 tryscent.co scents went in).

### 1.1 Top level

| key | type | value |
|---|---|---|
| `name` | string | sv `"Hitta rätt doft"`, en `"Find the right scent"` |
| `handle` | string `/^[a-z0-9][a-z0-9-]{0,40}$/` | sv `"doftguide"`, en `"scent-finder"` (prefills `Quiz.handle` at import, §3.4) |
| `preferences` | object | `{ saveQuizProgress: true, matchCap: 95, matchShowAbove: 72 }` (NEW: `matchCap`, `matchShowAbove`) |
| `design` | object | `{ skin: "magyx", logoText: "MAGYX", fontUrl: "<Plus Jakarta Sans 400..800 Google Fonts URL>" }` |
| `variables` | array | `[{ref:"v-idk",name:"Don't know answers"},{ref:"v-fav",name:"Favourite picked"},{ref:"v-prof",name:"Scent profile code"}]` |
| `content` | object | §1.6 |
| `sources` | object | `{ [productGid]: { type:"product", code:"<scent no, unpadded>", title, handle } }` for every product gid used anywhere |
| `questions` | array | §1.3 |
| `results` | array | §1.5 |
| `scents` | array | §1.4 |
| `cards` | object | §1.7 |

Product ids are tryscent.co gids `gid://shopify/Product/<data.js pid>` (own store ids: `linkSources` leaves them as
they are on tryscent.co and links by scent number elsewhere).

### 1.2 Ref scheme (fixed; the parity test, renderer tests and preview rely on it)

`p` = `me` | `gift`, `g` = `f` | `m`, `set` = `me` | `gift` (gift to partner) | `giftsoft` (gift to anyone else),
`profile` = standalone `profileKey()` (`f-warm-sophisticated-bold` ... `m-sporty-clean`), `no` = data.js scent key (`"21"`).

| question | block (choice/email) | choices |
|---|---|---|
| `q-start` | `b-start` | `c-start-me`, `c-start-gift` |
| `q-rel` | `b-rel` | `c-rel-{partner,parent,sibling,friend,colleague,other}` |
| `q-g-{p}` | `b-g-{p}` | `c-g-{p}-f`, `c-g-{p}-m` |
| `q-fav-{p}-{g}` | `b-fav-{p}-{g}` | `c-fav-{p}-{g}-{no}` |
| `q-sc-{p}-{g}` | `b-sc-{p}-{g}` | `c-sc-{p}-{g}-{warm,fresh \| sophisticated,sporty}` (+ `-idk` when p=gift) |
| `q-mo-{p}-{g}` | `b-mo-{p}-{g}` | `c-mo-{p}-{g}-{sophisticated,playful \| dark,light}` (+ `-idk`) |
| `q-en-{p}-{g}` | `b-en-{p}-{g}` | `c-en-{p}-{g}-{bold,soft \| sensual,clean}` (+ `-idk`) |
| `q-fe-{set}-{profile}` | `b-fe-{set}-{profile}` | `c-fe-{set}-{profile}-{feel}` (+ `-idk` when set≠me) |
| `q-no` | `b-no` | `c-no-{group}` (22 keys of `T.notes`) |
| `q-di` | `b-di` | `c-di-{key}` (8 keys of `DIS`) |
| `q-oc` | `b-oc` | `c-oc-{christmas,birthday,valentines,anniversary,justbecause}` |
| `q-su` | `b-su` | `c-su-yes`, `c-su-no` |
| `q-em-{p}` | `e-{p}` (email) | none |

Other blocks: heading `h-<question ref without q->`, text `t-...`, button `n-...`. Results: `r-main`, sections `rs-f` /
`rs-m`, slots blocks `sb-f` / `sb-m`. `is(b,c)` below = `{sourceType:"questionChoice", blockRef:b, operator:"is", value:c}`.

### 1.3 Questions and routing (replicates standalone `steps()`)

Headings/subs/labels = standalone `T.sv` / `T.en` verbatim, `_me` keys on `p=me`, `_gift` keys on `p=gift`.
Picture URLs: `https://www.magyx.co/cdn/shop/t/8/assets/<PIC name>.jpg` (same set as `scripts/answer-images.txt`).

| question | kind | routing (`defaultDestinationRef` + `jumpLogic` in this order) |
|---|---|---|
| `q-start` | text list, `start_h`/`start_s` (+ small heading `start_k` above), choices label `start_me`/`start_gift`, `description` `_s` | `c-start-gift` → `q-rel`; default `q-g-me` |
| `q-rel` | text list `rel_h`, labels `T.rel` | default `q-g-gift` |
| `q-g-{p}` | 2 pictures `g_h_{p}`, sub `g_s` | `c-g-{p}-m` → `q-fav-{p}-m`; default `q-fav-{p}-f` |
| `q-fav-{p}-{g}` | chips, single pick, search (§2.4) | p=gift: rule `{variable v-fav gte 1}` → `q-oc`; default `q-sc-{p}-{g}` |
| `q-sc-{p}-f` | 2 pictures (+idk link) | default `q-mo-{p}-f` |
| `q-sc-{p}-m` | 2 pictures (+idk) | `c-sc-{p}-m-sporty` → `q-en-{p}-m`; default `q-mo-{p}-m` |
| `q-mo-{p}-f` | 2 pictures (+idk) | default `q-en-{p}-f` |
| `q-mo-{p}-m`, `q-en-{p}-f`, `q-en-{p}-m` | 2 pictures (+idk) | FEEL ROUTING below |
| `q-fe-{set}-{profile}` | 5 picture tiles (+idk) `fe_h_{p}` | set=me → `q-no`; else → `q-oc` |
| `q-no` | chips multi, optional, `maxSelected:22`, `no_h`/`no_s`, `skipLabel: T.skip` | default `q-di` |
| `q-di` | chips multi, optional, `maxSelected:8`, `di_h`/`di_s`, `skipLabel: T.nothing` | default `q-em-me` |
| `q-oc` | text list `oc_h` | default `q-su` |
| `q-su` | text list `su_h`, labels `su_yes`/`su_no`, descriptions `_s` | default `q-em-gift` |
| `q-em-{p}` | email §2.5, heading `em_h_{p}`, text `em_s`, button `em_go` | default `results` |

**Profile code** (`v-prof`, choice `calculations` `{variableRef:"v-prof", operation:"add", value:n}`):
f: sc warm 0 / fresh 4; mo sophisticated 0 / playful 2; en bold 0 / soft 1 → code 0..7 = `f-{sc}-{mo}-{en}`.
m: sc sophisticated 0 / sporty 10; mo dark 0 / light 1; en sensual 0 / clean 1 → 0, 1, 10, 11.
**idk choices** (`-idk`, p=gift only): label `T.idk`, `asLink: true` (§2.4), same `v-prof` value as the standalone default
(first key: warm, sophisticated, bold / sophisticated, dark, sensual) plus `{variableRef:"v-idk", operation:"add", value:1}`.

**FEEL ROUTING** on the last style question of each gender track:
- p=me: one rule per profile `[{variable v-prof eq code}]` → `q-fe-me-{profile}`.
- p=gift: per profile first `[{variable v-prof eq code}, is(b-rel, c-rel-partner)]` → `q-fe-gift-{profile}`, then
  `[{variable v-prof eq code}]` → `q-fe-giftsoft-{profile}`.
- default → the code-0 profile copy of that set (never reached; keeps the flow map clean).

**Feel copies**: 12 profiles x 3 sets = 36 questions. Labels: `T.fe[g]`; set=giftsoft overrides with `T.fe_soft[g]`
where defined. Each feel choice: `why: { feel: <its label lowercased> }`, `matches` = profile list (tier 2, §1.6.1).
idk feel choice (set≠me): label `T.idk`, `asLink:true`, `v-idk +1`, `matches` = the default feel's list
(f `relaxed`, m `casual`), no `why`.

**Fav chips** (`q-fav-{p}-{g}`): one choice per gender-ok scent (`okGender`: f excludes type `Herr`, m excludes `Dam`),
in standalone `R.fav` order: popularity desc (stable over numeric scent order), then first 9 gendered + first 3 unisex +
rest gendered + rest unisex. Choice: `label` = `insp`, `description` = `house`, `calculations` `v-fav +1`,
`matches: [{ id, match: 95, tier: 3, pin: true }]`, `similar: { id, tier: 1, base: 78, span: 12 }`.
Block preferences: `multipleSelection:true, maxSelected:1, optional:true, searchPlaceholder: T.fav_search,
initialCount: 12, moreLabel: T.fav_more, emptyText: T.fav_none, skipLabel: fav_skip_{p}`, button block `T.next`.

**Gender choices** `c-g-{p}-{g}`: `matches` = top-up list (tier 0, §1.6.1).

**Tags** (`customerTags`): `c-start-me` `quiz-self`, `c-start-gift` `quiz-gift`, `c-rel-x` `gift-x`, `c-oc-x` `occasion-x`.

**Profile pill parts**: sc/mo/en non-idk choices carry `pill: <T.sc/mo/en[g][k][0]>` (e.g. "Varm").

### 1.4 `scents[]` (sorted by numeric scent number ascending; this order breaks `similar` ties exactly like standalone)

```json
{ "id": "gid://shopify/Product/8407767810118", "no": "021", "name": "Ingefära Salt",
  "inspired": { "name": "Olympéa", "house": "Rabanne", "image": "<data.js dz or \"\">" },
  "chips": ["vanilj","salt","kashmirträ","ambra"],
  "vibe": "mjuk och elegant", "groups": ["sandalwood","marine-aquatic"] }
```
`no` zero-padded to 3; `name` sv = data.js `sv`, en = `en`; `chips` = first 4 of `notesSv` (sv) / `notes` (en), empty
strings dropped; `vibe` = `vibeSv` (sv) / `vibe` (en); `groups` = data.js `groups` (raw group keys). NEW keys:
`name`, `chips`. Existing renderers ignore them.

### 1.5 Results

```json
{ "ref": "r-main",
  "preferences": { "name": "Resultat", "showBar": false, "retakeQuiz": true, "allowDuplicatedRecommendations": false,
                   "analyzing": { "ms": 1600, "auto": true } },
  "sections": [
    { "ref": "rs-f", "logic": { "showLogic": [{ "match": "any", "conditions": [is(b-g-me,c-g-me-f), is(b-g-gift,c-g-gift-f)] }], "defaultShow": false },
      "blocks": [{ "ref": "sb-f", "type": "slots", "preferences": { "type": "slots", "recommendationSystem": "rank",
        "slots": [{ "maxRecommendedItems": 7, "includedProductsIds": [], "excludedProductsIds": ["<every scent type Herr>"] }] } }] },
    { "ref": "rs-m", ... same with the m choices, excluded = every scent type Dam } ] }
```
NEW: `recommendationSystem: "rank"` (§2.1), `analyzing.auto` (§2.6), `analyzing.imageUrl` omitted (standalone has none).

### 1.6 Ranking signals (how standalone `recommend()` maps to engine keys, §2.1)

#### 1.6.1 Lists
| standalone | where | entries |
|---|---|---|
| favourite at 95% first, never demoted | fav chip `matches` | `{id, match:95, tier:3, pin:true}` |
| profile x feel list (`r[1] \|\| 80`), gender filtered | feel choice `matches` | `{id, match, tier:2}` in list order |
| closest scents `round(78+12*overlap)` | fav chip `similar` | engine computes, tier 1 |
| top-up from gender scope by popularity | gender choice `matches` | `{id, match:0, tier:0}` in popularity order (gender-ok only) |
| liked notes +2 (profile list only) | `c-no-{group}` `boost` | `{ tier:2, add:2, ids:[scents whose groups include group] }` |
| disliked families sink, favourite stays | `c-di-{key}` `demote` | `[ids of scents whose groups intersect DIS[key]]` |
| cap 95, no badge at 72 or below | `preferences.matchCap` 95, `matchShowAbove` 72 | |

#### 1.6.2 Content strings (`content[key]`)
Entry shape: `{ value: string, category: "general", blank?: true, variants?: [{ when: <rule>, value?: string, blank?: true }] }`.
NEW: `blank` (renders as empty, element omitted) and `variants` (first variant whose rule is met wins, §2.3).
Rules used below: GIFT = `{conditions:[is(b-start,c-start-gift)]}`, FAV = `{conditions:[{sourceType:"variable",variableRef:"v-fav",operator:"gte",value:1}]}`,
GIFTFAV = both conditions in one ALL rule, REL(x) = `{conditions:[is(b-rel,c-rel-x)]}`.

| key | default value (standalone key) | variants |
|---|---|---|
| `match_eyebrow` | `res_k_me` | REL(x) → `res_k_gift` with `{rel}` = `relShort[x]` (6 variants) |
| `match_title` | `res_h_me` | GIFTFAV → `res_h_fav_gift`, FAV → `res_h_fav_me`, GIFT → `res_h_gift` (`{insp}` → `{{inspired}}`) |
| `profile_pill` | `{{pills}}` | FAV → blank |
| `why_set_feel` | `why_me` (`{feel}` → `{{feel}}`) | FAV → blank, GIFT → `why_gift` |
| `why_set_vibe` | `why_vibe` trimmed (`{{vibe}}`) | GIFT → blank |
| `set_title` / `set_sub` | `set_h_me` / `set_p_me` | GIFT → `set_h_gift` / `set_p_gift` |
| `guarantee_line` | `guar_me` | GIFT → `guar_gift` |
| `scent_no` | `no` (`Nr {{no}}`) | |
| `inspired_by` | `insp` | |
| `add_to_cart` | `add` | |
| `best_quality` | `qual` | |
| `view_product` / `add_short` / `view_short` | `view` / `addShort` / `viewShort` | |
| `match_pct` / `match_pct_short` | `"{{percent}}% " + T.match` (sv `{{percent}}% match`) / `{{percent}}%` | |
| `was_prefix` | `set_ord` | |
| `save_pct` | `set_save` (`{pct}` → `{{percent}}`) | |
| `ends_in`, `unit_d`, `unit_h`, `unit_m`, `unit_s` | `clock`, `units[0..3]` | |
| `set_vs`, `set_cta`, `terms_link`, `more_title`, `retake_quiz` | `set_vs`, `set_cta`, `guar_link`, `more_h`, `retake` | |
| `analyzing_title` / `analyzing_body` | `an_h` / `an_s` | |
| `next`, `back`, `ada_previous_question` | `T.next`, `T.back`, `T.back` | |
| `picked_count`, `offer_label`, `offer_value`, `timer_note`, `pack_title`, `pack_sub` | blank | |
| sv only, from `dev/magyx-scent-quiz.sv.json` content verbatim: `x_of_y`, `close`, `sold_out`, `count_in_cart`, `proceed_to_cart` | | |
en file: same keys from `T.en`; the sv-only keys are left out (English renderer defaults apply).
No other Swedish string may be invented. Any string with no source in standalone or the sv quiz file stays out and its UI
element is not shown.

### 1.7 `cards`

```json
"cards": { "bundle": {
  "handle": "6-x-50ml-parfymflasko", "productId": "8468974764102", "max": 6,
  "eligibleIds": ["<gid of every scent whose pid is in set-builder-ids.json>"],
  "offer": {
    "layout": "set", "endsAt": "2026-12-18 23:59:59", "checkout": false, "guarantee": false,
    "termsUrl": "/policies/refund-policy", "bestSize": ["50", "100", "30"], "more": 6, "sprintSeconds": 150 } } }
```
`handle` and `endsAt` come from standalone `CFG.setHandle` / `CFG.offerEnd`. NEW keys: `eligibleIds`, `offer.layout`,
`offer.endsAt`, `offer.checkout`, `offer.termsUrl`, `offer.bestSize`, `offer.more`, `offer.firstWhen` (§2.6).
(The gift quiz sets no `firstWhen`: its results always open on the perfume match. The renderer still supports it.)

---

## 2. Renderer + engine (RENDERER builder)

### 2.1 Engine: rank mode (`compass-engine.js`)

New pure function `rank(quiz, answers)` → `{ ids: [gid], match: { gid: number }, pinned: { gid: true } }`:
1. Walk picked choices in `eachChoice` order with a running `seq`. For each `choice.matches[]` entry (`id` string,
   `n = Number(match)`, skip `n < 0` or NaN, `tier = Number(tier)|0`, `pin = pin === true`): keep per id the entry with
   the highest tier, then highest `n`; a replacing entry takes its own `seq`.
2. `choice.similar = { id, tier, base, span }`: `A` = `groups` of the `quiz.scents[]` entry with that id (none → skip).
   For every other `quiz.scents[]` entry `s` (array order): `ov = |A ∩ s.groups| / max(1, min(|A|, |s.groups|))`,
   `n = Math.round(base + span * ov)`; offer it like step 1 at `tier`.
3. `choice.boost` (object or array of objects `{ tier?, add, ids }`): for each id with a kept entry, and `tier` absent or
   equal to the kept entry's tier: `score += Number(add) || 0`. Applied after step 1 and 2 (order independent).
4. Sort ids by tier desc, score desc, seq asc. Then stable-partition: ids not in the union of picked `choice.demote[]`
   (or pinned) first, demoted ones after.
5. `match[id] = min(cap, Math.round(score))`, `cap = clamp(Number(quiz.preferences.matchCap) || 100, 1, 100)`; only values > 0.

`matches(quiz, answers)` returns `rank(quiz, answers).match` (identical to today for files without tier/boost/similar/cap:
max % per id, rounded, capped at 100, > 0 only). `recommend()`: a slots block with `recommendationSystem === "rank"`
takes `rank().ids` as the list, then the existing filters (excluded, duplicates, `catalog.products`, max). Votes are
not used in rank mode. Export `rank` on `CompassEngine`. Tests in `app/tests/engine.test.js` (tiers, pin + demote,
boost tier restriction, similar ties by scents order, legacy matches unchanged on sweden/finland fixtures).

### 2.2 Several quizzes on one page, links, lazy loading (`compass.js`, embed)

**Embed** (`compass-embed.liquid`): keeps printing `#compass-quiz` = `data.quizzes[quiz_id]` and `#compass-catalog` exactly
as today. NEW: `<script type="application/json" id="compass-links">{{ data.links | json }}</script>` when `data.links`
exists. Load css/engine/js when there is a market quiz OR links. `CompassContext` unchanged.

**Index entry forms** (`data.quizzes[id]`, `data.links[]`, §3.1):
- inline definition (has `questions` array): today's shape, rendered directly with `data.catalog`.
- file stub `{ src, hash }`: fetched on open. `src` accepted only if it starts with `https://cdn.shopify.com/s/files/`
  or is a same-origin path starting with a single `/`. Fetch `src`, read `r.text()`, `JSON.parse` (works for json or
  text/plain files). Expected `{ version: 2, id, definition, catalog }`; reject if `definition.questions` is not a
  non-empty array. Cached in memory per page; one in-flight request per src.

**Triggers** (hash on load, `hashchange`, and clicks on `a[href]` whose href ends in one of these, capture phase, preventDefault):
- `#quiz` and `#quiz=<link>`: the market/default quiz (as today).
- `#quiz-<handle>` and `#quiz-<handle>=<link>`: the quiz in `links` with that handle.
  Regex: `/#quiz(?:-([a-z0-9][a-z0-9-]{0,40}))?(?:=([a-z0-9-]{1,32}))?$/`. Unknown handle = do nothing.
- `=<link>`: fresh run (new id) with the first question pre-answered by the choice whose NEW key `choice.link === <link>`
  (generator: `c-start-me` `link:"me"`, `c-start-gift` `link:"gift"`), path = `[q0, E.next(q0)]`. No matching choice
  = normal open. Without `=<link>`: resume the saved run as today.
- `window.Compass.open(handle?, link?)`; existing `open()` = market quiz.
- Close removes any of these hashes (replaceState), not only `#quiz`.

**Instances**: everything per quiz id (quiz, catalog, state, `SCENTS`, skin, product cache may be shared). Opening a quiz
closes another open one. Skin class, design vars and customCSS never leak between quizzes. `window.Compass.state()`
returns the open instance's state.

**Loading state**: overlay opens at once with a centered spinner (`aria-busy="true"`, close button). Error (network,
non-2xx, bad JSON, 10 s timeout): spinner replaced by a retry button (icon `↻`; text = `links[].retry` if present,
no hardcoded words) and the close button. Optional: prefetch on `pointerenter`/`touchstart` of a matching link.

**localStorage**: run `compass:<quizId>` (per quiz, as today); `compass:offer:<quizId>` only for classic `timerMinutes`.
**report()** body gains `consent: true|false` (only true when the visitor ticked the box on the path's email step).

### 2.3 Content (`T()`)
Order: first `variants[]` entry whose `when` rule is met (`E.ruleMet(when, pathAnswers(), E.score(...))`) → its `value`,
or `""` when `blank`; else entry `blank` → `""`; else `value || DEFAULTS[k] || ""`. Elements whose text is `""` are not
rendered (labels, titles, notes, pills, eyebrow). Vars: `{{inspired}}` (best match's `inspired.name`), `{{pills}}`,
`{{feel}}`, `{{vibe}}`, `{{no}}`, `{{percent}}` as listed in §1.6.2.

### 2.4 Question UI keys
- `choice.asLink: true`: drawn after the options as an underlined text button (`cq-link`), picks like any choice.
- `choice.description` on skin chips: shown in a `<small>` after the label.
- Choice block `searchPlaceholder`: search input above chips, filters by label + description (case-insensitive
  substring); `initialCount` N: first N chips, then a link `moreLabel` that shows all (hidden while searching);
  `emptyText` when the filter matches nothing.
- `skipLabel` on a choice or email block: replaces `T("skip_question")` for that question's skip link.
- `maxSelected: 1` chips: tapping another chip replaces the pick (no disabled chips).
- `choice.pill`: profile pill = answered choices' `pill` along the path joined with `" · "`.

### 2.5 Email step
Email block preferences NEW: `consentLabel` → unchecked checkbox under the input; `state.consent` = ticked at Next;
`skipLabel` → link that clears email and consent and goes next. Existing `optional`, `inputPlaceholder`, `errorMessage` apply.

### 2.6 Results: `cards.bundle.offer.layout === "set"` (new view; the classic offer view is untouched)
Candidates = `E.recommend(..., uncut)` order, minus `gone` (sold out / not sold). Analyzing: `analyzing.auto` reveals
results when `ms` elapses (no done screen, no button). `state.recommended` = best + set + more (unique).
DOM order: header (`match_eyebrow`, `match_title` as h1, `profile_pill`), then BEST + reviews + SET + guarantee line,
or SET + guarantee line + BEST + reviews when `offer.firstWhen` is met (the gift quiz sets none), then more matches, retake link.
- **Photo** (best, set tiles, more): the product's own image only. Under the name, tryscent.co's card line `.cq-dmeta`:
  `inspired.image` (the store's already-blurred file, no CSS blur) in a small white box + `inspired_by` + ": " + **name**.
- **BEST** = first candidate. Badge `match_pct` when match > `matchShowAbove`. Name = `scents[].name` or product title.
  `scent_no`, the `.cq-dmeta` line (as above), `chips` (max 4), why = `why_set_feel` + " " + `why_set_vibe`
  (feel = `why.feel` of the last answered choice on the path that has one; vibe = `scents[].vibe`; a part with an empty
  var is dropped). Size pills = product variants in product order (title + price, unavailable disabled), default = first
  available whose title contains `offer.bestSize[i]` in that order, else first available. Button
  `add_to_cart · <price>` → existing `add()` path (tag `_compass`, `/cart/add.js`), then go to `ROOT + "cart"`.
  `best_quality` line, `view_product` link `ROOT + "products/" + handle`.
- **SET** (only when `cards.bundle.max` eligible candidates exist): first `max` candidates in `eligibleIds`, ranking order,
  no re-sort, no swap. `set_title`, `set_sub`, price row: bundle product first available variant price; when
  `compare_at_price > price`: `was_prefix` + compare price and pill `save_pct` with `percent = round((1 - price/compare) * 100)`
  (540/1050 → 49). Clock: `ends_in` + cells D/H/M/S (`unit_*`), standalone `startClock()` logic: `endsAt` parsed as
  visitor-local `YYYY-MM-DD HH:MM:SS`; before it count down to it; after it count down to next local midnight and hide the
  day cell; 1 s interval, stops when detached; invalid `endsAt` = no clock. `set_vs`, tiles (photo, name, inspired name),
  CTA `set_cta` → existing `bundle()`; `offer.checkout === false` drops `&compass_checkout=1`.
- **Guarantee**: icon + `guarantee_line` + link `terms_link` → `offer.termsUrl` (must match `/^\/[A-Za-z0-9_\/-]{1,100}$/`).
- **More**: `more_title`, the next `offer.more` candidates after BEST (set membership ignored): product image, badge
  `match_pct_short`, name, `inspired_by` name, default size + price, `add_short` (add → cart page as above), `view_short` link.
- Money in this view: whole amounts without decimals (`540 kr`), else as today.
- Styles: `.cq-skin-magyx` classes `cq-set-*`; layout follows standalone (`.best` 2 columns ≥ 641 px, 1 column below;
  more grid 3 / 2 columns).

### 2.7 Renderer tests (`app/tests/storefront.test.js`)
Lazy load from links (success, bad src rejected, fetch error → retry), `#quiz-doftguide=gift` fresh run with q0 answered,
`#quiz` still opens the inline market quiz, content variants + blank, set layout order with/without `firstWhen`, set
hidden with < max eligible, `compass_checkout` absent when `checkout:false`, consent in report body, sweden flows unchanged.

---

## 3. Server (SERVER builder)

### 3.1 Storage under the 128 KB cap
Decision: **index metafield + one Shopify file per quiz that needs it**. Shopify serves the file from its CDN (verified
17.12.2026: `cdn.shopify.com` answers `access-control-allow-origin: *`, `cache-control: max-age=31557600`; the store's
`/cdn/shop/files/<name>` path also serves files same-origin). Never the app server. Content-hashed file names make the
1-year cache safe. Rejected: per-quiz metafields (still 128 KB each, gift quiz is bigger), metaobjects (same cap),
app proxy (app server).

Index `compass.quizzes` (json), version 2:
```json
{ "version": 2, "default": "<id|null>", "byMarket": { "<marketGid>": "<id>" },
  "quizzes": { "<id>": <inline definition> | { "src": "<url>", "hash": "<12 hex>" } },
  "links": [ { "handle": "doftguide", "id": "<id>", "src": "<url>", "hash": "<12 hex>" } ],
  "catalog": { "collections": {}, "products": {} } }
```
- `quizzes` holds only quizzes that have a market or are default. Inline while the index fits; `catalog` covers inline ones.
- Every quiz with `Quiz.handle` is in `links` and always has a file (also when it is the market quiz and inline).
- Published quizzes with no market, not default and no handle are left out (nothing could open them).
- File body: `{ "version": 2, "id", "handle", "definition", "catalog" }` (catalog of that quiz only, `sources` stripped).
  Name `compass-<quizId>-<hash12>.json`, hash = sha256 of the body.
- Budget: index UTF-8 bytes ≤ 125,000 (`Buffer.byteLength`, not `.length`). Over: move the largest inline market quiz to a
  stub + file, repeat; still over → throw "Quizzes too large for the storefront index". Old renderers read only inline
  entries, so the live quiz (index 90 KB today) stays inline and keeps working before and after any release order.

Split: pure `app/services/storefront.js` `planStorefront({ quizzes, current, budget })` → `{ index, files: [{ id, name, body, hash }] }`
(tested), IO in `app/services/files.server.js` + `publish()`.

Publish flow: build defs as today → read current index (`shop { metafield(namespace:"compass", key:"quizzes"){ jsonValue } }`)
→ plan → for each file whose hash equals the current entry's hash reuse its `src`, else upload → `metafieldsSet` the index
→ best-effort cleanup. Upload: `stagedUploadsCreate(input:[{resource:FILE, filename, mimeType:"application/json", httpMethod:POST, fileSize}])`
→ multipart POST of `parameters` + file to `target.url` (global `fetch`/`FormData`, no deps) → `fileCreate(files:[{originalSource:resourceUrl, contentType:FILE, filename}])`
→ poll `node(id){ ... on GenericFile { fileStatus url fileErrors{ message } } }` every 500 ms up to 30 s until READY with url.
If Shopify refuses the JSON type, retry once as `<name>.txt` / `text/plain` (renderer parses text). FAILED or timeout →
throw; the index is not written, so the storefront keeps the previous version (publishDraft rollback still applies).
Cleanup after the index write: `files(first:50, query:"filename:compass-")`, `fileDelete` only urls matching
`/\/compass-[a-z0-9]+-[0-9a-f]{12}(_[0-9a-f-]+)?\.(json|txt)/` that neither the new nor the previous index references and that
are older than 10 minutes (the previous generation stays one publish, so a page loaded before the publish still finds its
file). A FAILED upload is deleted right away (it has no url, so the listing never matches it). Errors logged, never thrown.
Scope: `write_files` (needed only when a file is written; publishing without any handle quiz makes no Files call, so
the server can ship before the scope). Missing scope while a file is needed → error "Compass needs file access: open the
app and approve the new permission".

### 3.2 Handle
Prisma: `Quiz.handle String?` + `@@unique([shop, handle])`, migration `prisma/migrations/20261218000000_quiz_handle`.
Quizzes page: handle text field per quiz (regex `/^[a-z0-9][a-z0-9-]{0,40}$/`, empty = none, unique per shop, needs a
publish like a market) + link hints `#quiz-<handle>`, `#quiz-<handle>=<link>` per first-question choice `link`.
`importFile`: if `def.handle` is valid and no quiz of this shop has it → set `Quiz.handle`; if a quiz of this shop already
has that handle → put the file into THAT quiz's draft (same id, settings and analytics kept) and say so; the owner publishes.

### 3.3 Leads consent
Proxy reads `consent = body.consent === true` (anything else false). New helper in `remap.js`
`leadConsent(def, consent)`: if the email block has `preferences.consentLabel` → `consent ? { optInLevel: block.shopifyOptInLevel === "CONFIRMED_OPT_IN" ? "CONFIRMED_OPT_IN" : "SINGLE_OPT_IN" } : null`;
else today's `emailConsent(def)`. Proxy: `subscribe = quiz.subscribeLeads ? leadConsent(definition, consent) : null`.
No DB column. Tags unchanged (recomputed server-side).

### 3.4 Other server changes
- `referencedIds(def)` also collects: `choice.matches[].id`, `choice.similar.id`, `choice.boost(.ids)`, `choice.demote`,
  `def.scents[].id`, `def.cards.bundle.eligibleIds` (label: choice label, "Scent list", "Set builder"). So linking,
  `catalog.products` and "Not sold in this store" cover the rank lists.
- `applyCards`: start from `def.cards`; Quiz.cards subtitles replace `subtitles`; Quiz.cards bundle replaces
  `handle/productId/max/label` but keeps the file's `offer` and `eligibleIds`; no Quiz.cards bundle = keep the file's bundle.
- `validate()`: run `checkCondition` on rules in `content[*].variants[].when` and `cards.bundle.offer.firstWhen`
  (and `signature`); error on invalid `def.handle`; warning on refs that break the REF regex, on `offer.endsAt` not
  matching `/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/`, on `eligibleIds`/`termsUrl` of the wrong type. Unknown keys still pass.
- Builder save must round-trip every unknown key (choice, block, results, top level). Add a test with the gift file.
- Tests: `planStorefront` (inline stays inline, handle quiz → file + link, budget spill, hash reuse, byte counting with å/ä/ö),
  `referencedIds`/`applyCards`/`leadConsent`, `validate` on `dev/magyx-gift-quiz.sv.json` (skip when the file is absent).
- `docs/DEPLOY.md`: `write_files` in `SCOPES` and toml, release order §6.

---

## 4. Parity (GENERATOR, `app/tests/gift-quiz.test.js`)

Proves Compass engine + generated file = standalone. Setup: read `<standaloneDir>/index.html` (path from env
`GIFT_QUIZ_DIR`, default `../magyx-gift-quiz` relative to the repo; test skips with a message when absent), cut the source
of `var DIS`, `popularity`/`_pop`, `okGender`, `profileKey`, `overlap`, `recommend`, `steps` (between the
`// ---------- scoring ----------` / `// ---------- results ----------` markers and `function steps()` .. `function nextAfter`)
and run them in a `vm` with `D = QUIZ_DATA` from `src/data.js` and a state `S`. Compass side: `compass-engine.js` in a vm,
the generated sv file, catalog = every `scents[].id` → handle.

For each case build `S`, map it to Compass answers with the §1.2 refs (idk → the `-idk` choice), and check:
1. Routing: walking `E.next` from `q-start` visits exactly `steps()` mapped to refs, then `results`.
2. Top-1 equal.
3. Top-7 ordered list equal (standalone scent keys vs `E.recommend(..., uncut)` of the shown section, mapped to keys).
4. Displayed % of the top 7 equal (standalone `p` when `p > 72`, else none) vs `E.matches` with `matchShowAbove`.
5. Set equal: standalone first 6 with `inSet` vs first 6 candidates in `eligibleIds`.

Grid (deterministic):
- self, no fav: all 60 profile x feel x notes `{[], each of 22 groups, [vanilla,musk], [citrus,green,aromatic]}` x
  dislikes `{[], each of 8, [sweet,fruity,musky], all 8}`.
- self, fav: every chip of both genders x 5 profile x feel combos of that gender (every 8th of the 40 f combos, every 4th of
  the 20 m combos, starting at 0) x notes
  `{[], [first group of the fav]}` x dislikes `{[], the family covering the fav's first group, all 8}`.
- gift, no fav: rel `{partner, friend}` x all profile x feel; plus each idk position alone and all four idk, per gender.
- gift, fav: every chip of both genders, rel `friend`.
- Run checks 2-5 on the en file for the gift-fav and self-no-fav grids (ranking data must be identical across languages).

Acceptance: 100% on all five checks. A failing case prints the S state, both lists and the first differing index.
Also export the 4 QA flows (§5) as named cases `FLOW_A..D` with their expected top 7, so preview QA compares against them.

Known intentional differences (not tested): live stock (Compass drops sold-out/unsold products, next best moves up);
favourite sold out → `match_title` still "loves {{inspired}}" of the new best; prices/money from the live product in the
visitor's currency; Klaviyo event not sent (leads go to Shopify customers with tags and consent; Klaviyo syncs from
Shopify); no language toggle (en is its own quiz/handle); add to cart via `/cart/add.js` then cart page (standalone used
`/cart/add?id=` link); empty email + "Visa resultatet" proceeds (email optional); no dataLayer `quiz_*` events; variant
pill labels are the store's titles (`50ml`, not `50 ml`); footer line dropped.

---

## 5. QA plan (`dev/preview.html`, RENDERER builder)

Preview params: `?quiz=sweden|gift-sv|gift-en` (default sweden = today), `&mode=inline|lazy` (default lazy),
`&soldout=<scent no>` (optional).
- inline: `#compass-quiz` = generated definition (sources removed), catalog from its `scents` (gid → `sources[gid].handle`),
  `quizId` "gift-sv".
- lazy: `#compass-quiz` = sweden fixture as the market quiz; `#compass-links` =
  `[{handle:"doftguide", id:"gift-sv", src:"/dev/__gift-sv.json", hash:"dev"}, {handle:"scent-finder", id:"gift-en", src:"/dev/__gift-en.json", hash:"dev"}]`;
  the fake fetch answers those srcs with `{version:2, id, definition, catalog}` built from the generated file after 400 ms.
- Fake products: `/products/<handle>.js` → title from `sources`, colored SVG image, variants `30ml` 16999 / `50ml` 21499 /
  `100ml` 26999 (all available unless `soldout`); `6-x-50ml-parfymflasko` → one variant 54000, compare 105000. Cart and
  proxy calls are logged in `#log`, plus the top 7 of `E.rank` on results.
- Page links: `#quiz`, `#quiz-doftguide`, `#quiz-doftguide=gift`, `#quiz-doftguide=me`, `#quiz-scent-finder=me`.

Flows, each at 375 and 1440 wide (screenshots to the scratchpad, not the repo), top 7 in `#log` = `FLOW_x` of §4:
- **A, gift with favourite**: `#quiz-doftguide=gift` → En vän → Feminina → first chip → Jul → Ganska säker → skip email.
  Expect: eyebrow "Bästa matchen för din vän", h1 "För den som älskar <insp>", best = favourite 95%, no pill, no why line,
  BEST, reviews, then SET, gift guarantee wording, CTA URL without `compass_checkout`.
- **B, gift vibe unsure**: `#quiz-doftguide=gift` → Min partner → Maskulina → skip favourite → Vet inte (sc) → Vet inte (mo) →
  any feel → Födelsedag → Ganska säker → email. Expect BEST, reviews, then SET (no firstWhen), no pill (both style answers were
  "Vet inte"), feel labels normal (partner). Repeat with Inte så säker and no idk: SET first too. Repeat with Mamma eller pappa: soft label "Självsäker och karismatisk" on the feel screen.
- **C, self full path**: `#quiz-doftguide=me` → Feminina → skip → Varm → Lekfull → Mjuk → Lekfull och flörtig →
  notes Vanilj + Mysk → dislike Rökiga → email + tick consent. Expect pill "Varm · Lekfull · Mjuk", why
  "Du vill känna dig lekfull och flörtig. Doften känns <vibe>.", report body `consent:true`, set + 6 more cards, clock ticking.
- **D, self EN**: `#quiz-scent-finder=me`, any path with notes. English copy everywhere, no Swedish leftovers.
- **Regression**: `#quiz` opens Sweden fixture unchanged; reload resumes each quiz separately (`compass:gift-sv`, `compass:dev`);
  `&mode=lazy` with the fetch failing shows retry; `&soldout=<best's no>` moves the next scent up.

---

## 6. Release notes (for Mehedi)

What ships how:
- **Merge to master (Railway)**: `app/**`, `prisma/**` (migration `quiz_handle` runs on boot), `docs/**`. Safe alone: the
  live quiz stays inline in the index, and the Files API is only called for quizzes with a handle.
- **`shopify app deploy` (Mehedi)**: `extensions/compass-theme/**` (engine rank mode, renderer, embed `compass-links`) and
  `shopify.app.toml` (`write_files` added to `scopes`; also add it to Railway `SCOPES`). Old renderer + new server and new
  renderer + old server both keep `#quiz` working.

Order:
1. Merge (server). 2. `shopify app deploy`. 3. Open Compass in the globisoft admin and approve the new file permission
   (scope re-consent). 4. Check: storefront `#quiz` still opens the Sweden quiz; index metafield under 125 KB.

Owner steps in Compass admin (per language file):
1. Quizzes → import `dev/magyx-gift-quiz.sv.json` (handle `doftguide` is prefilled). 2. Open it in the builder → Publish.
3. Leave market empty (it runs next to the Sweden quiz). 4. Turn on "push leads", and "subscribe" if ticked consent should
   subscribe. 5. Leave the Result cards page empty for this quiz. 6. Same for `dev/magyx-gift-quiz.en.json` (`scent-finder`).
7. Theme links: `#quiz-doftguide=gift` (gift ads), `#quiz-doftguide=me`, `#quiz-doftguide`.
Updating the quiz later (new `endsAt`, catalog refresh): rebuild the file, import again (same handle updates the same quiz's
draft), Publish. Rollback: clear the handle and publish; the link is gone at once, the file is deleted by a later publish that has a handle quiz.

Note: the restarting countdown (fixed date, then daily midnight) was flagged as an EU fake-urgency risk in the PRD §9; it is
built because the owner asked for it explicitly. `endsAt` must match the store's top-bar deadline.

---

## 7. Momentum screens, reviews carousel, sprint timer (2026-12-18)

Compass-only screens that are not in the standalone (copy lives in the generator's `MX` table, SV/EN). Ranking, scoring and
results are unchanged: the new questions only carry `customerTags`.

### 7.1 New screens and order
- **Self**: start > gender > favourite > **Q1 `q-alc`** > **S1 `q-s1-often|once|never`** (by answer) > style track of the
  gender > feel > **S2 `q-s2`** > notes > dislikes > **Q2 `q-rit`** > variety: **`q-s3-variety`** (loading screen
  "doftgarderob" with ticks + carousel, 5000 ms, no offer copy) > email; signature, not sure: **S3 `q-s3-sig`** > **L `q-l-me`**
  > email > results.
- **Gift**: start > relation > gender > **G2 `q-g2`** (owns the gender jump) > their perfume > [style/feel when no favourite]
  > **Q3 `q-bb`** > **G1 `q-g1-yes`** or **`q-g1-no`** (no, not sure) > occasion > **G3 `q-g3`** > how sure > **L `q-l-gift`**
  > email > results.
- Q1-Q3 = one-pick text choices, tags `alcohol-*`, `ritual-*`, `blindbuy-yes|no|unsure` (`c-bb-idk` = unsure).
- Stop screens = text only: heading block (`<div class="mx-stop"><span class="mx-ic">svg</span><p>title</p></div>`; the icon sits
  in the heading because the renderer drops blocks with no text), text block (raw HTML in `mx-stop`; checklists are
  `<ul class="mx-tick">`), a `reviews` block (ref `rv-<k>`) on S3 and G1, and the button block with its label. Loaders have no icon.
- Post-email analyzing screen: `analyzing_title` "Hämtar dina resultat" / "Getting your results", `analyzing_body` blank.
- `design.customCSS` (under 1.5 KB): question fade-up, `.mx-ic` badge, staggered `.mx-tick` items; off under prefers-reduced-motion.
- QA flows (`flows.json`, field `momentum`): A bb yes, B bb no, C alc often + rit signature, D alc never + rit variety.

### 7.2 Renderer extensions (all optional; old renderers ignore them, a quiz without them renders as before)
1. **Auto-advance**: `question.preferences.autoMs` (500..10000, else off). No Next button; the screen moves on after `autoMs`;
   Back skips auto screens. Used by `q-l-me`, `q-l-gift` (3000 ms) and `q-s3-variety` (5000 ms); the button block stays as fallback.
2. **Reviews carousel**: `def.reviews = { rating, count, items: [{ stars 1..5, text, name }] }` from
   `dev/magyx-gift-quiz.reviews.json` (`{ sv, en, meta }`, generator copies `reviews[lang]` and fails on a missing language or
   a broken item). Block `{ type: "reviews" }` on stop screens; on set results right after the best match, before the set. Content keys
   `reviews_title`, `reviews_summary` (`{{rating}}`, `{{count}}`). No Trustpilot name, logo or link anywhere.
3. **Sprint timer**: `cards.bundle.offer.sprintSeconds` (10..3600, here 150) turns the set's clock (same look: minute and
   second cells) into a 2:30 countdown from the moment results first show; kept across a refresh, restarted on a new result. `endsAt` stays for old renderers.
4. **Swap in the set**: every set tile has a swap button (`data-act="swap"`); the picker offers bundle-eligible scents
   only; the swaps live in `state.setPack` (dropped on Back from results and on a new run) and go to the bundle page.

### 7.3 Results order
Perfume match first, then the reviews carousel, then the set (with its clock and guarantee line), then more matches.
`firstWhen` was dropped from the gift quiz (18.12.2026), so no answer moves the set above the match.

### 7.4 Copy rules the generator enforces
No em dash, no space before %, no "dupe", "pengarna tillbaka", "money back", "Trustpilot" in anything the storefront shows
(reviews included, `sources` excluded); "20% parfymolja / perfume oil" only in a string that also says 12+ (hours).
