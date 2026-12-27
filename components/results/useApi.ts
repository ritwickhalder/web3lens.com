'use client';

import { useEffect, useState } from 'react';
import { apiGet } from '@/lib/api-client';

export type Load<T> = { status: 'loading' } | { status: 'error'; error: string } | { status: 'ok'; data: T };

/** One /api/v1 call per path + params; stays "loading" while `enabled` is false. */
export function useApi<T>(path: string, params: Record<string, string>, enabled = true): Load<T> {
  const [state, setState] = useState<Load<T>>({ status: 'loading' });
  const key = JSON.stringify(params);
  useEffect(() => {
    if (!enabled) return;
    const ctrl = new AbortController();
    apiGet<T>(path, JSON.parse(key), ctrl.signal)
      .then((data) => setState({ status: 'ok', data }))
      .catch((e: Error) => e.name !== 'AbortError' && setState({ status: 'error', error: e.message }));
    return () => ctrl.abort();
  }, [path, key, enabled]);
  return state;
}
