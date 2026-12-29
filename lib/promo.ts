/**
 * Promo Popup: seasonal sale campaigns (Black Friday, Christmas, New Year...).
 *
 * To run a new sale, add one entry to PROMO_CAMPAIGNS. Everything else follows from it:
 * - the popup (components/PromoPopup.tsx) shows the campaign that is live right now, once
 *   per browser per campaign, to signed-out visitors and Free accounts only;
 * - its button opens /pricing?discount=<code>, and the pricing allowlist forwards that code
 *   to Paddle checkout only between startsAt and endsAt, so a sale switches itself on and
 *   off without a deploy.
 *
 * The code must also exist in Paddle → Catalog → Discounts with the same percentage,
 * enabled for every plan's price, expiring at endsAt. Client-safe: no server imports.
 * Keep this file identical across the eight sites (only the campaigns list may differ).
 */
export type PromoTheme = "black-friday" | "christmas" | "new-year" | "default";

export interface PromoCampaign {
  /** Unique per campaign: the "already seen" flag is stored under it. */
  id: string;
  /** Paddle discount code (upper case). */
  code: string;
  percentOff: number;
  /** Inclusive start, ms since epoch (use Date.UTC). */
  startsAt: number;
  /** Exclusive end, ms since epoch (use Date.UTC). */
  endsAt: number;
  theme: PromoTheme;
  /** Small label above the headline, e.g. "Black Friday". The product name is added after it. */
  eyebrow: string;
  /** One line under the "30% off Pro" headline. */
  description: string;
}

export const PROMO_CAMPAIGNS: readonly PromoCampaign[] = [
  {
    id: "black-friday-2026",
    code: "FRIDAY",
    percentOff: 30,
    startsAt: Date.UTC(2026, 10, 27, 0, 0, 0),
    endsAt: Date.UTC(2026, 11, 1, 0, 0, 0), // last moment: 30 Nov 2026 23:59:59 UTC
    theme: "black-friday",
    eyebrow: "Black Friday",
    description: "On every membership plan, for one weekend only. Ends 30 November.",
  },
  {
    id: "new-year-2027",
    code: "HNY2027",
    percentOff: 20,
    startsAt: Date.UTC(2026, 11, 29, 0, 0, 0),
    endsAt: Date.UTC(2027, 0, 6, 0, 0, 0), // last moment: 5 Jan 2027 23:59:59 UTC
    theme: "new-year",
    eyebrow: "Happy New Year Sale",
    description: "Start 2027 with everything in Pro, for less. On every plan, until 5 January.",
  },
];

/** The campaign running at `now`, or null. If two overlap, the first listed wins. */
export function activePromo(now: number = Date.now()): PromoCampaign | null {
  return PROMO_CAMPAIGNS.find((c) => now >= c.startsAt && now < c.endsAt) ?? null;
}

/** Every campaign code, live or not (for discount allowlists). */
export const PROMO_CODES: readonly string[] = PROMO_CAMPAIGNS.map((c) => c.code);

/** True when `code` belongs to a campaign that is not running at `now`: don't forward it to checkout. */
export function isPromoCodeExpired(code: string, now: number = Date.now()): boolean {
  const campaigns = PROMO_CAMPAIGNS.filter((c) => c.code === code);
  return campaigns.length > 0 && !campaigns.some((c) => now >= c.startsAt && now < c.endsAt);
}
