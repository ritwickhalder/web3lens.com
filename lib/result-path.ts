/**
 * Reads /address/<chain>/<address> and /tx/<chain>/<hash> from the browser's URL. Every result URL is served the
 * same prerendered file (rewrites in next.config.ts), so the page works out what to show here, not on the server.
 */
export type ResultTarget = { chainId: string; raw: string };

export function parseResultPath(pathname: string, kind: 'address' | 'tx'): ResultTarget | null {
  const [, prefix, chain, value, ...rest] = pathname.replace(/\/$/, '').split('/');
  if (prefix !== kind || !chain || !value || rest.length) return null;
  try {
    return { chainId: decodeURIComponent(chain), raw: decodeURIComponent(value) };
  } catch {
    return null; // malformed % escape
  }
}

/** The path a result URL's HTML was prerendered at (/address/ethereum/0x… → /address); other paths unchanged. */
export function prerenderedPath(pathname: string): string {
  return pathname.replace(/^\/(address|tx)\/.+$/, '/$1');
}
