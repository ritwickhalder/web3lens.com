'use client';

import { usePathname } from 'next/navigation';
import { useSyncExternalStore } from 'react';
import { accountStore } from '@/lib/client/account';
import { billingLive } from '@/lib/client/paddle';
import { localeFromPath, localizePath } from '@/lib/i18n/config';
import { PromoPopup, type SaleAudience } from './PromoPopup';

// Admin, sign-in and hand-off screens are not storefront; /uninstall and /unsubscribe must stay calm.
const HIDDEN_PREFIXES = ['/admin', '/auth', '/extension/connect', '/uninstall', '/unsubscribe', '/stats23'];

/**
 * Promo Popup (seasonal sale, lib/promo.ts) for signed-out visitors and Free accounts only. Pro (trial, subscription,
 * admin grant) and Lifetime accounts never see it; nor does anyone while the account is loading or couldn't be read.
 * Nothing shows until Pro can be bought here (Paddle's public settings), so it switches on together with Pro.
 */
export function PromoSale() {
  const pathname = usePathname() ?? '/';
  const account = useSyncExternalStore(accountStore.subscribe, accountStore.getSnapshot, accountStore.getServerSnapshot);
  if (!billingLive() || HIDDEN_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return null;
  const audience: SaleAudience =
    account.status === 'loading' ? 'pending' : account.status === 'signedOut' || (account.status === 'signedIn' && account.me.plan === 'free') ? 'show' : 'hide';
  return <PromoPopup audience={audience} productName="Web3Lens" pricingPath={localizePath('/pricing', localeFromPath(pathname))} />;
}
