import { NoScriptNote } from '@/components/results/NoScriptNote';
import { TxPage } from '@/components/results/TxPage';
import { pageMetadata } from '@/lib/metadata';

/** Served for every /tx/<chain>/<hash> (rewrite in next.config.ts). Static on purpose: see app/address/page.tsx. */
export const dynamic = 'error';

export const metadata = pageMetadata({
  title: 'Transaction lookup',
  description: 'Status, value, fee and decoded input for a blockchain transaction.',
  path: '/tx',
  noindex: true,
  nofollow: true,
});

export default function Page() {
  return (
    <>
      <NoScriptNote />
      <TxPage />
    </>
  );
}
