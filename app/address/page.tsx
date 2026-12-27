import { AddressPage } from '@/components/results/AddressPage';
import { NoScriptNote } from '@/components/results/NoScriptNote';
import { pageMetadata } from '@/lib/metadata';

/**
 * Served for every /address/<chain>/<address> (rewrite in next.config.ts). Static on purpose: rendering these on the
 * server let crawlers walk address → transaction → address without end, at one function call and a full HTML
 * transfer per URL. Keep it free of server data, headers() and params.
 */
export const dynamic = 'error';

export const metadata = pageMetadata({
  title: 'Address lookup',
  description: 'Balance, tokens, activity and risk checks for a blockchain address.',
  path: '/address',
  noindex: true,
  nofollow: true,
});

export default function Page() {
  return (
    <>
      <NoScriptNote />
      <AddressPage />
    </>
  );
}
