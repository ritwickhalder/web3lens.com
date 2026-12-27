'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { AddressView } from '@/components/results/AddressView';
import { ExplorerLinks } from '@/components/results/ExplorerLinks';
import { MultichainBalances } from '@/components/results/MultichainBalances';
import { QrCode } from '@/components/results/QrCode';
import { ResultActions } from '@/components/results/ResultActions';
import { Badge, ResultHeader } from '@/components/results/ResultHeader';
import { Card, Note } from '@/components/results/ResultSection';
import { ResultError, ResultSkeleton } from '@/components/results/ResultSkeleton';
import { SecurityPanel } from '@/components/results/SecurityPanel';
import { AUTOMATED_NOTE, useAutomatedVisitor, useDocumentTitle, useResultTarget } from '@/components/results/result-hooks';
import { useApi } from '@/components/results/useApi';
import { getChain, type Chain } from '@/lib/chains';
import type { Detection } from '@/lib/detect';
import { explorerLinks } from '@/lib/explorer';
import { shortHash } from '@/lib/format';
import type { AddressResult, Section } from '@/lib/lookup-types';
import { searchUrl } from '@/lib/search-url';
import { checkAddressQuery } from '@/lib/validate-query';

/** /address/<chain>/<address>: one static file for every address; data comes from the CDN-cached /api/v1. */
export function AddressPage() {
  const target = useResultTarget('address');
  if (target === undefined) return <ResultSkeleton label="Loading address…" />;
  if (!target) return <ResultError title="Can't look this up" message="This link doesn't contain a chain and an address." />;
  const check = checkAddressQuery(target.chainId, target.raw);
  const chain = getChain(target.chainId);
  if (!check.ok || !chain) return <ResultError title="Can't look this up" message={check.ok ? 'Unknown chain.' : check.error} query={target.raw} />;
  const props = { chain, raw: target.raw, query: check.query, detection: check.detection };
  // Keyed by the normalised address, so moving to another address starts clean and fixing the URL doesn't refetch.
  const key = `${chain.id}/${check.query}`;
  return check.detection.format === 'ens' ? <EnsAddress key={key} {...props} /> : <AddressContent key={key} {...props} address={check.query} />;
}

type Props = { chain: Chain; raw: string; query: string; detection: Detection };

/** Resolves the name first (one cached on-chain call) so the header shows the real address. */
function EnsAddress(props: Props) {
  const { query } = props;
  const automated = useAutomatedVisitor();
  const state = useApi<{ address: Section<string | null> }>('resolve', { q: query }, !automated);
  if (automated) return <ResultError title="Can't resolve this name right now" message={AUTOMATED_NOTE} query={query} />;
  if (state.status === 'loading') return <ResultSkeleton label={`Resolving ${query}…`} />;
  if (state.status === 'error') return <ResultError title="Can't resolve this name" message={`${query}: ${state.error}`} query={query} />;
  const r = state.data.address;
  if (r.status !== 'ok') return <ResultError title="Can't resolve this name" message={`${query}: ${r.reason}.`} query={query} />;
  if (!r.data) return <ResultError title="No address for this name" message={`${query} has no Ethereum address set (checked on-chain and through its off-chain gateway, if it has one).`} query={query} />;
  return <AddressContent {...props} address={r.data} resolvedFrom={query} />;
}

function AddressContent({ chain, raw, query, detection: d, address: addr, resolvedFrom }: Props & { address: string; resolvedFrom?: string }) {
  const automated = useAutomatedVisitor();
  useDocumentTitle(`${chain.name} address ${shortHash(resolvedFrom ?? addr)}`);
  useEffect(() => {
    // The canonical form of the address (checksummed, trimmed) in the address bar, for sharing.
    if (query !== raw) window.history.replaceState(null, '', `/address/${chain.id}/${encodeURIComponent(query)}`);
  }, [chain.id, query, raw]);
  const otherChains = d.format !== 'evm-address' && d.format !== 'ens' ? d.chains.filter((c) => c !== chain.id) : [];

  return (
    <main className="wrap pt-10 sm:pt-14">
      <ResultHeader
        chainId={chain.id}
        chainName={chain.name}
        kindLabel="Address"
        value={addr}
        sub={
          resolvedFrom || otherChains.length ? (
            <>
              {resolvedFrom && <span className="block">{resolvedFrom} resolves to this address (on-chain ENS).</span>}
              {otherChains.length > 0 && (
                <span className="block">
                  This format also fits{' '}
                  {otherChains.map((c, i) => (
                    <span key={c}>
                      {i > 0 && ', '}
                      <Link prefetch={false} href={searchUrl(addr, c)} className="font-bold text-accent hover:underline">
                        {getChain(c)?.name ?? c}
                      </Link>
                    </span>
                  ))}
                  .
                </span>
              )}
            </>
          ) : undefined
        }
        badges={
          <>
            <Badge>{d.label}</Badge>
            {d.checksum === 'valid' && <Badge tone="good">Checksum valid</Badge>}
          </>
        }
        actions={<ResultActions query={addr} chainId={chain.id} />}
      />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4">
          {automated ? <Note>{AUTOMATED_NOTE}</Note> : <AddressData chainId={chain.id} address={addr} resolvedFrom={resolvedFrom} />}
          {!automated && /^0x[0-9a-fA-F]{40}$/.test(addr) && <MultichainBalances address={addr} current={chain.id} />}
        </div>
        <aside className="min-w-0 space-y-4">
          <Card title="Open in an explorer">
            <ExplorerLinks links={explorerLinks(chain, addr)} />
          </Card>
          {!automated && <SecurityPanel chainId={chain.id} address={addr} />}
          <Card title="QR code">
            <QrCode value={addr} label={`${chain.name} address ${shortHash(addr)}`} />
          </Card>
        </aside>
      </div>
    </main>
  );
}

function AddressData({ chainId, address, resolvedFrom }: { chainId: string; address: string; resolvedFrom?: string }) {
  const state = useApi<AddressResult>('address', { chain: chainId, q: address });
  if (state.status === 'loading') {
    return (
      <div className="space-y-4" aria-busy>
        <p className="sr-only">Loading balances and activity…</p>
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-44 animate-pulse rounded-2xl border border-line bg-ink-2" />
        ))}
      </div>
    );
  }
  if (state.status === 'error') return <Note tone="warn">{state.error}</Note>;
  const result = state.data;
  return <AddressView result={result.family === 'evm' && resolvedFrom ? { ...result, resolvedFrom } : result} />;
}
