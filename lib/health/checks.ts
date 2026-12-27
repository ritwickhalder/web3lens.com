import { sql } from 'drizzle-orm';
import pkg from '../../package.json';
import { getDb } from '@/lib/db';
import { trafficStatus } from '@/lib/server/traffic';
import type { ServiceInfo } from './core';

/**
 * What GET /health23 reports for web3lens.com (polled by ritwick.com/health23).
 * Neon gets a `select 1`. The chain, security and price providers and SMTP are
 * never called just to be checked: their status comes from the real calls
 * recorded in lib/providers/http.ts and the mailers. /api/v1 lookups, the
 * watch checks and the Paddle webhook record their own answers.
 *
 * Lookups work signed out and without a database, so the database is not
 * critical: an outage there degrades the site (accounts, Pro, watches) rather
 * than taking it down.
 */
export const HEALTH: ServiceInfo = {
  service: 'web3lens',
  name: 'Web3Lens',
  appVersion: pkg.version,
  components: [
    {
      id: 'lookup_api',
      name: 'Lookup API (/api/v1)',
      kind: 'internal',
      slowMs: 10_000,
      description: 'Address, transaction, security and gas lookups',
    },
    {
      id: 'traffic',
      name: 'Lookup API traffic',
      kind: 'internal',
      description: 'Warns when one instance gets a flood of calls (Vercel usage)',
      probe: async () => trafficStatus(),
    },
    {
      id: 'database',
      name: 'Neon Postgres',
      kind: 'database',
      env: ['DATABASE_URL'],
      description: 'Accounts, saved items, watches, API keys',
      probe: async () => {
        await getDb().execute(sql`select 1`);
      },
    },
    {
      id: 'auth',
      name: 'Sign-in (Better Auth + Google)',
      kind: 'config',
      env: ['BETTER_AUTH_SECRET', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'],
      description: 'Optional Google sign-in',
    },
    {
      id: 'watch_checks',
      name: 'Watchlist checks (cron)',
      kind: 'internal',
      env: ['CRON_SECRET'],
      slowMs: 60_000,
      description: 'Daily watch alerts',
    },
    {
      id: 'paddle_webhook',
      name: 'Paddle webhook',
      kind: 'internal',
      env: ['PADDLE_WEBHOOK_SECRET'],
      description: 'POST /api/webhooks/paddle: grants and ends Pro',
    },
    {
      id: 'chain_providers',
      name: 'Chain data providers',
      kind: 'third_party',
      slowMs: 8_000,
      description: 'Blockscout, Routescan, Esplora, Solana and EVM RPCs, Sourcify, ENS',
    },
    {
      id: 'security_providers',
      name: 'Security data (GoPlus)',
      kind: 'third_party',
      slowMs: 8_000,
      description: 'Address and token risk checks',
    },
    {
      id: 'price_providers',
      name: 'Prices (CoinGecko)',
      kind: 'third_party',
      slowMs: 8_000,
      description: 'USD prices for balances',
    },
    {
      id: 'smtp',
      name: 'SMTP email',
      kind: 'third_party',
      env: ['SMTP_HOST', 'SMTP_USER'],
      slowMs: 10_000,
      description: 'Contact, watch alert, lifecycle and payment emails',
    },
  ],
};
