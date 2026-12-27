/**
 * Lookup-API traffic seen by this server instance, to notice a flood before the monthly bill does. In memory only:
 * GET /health23 reports the rate (component `traffic`), and a spike is logged with the busiest user agents, so
 * `[traffic]` in Vercel's logs says who is calling. No IPs, addresses or queries are kept.
 */
const MINUTE = 60_000;
export const TRAFFIC_WINDOW_MIN = 10;
/** Calls per instance in the window that count as a spike: 60 a minute sustained, far above normal use. */
export const TRAFFIC_SPIKE = 600;
const MAX_AGENTS = 50;

type State = { minutes: Map<number, number>; agents: Map<string, number>; loggedAt: number };
// On globalThis so every route bundle in one server process shares one count (as lib/health/core.ts does).
const G = globalThis as typeof globalThis & { __w3lTraffic?: State };
const state: State = (G.__w3lTraffic ??= { minutes: new Map(), agents: new Map(), loggedAt: 0 });

/** Calls in the last ten minutes. */
export function recentTraffic(now = Date.now()): number {
  const oldest = Math.floor(now / MINUTE) - TRAFFIC_WINDOW_MIN + 1;
  let n = 0;
  for (const [minute, calls] of state.minutes) {
    if (minute < oldest) state.minutes.delete(minute);
    else n += calls;
  }
  return n;
}

export function recordTraffic(userAgent: string | null, now = Date.now()): void {
  const minute = Math.floor(now / MINUTE);
  const first = !state.minutes.has(minute);
  state.minutes.set(minute, (state.minutes.get(minute) ?? 0) + 1);
  const agent = (userAgent?.trim() || '(none)').slice(0, 120);
  if (state.agents.has(agent) || state.agents.size < MAX_AGENTS) state.agents.set(agent, (state.agents.get(agent) ?? 0) + 1);
  // Checked once a minute; logged at most once per window.
  if (!first) return;
  const calls = recentTraffic(now);
  if (calls < TRAFFIC_SPIKE) {
    if (now - state.loggedAt >= TRAFFIC_WINDOW_MIN * MINUTE) state.agents.clear();
    return;
  }
  if (now - state.loggedAt < TRAFFIC_WINDOW_MIN * MINUTE) return;
  state.loggedAt = now;
  const top = [...state.agents].sort((a, b) => b[1] - a[1]).slice(0, 3);
  console.warn(`[traffic] ${calls} lookup API calls in ${TRAFFIC_WINDOW_MIN} minutes on this instance`, top);
  state.agents.clear();
}

export function trafficStatus(now = Date.now()): { status: 'healthy' | 'degraded' | 'unknown'; detail: string } {
  const calls = recentTraffic(now);
  // A fresh or idle instance has seen nothing, which says nothing about the others.
  if (!calls) return { status: 'unknown', detail: 'No lookup API calls on this instance yet' };
  const detail = `${calls} lookup API calls in the last ${TRAFFIC_WINDOW_MIN} minutes on this instance`;
  return calls >= TRAFFIC_SPIKE ? { status: 'degraded', detail: `Unusually busy: ${detail}` } : { status: 'healthy', detail };
}

/** For tests. */
export function resetTraffic() {
  state.minutes.clear();
  state.agents.clear();
  state.loggedAt = 0;
}
