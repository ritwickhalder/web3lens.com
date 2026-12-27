import { Warning } from '@phosphor-icons/react/dist/ssr';
import { SmartSearch } from '@/components/search/SmartSearch';
import { getChain, getRetiredChain } from '@/lib/chains';

/** The search bar on /search, with a note when the link names a chain that was removed. */
export function SearchHeader({ query = '', chainParam = '' }: { query?: string; chainParam?: string }) {
  const picked = chainParam ? getChain(chainParam) : undefined;
  const retired = chainParam && !picked ? getRetiredChain(chainParam) : undefined;
  return (
    <div className="mx-auto mb-10 max-w-6xl">
      <SmartSearch hidePopular initialQuery={query} initialChainId={picked?.id} />
      {retired && (
        <p className="mt-4 flex items-start gap-2 text-sm font-semibold text-redline">
          <Warning aria-hidden weight="bold" className="mt-0.5 size-4 shrink-0" />
          <span>
            {retired.name} was removed from the chain list on {retired.retiredAt}: {retired.reason}
          </span>
        </p>
      )}
    </div>
  );
}

/** /search without a query. */
export function SearchHome({ chainParam }: { chainParam?: string }) {
  return (
    <main className="wrap pt-10 sm:pt-14">
      <p className="label text-center">Search</p>
      <h1 className="heading mt-3 text-center text-4xl sm:text-5xl">Look up anything, on any chain</h1>
      <div className="mt-8">
        <SearchHeader chainParam={chainParam} />
      </div>
    </main>
  );
}
