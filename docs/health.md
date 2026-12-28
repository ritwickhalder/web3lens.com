# Health report (`GET /health23`)

This site reports its own health to the owner's central dashboard at https://ritwick.com/health23 (contract v1; the full design is in the ritwick.com repo, `docs/health/README.md`). Open https://web3lens.com/health23 in a browser to read it directly.

- **`GET /health23`** returns the full report as pretty-printed JSON, with no login:
  - status, version, commit, uptime
  - every component below with last used / last success / last failure, latency, usage counts and recent errors (redacted)
  - one report is reused for 10 seconds per instance, so repeated requests cost at most one database probe each 10 s
- **Unlisted:** the path is in no sitemap, nav or robots.txt (which would advertise it), and the answer carries `X-Robots-Tag: noindex, nofollow`.
- **Optional lock:** if `HEALTH_MONITOR_TOKEN` (32+ characters) is set on this site, the report needs `Authorization: Bearer <token>` (anything else gets `401`), and ritwick.com needs the same value as `HEALTH_TOKEN_<SITE>`. Leave it unset unless this site's report should be private.
- **Never in the report:** secrets, URLs with credentials, e-mail addresses, or values of settings. Only the *names* of missing settings appear.

## Files

- `lib/health/core.ts`: the shared core. It is byte-identical in every product repo; never edit one copy alone.
- `lib/health/checks.ts`: this site's components.
- `app/health23/route.ts`: the route.

## How components are judged

Calls are counted in memory, so the report sees only its own function instance. `/health23` therefore keeps the same `maxDuration` as the `/api/v1` lookup routes (tested), which makes Vercel bundle them into one function. Routes with another limit (`approvals`, `batch/balances`, the crons, the Paddle webhook) run elsewhere, and so may other instances under heavy load: for those, search Vercel's logs for `[traffic]`.

- **The database** gets a cheap probe (`select 1` or a zero-row select). It never reads or writes user data.
- **Third-party services are never called just to be checked.** Their status comes from real calls recorded at the integration's choke point (`track`, `recordUsage`, `trackRoute`, `trackMailer`) over a rolling 30-minute window:
  - 3 failures in a row: down
  - 25% or more failed, or the last call failed, or slow: degraded
  - no calls: unused

| id | Component | Kind | Judged by | Settings |
| --- | --- | --- | --- | --- |
| `lookup_api` | Lookup API (/api/v1) | Internal API | real use | — |
| `traffic` | Lookup API traffic (degraded at 600+ calls in 10 minutes on one instance; also logged as `[traffic]` with the busiest user agents) | Internal API | probe (in memory) | — |
| `database` | Neon Postgres | Database | probe | `DATABASE_URL` |
| `auth` | Sign-in (Better Auth + Google) | Configuration | config | `BETTER_AUTH_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` |
| `watch_checks` | Watchlist checks (cron) | Internal API | real use | `CRON_SECRET` |
| `paddle_webhook` | Paddle webhook | Internal API | real use | `PADDLE_WEBHOOK_SECRET` |
| `chain_providers` | Chain data providers | Third-party | real use | — |
| `security_providers` | Security data (GoPlus) | Third-party | real use | — |
| `price_providers` | Prices (CoinGecko) | Third-party | real use | — |
| `smtp` | SMTP email | Third-party | real use | `SMTP_HOST`, `SMTP_USER` |

## Setup

None. ritwick.com polls `/health23` every 5 minutes once this site is in its registry (`src/lib/health/sites.ts`).

To add a component, add an entry to `checks.ts`. For a third-party client, also wrap its single call site in `track("<id>", …)`.
