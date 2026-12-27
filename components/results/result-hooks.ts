'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { isAutomated } from '@/lib/bots';
import { parseResultPath, type ResultTarget } from '@/lib/result-path';
import { useMounted } from '@/lib/use-mounted';

const never = () => () => {};

/** What the current URL asks for; undefined until hydrated (the prerendered file is the same for every URL). */
export function useResultTarget(kind: 'address' | 'tx'): ResultTarget | null | undefined {
  const mounted = useMounted();
  const pathname = usePathname();
  return mounted ? parseResultPath(pathname, kind) : undefined;
}

/**
 * Tab title for a result. The prerendered file only has a generic one, which Next.js may write again after
 * hydrating, so this puts the result's title back for as long as the result is shown.
 */
export function useDocumentTitle(title: string) {
  useLayoutEffect(() => {
    const wanted = `${title} | Web3Lens`;
    const apply = () => {
      if (document.title !== wanted) document.title = wanted;
    };
    apply();
    const watch = new MutationObserver(apply);
    watch.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => watch.disconnect();
  }, [title]);
}

/**
 * True for crawlers and scripted browsers that run JavaScript: they keep the page and its explorer links, but no
 * lookup is made for them. Following result links would otherwise turn into an endless crawl of function calls.
 */
export function useAutomatedVisitor(): boolean {
  return useSyncExternalStore(never, () => navigator.webdriver === true || isAutomated(navigator.userAgent), () => false);
}

export const AUTOMATED_NOTE = 'Live data loads for visitors in a web browser. The explorer links on this page work for everyone.';

/** A ref and whether its element has come near the viewport yet, for sections that can wait until scrolled to. */
export function useNearViewport<E extends Element>() {
  const ref = useRef<E>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (near || !ref.current) return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setNear(true), { rootMargin: '300px' });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [near]);
  return { ref, near };
}
