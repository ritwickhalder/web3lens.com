import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import nextConfig from '../../next.config';
import { firstCheck } from '../../lib/client/account';
import { parseResultPath, prerenderedPath } from '../../lib/result-path';
import { recentTraffic, recordTraffic, resetTraffic, trafficStatus } from '../../lib/server/traffic';

// Result pages are an endless set of URLs that link to each other. Rendered per request, crawlers turned them into
// 800+ GB-hours of function memory and 110+ GB of origin transfer in one month (December 2026).

test('result pages stay static: one prerendered file each, no per-URL routes', () => {
  for (const page of ['address', 'tx', 'search']) {
    const src = readFileSync(`app/${page}/page.tsx`, 'utf8');
    assert.match(src, /export const dynamic = 'error'/, page);
    assert.doesNotMatch(src, /next\/headers|lib\/server|searchParams|params:/, page);
    assert.deepEqual(readdirSync(`app/${page}`), ['page.tsx'], `${page}: no dynamic segments`);
  }
});

test('result URLs are rewritten to the static pages and marked noindex', async () => {
  const rewrites = await nextConfig.rewrites!();
  assert.ok(Array.isArray(rewrites));
  assert.deepEqual(
    rewrites.map((r) => [r.source, r.destination]),
    [
      ['/address/:chain/:address', '/address'],
      ['/tx/:chain/:hash', '/tx'],
    ],
  );
  const headers = await nextConfig.headers!();
  for (const source of ['/search', '/address/:path*', '/tx/:path*']) {
    const h = headers.find((x) => x.source === source);
    assert.ok(h?.headers.some((x) => x.key === 'X-Robots-Tag' && x.value === 'noindex, nofollow'), source);
  }
  assert.ok(headers.find((x) => x.source === '/search')?.has, 'the empty /search page stays indexable');
});

test('every lookup route caps its duration', () => {
  for (const r of readdirSync('app/api/v1')) {
    const m = /export const maxDuration = (\d+);/.exec(readFileSync(`app/api/v1/${r}/route.ts`, 'utf8'));
    assert.ok(m && Number(m[1]) <= 60, r);
  }
});

test('/health23 runs in the same function as the lookup routes it reports on', () => {
  const limit = (f: string) => /export const maxDuration = (\d+);/.exec(readFileSync(f, 'utf8'))?.[1];
  for (const r of ['address', 'tx', 'multichain', 'security', 'gas']) assert.equal(limit('app/health23/route.ts'), limit(`app/api/v1/${r}/route.ts`), r);
});

test('result URLs are read from the path', () => {
  assert.deepEqual(parseResultPath('/address/ethereum/vitalik.eth', 'address'), { chainId: 'ethereum', raw: 'vitalik.eth' });
  assert.deepEqual(parseResultPath('/address/bitcoin/a%20b/', 'address'), { chainId: 'bitcoin', raw: 'a b' });
  assert.equal(parseResultPath('/address', 'address'), null);
  assert.equal(parseResultPath('/address/bitcoin', 'address'), null);
  assert.equal(parseResultPath('/tx/bitcoin/ff', 'address'), null);
  assert.equal(parseResultPath('/address/bitcoin/%E0%A4%A', 'address'), null, 'malformed escape');
  assert.equal(prerenderedPath('/tx/bitcoin/ff'), '/tx');
  assert.equal(prerenderedPath('/tools/unit-converter'), '/tools/unit-converter');
});

test('/api/me is asked at once only where it matters', () => {
  const now = 1_800_000_000_000;
  const out = { s: 'out', at: now - 1000, billing: false } as const;
  for (const p of ['/account', '/pricing', '/de/pricing', '/pt-br/pricing', '/extension/connect', '/watchlist', '/auth/popup-close']) assert.equal(firstCheck(p, out, now), 'now', p);
  assert.equal(firstCheck('/', { s: 'in' }, now), 'now', 'signed-in browsers');
  assert.equal(firstCheck('/', out, now), 'signedOut');
  assert.equal(firstCheck('/', { ...out, at: now - 2 * 3600_000 }, now), 'wait', 'expired');
  assert.equal(firstCheck('/', null, now), 'wait', 'new browser');
  assert.equal(firstCheck('/accounting', null, now), 'wait');
});

test('a traffic spike is reported and logged once, without IPs', () => {
  resetTraffic();
  const logged: unknown[][] = [];
  const warn = console.warn;
  console.warn = (...a: unknown[]) => void logged.push(a);
  try {
    const t0 = 1_800_000_000_000;
    for (let i = 0; i < 50; i++) recordTraffic('Mozilla/5.0 person', t0 + i * 1000);
    assert.equal(trafficStatus(t0 + 60_000).status, 'healthy');
    for (let i = 0; i < 1200; i++) recordTraffic('scraper/1.0', t0 + i * 300);
    assert.equal(trafficStatus(t0 + 360_000).status, 'degraded');
    assert.equal(logged.length, 1);
    assert.match(String(logged[0][0]), /^\[traffic\] \d+ lookup API calls/);
    assert.equal((logged[0][1] as [string, number][])[0][0], 'scraper/1.0');
    assert.equal(recentTraffic(t0 + 60 * 60_000), 0, 'old minutes are forgotten');
    assert.equal(trafficStatus(t0 + 60 * 60_000).status, 'unknown', 'idle');
  } finally {
    console.warn = warn;
    resetTraffic();
  }
});
