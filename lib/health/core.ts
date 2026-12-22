// Health report core, contract v1 (https://ritwick.com/health).
//
// The same file is copied into every product repository (repositories never
// import each other); the canonical copy and the contract are documented in
// ritwick.com docs/health/README.md. Keep the copies identical: change the
// canonical one, then copy it. No dependencies beyond node:crypto, so it runs
// in any Next.js route handler on the Node.js runtime.
//
// What it does:
// - records real usage of each dependency (track / recordUsage) in memory,
//   per server instance, so third-party APIs are judged by the calls the site
//   already makes instead of extra calls made just for monitoring;
// - runs cheap active probes for internal dependencies (a `select 1`);
// - builds one JSON report with a status per component and overall;
// - serves it at GET /api/health?report=1 (plain GET stays a liveness check);
//   a site that sets HEALTH_MONITOR_TOKEN locks it behind that bearer token.
// Error messages are redacted before they are stored, and no setting's value
// is ever reported: only whether it is present.

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export const HEALTH_CONTRACT_VERSION = 1;

export type HealthStatus = "healthy" | "degraded" | "down" | "unused" | "unknown";
export type ComponentKind = "database" | "internal" | "third_party" | "config";
export type CheckMode = "probe" | "usage" | "config";

/** What an active probe may report beyond plain success (a throw is a failure). */
export interface ProbeOutcome {
  status?: "healthy" | "degraded" | "unknown";
  detail?: string;
}

export interface ComponentSpec {
  /** Stable id, e.g. "database", "paddle", "smtp". Usage is recorded under it. */
  id: string;
  name: string;
  kind: ComponentKind;
  /** When this component is down the whole service is down. */
  critical?: boolean;
  /** Setting names this component needs. Missing ones are listed by name, never by value. */
  env?: readonly string[];
  /** Extra "is it configured" test, for settings with alternatives. */
  configured?: () => boolean;
  /** Active check. Keep it cheap and internal: never call a paid third-party API here. */
  probe?: () => Promise<ProbeOutcome | void>;
  /** Probe time limit (default 4 s). */
  timeoutMs?: number;
  /** Latency above which a passing check is "degraded" (default 3 s). */
  slowMs?: number;
  /** One line on what depends on it, shown on the dashboard. */
  description?: string;
}

export interface ComponentReport {
  id: string;
  name: string;
  kind: ComponentKind;
  critical: boolean;
  status: HealthStatus;
  checkMode: CheckMode;
  detail: string;
  description?: string;
  configured: boolean;
  missingEnv: string[];
  lastCheckedAt: string;
  lastUsedAt: string | null;
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  /** This check's latency (probes) or the latest real call's latency (usage). */
  latencyMs: number | null;
  /** Mean latency of the recent real calls. */
  avgLatencyMs: number | null;
  usage: { calls: number; failures: number; consecutiveFailures: number; since: string };
  recentErrors: { at: string; message: string }[];
}

export interface HealthReport {
  version: typeof HEALTH_CONTRACT_VERSION;
  service: string;
  name: string;
  status: Exclude<HealthStatus, "unused">;
  appVersion: string;
  commit: string | null;
  environment: string;
  timestamp: string;
  uptimeSeconds: number;
  instance: { id: string; startedAt: string };
  checkDurationMs: number;
  components: ComponentReport[];
}

// ── Usage tracking (per server instance) ────────────────────────────────────

/** Real calls older than this don't count towards the current status. */
export const USAGE_WINDOW_MS = 30 * 60_000;
/** This many failed calls in a row (and nothing since) means down. */
export const DOWN_AFTER_CONSECUTIVE_FAILURES = 3;
/** This share of failed calls in the window means degraded. */
export const DEGRADED_FAILURE_RATIO = 0.25;
const RECENT_CALLS = 50;
const RECENT_ERRORS = 5;

interface Call {
  at: number;
  ok: boolean;
  ms: number;
}

interface Usage {
  calls: number;
  failures: number;
  consecutiveFailures: number;
  lastUsedAt: number | null;
  lastSuccessAt: number | null;
  lastFailureAt: number | null;
  recent: Call[];
  errors: { at: number; message: string }[];
}

interface HealthGlobal {
  startedAt: number;
  instanceId: string;
  usage: Map<string, Usage>;
}

// On globalThis so every route bundle in one server process shares one record.
const G = globalThis as typeof globalThis & { __healthCoreV1?: HealthGlobal };
const state: HealthGlobal = (G.__healthCoreV1 ??= {
  startedAt: Date.now(),
  instanceId: randomBytes(4).toString("hex"),
  usage: new Map(),
});

