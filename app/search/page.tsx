import { Suspense } from 'react';
import { SearchHome } from '@/components/search/SearchHeader';
import { SearchPage } from '@/components/search/SearchPage';
import { pageMetadata } from '@/lib/metadata';

/**
 * One static file for /search and every /search?q=…: detection runs in the browser (see app/address/page.tsx for
 * why). Result URLs get their noindex from next.config.ts, because the file's metadata can't depend on the query.
 */
export const dynamic = 'error';

export const metadata = pageMetadata({
  title: 'Blockchain Search: Address, Tx and Block Lookup',
  description: 'Search any blockchain address, transaction, block or name: Web3Lens detects the format, checks it and links to the right explorer.',
  path: '/search',
});

export default function Page() {
  return (
    <Suspense fallback={<SearchHome />}>
      <SearchPage />
    </Suspense>
  );
}
