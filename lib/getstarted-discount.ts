/**
 * GETSTARTED: 10% off, applied automatically to every checkout for a plan whose
 * list price is exactly $2.99 USD billed every month. Nothing else gets it:
 * not yearly or other recurring cycles, not one-time (Lifetime / 2-year) prices,
 * not any other amount or currency.
 *
 * Paddle Billing allows one discount per checkout, and Paddle.js takes it as
 * `Paddle.Checkout.open({ discountCode })`, so the code is pre-applied before
 * the checkout opens and the buyer never types it. An explicit offer the buyer
 * arrived with (an allowlisted `?discount=` code: upgrade nudge, promo popup,
 * uninstall offer…) keeps working exactly as before and is the one discount
 * sent; GETSTARTED is never combined with it.
 *
 * Tax: prices stay tax-exclusive. Nothing here sets a tax mode; Paddle works out
 * tax from the buyer's location on the discounted subtotal and adds it on top.
 *
 * Renewals: whether 10% also comes off renewals is the discount's own setting in
 * Paddle (Catalog → Discounts → GETSTARTED: "recurring" / number of periods).
 * Subscription, renewal, cancellation and entitlement code does not change.
 *
 * Web3Lens keeps no list prices in code (the amounts are set in Paddle), so the checkout
 * asks Paddle.js for the price first (lib/client/paddle.ts → factsFromPaddlePrice) and
 * only a price Paddle reports as $2.99 USD / 1 month gets the code.
 *
 * Off switch without a code change: NEXT_PUBLIC_GETSTARTED_DISCOUNT=off (read at build
 * time, so redeploy after setting it), e.g. for a sandbox Paddle account that has no
 * GETSTARTED discount.
 *
 * Client-safe: pure, no server-only imports.
 */

export const GETSTARTED_DISCOUNT_CODE = 'GETSTARTED'
export const GETSTARTED_PERCENT_OFF = 10

/** The one plan shape that qualifies: $2.99 USD, recurring every 1 month. */
export const GETSTARTED_ELIGIBLE_PRICE = {
  unitAmount: 299,
  currency: 'USD',
  interval: 'month',
  frequency: 1,
} as const

export type BillingInterval = 'day' | 'week' | 'month' | 'year'

/** What Paddle charges for a price: list amount in minor units, before tax and discounts. */
export interface CheckoutPriceFacts {
  unitAmount: number
  currency: string
  /** null for a one-time purchase. */
  billingCycle: { interval: BillingInterval; frequency: number } | null
}

/** True only for a recurring price of exactly $2.99 USD every 1 month. */
export function isGetStartedEligible(price: CheckoutPriceFacts | null | undefined): boolean {
  if (!price || !price.billingCycle) return false
  const want = GETSTARTED_ELIGIBLE_PRICE
  return (
    Number.isInteger(price.unitAmount) &&
    price.unitAmount === want.unitAmount &&
    String(price.currency).toUpperCase() === want.currency &&
    price.billingCycle.interval === want.interval &&
    price.billingCycle.frequency === want.frequency
  )
}

/** The auto-discount is on unless NEXT_PUBLIC_GETSTARTED_DISCOUNT is "off" / "false" / "0". */
export function getStartedEnabled(flag: string | undefined = process.env.NEXT_PUBLIC_GETSTARTED_DISCOUNT): boolean {
  const v = String(flag ?? '').trim().toLowerCase()
  return !(v === 'off' || v === 'false' || v === '0')
}

/**
 * The single discount code a checkout opens with, or undefined for none.
 *
 * - An explicit, already-allowlisted code other than GETSTARTED is passed through
 *   unchanged (existing offers keep their behaviour; one discount, no stacking).
 * - Otherwise GETSTARTED, only when the price qualifies (an explicit GETSTARTED
 *   on any other plan is dropped).
 */
export function resolveCheckoutDiscountCode(
  price: CheckoutPriceFacts | null | undefined,
  requestedCode?: string | null,
  enabled: boolean = getStartedEnabled(),
): string | undefined {
  const requested = String(requestedCode ?? '').trim().toUpperCase()
  if (requested && requested !== GETSTARTED_DISCOUNT_CODE) return requested
  return enabled && isGetStartedEligible(price) ? GETSTARTED_DISCOUNT_CODE : undefined
}

/** One charge as Paddle itemises it, in minor units. */
export interface ChargeBreakdown {
  subtotal: number
  discount: number
  /** Subtotal after discount: what tax is worked out on. */
  taxable: number
  tax: number
  total: number
}

/**
 * Expected breakdown of one charge for a tax-exclusive price: the percentage
 * discount comes off the list price, then tax is added on the discounted amount.
 * Used by the tests and `scripts/verify-getstarted-discount.mjs` to check what
 * Paddle shows; Paddle itself does the real calculation.
 */
export function chargeBreakdown(unitAmount: number, percentOff: number, taxRate: number): ChargeBreakdown {
  const discount = Math.round((unitAmount * percentOff) / 100)
  const taxable = unitAmount - discount
  const tax = Math.round(taxable * taxRate)
  return { subtotal: unitAmount, discount, taxable, tax, total: taxable + tax }
}

/**
 * First charge and renewal for a checkout. `discountRecurs` mirrors the Paddle
 * discount's "recurring" setting: when false only the first charge is discounted
 * and renewals are the full list price plus tax.
 */
export function subscriptionCharges(
  price: CheckoutPriceFacts,
  discountCode: string | undefined,
  taxRate: number,
  discountRecurs: boolean,
): { first: ChargeBreakdown; renewal: ChargeBreakdown | null } {
  const pct = discountCode === GETSTARTED_DISCOUNT_CODE ? GETSTARTED_PERCENT_OFF : 0
  return {
    first: chargeBreakdown(price.unitAmount, pct, taxRate),
    renewal: price.billingCycle ? chargeBreakdown(price.unitAmount, discountRecurs ? pct : 0, taxRate) : null,
  }
}

/**
 * Price facts from the price object Paddle.js returns (PricePreview `lineItems[].price`):
 * the list price in its own currency and its billing cycle. Null when the shape is not
 * what Paddle sends, so a bad answer never grants the discount.
 */
export function factsFromPaddlePrice(price: unknown): CheckoutPriceFacts | null {
  if (!price || typeof price !== 'object') return null
  const p = price as {
    unitPrice?: { amount?: unknown; currencyCode?: unknown }
    billingCycle?: { interval?: unknown; frequency?: unknown } | null
  }
  const amount = typeof p.unitPrice?.amount === 'string' && /^\d+$/.test(p.unitPrice.amount) ? Number(p.unitPrice.amount) : NaN
  const currency = p.unitPrice?.currencyCode
  if (!Number.isSafeInteger(amount) || typeof currency !== 'string') return null
  if (p.billingCycle === null) return { unitAmount: amount, currency, billingCycle: null }
  const interval = p.billingCycle?.interval
  const frequency = p.billingCycle?.frequency
  if (interval !== 'day' && interval !== 'week' && interval !== 'month' && interval !== 'year') return null
  if (typeof frequency !== 'number' || !Number.isInteger(frequency) || frequency < 1) return null
  return { unitAmount: amount, currency, billingCycle: { interval, frequency } }
}
