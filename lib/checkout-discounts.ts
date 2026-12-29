import { PROMO_CODES, isPromoCodeExpired } from './promo';

/**
 * The code a `/pricing?discount=CODE` link may hand to Paddle: a Promo Popup campaign (lib/promo.ts)
 * that is live now, else null, so an arbitrary query string never reaches the checkout. Every code
 * must also exist in Paddle (Catalog → Discounts). Client-safe.
 */
export function normalizeCheckoutDiscount(raw: unknown, now: number = Date.now()): string | null {
  if (typeof raw !== 'string') return null;
  const code = raw.trim().toUpperCase();
  return PROMO_CODES.includes(code) && !isPromoCodeExpired(code, now) ? code : null;
}
