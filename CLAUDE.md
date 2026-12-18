# Compass

In-house Shopify app replacing RevenueHunt (Product Quiz Builder) on TryScent: product quiz → recommendations → cart, plus analytics.
Sister app of `~/Desktop/ribbon` — same stack, same patterns, same hosting (Railway + Postgres, Dockerfile).

## Brief (from the owner)
- Clone only what TryScent uses (see `docs/SPEC.md` §1, incl. the live-storefront walkthrough). **Analytics is a must.**
- Nothing of RevenueHunt's business side (plans, ROI calculator, demos, checklists, newsletter, integrations we don't use).
- Simple and rock solid beats features. One app for every store in the owner's org.

## Decisions (2026-12-08; 1–2 confirmed by the owner 2026-12-09)
1. Results **use the archetype**: winning variable's items get +1 via `variableUpvotes` on the slots block (Compass extension).
   Set per quiz on the Quizzes page (`Quiz.archetypes`, merged at publish by `applyArchetypes`, like `remap`).
2. Push emails + answer tags + `quiz-lead` to Shopify Customers, per-quiz toggle (`Quiz.pushLeads`); marketing consent is a
   separate toggle (`subscribeLeads`), never re-subscribes UNSUBSCRIBED/PENDING customers (`app/services/leads.server.js`).
3. One quiz per market (as today) + one default.
4. Analytics start fresh at cutover; export RevenueHunt CSV once as archive.

## Layout
- `extensions/compass-theme/assets/compass-engine.js` — **the only quiz logic** (jump logic, path progress, scores/tags, recommendations).
  Runs on the storefront and in tests (`app/tests/engine.test.js`, vm). ES5-ish, zero deps, never throws on bad data.
- `extensions/compass-theme/assets/compass.js` + `compass.css` — overlay renderer (no logic; tested in `app/tests/storefront.test.js`).
  `dev/preview.html` = browser harness with the Sweden quiz and mocked cart/products.
- `extensions/compass-theme/blocks/compass-embed.liquid` — app embed; picks quiz by `localization.market`, reads `shop.metafields.compass.quizzes`
  (index v2: `{version, default, byMarket, quizzes, links, catalog}`); prints `#compass-links` for quizzes with a handle.
- `app/services/quizzes.server.js` — import from RevenueHunt, create/duplicate, drafts, market assignment, **publish** (writes the metafield, resolves collections → product ids).
- `app/services/storefront.js` (pure `planStorefront`) + `app/services/files.server.js` (Shopify Files upload/cleanup) — what goes inline in the
  index and what becomes a quiz file. Gift quiz contract: `docs/GIFT-QUIZ-CONTRACT.md`.
- `app/routes/app.quizzes.$id.jsx` + `app/components/builder/` — the quiz builder (M4).
- `app/routes/proxy.event.jsx` — App Proxy `/apps/compass/event`: storefront upserts the run state (Response row).
- `app/routes/webhooks.orders.create.jsx` + `app/services/attribution.js` — orders with cart attribute `_compass` → QuizOrder.
- `app/services/leads.server.js` — completed run with email → Shopify customer (called once per run from the proxy, claim on `Response.leadSyncedAt`).
- `prisma/schema.prisma` — Quiz (definition JSON), Response, QuizOrder.

## Invariants
- Quiz definition = RevenueHunt JSON shape (so imports are 1:1). Extend it, don't rename fields.
- Storefront renders from the index metafield, or from a Shopify-CDN file the index points at (`cdn.shopify.com/s/files/` or a
  same-origin path); never the app server. The proxy call is fire-and-forget — the quiz must work if the app server is down.
- Shopify caps JSON metafield writes at 128 KB: the index stays ≤ 125,000 UTF-8 bytes. Market/default quizzes stay inline while they
  fit (old renderers read only inline entries); every quiz with `Quiz.handle` is also published as a file `compass-<id>-<hash12>.json`
  (needs `write_files`) and listed in `links`; it opens on `#quiz-<handle>` / `#quiz-<handle>=<choice.link>`. Index entries in today's
  inline shape keep working.
- Leads consent: an email block with `consentLabel` subscribes only visitors who ticked the box (`consent: true` in the event,
  `leadConsent` in remap.js); without it, today's quiz-level `emailConsent`.
- Every admin change goes live only via `publish()` (the index action always republishes).
- Builder edits go to `Quiz.draft`; `publish()` reads `definition` only. `publishDraft` = draft → definition → publish (rolls back on failure).
- Logic extensions the engine reads (all optional, RevenueHunt imports unaffected): `rule.match: "any"`, conditions with
  `sourceType: "variable"` (score compare) / `"winner"` (top archetype), results `section.logic.showLogic` (hidden sections take no products),
  `def.variables: [{ref, name}]`. `app/services/quiz-builder.js` validates (errors block save) and lays out the flow map.
- One app, many stores: a quiz from another store keeps its definition as-is and finds this store's products by itself.
  The file carries `def.sources` ({gid: {type, code, title, handle, skus}}; written by Export on the Quizzes page and by
  `dev/magyx-scent-quiz.gen.cjs`). At publish `linkQuiz` reads this store's active Online Store products and `linkSources`
  (`app/services/remap.js`) matches each source id: scent number first (SKU `469w05`, else title `No. 469`; single bottle, never a
  pack or special edition), then SKU, handle, title. `Quiz.remap` ({fromGid: toGid}, picker on the Quizzes page) is the admin's own
  pick and wins over the automatic match. Matching runs on every publish, nothing is stored: a product added later links on the
  next publish. `sources` never reaches the storefront metafield.
- A product the store doesn't sell is never shown: the engine drops ids missing from `catalog.products`, so the next best one
  takes the slot (the Quizzes page lists them as "Not sold in this store").
- Result cards (`Quiz.cards`, page `app.cards.$id.jsx`, per store like `remap`): subtitle per product = typed line, else the chosen
  product metafields joined with " · " (text types only, read at publish → `def.cards.subtitles`, so a metafield edit shows after the
  next publish); `def.cards.bundle` = linked bundle product. The results' bundle button tags the cart (`_compass`) and opens
  `/products/<handle>?compass_bundle=<ids>`; `prefillBundle()` in compass.js pushes them into `Alpine.store('bundleBuilder')`
  (never via the theme's add helper: it checks out on the last slot) and fires `compass:bundle-prefill` for other builders.
- Proxy is public: validate/bound every field; Response id is browser-generated; upsert = idempotent.
- Webhook handler idempotent, no Admin API calls. Attribution only via `_compass` cart attribute.
- Progress = position on the visitor's own path (RevenueHunt's divides by all questions — don't copy that bug).
- Everything per shop; never hardcode store, market, currency or language.

## Conventions
Same as Ribbon: plain JS (ESM), Polaris React + App Bridge (NavMenu, TitleBar, SaveBar, toasts), no new runtime deps.

## Run on a dev store
```bash
brew services start postgresql@18 && createdb compass   # once; .env points DATABASE_URL at it
npm run config:link                                     # once: creates/links the app in the Dev Dashboard
npm run dev -- --store <dev-store>.myshopify.com
```
Dev store: import with Source store = globisoft.myshopify.com. Its collection/product ids don't exist on a dev store,
so results stay empty until you map each answer to this store's collections on the Quizzes page; or use globisoft (deploy like Ribbon, test via an unpublished theme copy).
A quiz file with `sources` (`dev/magyx-scent-quiz*.json`, or any Export) needs no mapping: import it and its products link by scent number.

## Tests
```bash
npm test        # engine against real Sweden/Finland fixtures, attribution
npm run build
```
