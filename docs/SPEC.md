# In-house Product Quiz — spec (replacing RevenueHunt on TryScent)

Analysed 2026-12-08 from the live RevenueHunt admin (`globisoft`) and tryscent.co.
Goal: same quiz → recommendations → cart flow, plus analytics. Nothing about RevenueHunt's own business
(plans, ROI calculator, demo booking, newsletter, "quiz optimizations" score, support chat, setup checklist).

## 1. What TryScent actually uses today

| Area | In use | Not in use (skip) |
|---|---|---|
| Quizzes | 3 quizzes, one per Shopify Market: **Sweden** (default, 18 questions), **Denmark**, **Finland** (9 questions). Kenya/Norway: none. | Multiple results pages, inline quiz blocks |
| Placement | One **app embed** "Link Popup Quiz": any link to `#quiz` opens a full-screen popup. Quiz chosen by visitor's market (`gid://shopify/Market/...`). | Inline page blocks |
| Question blocks | `heading`, `text`, `multiple_choice` (single select), `picture_choice` (image cards), `email` (optional, last step), `button` (Next) | File upload, phone, dropdown, slider, date, auto-advance, video |
| Logic | **Jump logic** on Q1 only: `Man → M track`, `Kvinna → F track`; both tracks (8 Qs each) converge on `EMAIL: Final Step` → results. Everything else = "go to next". | Skip logic, result-page show-logic, multiple results pages |
| Scoring | Each answer adds +1 to a variable `v-archetype-a…e` and sets a customer tag `archetype:<name>` (energizer, sensual, adventurous, polished, romantic, social_playful…). | — |
| Recommendations | **Sweden**: Q1 upvotes a collection (Man → "Bästsäljare för honom", Kvinna → "…för henne"); slot shows top 5 by upvotes (min 1 upvote). Archetype scores are computed but **not used** for results. **Finland**: `fixed` — 3 slots × 1 hand-picked product, same for everyone. | Upvotes by tags/vendors/variants, exclusions, weighting ≠ 1, segments |
| Results page | Heading + text + product cards (image, title, price, variant dropdown, Add to cart) + sticky bottom bar: "Retake quiz" / "Continue to cart". `proceedTo: cart`. | Add-all-to-cart, discount code, reviews, subscriptions |
| Leads | Email collected (optional). **"Push leads to Shopify Customers" is OFF** — emails/tags sit only inside RevenueHunt today. | SMTP, Klaviyo/CRM, Shopify Flow, GA4/Meta/TikTok pixels (all off) |
| Persistence | `saveQuizProgress: true` (localStorage keys per quiz: response id, progress); reopening `#quiz` shows the last results. | — |
| Design | Per-quiz colour tokens (~38: background `#F7EEDD`, choice `#ede4d3`, selected `#fb7f50`, progress `#FBC4AD`…), font = inherit from theme, progress bar with %. | Colour-scheme library, per-question custom CSS/JS |
| Translations | All UI strings per quiz (Next, Add to cart, Retake quiz, Continue to cart, Sold out, `{{percent}}% complete`, a11y labels). Each market's quiz is written in its own language. | — |

## 1b. Live storefront walkthrough (Sweden, `/sv-se`, taken 2026-12-08 — adds 1 test response, no email)

- Entry: hero button "Hitta din favoritparfym" + nav link → `#quiz` → **full-screen beige overlay**, close ✕ top-right, progress bar + "N% complete" bottom-left.
- Single-choice questions: text rows, radio circle left, hover/selected = orange fill; **auto-advance on click** (no Next button shown).
- Picture choice: image cards (3 + 2 grid on desktop), radio + label under each image.
- Email step: "Ange din e-postadress… (frivillig)" input + "nästa" button; can be skipped empty.
- Results: "Dina toppval" heading, **5 product cards** (3 + 2), image, title, sale price + struck compare-at, size dropdown (30ml / 30ml 20%), "Lägg till i varukorgen"; bottom bar "Gör om frågesporten" (retake) left, "Fortsätt till varukorgen" right.
- Reopening `#quiz` later jumps straight to the saved results (localStorage `revenuehunt-responseId-<quiz>`).

**Problems seen on the live quiz (fix in ours):**
1. **Progress bar is wrong**: it counts all 18 questions, but a visitor answers 10 → goes 0 → 6 → … → 44% → **94%** (jump at the email step). Ours: progress = position on the visitor's path.
2. **Placeholder text live**: "Vilken bild känns mest som du?" shows the subtitle *"Type your question text here"* (unused `text` block in Sweden Q9/M-track).
3. **Answers 2–9 don't change the results**: only Q1 (gender) gives products points, so every man gets the same 5 bestsellers (verified: response with archetype b=5, a=2, c=1 → same gender-collection products). The archetype work is wasted.
4. **TryScent chat widget covers the quiz** bottom-right, including the "Continue to cart" button on results. Ours: raise z-index / hide the chat while the quiz is open.

## 2. Admin screens to build (Ribbon patterns: Polaris React + App Bridge, NavMenu, TitleBar, SaveBar)

