# RevenueHunt Shopify V2 and the Compass builder roadmap

Reviewed on December 16, 2026 in TryScent’s Globisoft Shopify admin. This guide combines direct inspection of the quiz list, Sweden settings and builder, Publish, Analytics and App settings with the Shopify V2 tabs of RevenueHunt’s manual. The screenshots below are public manual examples. The live review covered visible behavior and configuration. RevenueHunt’s backend, delivery internals, and exact ranking tie-breaks are unverified. See [SPEC.md](SPEC.md) for the December 8 storefront walkthrough and [ROADMAP.md](ROADMAP.md) for the original Compass milestones.

## 1. How the app fits together

| Merchant job | RevenueHunt surface | What lives there |
|---|---|---|
| Find or start a quiz | Quizzes | Default quiz, market filters, last saved, responses, actions, create and import |
| Build the shopper journey | Customize | Questions, Conditional logic, Quiz design, Results pages, inspector and preview |
| Manage one quiz outside the builder | Quiz settings | General, Quiz content, Version history, Integrations, Emails to self and respondents |
| Put the quiz in a theme | Publish | Theme extension usage, placement setup and default quiz |
| See where people leave or buy | Analytics and Responses | Date and comparison filters, conversion, attribution, answer distribution, drop-off and individual attempts |
| Set shared store behavior | App settings | Markets, Customers, Catalog, SMTP and general settings |

