'use client';

import { useEffect } from 'react';
import { ExplorerLinks } from '@/components/results/ExplorerLinks';
import { ResultActions } from '@/components/results/ResultActions';
import { Badge, ResultHeader } from '@/components/results/ResultHeader';
import { Card, Note } from '@/components/results/ResultSection';
import { ResultError, ResultSkeleton } from '@/components/results/ResultSkeleton';
import { TxLocator } from '@/components/results/TxLocator';
import { TxView } from '@/components/results/TxView';
import { AUTOMATED_NOTE, useAutomatedVisitor, useDocumentTitle, useResultTarget } from '@/components/results/result-hooks';
import { useApi } from '@/components/results/useApi';
import { getChain, type Chain } from '@/lib/chains';
import { explorerLinks } from '@/lib/explorer';
import { shortHash } from '@/lib/format';
import type { TxResult } from '@/lib/lookup-types';
import { checkTxQuery } from '@/lib/validate-query';

/** /tx/<chain>/<hash>: one static file for every transaction; data comes from the CDN-cached /api/v1. */
export function TxPage() {
  const target = useResultTarget('tx');
  if (target === undefined) return <ResultSkeleton label="Loading transaction…" />;
  if (!target) return <ResultError title="Can't look this up" message="This link doesn't contain a chain and a transaction hash." />;
  const check = checkTxQuery(target.chainId, target.raw);
  const chain = getChain(target.chainId);
  if (!check.ok || !chain) return <ResultError title="Can't look this up" message={check.ok ? 'Unknown chain.' : check.error} query={target.raw} />;
  return <TxContent key={`${chain.id}/${check.query}`} chain={chain} raw={target.raw} hash={check.query} label={check.detection.label} />;
}

function TxContent({ chain, raw, hash, label }: { chain: Chain; raw: string; hash: string; label: string }) {
  const automated = useAutomatedVisitor();
  useDocumentTitle(`${chain.name} transaction ${shortHash(hash)}`);
  useEffect(() => {
    if (hash !== raw) window.history.replaceState(null, '', `/tx/${chain.id}/${encodeURIComponent(hash)}`);
  }, [chain.id, hash, raw]);

  return (
    <main className="wrap pt-10 sm:pt-14">
      <ResultHeader
        chainId={chain.id}
        chainName={chain.name}
        kindLabel="Transaction"
        value={hash}
        badges={<Badge>{label}</Badge>}
        actions={<ResultActions query={hash} chainId={chain.id} />}
      />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4">{automated ? <Note>{AUTOMATED_NOTE}</Note> : <TxData chainId={chain.id} hash={hash} />}</div>
        <aside className="min-w-0 space-y-4">
          <Card title="Open in an explorer">
            <ExplorerLinks links={explorerLinks(chain, hash)} />
          </Card>
        </aside>
      </div>
    </main>
  );
}

function TxData({ chainId, hash }: { chainId: string; hash: string }) {
  const state = useApi<TxResult>('tx', { chain: chainId, q: hash });
  if (state.status === 'loading') {
    return (
      <div aria-busy className="h-64 animate-pulse rounded-2xl border border-line bg-ink-2">
        <p className="sr-only">Loading transaction…</p>
      </div>
    );
  }
  if (state.status === 'error') return <Note tone="warn">{state.error}</Note>;
  const result = state.data;
  const notFound = result.tx.status === 'ok' && result.tx.data === null;
  return (
    <>
      <TxView result={result} />
      {result.family === 'evm' && notFound && <TxLocator hash={result.hash} />}
    </>
  );
}
