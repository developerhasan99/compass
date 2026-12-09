# Compass roadmap

## M0 — scaffold ✅ (2026-12-08)
App shell (copied from Ribbon), Prisma schema + init migration, quiz engine + tests on real fixtures,
RevenueHunt import, market assignment, per-store collection/product mapping (picker), publish to metafield, app proxy event endpoint, order attribution webhook, app embed (data only).

## M1 — storefront renderer ✅ code + fake-DOM tests (2026-12-08); browser QA pending
`compass.js` + `compass.css`: full-screen overlay on any `…#quiz` link / hash, single choice auto-advance, picture grid,
optional email, back button, path-based progress, results cards from `/products/<handle>.js` (handles resolved at publish),
variant select, add to cart (`cart/update.js` sets `_compass` once, then `cart/add.js`, fires `compass:added`),
retake / continue to cart, localStorage resume, progress POSTed to the app proxy (fire-and-forget).
Design tokens → `--cq-<token>` CSS variables; overlay z-index max (covers chat widgets).
Browser check: `python3 -m http.server 4310` in the repo → http://localhost:4310/dev/preview.html (mocked cart/products).
Open: theme cart drawer doesn't refresh on `compass:added` yet — wire per theme during QA.

## M2 — analytics + responses (admin) ✅ code + unit tests (2026-12-08); needs a run against real data
Built: Analytics (responses, completion, orders, revenue, conversion + vs previous period, daily chart, drop-off by question,
choice distribution, most recommended products) and Responses (list, detail, CSV export). Range presets 7/30/90 days.
Original scope:
Per quiz, date range + previous-period compare: responses, completion/drop-off funnel (from `Response.path`),
choice distribution per question, orders / revenue / conversion (QuizOrder), top recommended products.
Responses table + detail (answers, tags, scores, recommended + why) + CSV export.

## M3 — leads ✅ code + unit tests (2026-12-09); live check after deploy
Plus archetype → collections (owner decision 1), set on the Quizzes page.
On completion with email: create/update Shopify customer, email consent (single opt-in), archetype tags. Per-quiz toggle.

## M4 — editor
Question/choice/logic/results editing with live preview running the real renderer (Ribbon editor layout).
Until then, quizzes are edited in RevenueHunt and re-imported.

## Cutover
Link + deploy (same as Ribbon DEPLOY.md) → import 3 quizzes → assign markets → enable embed → QA each market →
turn off RevenueHunt embed → export RevenueHunt CSV → uninstall.