function usageOf(id: string): Usage {
  let u = state.usage.get(id);
  if (!u) {
    u = { calls: 0, failures: 0, consecutiveFailures: 0, lastUsedAt: null, lastSuccessAt: null, lastFailureAt: null, recent: [], errors: [] };
    state.usage.set(id, u);
  }
  return u;
}

/** Records one real call to a dependency. Never throws. */
export function recordUsage(id: string, ok: boolean, latencyMs: number, error?: unknown, now = Date.now()): void {
  try {
    const u = usageOf(id);
    u.calls++;
    u.lastUsedAt = now;
    u.recent.push({ at: now, ok, ms: Math.max(0, Math.round(latencyMs)) });
    if (u.recent.length > RECENT_CALLS) u.recent.splice(0, u.recent.length - RECENT_CALLS);
    if (ok) {
      u.lastSuccessAt = now;
      u.consecutiveFailures = 0;
    } else {
      u.failures++;
      u.lastFailureAt = now;
      u.consecutiveFailures++;
      u.errors.push({ at: now, message: redact(error) });
      if (u.errors.length > RECENT_ERRORS) u.errors.splice(0, u.errors.length - RECENT_ERRORS);
    }
  } catch {
    // Monitoring must never break the call it observes.
  }
}

/**
 * Runs `fn` and records its outcome under `id`. The result and any error pass
 * through unchanged. `isFailure` can mark a resolved value as failed (e.g. an
 * HTTP response with a 5xx status).
 */
export async function track<T>(id: string, fn: () => Promise<T>, isFailure?: (value: T) => unknown): Promise<T> {
  const started = Date.now();
  try {
    const value = await fn();
    const failure = isFailure ? safeCall(() => isFailure(value)) : undefined;
    recordUsage(id, !failure, Date.now() - started, failure === true ? "failed" : failure);
    return value;
  } catch (err) {
    recordUsage(id, false, Date.now() - started, err);
    throw err;
  }
}

/**
 * Wraps a route handler so each answer is recorded under `id`: failed when
 * `isFailure(status)` (default: any 5xx), or when the handler throws (the
 * error is rethrown). The handler's signature is kept, so Next.js route
 * exports stay typed: `export const POST = trackRoute("paddle_webhook", handle)`.
 */
export function trackRoute<A extends unknown[]>(
  id: string,
  handler: (...args: A) => Promise<Response> | Response,
  isFailure: (status: number) => boolean = (status) => status >= 500,
): (...args: A) => Promise<Response> {
  return (...args: A) => track(id, async () => handler(...args), (res) => isFailure(res.status) && `HTTP ${res.status}`);
}

/**
 * Records every promise-style `sendMail` of a nodemailer transport under `id`
 * and returns the same transport. Callback-style calls pass through untracked.
 */
export function trackMailer<T extends object>(transport: T, id = "smtp"): T {
  const t = transport as unknown as { sendMail: (...args: unknown[]) => unknown };
  const original = t.sendMail.bind(t);
  t.sendMail = (...args: unknown[]) =>
    typeof args[args.length - 1] === "function" ? original(...args) : track(id, () => Promise.resolve(original(...args)));
  return transport;
}

function safeCall<T>(fn: () => T): T | undefined {
  try {
    return fn();
  } catch {
    return undefined;
  }
}

/** For tests: forget recorded usage. */
export function resetUsage(): void {
  state.usage.clear();
  reportCache = null;
}

// ── Redaction ───────────────────────────────────────────────────────────────

/** A short message that is safe to show: no URLs, addresses, tokens or long ids. */
export function redact(err: unknown): string {
  let msg: string;
  if (err instanceof Error) msg = `${err.name && err.name !== "Error" ? `${err.name}: ` : ""}${err.message}`;
  else if (typeof err === "string") msg = err;
  else if (err && typeof err === "object" && "message" in err) msg = String((err as { message: unknown }).message);
  else msg = err === undefined || err === null ? "failed" : String(err);
  return (
    msg
      .replace(/[a-z][a-z0-9+.-]*:\/\/\S+/gi, "[url]")
      .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[email]")
      .replace(/\b(bearer|basic)\s+\S+/gi, "$1 [secret]")
      .replace(/\b(key|token|secret|password|passwd|pwd|apikey|api_key|auth|signature)(["']?\s*[:=]\s*["']?)[^\s"',;&]+/gi, "$1$2[secret]")
      .replace(/\b(sk|pk|rk|pdl|apify_api|ghp|gho|xox[abp]|eyJ)[\w.-]{8,}/g, "[secret]")
      .replace(/\b[A-Za-z0-9_\-]{32,}\b/g, "[id]")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 160) || "failed"
  );
}

// ── Status rules ────────────────────────────────────────────────────────────

const RANK: Record<HealthStatus, number> = { unused: 0, healthy: 1, unknown: 2, degraded: 3, down: 4 };

