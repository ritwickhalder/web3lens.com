import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';
import nextConfig from '../../next.config';
import { pageMetadata } from '../../lib/metadata';

// Googlebot files images without an extension as web pages ("Crawled - currently not indexed"), and wants the
// images named in article markup to be indexable.
test('social images are share.png files, not opengraph-image/twitter-image ones', () => {
  const files = readdirSync('app', { recursive: true }).map(String);
  assert.deepEqual(files.filter((f) => /(opengraph|twitter)-image/.test(f)), []);
  assert.match(JSON.stringify(pageMetadata({ title: 'x', path: '/x' }).openGraph), /"url":"\/share\.png"/);
});

test('no noindex header reaches a social image', async () => {
  const sources = (await nextConfig.headers!()).filter((r) => r.headers.some((h) => h.key === 'X-Robots-Tag')).map((r) => r.source);
  assert.deepEqual(sources, ['/search', '/address/:path*', '/tx/:path*', '/_next/static/:path*', '/stats23']);
});
