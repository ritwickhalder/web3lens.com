# Promo Popup — seasonal sale campaigns

One small first-visit sale card, shared by all eight sites (Edit Page, Super Session Manager,
Web Archive Viewer, Web Developer Tools, CentPage, SummaryTube, GetWebsiteInfo, Web3Lens).

| File | Role |
|---|---|
| `lib/promo.ts` | The campaigns list: code, % off, start/end (UTC), theme, wording. **The only file to edit for a new sale.** |
| `components/PromoPopup.tsx` | The card: themes `black-friday`, `christmas` (snow), `new-year` (sparkles), `default`. Identical on every site. |
| `components/PromoSale.tsx` | Per-site rules: who sees it (signed out + Free only; never paid, never while the plan is unknown) and on which pages. |
| Pricing allowlist (`lib/discounts.ts`, `lib/uninstall-feedback/config.ts`, `config/checkout-discounts.ts`, `lib/checkout-discounts.ts`, `components/features/PricingTiers.tsx`) | Forwards `?discount=CODE` to Paddle only while its campaign is live. |

Behaviour: shown once per browser per campaign (`localStorage` key `promo-popup-seen:<id>`),
~1.2 s after load, bottom-right (full width on phones). The button opens
`/pricing?discount=CODE` (localized where the site has translated pricing). Outside its dates a
campaign neither shows nor reaches checkout, so sales start and stop without a deploy.
On GetWebsiteInfo and Web3Lens nothing shows until Pro can be bought there (Paddle settings on the deployment).

## Running the next sale

1. In Paddle → Catalog → Discounts, create the code (same % off, enabled for **every** plan's
   price including Lifetime / one-time, expiring at the campaign's end).
2. Paste this prompt into Claude Code with all eight repos attached:

> **Add a Promo Popup campaign to all my sites** (see `docs/PROMO-POPUP.md`).
> Occasion: **Christmas 2026**. Code: **XMAS25**. Discount: **25%** off every plan.
> Runs: **20 Dec 2026 00:00 UTC** to **26 Dec 2026 23:59:59 UTC**. Theme: **christmas**
> (if a new theme fits the occasion better, add it to `PromoPopup.tsx` the same way the others are
> built — colour variables plus optional decoration — and keep the file identical on every site).
> Eyebrow: "Christmas Sale". One-line description: "*your text, or write one*".
> Add the entry to `PROMO_CAMPAIGNS` in each repo's `lib/promo.ts` (keep the existing ones),
> run each repo's type-check and tests, screenshot the popup, then commit and push to a feature
> branch. Don't push to `main` until I say so.

Overlapping campaigns: the first listed wins. Old campaigns can stay in the list (they are
inert once ended) or be removed after their end date.
