/**
 * GETSTARTED auto-discount (lib/getstarted-discount.ts): which plans get it, how it
 * combines with other offers, the charge breakdown, and that every checkout entry
 * point sends the resolved code.   npm test
 */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'

import {
  GETSTARTED_DISCOUNT_CODE,
  chargeBreakdown,
  getStartedEnabled,
  isGetStartedEligible,
  resolveCheckoutDiscountCode,
  subscriptionCharges,
  type CheckoutPriceFacts,
} from '../../lib/getstarted-discount'
import { factsFromPaddlePrice } from '../../lib/getstarted-discount'

/** A price as Paddle.js PricePreview returns it (lineItems[].price). */
const paddlePrice = (amount: string, billingCycle: { interval: string; frequency: number } | null, currencyCode = 'USD') => ({
  id: 'pri_x',
  unitPrice: { amount, currencyCode },
  billingCycle,
  taxMode: 'external',
})
// Web3Lens has no ?discount= offers yet; the resolver would still send one alone.
const OTHER_CODES = ['SOMEOFFER']

const monthly = (unitAmount: number, frequency = 1, currency = 'USD'): CheckoutPriceFacts => ({
  unitAmount,
  currency,
  billingCycle: { interval: 'month', frequency },
})

const m = factsFromPaddlePrice(paddlePrice('299', { interval: 'month', frequency: 1 }))
const others = [
  factsFromPaddlePrice(paddlePrice('2400', { interval: 'year', frequency: 1 })),
  factsFromPaddlePrice(paddlePrice('4800', null)),
  factsFromPaddlePrice(paddlePrice('399', { interval: 'month', frequency: 1 })),
  factsFromPaddlePrice(paddlePrice('299', { interval: 'month', frequency: 3 })),
]

describe('GETSTARTED eligibility', () => {
  it('only a recurring $2.99 USD every-1-month price qualifies', () => {
    assert.equal(isGetStartedEligible(monthly(299)), true)
    assert.equal(isGetStartedEligible(monthly(299, 3)), false) // quarterly
    assert.equal(isGetStartedEligible(monthly(399)), false)
    assert.equal(isGetStartedEligible(monthly(298)), false)
    assert.equal(isGetStartedEligible(monthly(299, 1, 'EUR')), false)
    assert.equal(isGetStartedEligible({ unitAmount: 299, currency: 'USD', billingCycle: { interval: 'year', frequency: 1 } }), false)
    assert.equal(isGetStartedEligible({ unitAmount: 299, currency: 'USD', billingCycle: null }), false) // one-time
    assert.equal(isGetStartedEligible(null), false)
    assert.equal(isGetStartedEligible(undefined), false)
  })

  it("this site's plans: the $2.99 monthly plan yes; every other price no", () => {
    // Web3Lens reads the price from Paddle at checkout (lib/client/paddle.ts).
    assert.deepEqual(factsFromPaddlePrice(paddlePrice('299', { interval: 'month', frequency: 1 })), monthly(299))
    assert.equal(isGetStartedEligible(factsFromPaddlePrice(paddlePrice('299', { interval: 'month', frequency: 1 }))), true)
    assert.equal(isGetStartedEligible(factsFromPaddlePrice(paddlePrice('299', { interval: 'month', frequency: 1 }, 'EUR'))), false)
    assert.equal(isGetStartedEligible(factsFromPaddlePrice(paddlePrice('2400', { interval: 'year', frequency: 1 }))), false)
    assert.equal(isGetStartedEligible(factsFromPaddlePrice(paddlePrice('4800', null))), false)
    assert.deepEqual(factsFromPaddlePrice(paddlePrice('4800', null)), { unitAmount: 4800, currency: 'USD', billingCycle: null })
    // Anything not shaped like Paddle's answer never grants it.
    for (const bad of [null, undefined, 'x', {}, paddlePrice('2.99', { interval: 'month', frequency: 1 }), paddlePrice('299', { interval: 'monthly', frequency: 1 }),
      paddlePrice('299', { interval: 'month', frequency: 0 }), { unitPrice: { amount: 299, currencyCode: 'USD' }, billingCycle: { interval: 'month', frequency: 1 } }]) {
      assert.equal(factsFromPaddlePrice(bad), null)
    }
  })
})

