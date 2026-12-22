import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getAllPosts } from '@/lib/blog/posts';
import { llmsTxt } from '@/lib/llms';

test('llms.txt lists every article with absolute links', () => {
  const txt = llmsTxt();
  assert.ok(txt.startsWith('# Web3Lens\n\n> '));
  for (const p of getAllPosts()) assert.ok(txt.includes(`/blog/${p.slug})`), p.slug);
  assert.doesNotMatch(txt, /\]\(\/|undefined|NaN/);
});
