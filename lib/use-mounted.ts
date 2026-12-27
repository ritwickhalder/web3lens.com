'use client';

import { useSyncExternalStore } from 'react';

const never = () => () => {};

/** False in the prerendered HTML and while hydrating, true after. */
export function useMounted(): boolean {
  return useSyncExternalStore(never, () => true, () => false);
}
