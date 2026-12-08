# Compass — Deploy (Railway) & install on stores

Same setup as Ribbon (`~/Desktop/ribbon/docs/DEPLOY.md`): one Railway service + Postgres, installed on every store in the org.

| What | Where |
|---|---|
| Shopify app | "compass", client id `bb9bf18dac2fb028dbe6704b18c25514` (linked in `shopify.app.toml`) |
| Railway | service `compass` (GitHub `developerhasan99/compass`, auto-deploys `master`) + `Postgres` |
| URL | https://compass-production.up.railway.app |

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
| `SHOPIFY_APP_URL` | `https://compass-production.up.railway.app` |
| `NODE_ENV` | `production` |

4. Settings → Networking → **Generate domain**, rename it to `compass-production` (if taken, put the real URL
   everywhere `compass-production.up.railway.app` appears in `shopify.app.toml` and `SHOPIFY_APP_URL`). Healthcheck path: `/`.

Migrations run on every boot (`prisma migrate deploy`).

## 2. Push config + theme extension
```bash
shopify app deploy   # app URL, redirects, webhooks, app proxy, compass-theme
```

## 3. Partner Dashboard (once)
- **API access → Protected customer data**: request Level 1 (+ email field, for M3). Without it `orders/create` is not delivered → no attribution.
- **Distribution → Custom → Plus organization**, install on each store from the link.

## 4. Per store
Install → Quizzes: import from RevenueHunt, assign markets, publish → turn on the Compass app embed on a duplicated theme.