1. **Quizzes (home)** — list: name, assigned market, last saved, [Edit] [Analytics] [Responses]; Create / Duplicate / Delete. Small KPI strip (responses, drop-off, orders, order value, last 30 days).
2. **Quiz editor** (Ribbon editor layout: 240px left nav, settings centre, **live preview** on the right running the real storefront `quiz.js`):
   - *Questions*: ordered list; each question = heading, optional text, one input (single choice / picture choice / email), Next button label. Per choice: label, image, `upvotes` (collections + products), `score` (variable +N), `customer tag`.
   - *Logic*: per question, ordered rules `IF answer to <question> IS <choice> [AND …] THEN go to <question|results>`, default = next. A simple list is enough; the node graph RevenueHunt shows is optional (their flow is one fork + merge).
   - *Results*: heading/text, mode `upvotes` (top N, min upvotes) or `fixed` (pick products per slot), card fields (image, title, price, variant picker, add-to-cart), "Retake" + "Continue to cart" bar.
   - *Design*: the colour tokens + font inherit; one custom-CSS box (they use it).
   - *Texts*: UI string table (per quiz = per language).
   - *Settings*: name, markets assigned, save progress on/off, push leads to Shopify Customers on/off (+ consent level).
3. **Analytics** (per quiz, date range + compare to previous period):
   - Cards today: Conversion rate (orders ÷ responses), Number of orders, Total orders value, Quiz responses (time series, solid = period, dotted = previous), **Selected choices** (per question, % per choice), **Drop-off** funnel table (origin → destination, views, share of step, Continued/Exit/Completed).
   - Extra cards they offer (worth adding, cheap): Quiz starts, Number of carts, Total/avg cart value, Avg order value, Recommended items (most shown), Results page distribution.
4. **Responses** — table (date, email, tags, #recommendations), filter with/without recommendations, **Export CSV**; detail page: answers per question (unvisited greyed), tags, variable scores, recommended products and *why* (which choices upvoted it).
5. **Settings** — market → quiz mapping, catalog/low-stock filter (optional), leads → Shopify Customers toggle.

## 3. Data model (mirrors RevenueHunt's JSON, simplified)

```
Quiz      { id, shop, name, markets[], status, settings Json (questions, logic, results, design, texts), updatedAt }
Response  { id, shop, quizId, marketId, createdAt, completedAt?, email?, answers Json [{questionRef, choiceRefs[], value}],
            scores Json, tags[], recommendedProductIds[], lastQuestionRef, path[] }   // path[] drives drop-off
QuizOrder { orderGid PK, shop, responseId, createdAt, totalShop, currency }        // upsert from orders/create
```
Quiz JSON shape kept close to RevenueHunt (`questions[].blocks[].preferences.choices[]` with `upvotedCollectionsIds`,
`upvotedProductsIds`, `calculations[{variableRef, operation:add, value}]`, `customerTags[]`; `logic.jumpLogic[{conditions[], destinationRef}]`,
`defaultDestinationRef`) so we can **import the existing 3 quizzes 1:1** from `backend.revenuehunt.com/api/quizzes/<id>?myshopify_domain=…`
(public endpoint; I already pulled Sweden `TlxKVv` and Finland `hvJ2kT`).

## 4. Storefront (theme app extension, like `ribbon-theme`)

- App embed: listens for `#quiz` links / hash → full-screen popup. Picks quiz by `localization.market` (Liquid).
- Quiz definition delivered via **shop metafield** (one JSON per market) — no app call needed to render.
- Recommendation resolution: collection/product IDs → Storefront API / `/products/<handle>.js`, or precomputed product list in the metafield (simplest; refresh on save + daily).
- Add to cart via `/cart/add.js` with cart attribute `_quiz=<responseId>` (same attribution trick as Ribbon's `_ribbon`).
- **Responses must reach our server** → Shopify **App Proxy** endpoint (`/apps/quiz/…`): `start`, `answer` (step views for drop-off), `complete` (email, recommendations). This breaks Ribbon's "no storefront → app calls" rule — unavoidable for analytics; keep it fire-and-forget so the quiz works even if the server is down.

## 5. Analytics definitions

- Response = a quiz start (first answer). Completed = reached results.
- Drop-off rate = 1 − completed ÷ started. Funnel from `Response.path`.
- Orders attributed = order has cart attribute `_quiz` (from `orders/create` webhook, idempotent upsert — same as Ribbon). Conversion = attributed orders ÷ responses.
- All money in shop currency; filter per quiz/market; date-range compare to previous period.

## 6. Skip list (RevenueHunt business stuff)
Plans & pricing, ROI calculator, "Book a demo", setup checklist / success checklist, "quiz optimizations 5/8", newsletter, support chat,
contact emails, AI helpers, SMTP, review/subscription app integrations, pixels (off today), Shopify Flow trigger, file/phone/dropdown/slider questions.

## 7. Open questions for the owner
1. Should results actually **use the archetype scores** (today they're computed and ignored)? E.g. archetype → collection.
2. Turn on **pushing emails + archetype tags to Shopify Customers** (off today)?
3. Keep per-market separate quizzes (current), or one quiz with translations?
4. Import existing 12.4K responses for historical analytics, or start fresh at cutover?
