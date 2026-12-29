'use client';
/**
 * Paddle's overlay checkout, loaded only when someone clicks Upgrade. The client token and price ids are public by
 * design (NEXT_PUBLIC_*); /api/billing/prepare decides on the server whether this user may buy.
 */
import type { Paddle } from '@paddle/paddle-js';
import { normalizeCheckoutDiscount } from '@/lib/checkout-discounts';
import { accountCall } from '@/lib/client/account';
import { factsFromPaddlePrice, resolveCheckoutDiscountCode, type CheckoutPriceFacts } from '@/lib/getstarted-discount';

export const PADDLE_PUBLIC = {
  token: process.env.NEXT_PUBLIC_PADDLE_CLIENT_TOKEN ?? '',
  environment: process.env.NEXT_PUBLIC_PADDLE_ENV === 'sandbox' ? ('sandbox' as const) : ('production' as const),
};

export const PRICE_IDS = {
  monthly: process.env.NEXT_PUBLIC_PADDLE_PRICE_MONTHLY ?? '',
  yearly: process.env.NEXT_PUBLIC_PADDLE_PRICE_YEARLY ?? '',
  lifetime: process.env.NEXT_PUBLIC_PADDLE_PRICE_LIFETIME ?? '',
};

export const billingLive = () => !!(PADDLE_PUBLIC.token && PRICE_IDS.monthly && PRICE_IDS.yearly && PRICE_IDS.lifetime);

let paddle: Promise<Paddle | undefined> | null = null;

export function loadPaddle() {
  paddle ??= import('@paddle/paddle-js').then(({ initializePaddle }) => initializePaddle({ token: PADDLE_PUBLIC.token, environment: PADDLE_PUBLIC.environment }));
  return paddle;
}

export type PlanChoice = 'monthly' | 'yearly' | 'lifetime';

const factsCache = new Map<string, Promise<CheckoutPriceFacts | null>>();

/**
 * What Paddle says a price is (list amount, currency, billing cycle), asked once per price. Never throws and gives up
 * after a few seconds: the checkout then opens without the GETSTARTED discount rather than not at all.
 */
function paddlePriceFacts(p: Paddle, priceId: string): Promise<CheckoutPriceFacts | null> {
  let facts = factsCache.get(priceId);
  if (!facts) {
    facts = Promise.race([
      p.PricePreview({ items: [{ priceId, quantity: 1 }] }).then((r) => factsFromPaddlePrice(r.data.details.lineItems.find((li) => li.price.id === priceId)?.price)),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
    ]).catch(() => null);
    // A failed lookup is not remembered: the next click asks again.
    void facts.then((f) => {
      if (!f) factsCache.delete(priceId);
    });
    factsCache.set(priceId, facts);
  }
  return facts;
}

/** The live sale code this page was opened with (`?discount=CODE`, from the Promo Popup), or null. */
export const urlDiscount = () => normalizeCheckoutDiscount(new URLSearchParams(window.location.search).get('discount'));

export async function openCheckout(plan: PlanChoice): Promise<void> {
  const prep = await accountCall<{ priceId: string; email: string; customData: Record<string, string> }>('/api/billing/prepare', 'POST', { plan });
  const p = await loadPaddle();
  if (!p) throw new Error('The checkout could not load. Check your connection or ad blocker and try again.');
  // One discount per checkout: a live sale code from the URL, else GETSTARTED (10% off), only when Paddle reports this price as exactly $2.99 USD every month (lib/getstarted-discount.ts).
  const checkoutDiscount = resolveCheckoutDiscountCode(await paddlePriceFacts(p, prep.priceId), urlDiscount());
  p.Checkout.open({
    items: [{ priceId: prep.priceId, quantity: 1 }],
    customer: { email: prep.email },
    customData: prep.customData,
    ...(checkoutDiscount ? { discountCode: checkoutDiscount } : {}),
    settings: { displayMode: 'overlay', theme: document.documentElement.dataset.theme === 'light' ? 'light' : 'dark', successUrl: `${window.location.origin}/account?purchased=1` },
  });
}
