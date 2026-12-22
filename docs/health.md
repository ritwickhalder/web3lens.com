# Health endpoint (`GET /api/health`)

This site reports its own health to the owner's central dashboard at https://www.ritwick.com/health (contract v1; the full design is in the ritwick.com repo, `docs/health/README.md`).

- **Without a token** the route returns liveness only: `{{"ok":true,"service":"…","timestamp":"…"}}`. It says nothing about dependencies.
- **With `Authorization: Bearer $HEALTH_MONITOR_TOKEN`** the route returns the full report:
  - status, version, commit, uptime
  - every component below with last used / last success / last failure, latency, usage counts and recent errors (redacted)
- **A wrong token, or a site without `HEALTH_MONITOR_TOKEN`** (at least 32 characters), gets `401`. It fails closed.
- **Never in the report:** secrets, URLs with credentials, e-mail addresses, or values of settings. Only the *names* of missing settings appear.

## Files

- `lib/health/core.ts`: the shared core. It is byte-identical in every product repo; never edit one copy alone.
- `lib/health/checks.ts`: this site's components.
- `app/api/health/route.ts`: the route.

## How components are judged

- **The database** gets a cheap probe (`select 1` or a zero-row select). It never reads or writes user data.
- **Third-party services are never called just to be checked.** Their status comes from real calls recorded at the integration's choke point (`track`, `recordUsage`, `trackRoute`, `trackMailer`) over a rolling 30-minute window:
  - 3 failures in a row: down
  - 25% or more failed, or the last call failed, or slow: degraded
  - no calls: unused

| id | Component | Kind | Judged by | Settings |
| --- | --- | --- | --- | --- |
| `lookup_api` | Lookup API (/api/v1) | Internal API | real use | — |
| `database` | Neon Postgres | Database | probe | `DATABASE_URL` |
| `auth` | Sign-in (Better Auth + Google) | Configuration | config | `BETTER_AUTH_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` |
| `watch_checks` | Watchlist checks (cron) | Internal API | real use | `CRON_SECRET` |
| `paddle_webhook` | Paddle webhook | Internal API | real use | `PADDLE_WEBHOOK_SECRET` |
| `chain_providers` | Chain data providers | Third-party | real use | — |
| `security_providers` | Security data (GoPlus) | Third-party | real use | — |
| `price_providers` | Prices (CoinGecko) | Third-party | real use | — |
| `smtp` | SMTP email | Third-party | real use | `SMTP_HOST`, `SMTP_USER` |

## Setup

1. In the ritwick.com repo, run `npm run health:setup`.
2. Set the printed `HEALTH_MONITOR_TOKEN` on this site's Vercel project.
3. Set the same value as `HEALTH_TOKEN_<SITE>` on ritwick.com.
4. Redeploy both.

To add a component, add an entry to `checks.ts`. For a third-party client, also wrap its single call site in `track("<id>", …)`.