/** Status from real calls within the window; "unused" when there were none. */
export function usageStatus(u: Pick<Usage, "recent" | "consecutiveFailures"> | undefined, now: number, slowMs = 3000): { status: HealthStatus; detail: string } {
  const recent = (u?.recent ?? []).filter((c) => now - c.at <= USAGE_WINDOW_MS);
  if (!recent.length) return { status: "unused", detail: "No calls in the last 30 minutes" };
  const failed = recent.filter((c) => !c.ok).length;
  const last = recent[recent.length - 1]!;
  const summary = `${recent.length - failed}/${recent.length} calls succeeded in the last 30 minutes`;
  if (!last.ok && (u?.consecutiveFailures ?? 0) >= DOWN_AFTER_CONSECUTIVE_FAILURES) {
    return { status: "down", detail: `${u!.consecutiveFailures} failed calls in a row` };
  }
  if (!last.ok || failed / recent.length >= DEGRADED_FAILURE_RATIO) return { status: "degraded", detail: summary };
  const ok = recent.filter((c) => c.ok);
  const avg = ok.reduce((s, c) => s + c.ms, 0) / Math.max(1, ok.length);
  if (avg > slowMs) return { status: "degraded", detail: `Slow: ${Math.round(avg)} ms average` };
  return { status: "healthy", detail: summary };
}

/** Overall status: a critical component down takes the service down. */
export function overallStatus(components: Pick<ComponentReport, "status" | "critical">[]): HealthReport["status"] {
  if (components.some((c) => c.critical && c.status === "down")) return "down";
  if (components.some((c) => c.status === "down" || c.status === "degraded")) return "degraded";
  if (components.some((c) => c.status === "healthy")) return "healthy";
  return "unknown";
}

// ── Report ──────────────────────────────────────────────────────────────────

const iso = (t: number | null) => (t === null ? null : new Date(t).toISOString());

async function runProbe(spec: ComponentSpec): Promise<{ status: HealthStatus; detail: string; ms: number; error?: unknown }> {
  const started = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const outcome = await Promise.race([
      spec.probe!(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`timed out after ${spec.timeoutMs ?? 4000} ms`)), spec.timeoutMs ?? 4000);
      }),
    ]);
    const ms = Date.now() - started;
    const status = outcome?.status ?? "healthy";
    if (status === "healthy" && ms > (spec.slowMs ?? 3000)) return { status: "degraded", detail: `Slow: ${ms} ms`, ms };
    return { status, detail: outcome?.detail ?? (status === "healthy" ? "Check passed" : status), ms };
  } catch (err) {
    return { status: "down", detail: redact(err), ms: Date.now() - started, error: err };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function componentReport(spec: ComponentSpec, now: number, env: Record<string, string | undefined>): Promise<ComponentReport> {
  const missingEnv = (spec.env ?? []).filter((name) => !env[name]?.trim());
  const configured = missingEnv.length === 0 && (spec.configured ? Boolean(safeCall(spec.configured)) : true);
  const u = state.usage.get(spec.id);
  const recentOk = u?.recent.filter((c) => c.ok) ?? [];
  const avgLatencyMs = recentOk.length ? Math.round(recentOk.reduce((s, c) => s + c.ms, 0) / recentOk.length) : null;

  let status: HealthStatus;
  let detail: string;
  let checkMode: CheckMode;
  let latencyMs: number | null = u?.recent[u.recent.length - 1]?.ms ?? null;
  const fromUsage = usageStatus(u, now, spec.slowMs);

  if (!configured) {
    checkMode = spec.probe ? "probe" : spec.kind === "config" ? "config" : "usage";
    status = spec.critical ? "down" : "unused";
    detail = missingEnv.length ? `Not configured: ${missingEnv.join(", ")}` : "Not configured";
  } else if (spec.probe) {
    checkMode = "probe";
    const probe = await runProbe(spec);
    latencyMs = probe.ms;
    status = probe.status;
    detail = probe.detail;
    // Real calls failing right now outweigh a passing probe.
    if (fromUsage.status !== "unused" && RANK[fromUsage.status] > RANK[status]) {
      status = fromUsage.status;
      detail = `${detail}; real calls: ${fromUsage.detail}`;
    }
  } else if (spec.kind === "config") {
    checkMode = "config";
    status = "healthy";
    detail = spec.env?.length ? `All ${spec.env.length} settings present` : "Configured";
  } else {
    checkMode = "usage";
    status = fromUsage.status;
    detail = fromUsage.detail;
  }

  return {
    id: spec.id,
    name: spec.name,
    kind: spec.kind,
    critical: Boolean(spec.critical),
    status,
    checkMode,
    detail,
    ...(spec.description ? { description: spec.description } : {}),
    configured,
    missingEnv,
    lastCheckedAt: new Date(now).toISOString(),
    lastUsedAt: iso(u?.lastUsedAt ?? null),
    lastSuccessAt: iso(u?.lastSuccessAt ?? null),
    lastFailureAt: iso(u?.lastFailureAt ?? null),
    latencyMs,
    avgLatencyMs,
    usage: { calls: u?.calls ?? 0, failures: u?.failures ?? 0, consecutiveFailures: u?.consecutiveFailures ?? 0, since: new Date(state.startedAt).toISOString() },
    recentErrors: (u?.errors ?? []).slice().reverse().map((e) => ({ at: new Date(e.at).toISOString(), message: e.message })),
  };
}

export interface ServiceInfo {
  /** Registry id on ritwick.com/health, e.g. "editpage". */
  service: string;
  name: string;
  appVersion: string;
  components: readonly ComponentSpec[];
}

export async function buildHealthReport(info: ServiceInfo, env: Record<string, string | undefined> = process.env): Promise<HealthReport> {
  const started = Date.now();
  const components = await Promise.all(info.components.map((c) => componentReport(c, started, env)));
  return {
    version: HEALTH_CONTRACT_VERSION,
    service: info.service,
    name: info.name,
    status: overallStatus(components),
    appVersion: info.appVersion,
    commit: env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) || null,
    environment: env.VERCEL_ENV || env.NODE_ENV || "unknown",
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.round((Date.now() - state.startedAt) / 1000),
    instance: { id: state.instanceId, startedAt: new Date(state.startedAt).toISOString() },
    checkDurationMs: Date.now() - started,
    components,
  };
}

