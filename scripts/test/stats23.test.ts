/** Public stats (/stats23, /api/stats23) against a real Postgres (PGlite): counts, plans, and nothing personal. */
import assert from 'node:assert/strict';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { setDbForTests } from '../../lib/db';
import * as schema from '../../lib/db/schema';
import { fetchStats23 } from '../../lib/server/stats23';

const now = new Date('2026-12-24T12:00:00Z');
const ago = (days: number) => new Date(now.getTime() - days * 864e5);

let pg: PGlite;
let db: ReturnType<typeof drizzle<typeof schema>>;
before(async () => {
  pg = new PGlite();
  db = drizzle(pg, { schema });
  await migrate(db, { migrationsFolder: path.resolve(import.meta.dirname, '..', '..', 'drizzle') });
  setDbForTests(db);
});
after(async () => {
  setDbForTests(null);
  await pg.close();
});

test('an empty database is all zeros', async () => {
  const s = await fetchStats23(now);
  assert.equal(s.totalUsers, 0);
  assert.equal(s.signups.last7, 0);
  assert.equal(s.daily.length, 30);
  assert.deepEqual(s.activity!.rows.map((r) => [r.d7, r.d30]), [[0, 0], [0, 0]]);
});

test('counts sign-ups, plans, trials, sessions and activity', async () => {
  const user = (id: string, days: number) => ({ id, name: id, email: `${id}@example.com`, emailVerified: true, createdAt: ago(days) });
  await db.insert(schema.user).values([user('free', 1), user('payer', 9), user('forever', 40), user('refunded', 20), user('trial', 3), user('gift', 100)]);
  const sub = (id: string, plan: 'monthly' | 'lifetime', extra = {}) => ({ id: `s_${id}`, userId: id, plan, status: 'active' as const, endsAt: plan === 'lifetime' ? null : ago(-20), paddleUpdatedAt: ago(2), ...extra });
  await db.insert(schema.subscriptions).values([sub('payer', 'monthly'), sub('forever', 'lifetime'), sub('refunded', 'lifetime', { refundedAt: ago(1) })]);
  await db.insert(schema.trialClaims).values([
    { email: 'trial@example.com', userId: 'trial', startedAt: ago(1), endsAt: ago(-6) },
    { email: 'payer@example.com', userId: 'payer', startedAt: ago(9), endsAt: ago(2) },
  ]);
  await db.insert(schema.userProfiles).values({ userId: 'gift', planOverride: 'pro' });
  const session = (id: string, userId: string, days: number) => ({ id, token: id, userId, createdAt: ago(days), updatedAt: ago(days), expiresAt: ago(-30) });
  await db.insert(schema.session).values([session('a', 'free', 1), session('b', 'free', 12), session('c', 'payer', 9)]);
  await db.insert(schema.checkoutIntents).values([{ userId: 'free', plan: 'yearly', createdAt: ago(2) }, { userId: 'free', plan: 'yearly', createdAt: ago(12) }]);
  await db.insert(schema.uninstallFeedback).values([{ reason: 'other', createdAt: ago(8) }, { reason: 'other', createdAt: ago(45) }]);

  const s = await fetchStats23(now);
  assert.equal(s.totalUsers, 6);
  assert.equal(s.paidUsers, 2);
  assert.deepEqual(s.plans.map((p) => [p.label, p.value]), [['Free', 3], ['Pro', 1], ['Lifetime', 1], ['Granted', 1]]);
  assert.deepEqual([s.signups.last7, s.signups.prev7, s.signups.last30, s.signups.prev30], [2, 1, 4, 1]);
  assert.deepEqual([s.active!.last7, s.active!.last30], [1, 2]);
  assert.deepEqual([s.highlight!.value, ...s.highlight!.rows.map((r) => r.value)], [1, 2, 1]);
  assert.deepEqual(s.activity!.rows.map((r) => [r.d7, r.d30]), [[1, 2], [0, 1]]);
  assert.doesNotMatch(JSON.stringify(s), /example\.com/);
});

test('a missing optional table is "not available", never zero', async () => {
  await db.execute(sql`drop table checkout_intents`);
  const s = await fetchStats23(now);
  assert.deepEqual([s.activity!.rows[0]!.d7, s.activity!.rows[0]!.d30], [null, null]);
  assert.equal(s.totalUsers, 6);
});

test('the JSON route answers ritwick.com with version 1, any origin, noindex', async () => {
  const { GET } = await import('../../app/api/stats23/route');
  const res = await GET();
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
  assert.match(res.headers.get('x-robots-tag')!, /noindex/);
  const body = await res.json();
  assert.equal(body.version, 1);
  assert.equal(body.site, 'Web3Lens');
  assert.equal(body.data.totalUsers, 6);
});
