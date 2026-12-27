'use client';
/**
 * The website's view of the signed-in account: one shared /api/me fetch for the header, /account and the connect
 * page. Display only: every limit is enforced by the server, whatever this says.
 */
import { limitsFor, PRE_LAUNCH_LIMITS, type Limits, type MeResponse, type Plan } from '@/lib/entitlements';
import { setSavedCap } from '@/lib/saved';

export type AccountState =
  | { status: 'loading' }
  /** Accounts aren't configured on this deployment: hide sign-in entirely. */
  | { status: 'unavailable' }
  | { status: 'signedOut' }
  | { status: 'signedIn'; me: MeResponse };

const LOADING: AccountState = { status: 'loading' };
let state: AccountState = LOADING;
/** From /api/me for signed-out visitors: whether Pro is on sale here. */
let signedOutBilling = false;
let inflight: Promise<void> | null = null;
const listeners = new Set<() => void>();

const emit = (next: AccountState) => {
  state = next;
  // The local saved-items cap follows the plan (signed out = Free); it only limits adding new items.
  setSavedCap(planOfState(next).limits.savedLocal);
  for (const l of listeners) l();
};

/** Plan and limits for display (signed out or loading = Free). The server enforces the real limits. */
export function planOfState(s: AccountState): { plan: Plan; limits: Limits; signedIn: boolean; launched: boolean } {
  if (s.status === 'signedIn') return { plan: s.me.plan, limits: s.me.limits, signedIn: true, launched: s.me.billing };
  // Pro limits start only where Pro can be bought; until /api/me says so, keep the pre-Pro limits.
  const launched = s.status === 'signedOut' && signedOutBilling;
  return { plan: 'free', limits: launched ? limitsFor('free') : PRE_LAUNCH_LIMITS, signedIn: false, launched };
}

/**
 * What this browser last learned from /api/me, so that most page views need no function call. `in`: ask right away.
 * `out`: trust it for an hour. Only a display hint: the server checks the session on every account call.
 */
const HINT_KEY = 'w3l:session';
const SIGNED_OUT_TTL_MS = 60 * 60_000;
const FIRST_CHECK_DELAY_MS = 4000;
type Hint = { s: 'in' } | { s: 'out'; at: number; billing: boolean };

function readHint(): Hint | null {
  try {
    return JSON.parse(localStorage.getItem(HINT_KEY) ?? 'null') as Hint | null;
  } catch {
    return null;
  }
}

function writeHint(hint: Hint) {
  try {
    localStorage.setItem(HINT_KEY, JSON.stringify(hint));
  } catch {
    /* storage blocked: every page asks again */
  }
}

/** Pages about the account itself always ask the server at once. */
const ACCOUNT_PAGES = /^\/(?:account|auth|admin|extension\/connect|watchlist|portfolio|(?:[a-z]{2}(?:-[a-z]{2})?\/)?pricing)(?:\/|$)/i;

export type FirstCheck = 'now' | 'signedOut' | 'wait';

/** When a page view should ask /api/me: at once, not at all (known signed out), or once someone is there. */
export function firstCheck(pathname: string, hint: Hint | null, now = Date.now()): FirstCheck {
  if (ACCOUNT_PAGES.test(pathname) || hint?.s === 'in') return 'now';
  if (hint?.s === 'out' && now - hint.at >= 0 && now - hint.at < SIGNED_OUT_TTL_MS) return 'signedOut';
  return 'wait';
}

let started = false;
function firstLoad() {
  if (started) return;
  started = true;
  const hint = readHint();
  const plan = firstCheck(window.location.pathname, hint);
  if (plan === 'now') return void refreshAccount();
  if (plan === 'signedOut') {
    signedOutBilling = hint?.s === 'out' && hint.billing === true;
    return queueMicrotask(() => state.status === 'loading' && emit({ status: 'signedOut' }));
  }
  // Unknown browser: ask on the first sign of a person, or after a few seconds. Crawlers that run JavaScript load
  // each page as a new visitor and leave, and used to cost one function call per page.
  const events = ['pointermove', 'pointerdown', 'keydown', 'scroll', 'touchstart'] as const;
  const go = () => {
    window.clearTimeout(timer);
    for (const e of events) window.removeEventListener(e, go);
    if (state.status === 'loading') void refreshAccount();
  };
  const timer = window.setTimeout(go, FIRST_CHECK_DELAY_MS);
  for (const e of events) window.addEventListener(e, go, { passive: true });
}