// ── Auth and the route ──────────────────────────────────────────────────────

/** A HEALTH_MONITOR_TOKEN shorter than this locks the report entirely (a weak token is a mistake, not a lock). */
export const MIN_TOKEN_LENGTH = 32;

const digest = (s: string) => createHash("sha256").update(s).digest();

/**
 * "ok" for a matching bearer token; "absent" when the request carries none;
 * "invalid" for a wrong one, or when the expected token is missing or too short.
 */
export function checkHealthToken(authorization: string | null, expected: string | undefined): "ok" | "absent" | "invalid" {
  const given = authorization?.match(/^Bearer\s+(\S+)\s*$/i)?.[1];
  if (!authorization) return "absent";
  if (!given || !expected || expected.trim().length < MIN_TOKEN_LENGTH) return "invalid";
  return timingSafeEqual(digest(given), digest(expected.trim())) ? "ok" : "invalid";
}

const HEADERS = {
  "Cache-Control": "no-store, max-age=0",
  "X-Robots-Tag": "noindex, nofollow",
  "X-Content-Type-Options": "nosniff",
} as const;

/** One report is reused this long, so repeated requests cost at most one DB probe per instance. */
export const REPORT_CACHE_MS = 10_000;
let reportCache: { at: number; body: Promise<HealthReport> } | null = null;

/**
 * GET /api/health.
 * - Plain GET: a liveness answer that says nothing about dependencies
 *   (`publicBody`, by default `{ ok, service, timestamp }`), as before.
 * - `?report=1` (what ritwick.com/health asks for), or any `Authorization`
 *   header: the full report. It holds no secrets (errors are redacted,
 *   settings are named, never valued), so by default it needs no token. A site
 *   that sets HEALTH_MONITOR_TOKEN locks it: then only
 *   `Authorization: Bearer <token>` gets it, anything else 401.
 */
export async function healthResponse(
  request: Request,
  info: ServiceInfo,
  options: { publicBody?: () => unknown; token?: string; env?: Record<string, string | undefined> } = {},
): Promise<Response> {
  const env = options.env ?? process.env;
  const authorization = request.headers.get("authorization");
  const wantsReport = authorization !== null || new URL(request.url).searchParams.get("report") === "1";
  if (!wantsReport) {
    const body = options.publicBody ? options.publicBody() : { ok: true, service: info.service, timestamp: new Date().toISOString() };
    return Response.json(body, { headers: HEADERS });
  }
  const expected = (options.token ?? env.HEALTH_MONITOR_TOKEN)?.trim();
  if (expected && checkHealthToken(authorization, expected) !== "ok") {
    return Response.json({ error: "unauthorized" }, { status: 401, headers: { ...HEADERS, "WWW-Authenticate": 'Bearer realm="health"' } });
  }
  const now = Date.now();
  if (!reportCache || now - reportCache.at > REPORT_CACHE_MS) {
    const body = buildHealthReport(info, env);
    reportCache = { at: now, body };
    // A failed build is never reused.
    body.catch(() => {
      if (reportCache?.body === body) reportCache = null;
    });
  }
  return Response.json(await reportCache.body, { headers: HEADERS });
}
