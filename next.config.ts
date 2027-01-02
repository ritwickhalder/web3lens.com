import type { NextConfig } from 'next';
import { PREFIXED_LOCALES } from './lib/i18n/config';

/** Old static-site URLs → new routes. Listed one by one so /google*.html verification files still resolve. */
const LEGACY_PAGES: Record<string, string> = {
  '/index.html': '/',
  '/mobile.html': '/',
  '/directory.html': '/directory',
  '/blockchain-guide.html': '/blockchain-guide',
  '/about.html': '/about',
  '/contact.html': '/contact',
  '/contact.php': '/contact',
  '/terms.html': '/terms',
  '/privacy-policy.html': '/privacy-policy',
  '/bookmark.html': '/bookmark',
  '/sitemap.html': '/site-map',
};

const nextConfig: NextConfig = {
  async redirects() {
    // Canonical host is web3lens.com; www → apex is a Vercel domain redirect, so don't add a host redirect here
    // (an apex → www rule here made the two loop).
    return [
      ...Object.entries(LEGACY_PAGES).map(([source, destination]) => ({ source, destination, permanent: true })),
      // The social images' addresses before January 2027, which Google and shared links still know.
      { source: '/:card(opengraph-image|twitter-image)', destination: '/share.png', permanent: true },
      { source: '/blog/:slug/:card(opengraph-image|twitter-image)', destination: '/blog/:slug/share.png', permanent: true },
    ];
  },

  /**
   * Every result URL is served one prerendered file from the CDN; the browser reads the chain and address from its
   * URL and calls /api/v1. Rendering them per request cost a function call and a full HTML transfer for each of an
   * endless set of URLs that crawlers walk (December 2026 usage spike). scripts/test/static-results.test.ts guards it.
   */
  async rewrites() {
    return [
      { source: '/address/:chain/:address', destination: '/address' },
      { source: '/tx/:chain/:hash', destination: '/tx' },
    ];
  },

  async headers() {
    const noindex = [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }];
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
      // Per-query result URLs (the page itself is the same static file, so this can't come from its metadata).
      { source: '/search', has: [{ type: 'query', key: 'q' }], headers: noindex },
      { source: '/address/:path*', headers: noindex },
      { source: '/tx/:path*', headers: noindex },
      // Build files (JS, CSS, fonts): Googlebot fetches them to render pages, then can list them as "Crawled - currently
      // not indexed". noindex keeps them out; a robots.txt block would break rendering.
      { source: '/_next/static/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex' }] },
      // Public stats page: reachable by URL, but never indexed or cached.
      {
        source: '/stats23',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
          { key: 'Cache-Control', value: 'no-store, max-age=0' },
        ],
      },
      // Translated homepage and /pricing: the response's language, read by search engines with <html lang> and hreflang.
      ...PREFIXED_LOCALES.flatMap((locale) =>
        [`/${locale}`, `/${locale}/pricing`].map((source) => ({ source, headers: [{ key: 'Content-Language', value: locale }] })),
      ),
    ];
  },

  images: {
    formats: ['image/avif', 'image/webp'],
    // 31 days (default 4 hours): the images are files in public/, so optimising them again is paid for nothing.
    // Rename an image when its content changes.
    minimumCacheTTL: 2_678_400,
  },
};

export default nextConfig;