![RevenueHunt Shopify V2 quiz dashboard, public example](https://docs.revenuehunt.com/images/manual_shopifyV2_dashboard.png)

The live dashboard showed Sweden as default and Denmark and Finland as assigned quizzes. It lets merchants inspect response count, drop-off, attributed orders and attributed revenue before opening an editor. The list has separate Settings and Customize entry points. The manual documents blank, template, JSON import, legacy migration, and AI-assisted creation. A Compass creation menu can start with blank quiz, a fragrance starter, duplicate and import. Show the target store and preserve an explicit market choice after import. [Dashboard manual](https://docs.revenuehunt.com/reference/dashboard/)

## 2. Editor workspace

![RevenueHunt Shopify V2 builder with the outline, preview and inspector](https://docs.revenuehunt.com/images/manual_shopifyV2_quizbuilder.png)

RevenueHunt uses an outline on the left, a live preview in the center and contextual settings on the right. The outline nests questions, blocks and choices. The same selected item appears in the inspector whether selected on the canvas or in the outline. Desktop and mobile controls change the preview frame. Undo and redo act on editing history. The top-level Preview action runs a full quiz, while the inspector supports selecting and editing individual elements. The manual describes Save and Discard for changes and restrictions on interactive preview of custom code. [Builder manual](https://docs.revenuehunt.com/reference/quiz-builder/)

### Questions and choice setup

1. Create or reorder questions. Give each one an internal name for the outline and rules.
2. Add content blocks for shopper-facing heading, text and media. Add a response block and configure the Next button or automatic advance.
3. Configure choice labels, images, required answers, selection limits and validation text. Select a choice to edit its scoring and catalog links.
4. Preview the selected question in both widths, then traverse the journey through its actual rule destinations.

The live Sweden first question contains a heading, single-choice Man/Kvinna, and a button. The Man choice inspector showed one linked collection and separate controls for vote weight, exclusions, customer tags and calculations. The manual also lists dropdown, scale, rating, legal consent, short and long text, number, date, name, phone, email, video, HTML and charts. Treat display blocks, input blocks and navigation as separate data and editor concepts. [Questions manual](https://docs.revenuehunt.com/reference/quiz-builder/questions/) · [Product linking manual](https://docs.revenuehunt.com/reference/quiz-builder/link-products/)

### Conditional logic

![RevenueHunt logic canvas and rule inspector](https://docs.revenuehunt.com/images/manual_shopifyV2_quizbuilder_quizbuilder_conditionallogic.png)

Select a question in the graph or rule inspector. Define an answer or score condition, combine conditions inside a rule, choose its destination and set the fallback. The live Sweden start has two rules, routing to Q2 on the men’s track and Q11 on the women’s track. Both routes converge at the optional email step. The graph is a view of the rules. Preserve the ordered rule list for debugging and keyboard access. The manual also covers skip logic, external destinations, multiple results destinations, and result display conditions. Keep each operation explicit in Compass. [Conditional logic manual](https://docs.revenuehunt.com/reference/quiz-builder/conditional-logic/)

```mermaid
flowchart LR
  Start["Q1 · Which scents?"] -->|Man| Men["Q2 · Men’s track"]
  Start -->|Kvinna| Women["Q11 · Women’s track"]
  Men --> Email["Optional email"]
  Women --> Email
  Email --> Results["Dina toppval"]
```

### Results and scoring

![RevenueHunt results page structure and preview](https://docs.revenuehunt.com/images/manual_shopifyV2_quizbuilder_quizbuilder_resultspage.png)

The hierarchy is **results page → sections → blocks → product slots**. The live default Sweden layout has one section with copy, one Products block and one slot capped at five items. The slot inspector exposes width, limit, and segment inclusion or exclusion controls. The preview shows placeholder cards, a variant selector, Add to cart, Retake and Continue to cart. Preview placeholders are insufficient to validate real product matches or inventory.

| Mechanism | Design consequence for Compass |
|---|---|
| Product or collection upvotes and choice weight | Show where points come from. Expand the collection against the destination store’s catalog. |
| Answer exclusions and slot filters | Keep exclusion rules visible at the place they apply. Verify merchant expectations against test cases before adding importer support. |
| Variables and score calculations | A score can drive a jump or conditional result. Show whether that score also changes the product order. |
| Fixed products and scored recommendations | Use distinct settings per product block. Do not silently switch a fixed block to scored results during import. |
| Sections with display logic | Test visibility for answer, score range and winning variable. |
| Slot limits, minimum votes, duplicate policy and fallback | Keep each control explicit and test no-results cases. Surface the selected fallback in the preview. |
| Cart handoff | Select the correct purchasable variant and preserve market pricing, availability, and attribution. Test cart and checkout separately. |

Compass adds one vote for products in the winning archetype’s mapped collections. In Globisoft the Sweden quiz now has ten such collections across five archetypes. Include both the normal collection vote and the archetype bonus in a result explanation. Verify that any shopper who answers the men’s or women’s route sees the desired pool. A bonus collection can contribute additional products, so the merchant should be able to see catalog overlap and any cross-track recommendations. [Results manual](https://docs.revenuehunt.com/reference/quiz-builder/results-page/) · [Recommendations guide](https://docs.revenuehunt.com/how-to-guides/set-up-recommendations/)

## 3. Design, settings and release

| Layer | Observed or documented behavior | Compass implementation |
|---|---|---|
| Theme | The live design panel groups typography, primary colors, choices, inputs, background, navigation and transitions. The manual also documents saved themes. | Group existing tokens under legible labels. Give selected, hover, focus and error states a preview. Add preset saving after the grouped editor. Keep step changes and answer taps steady. |
| Quiz content | Quiz settings includes a separate content area for messages, placeholders and interface labels. | Reuse Texts, preserve interpolation tokens and preview translations, plural labels and accessibility text. |
| Behavior | Sweden has resume enabled and pre-fill on retake off. Settings also exposes zoom behavior and integration payload controls. | Keep per-quiz behavior separate from design. Test resume by published revision and preserve browser zoom. |
| Versions | Version history is a separate settings tab. The manual describes saved versions and restore. | Track named or timestamped published snapshots. Restore into a draft, compare, then publish explicitly. |
| Placement | Live Publish shows the Link Popup Quiz app embed and default quiz. The manual lists link, inline, automatic, external, email and chat placement. | Lead with the current theme app embed and `#quiz`. Show the destination market, configured/default quiz, tested link and exact theme status when available. Add an inline block if a merchant needs it. |
| Markets | Shopify Markets links on the quiz list point to shop-wide routing. | Keep an explicit fallback, assigned markets and hidden state. Show which quiz resolves before enabling or switching the theme embed. |
| Integrations | Quiz settings has a provider tab and two email tabs. App settings also has Shopify Customers, Catalog and SMTP. | Start with existing Shopify Customers sync and consent. Add delivery logs and one required provider before a full integrations gallery. |

Suggested Compass lifecycle:

```mermaid
flowchart LR
  Draft --> Validate
  Validate --> Preview
  Preview --> Publish
  Publish --> Snapshot["Published revision"]
  Snapshot --> Market["Market assignment or default"]
  Market --> Theme["Theme placement"]
  Snapshot -->|Restore into draft| Draft
```

Confirm question and collection references when publishing. Record the revision only after the storefront data write succeeds, or keep a failed release visible and retryable if the write and database commit cannot be atomic. A published quiz can remain hidden with no market assignment. Separate editing state, published revision and visibility in the UI. [Quiz design](https://docs.revenuehunt.com/reference/quiz-builder/quiz-design/) · [Quiz settings](https://docs.revenuehunt.com/reference/quiz-builder/quiz-settings/) · [Publishing](https://docs.revenuehunt.com/reference/quiz-builder/share-publish/) · [App settings](https://docs.revenuehunt.com/reference/app-settings/)

## 4. Analytics, responses and follow-up

![RevenueHunt analytics showing the reporting layout](https://docs.revenuehunt.com/images/manual_shopifyV2_quizbuilder_metrics_analytics.png)

Globisoft’s Analytics showed a quiz selector, date range, comparison selector and Customize controls. Sweden’s visible cards included conversion rate, attributed orders and revenue, responses, choices by question, and drop-off. RevenueHunt’s manual also shows an individual response list and detail, recommendations filters, CSV export, and optional reports such as top recommendations and result-page distribution. [Metrics manual](https://docs.revenuehunt.com/reference/quiz-builder/metrics/)

For Compass, keep one definition per metric and expose the numerator and denominator in help text. Count distinct runs by response ID. Calculate step continuation from the next visited node on the recorded path. Define the step denominator as the number of eligible visitors who reached that step. Attribute Shopify orders using the existing run ID mechanism and distinguish submitted quizzes, carts and attributed orders. Keep abandoned attempts, test previews and date windows consistent across dashboard, analytics and exports. For a response, show the recorded path, answers, tags, scores and each recommendation’s contributing rules. Avoid reconstructing historical recommendations with today’s quiz if the original revision data is available.

RevenueHunt’s two email workflows address different audiences. Respondent email can use the address collected by an email question and render results using a template. Merchant notifications go to the configured staff recipients. Provider connections and tracking are documented separately. For Compass, test against a disposable recipient, keep merchant and respondent settings separate, render a sample payload and record delivery and retry outcomes before enabling automatic sends. [Notifications](https://docs.revenuehunt.com/reference/quiz-builder/notifications/) · [Integrations](https://docs.revenuehunt.com/reference/quiz-builder/connect-integrations/)

## 5. What Compass has today and where to build

| Area | Existing code and behavior | Next work |
|---|---|---|
| List, import and market | [Quizzes route](../app/routes/app._index.jsx), [quiz service](../app/services/quizzes.server.js) | Simplify list actions, show draft/live/hidden states, and make import review actionable. |
| Editing | [Builder route](../app/routes/app.quizzes.$id.jsx), [builder components](../app/components/builder/) | Keep current forms and preview. Add a shared selection for outline, canvas and inspector, then undo and redo. |
| Rules and renderer | [Quiz engine](../extensions/compass-theme/assets/compass-engine.js), [storefront](../extensions/compass-theme/assets/compass.js) | Explain which rule won and why. Validate bad or cyclic routes. Add skip or multiple results with explicit compatibility tests. |
| Results and scent matching | [Result card route](../app/routes/app.cards.$id.jsx), [catalog mapping](../app/services/remap.js) | Centralize block/slot/card configuration. Add explainable recommendations and portable archetype, bundle and card mappings. |
| Storefront publish | [Theme embed](../extensions/compass-theme/blocks/compass-embed.liquid), [quiz service](../app/services/quizzes.server.js) | Show preview, published revision, market routing, and storefront placement in one checklist. |
| Reporting | [Analytics](../app/routes/app.analytics.jsx), [Responses](../app/routes/app.responses._index.jsx), [Events](../app/routes/proxy.event.jsx) | Add comparable definitions, per-path debugging and historical revision attribution. |

### Portable import package

Export a versioned Compass package with the quiz definition and the settings intentionally supported for transfer. The current file exports the saved definition with catalog source information. Separate archetype mappings, result card settings and lead settings are outside that export. Extend the package without breaking existing portable quiz files or the RevenueHunt importer. Keep credentials, response rows and customer records store-local. On the target store, open a draft and display found, ambiguous and missing matches with the source and destination names side by side. Ask the merchant to review bundle, images, consent and market before publishing. Record which settings were copied, imported as disabled, or require manual setup.

### Polaris design direction

Use familiar Shopify terms such as **Quizzes**, **Questions**, **Conditional logic**, **Results**, **Design**, **Preview**, **Publish** and **Analytics**. Treat “80% similar” as a target for how much of the merchant workflow transfers between apps. Keep the Compass name, icon, copy, spacing choices and screen composition distinct. Reference screenshots illustrate behavior.

- Use the existing Shopify shell, Polaris field components, patterns for resource lists, badges, confirmation, empty states and save/discard. Use App Bridge resource pickers for products and collections.
- Keep the current Compass preview on the right by default. Add a contextual Inspector tab or panel alongside it. Use tabs or a drawer for narrow screens. Make preview and outline selection keyboard accessible.
- Make **Save draft**, **Preview**, **Publish** and **Live** separate labels. Storefront visuals stay per quiz and can be different from the embedded admin’s visual system.
- Explain recommendations in Compass language such as *Matched the date-night profile* and *In the women’s collection*. Show why a product missed a result where the builder can determine it.
- Avoid loading the graph, reports and product picker until needed. Preserve focus, scroll and canvas selection when controls update. Use the real engine in preview so ranking stays consistent.

## 6. Build order and acceptance tests

| Order | Deliverable | Done when |
|---|---|---|
| 1 | Quiz list and portable import review | A source quiz copies into an unpublished target draft. Existing JSON still imports. Missing or ambiguous items and all five archetypes can be checked. |
| 2 | Contextual question workspace | Merchants can select the same question or block from outline and preview, edit choices and weights, reorder with keyboard controls, and undo an edit. |
| 3 | Rule simulation | Sweden’s two paths and their optional email converge correctly. The preview shows which rule matched and flags missing or unreachable destinations. |
| 4 | Results and recommendation explanations | Fixed and ranked slots preview using actual destination products. A fixture covers exclusions, ties, an empty slot, the archetype bonus, stock and variant choice. |
| 5 | Design presets and text groups | Desktop and mobile test views reflect saved tokens and text. Copy validation catches placeholder strings and missing accessibility labels. Selections remain visually steady. |
| 6 | Version history and launch checklist | Save stays in draft, preview creates no live reports, publish activates one revision, restore goes to draft, and market and theme checks complete before switching the storefront. |
| 7 | Metrics and response drill-down | A known fixture reconciles responses, completion, chosen options, per-path drop-off and attributed orders. CSV and response details respect shop and selected date range. |
| 8 | Additional placements and delivery | Add the first merchant-requested inline placement or provider. Prove consent handling, merchant test mode and retry behavior with a scoped fixture. |

Start with Globisoft Sweden and repeat the release checklist for Denmark, Finland, and a destination store with different Shopify IDs. Verify set-up for both tracks, mobile interaction, fallback without recommendations, locale and currency, and a separate test order for attribution. Use disposable preview data for the checkout and notification checks. Billing, plan alerts, vendor resource pages and Copilot are outside this Compass roadmap.
