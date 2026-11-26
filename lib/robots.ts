/**
 * Paths kept away from crawlers (served by app/robots.ts). Live-lookup pages are each a server render plus provider
 * calls, they are noindex anyway, and they link to each other without end (an address lists its transactions and
 * counterparties). `/search?` blocks result URLs only; the empty /search page stays crawlable. Account pages are
 * private and noindex.
 */
export const ROBOTS_DISALLOW = ['/api/', '/address/', '/tx/', '/search?', '/account', '/auth/', '/extension/connect', '/admin', '/watchlist', '/portfolio'];

/**
 * True for a site-relative link into a disallowed path. Indexable pages (blog posts) mark such links rel="nofollow"
 * so Google stops discovering URLs it may not crawl, which otherwise pile up as "Blocked by robots.txt" in
 * Search Console.
 */
export function isCrawlBlocked(href: string): boolean {
  if (!href.startsWith('/') || href.startsWith('//')) return false;
  return ROBOTS_DISALLOW.some((p) => href.startsWith(p));
}
