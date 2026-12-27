/**
 * Build guard for Vercel usage. After `next build`, fails when a page outside the list below is rendered per request:
 * such a page costs a function call and a full HTML transfer for every visit, crawlers included. Result pages did
 * that until December 2026 (800+ GB-hours of function memory in a month). Usually the cause is headers(), cookies()
 * or searchParams in a page or layout; read those in the browser instead.
 *
 *   npm run build && npm run usage:guard
 *   npm run usage:guard -- https://web3lens.com   also checks that the live site serves them from the CDN
 */
import { readFileSync } from 'node:fs';

/** Pages that must run per request, all low-traffic. Add one only when it can't be static. */
const DYNAMIC_PAGES = new Set(['/admin', '/extension/connect', '/health23', '/stats23', '/uninstall', '/unsubscribe']);

const json = (f) => JSON.parse(readFileSync(`.next/${f}`, 'utf8'));
const prerendered = json('prerender-manifest.json');
const isStatic = (r) => r in prerendered.routes || r in prerendered.dynamicRoutes;
const routes = [...new Set(Object.values(json('app-path-routes-manifest.json')))];
// Routes with every path listed in generateStaticParams show up as their paths, not as the pattern.
const covered = (r) => {
  const re = new RegExp(`^${r.replace(/\[[^\]/]+\]/g, '[^/]+')}$`);
  return r.includes('[') && Object.keys(prerendered.routes).some((p) => re.test(p));
};
const bad = routes.filter((r) => !r.startsWith('/api/') && !r.startsWith('/_') && !DYNAMIC_PAGES.has(r) && !isStatic(r) && !covered(r));
if (bad.length) {
  console.error(`Rendered on every request, but should be static:\n${bad.map((r) => `  ${r}`).join('\n')}\nSee scripts/check-static-routes.mjs.`);
  process.exitCode = 1;
} else console.log(`ok: ${routes.length} routes; only /api/* and ${DYNAMIC_PAGES.size} listed pages run per request.`);

const site = process.argv[2];
if (site) {
  const a = '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045';
  await Promise.all(
    ['/', '/explorer', '/pricing', `/search?q=${a}`, `/address/ethereum/${a}`, '/address/bitcoin/1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa', `/tx/ethereum/0x${'ab'.repeat(32)}`].map(async (p) => {
      const cache = async () => (await fetch(site + p)).headers.get('x-vercel-cache');
      // A region's first request may miss; the second must not.
      let c = await cache();
      if (!/HIT|PRERENDER/.test(c ?? '')) c = await cache();
      const ok = /HIT|PRERENDER/.test(c ?? '');
      console.log(`${ok ? 'ok  ' : 'FAIL'} ${p} (${c})`);
      if (!ok) process.exitCode = 1;
    }),
  );
}
