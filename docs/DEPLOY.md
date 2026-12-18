# Compass — Deploy (Railway) & install on stores

Same setup as Ribbon (`~/Desktop/ribbon/docs/DEPLOY.md`): one Railway service + Postgres, installed on every store in the org.

| What | Where |
|---|---|
| Shopify app | "compass", client id `bb9bf18dac2fb028dbe6704b18c25514` (linked in `shopify.app.toml`) |
| Railway | project `calm-education` → service `compass` (GitHub `developerhasan99/compass`, auto-deploys `master`) + `Postgres` |
| URL | https://compass-production-1a642333.up.railway.app |

## 1. Railway (once)
1. Railway → New project → **Deploy from GitHub repo** → `developerhasan99/compass`. It builds the `Dockerfile`.
2. Add a **PostgreSQL** service to the project.
3. App service → Variables:

| Variable | Value |
|---|---|
| `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` |
| `SHOPIFY_API_KEY` | `bb9bf18dac2fb028dbe6704b18c25514` |
| `SHOPIFY_API_SECRET` | Client secret (Dev Dashboard → app → Settings) — never commit it |
| `SCOPES` | same string as `[access_scopes] scopes` in `shopify.app.toml` |
| `SHOPIFY_APP_URL` | `https://compass-production-1a642333.up.railway.app` |
| `NODE_ENV` | `production` |

4. Settings → Networking → **Generate domain** (port 8080). That URL goes in `SHOPIFY_APP_URL` and everywhere in `shopify.app.toml`.

Migrations run on every boot (`prisma migrate deploy`).

## 2. Push config + theme extension
```bash
shopify app deploy   # app URL, redirects, webhooks, app proxy, compass-theme
```

## 3. Partner Dashboard (once)
- Protected customer data: nothing to do — Dev Dashboard → compass → Settings → Access requests shows it "Included by default" for this app type.
- **Distribution → Custom → Plus organization**, install on each store from the link.

## 4. Per store
Install → Quizzes: import from RevenueHunt, assign markets, publish → turn on the Compass app embed on a duplicated theme.

## 5. Release: linked quizzes + Shopify files (gift quiz, 2026-12)
Why: from Admin API 2026-04 Shopify caps a JSON metafield at 128 KB (Compass is not grandfathered). `compass.quizzes` is now
a small index (`version: 2`, ≤ 125,000 bytes): market/default quizzes stay inline while they fit, every quiz with a
**link handle** (`#quiz-<handle>`) is published as its own Shopify file (`compass-<quizId>-<hash12>.json`, served by
Shopify's CDN, never by the app server). Contract: `docs/GIFT-QUIZ-CONTRACT.md` §3.

What ships how:
- **Merge to master (Railway)**: `app/**`, `prisma/**` (migration `20261218000000_quiz_handle` adds `Quiz.handle`, runs on
  boot), `docs/**`. Safe alone: the live market quiz stays inline in the index (old renderers read only inline entries), and
  the Files API is only called when a quiz has a link handle (or the previous index had files to clean up).
- **`shopify app deploy` (Mehedi)**: `extensions/compass-theme/**` (engine rank mode, renderer, embed `compass-links`) and
  `shopify.app.toml` (`write_files` added to `scopes`).
- **Railway variable `SCOPES`**: add `write_files` (same string as the toml:
  `read_markets,read_orders,read_products,write_app_proxy,write_customers,write_files`).

Order:
1. Merge (server). 2. `shopify app deploy` + update `SCOPES` on Railway. 3. Open Compass in each store's admin and approve
   the new file permission. 4. Check: storefront `#quiz` still opens the market quiz; the index metafield is under 125 KB
   (Settings → Custom data → Shop → compass.quizzes, or the publish toast).

If a link handle is saved before step 3, publishing stops with "Compass needs file access: open the app and approve the new
permission"; nothing on the storefront changes until it succeeds.

Rollback of one linked quiz: clear its link handle on the Quizzes page (saving republishes); the link is gone at once, its file
is deleted by a later publish that has a handle quiz. Files are named by content hash: an unchanged quiz keeps its file, a changed one gets a new
file; the old one stays for one more publish (open pages may still fetch it) and is deleted on the publish after that.