describe('discount code a checkout opens with', () => {
  it('pre-applies GETSTARTED to the monthly plan when no other offer is present', () => {
    assert.equal(resolveCheckoutDiscountCode(m, null, true), GETSTARTED_DISCOUNT_CODE)
    assert.equal(resolveCheckoutDiscountCode(m, undefined, true), GETSTARTED_DISCOUNT_CODE)
    assert.equal(resolveCheckoutDiscountCode(m, '  ', true), GETSTARTED_DISCOUNT_CODE)
  })

  it('never applies it to other plans or unknown prices, even when asked for by name', () => {
    for (const p of [...others, null]) {
      assert.equal(resolveCheckoutDiscountCode(p, null, true), undefined)
      assert.equal(resolveCheckoutDiscountCode(p, 'getstarted', true), undefined)
    }
  })

  it('an existing offer is sent alone, on every plan, unchanged (one discount, no stacking)', () => {
    for (const p of [m, ...others]) {
      for (const code of OTHER_CODES) assert.equal(resolveCheckoutDiscountCode(p, code, true), code)
    }
  })

  it('the checkout asks Paddle for the price and passes no URL-supplied code', () => {
    const src = readFileSync(path.join(__dirname, '../../lib/client/paddle.ts'), 'utf8')
    assert.match(src, /resolveCheckoutDiscountCode\(await paddlePriceFacts\(p, prep\.priceId\), null\)/)
    assert.match(src, /\.\.\.\(checkoutDiscount \? \{ discountCode: checkoutDiscount \} : \{\}\)/)
  })

  it('switched off by NEXT_PUBLIC_GETSTARTED_DISCOUNT=off; other offers still pass', () => {
    assert.equal(getStartedEnabled(undefined), true)
    assert.equal(getStartedEnabled(''), true)
    assert.equal(getStartedEnabled('on'), true)
    assert.equal(getStartedEnabled('off'), false)
    assert.equal(getStartedEnabled('FALSE'), false)
    assert.equal(getStartedEnabled('0'), false)
    assert.equal(resolveCheckoutDiscountCode(m, null, false), undefined)
    for (const code of OTHER_CODES) assert.equal(resolveCheckoutDiscountCode(m, code, false), code)
  })
})

describe('charge breakdown (tax-exclusive: discount first, tax on top)', () => {
  it('first charge: $2.99 - $0.30 = $2.69, tax added on $2.69', () => {
    assert.deepEqual(chargeBreakdown(299, 10, 0), { subtotal: 299, discount: 30, taxable: 269, tax: 0, total: 269 })
    assert.deepEqual(chargeBreakdown(299, 10, 0.2), { subtotal: 299, discount: 30, taxable: 269, tax: 54, total: 323 })
    assert.deepEqual(chargeBreakdown(299, 10, 0.0825), { subtotal: 299, discount: 30, taxable: 269, tax: 22, total: 291 })
  })

  it('renewal: discounted only if the Paddle discount is recurring, list price + tax otherwise', () => {
    const code = resolveCheckoutDiscountCode(m, null, true)
    assert.deepEqual(subscriptionCharges(m!, code, 0.2, true).renewal, chargeBreakdown(299, 10, 0.2))
    assert.deepEqual(subscriptionCharges(m!, code, 0.2, false), {
      first: { subtotal: 299, discount: 30, taxable: 269, tax: 54, total: 323 },
      renewal: { subtotal: 299, discount: 0, taxable: 299, tax: 60, total: 359 },
    })
  })

  it('other plans are charged in full, first and renewal', () => {
    for (const p of others) {
      if (!p) continue
      const c = subscriptionCharges(p, resolveCheckoutDiscountCode(p, null, true), 0.2, true)
      assert.deepEqual(c.first, chargeBreakdown(p.unitAmount, 0, 0.2))
      assert.deepEqual(c.renewal, p.billingCycle ? chargeBreakdown(p.unitAmount, 0, 0.2) : null)
    }
  })
})

describe('every checkout entry point uses the resolver', () => {
  const root = path.resolve(__dirname, '../..')
  const skip = new Set(['node_modules', '.next', 'dist', '.git', 'public'])
  const files: string[] = []
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      if (skip.has(name)) continue
      const p = path.join(dir, name)
      if (statSync(p).isDirectory()) walk(p)
      else if (/\.(tsx?|jsx?|mjs)$/.test(name) && !/\.test\./.test(name)) files.push(p)
    }
  }
  for (const d of ['app', 'components', 'lib']) walk(path.join(root, d))
  const opening = files.filter((f) => readFileSync(f, 'utf8').includes('Checkout.open('))

  it('finds the Paddle.Checkout.open calls', () => {
    assert.ok(opening.length > 0)
  })

  it('each one sends the resolved code, never a raw discount, and sets no tax mode', () => {
    for (const f of opening) {
      const src = readFileSync(f, 'utf8')
      assert.ok(src.includes('resolveCheckoutDiscountCode('), f)
      assert.doesNotMatch(src, /\.\.\.\(discountCode \? \{ discountCode \}/, f)
      assert.doesNotMatch(src, /taxMode|tax_mode|taxInclusive/i, f)
    }
  })
})