export function refreshAccount(): Promise<void> {
  inflight ??= fetch('/api/me', { cache: 'no-store', credentials: 'same-origin' })
    .then((r) => (r.ok ? r.json() : null))
    .then((b: (MeResponse & { accounts?: boolean }) | { signedIn: false; accounts?: boolean } | null) => {
      if (!b || b.accounts === false) emit({ status: 'unavailable' });
      else if (b.signedIn) {
        writeHint({ s: 'in' });
        emit({ status: 'signedIn', me: b as MeResponse });
      }
      else {
        signedOutBilling = (b as { billing?: boolean }).billing === true;
        writeHint({ s: 'out', at: Date.now(), billing: signedOutBilling });
        emit({ status: 'signedOut' });
      }
    })
    .catch(() => emit(state.status === 'loading' ? { status: 'unavailable' } : state))
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

export const accountStore = {
  subscribe(l: () => void) {
    listeners.add(l);
    if (state.status === 'loading') firstLoad();
    return () => listeners.delete(l);
  },
  getSnapshot: () => state,
  getServerSnapshot: (): AccountState => LOADING,
};

/** Better Auth's client loads only when someone signs in or out, not with every page. */
const loadAuthClient = () => import('better-auth/react').then((m) => m.createAuthClient());

/** Message the popup's landing page (/auth/popup-close) posts to the page that opened it. */
export const POPUP_MESSAGE = 'w3l-auth';

/**
 * Google sign-in in a popup so the page stays put; a blocked popup falls back to a full-page redirect that returns
 * to `returnTo`. Resolves true once signed in.
 */
export async function signInWithGoogle(returnTo: string): Promise<boolean> {
  const w = 500;
  const h = 640;
  const left = Math.max(0, window.screenX + (window.outerWidth - w) / 2);
  const top = Math.max(0, window.screenY + (window.outerHeight - h) / 2.5);
  // The page that Google returns to must ask the server, whatever this browser remembered.
  writeHint({ s: 'in' });
  // Opened synchronously inside the click: popup blockers only allow that.
  const popup = window.open('', 'w3l-google-sign-in', `width=${w},height=${h},left=${Math.round(left)},top=${Math.round(top)}`);
  const client = await loadAuthClient().catch(() => null);
  if (!client) {
    popup?.close();
    throw new Error('Sign-in is not available right now.');
  }
  if (!popup) {
    await client.signIn.social({ provider: 'google', callbackURL: returnTo, errorCallbackURL: returnTo });
    return false;
  }
  try {
    popup.document.title = 'Sign in with Google';
    popup.document.body.textContent = 'Connecting to Google…';
  } catch {
    /* a reused popup may be on another origin */
  }
  const { data, error } = await client.signIn.social({ provider: 'google', callbackURL: '/auth/popup-close', errorCallbackURL: '/auth/popup-close', disableRedirect: true });
  if (error || !data?.url) {
    popup.close();
    throw new Error(error?.message ?? 'Sign-in is not available right now.');
  }
  popup.location.href = data.url;
  popup.focus();
  return new Promise((resolve, reject) => {
    const done = (ok: boolean, err?: string) => {
      window.removeEventListener('message', onMessage);
      window.clearInterval(timer);
      void refreshAccount().then(() => (err ? reject(new Error(err)) : resolve(ok || state.status === 'signedIn')));
    };
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.data?.type !== POPUP_MESSAGE) return;
      done(!!e.data.ok, e.data.ok ? undefined : String(e.data.error || 'Sign-in did not complete. Please try again.'));
    };
    window.addEventListener('message', onMessage);
    // Closed without a message (gave up, or the opener link was lost): check the session once.
    const timer = window.setInterval(() => popup.closed && done(false), 500);
  });
}

export async function signOut(): Promise<void> {
  const client = await loadAuthClient();
  await client.signOut();
  await refreshAccount();
}

/** Same-origin JSON call to an account route; throws the server's message on failure. */
export async function accountCall<T>(path: string, method: 'POST' | 'DELETE' | 'GET' | 'PATCH' | 'PUT', body?: unknown): Promise<T> {
  const r = await fetch(path, {
    method,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await r.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!r.ok) throw new Error(json?.error ?? `Request failed (HTTP ${r.status}).`);
  return json as T;
}
