'use client';

import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { ResultSkeleton } from '@/components/results/ResultSkeleton';
import { SearchHome } from '@/components/search/SearchHeader';
import { extractQuery } from '@/lib/detect';

const SearchResults = dynamic(() => import('@/components/search/SearchResults').then((m) => m.SearchResults), {
  loading: () => <ResultSkeleton label="Searching…" />,
});

export function SearchPage() {
  const params = useSearchParams();
  const raw = (params.get('q') ?? '').slice(0, 500);
  const chainParam = params.get('chain') ?? '';
  const extracted = extractQuery(raw);
  // Keyed, so a new search starts clean (the search bar takes its initial value from the URL).
  if (!extracted.query.trim()) return <SearchHome key={chainParam} chainParam={chainParam} />;
  return <SearchResults key={`${raw}|${chainParam}`} extracted={extracted} chainParam={chainParam} />;
}
