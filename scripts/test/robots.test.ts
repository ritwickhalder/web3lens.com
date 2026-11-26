import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isCrawlBlocked, ROBOTS_DISALLOW } from '../../lib/robots';

test('robots: live-lookup, API and account paths stay disallowed', () => {
  for (const p of ['/api/', '/address/', '/tx/', '/search?']) assert.ok(ROBOTS_DISALLOW.includes(p), p);
});

test('robots: links into disallowed paths are detected for rel="nofollow"', () => {
  assert.equal(isCrawlBlocked('/address/ethereum/0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48'), true);
  assert.equal(isCrawlBlocked('/tx/bitcoin/a1075db55d416d3ca199f55b6084e2115b9345e16c5cf302fc80e9d5fbf5d48d'), true);
  assert.equal(isCrawlBlocked('/search?q=vitalik.eth'), true);
  assert.equal(isCrawlBlocked('/search'), false);
  assert.equal(isCrawlBlocked('/blog/what-is-a-blockchain-explorer'), false);
  assert.equal(isCrawlBlocked('https://etherscan.io/address/0x0'), false);
  assert.equal(isCrawlBlocked('//evil.example/address/x'), false);
});
