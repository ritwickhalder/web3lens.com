import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildHealthReport,
  checkHealthToken,
  healthResponse,
  overallStatus,
  recordUsage,
  redact,
  resetUsage,
  track,
  trackMailer,
  trackRoute,
  usageStatus,
  type ComponentReport,
  type ComponentSpec,
} from "../../lib/health/core";
import { HEALTH } from "../../lib/health/checks";
import { providerComponent } from "../../lib/providers/http";

// Contract tests for the shared health core (ritwick.com docs/health/README.md).
// The same tests run in every repository that carries a copy of core.ts.

const TOKEN = "t".repeat(40);
const info = (components: ComponentSpec[]) => ({ service: "demo", name: "Demo", appVersion: "1.2.3", components });

test("token check: constant-time match, fail closed", () => {
  assert.equal(checkHealthToken(`Bearer ${TOKEN}`, TOKEN), "ok");
  assert.equal(checkHealthToken(`bearer ${TOKEN}`, TOKEN), "ok");
  assert.equal(checkHealthToken(null, TOKEN), "absent");
  assert.equal(checkHealthToken("Bearer wrong", TOKEN), "invalid");
  assert.equal(checkHealthToken(`Basic ${TOKEN}`, TOKEN), "invalid");
  // No token configured, or one too short to be safe: nothing unlocks the report.
  assert.equal(checkHealthToken(`Bearer ${TOKEN}`, undefined), "invalid");
  assert.equal(checkHealthToken("Bearer short", "short"), "invalid");
});

test("redaction strips urls, addresses and secrets", () => {
  const msg = redact(new Error("GET https://api.example.com/v1?key=abc failed for a@b.co with Bearer sk_live_123456789 token=hunter2 id " + "x".repeat(40)));
  assert.doesNotMatch(msg, /example\.com|a@b\.co|sk_live|hunter2|xxxxxxxx/);
  assert.match(msg, /\[url\]/);
  assert.ok(msg.length <= 160);
  assert.equal(redact(undefined), "failed");
});

test("usage status: unused, healthy, degraded, down", () => {
  const now = Date.now();
  assert.equal(usageStatus(undefined, now).status, "unused");
  const ok = (n: number) => Array.from({ length: n }, (_, i) => ({ at: now - i * 1000, ok: true, ms: 100 }));
  assert.equal(usageStatus({ recent: ok(5), consecutiveFailures: 0 }, now).status, "healthy");
  // Last call failed → degraded; three in a row → down.
  assert.equal(usageStatus({ recent: [...ok(5), { at: now, ok: false, ms: 50 }], consecutiveFailures: 1 }, now).status, "degraded");
  const fails = [1, 2, 3].map(() => ({ at: now, ok: false, ms: 50 }));
  assert.equal(usageStatus({ recent: [...ok(2), ...fails], consecutiveFailures: 3 }, now).status, "down");
  // Old calls fall out of the window.
  assert.equal(usageStatus({ recent: [{ at: now - 31 * 60_000, ok: false, ms: 1 }], consecutiveFailures: 1 }, now).status, "unused");
  // Slow but successful → degraded.
  assert.equal(usageStatus({ recent: [{ at: now, ok: true, ms: 9000 }], consecutiveFailures: 0 }, now, 3000).status, "degraded");
});

test("overall status: critical down is down, anything else failing is degraded", () => {
  assert.equal(overallStatus([{ status: "down", critical: true }, { status: "healthy", critical: false }]), "down");
  assert.equal(overallStatus([{ status: "down", critical: false }, { status: "healthy", critical: true }]), "degraded");
  assert.equal(overallStatus([{ status: "healthy", critical: true }, { status: "unused", critical: false }]), "healthy");
  assert.equal(overallStatus([{ status: "unused", critical: false }]), "unknown");
});

test("track records outcomes and passes results and errors through", async () => {
  resetUsage();
  assert.equal(await track("api", async () => 42), 42);
  await assert.rejects(track("api", async () => Promise.reject(new Error("boom https://x.y/z"))), /boom/);
  await track("api", async () => ({ status: 503 }), (r) => r.status >= 500 && `HTTP ${r.status}`);
  const report = await buildHealthReport(info([{ id: "api", name: "API", kind: "third_party" }]), {});
  const c = report.components[0]!;
  assert.equal(c.usage.calls, 3);
  assert.equal(c.usage.failures, 2);
  assert.equal(c.usage.consecutiveFailures, 2);
  assert.equal(c.status, "degraded");
  assert.equal(c.checkMode, "usage");
  assert.equal(c.recentErrors[0]?.message, "HTTP 503");
  assert.match(c.recentErrors[1]?.message ?? "", /boom \[url\]/);
  assert.ok(c.lastUsedAt && c.lastSuccessAt && c.lastFailureAt);
});

test("trackMailer records promise-style sends and keeps callback ones working", async () => {
  resetUsage();
  let fail = false;
  const transport = trackMailer({
    sendMail(mail: { to: string }, cb?: (err: Error | null) => void) {
      if (cb) return void cb(null);
      return fail ? Promise.reject(new Error(`rejected ${mail.to}`)) : Promise.resolve({ messageId: "1" });
    },
  });
  assert.deepEqual(await transport.sendMail({ to: "a@b.co" }), { messageId: "1" });
  fail = true;
  await assert.rejects(Promise.resolve(transport.sendMail({ to: "a@b.co" })), /rejected/);
  let called = false;
  transport.sendMail({ to: "x" }, () => (called = true));
  assert.ok(called);
  const report = await buildHealthReport(info([{ id: "smtp", name: "SMTP", kind: "third_party" }]), {});
  assert.equal(report.components[0]?.usage.calls, 2);
  assert.equal(report.components[0]?.recentErrors[0]?.message, "rejected [email]");
});

test("trackRoute records answers by status and keeps the handler's result", async () => {
  resetUsage();
  const handler = trackRoute("hook", async (status: number) => new Response(null, { status }), (s) => s >= 400);
  assert.equal((await handler(200)).status, 200);
  assert.equal((await handler(401)).status, 401);
  const thrower = trackRoute("hook", async () => {
    throw new Error("crash");
  });
  await assert.rejects(thrower(), /crash/);
  const c = (await buildHealthReport(info([{ id: "hook", name: "Hook", kind: "internal" }]), {})).components[0]!;
  assert.equal(c.usage.calls, 3);
  assert.equal(c.usage.failures, 2);
  assert.deepEqual(c.recentErrors.map((e) => e.message), ["crash", "HTTP 401"]);
});

test("report: probes, timeouts, config and missing settings by name only", async () => {
  resetUsage();
  const report = await buildHealthReport(
    info([
      { id: "db", name: "DB", kind: "database", critical: true, env: ["DB_URL"], probe: async () => {} },
      { id: "slow", name: "Slow", kind: "internal", probe: () => new Promise((r) => setTimeout(r, 200)), timeoutMs: 20 },
      { id: "cfg", name: "Settings", kind: "config", env: ["A", "B"] },
      { id: "mail", name: "Mail", kind: "third_party", env: ["SMTP_PASSWORD"] },
    ]),
    { DB_URL: "postgres://secret@host/db", A: "1", B: "2", VERCEL_GIT_COMMIT_SHA: "abcdef123456", VERCEL_ENV: "production" },
  );
  const by = Object.fromEntries(report.components.map((c) => [c.id, c])) as Record<"db" | "slow" | "cfg" | "mail", ComponentReport>;
  assert.equal(by.db.status, "healthy");
  assert.equal(by.slow.status, "down");
  assert.match(by.slow.detail, /timed out/);
  assert.equal(by.cfg.status, "healthy");
  assert.equal(by.mail.status, "unused");
  assert.deepEqual(by.mail.missingEnv, ["SMTP_PASSWORD"]);
  assert.equal(report.status, "degraded");
  assert.equal(report.commit, "abcdef1");
  assert.equal(report.environment, "production");
  assert.equal(report.version, 1);
  // No setting value ever appears in the report.
  assert.doesNotMatch(JSON.stringify(report), /postgres:\/\/|secret@/);
});

test("critical dependency missing → service down", async () => {
  resetUsage();
  const report = await buildHealthReport(info([{ id: "db", name: "DB", kind: "database", critical: true, env: ["DB_URL"], probe: async () => {} }]), {});
  assert.equal(report.status, "down");
});

test("real failures outweigh a passing probe", async () => {
  resetUsage();
  for (let i = 0; i < 3; i++) recordUsage("db", false, 10, new Error("connection refused"));
  const report = await buildHealthReport(info([{ id: "db", name: "DB", kind: "database", probe: async () => {} }]), {});
  assert.equal(report.components[0]?.status, "down");
});

test("route: liveness by default, the report on request, a token only when the site sets one", async () => {
  const spec = info([{ id: "db", name: "DB", kind: "database", probe: async () => {} }]);
  const get = (path: string, headers: Record<string, string> = {}) => new Request(`https://x${path}`, { headers });

  resetUsage();
  const pub = await healthResponse(get("/api/health"), spec, { env: {} });
  assert.equal(pub.status, 200);
  assert.equal(pub.headers.get("cache-control"), "no-store, max-age=0");
  const pubBody = (await pub.json()) as Record<string, unknown>;
  assert.equal(pubBody.ok, true);
  assert.equal(pubBody.components, undefined);

  // No token set on the site: the report is open.
  const open = await healthResponse(get("/api/health?report=1"), spec, { env: {} });
  assert.equal(open.status, 200);
  const body = (await open.json()) as { status: string; components: unknown[] };
  assert.equal(body.status, "healthy");
  assert.equal(body.components.length, 1);

  // Token set: locked.
  resetUsage();
  const env = { HEALTH_MONITOR_TOKEN: TOKEN };
  assert.equal((await healthResponse(get("/api/health?report=1"), spec, { env })).status, 401);
  assert.equal((await healthResponse(get("/api/health", { Authorization: "Bearer nope" }), spec, { env })).status, 401);
  // A too-short token locks rather than opens.
  assert.equal((await healthResponse(get("/api/health?report=1", { Authorization: "Bearer short" }), spec, { env: { HEALTH_MONITOR_TOKEN: "short" } })).status, 401);
  const full = await healthResponse(get("/api/health?report=1", { Authorization: `Bearer ${TOKEN}` }), spec, { env });
  assert.equal(full.status, 200);
  assert.equal(((await full.json()) as { components: unknown[] }).components.length, 1);

  const custom = await healthResponse(get("/api/health"), spec, { env, publicBody: () => ({ ok: true, legacy: 1 }) });
  assert.deepEqual(await custom.json(), { ok: true, legacy: 1 });
});

test("route: repeated report requests reuse one report for a few seconds", async () => {
  resetUsage();
  let probes = 0;
  const spec = info([{ id: "db", name: "DB", kind: "database", probe: async () => void probes++ }]);
  for (let i = 0; i < 5; i++) await healthResponse(new Request("https://x/api/health?report=1"), spec, { env: {} });
  assert.equal(probes, 1);
});

test("web3lens health: registry id, unique components, one critical database", () => {
  assert.equal(HEALTH.service, "web3lens");
  const ids = HEALTH.components.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length);
  // Lookups work without a database, so nothing is critical: an outage degrades the site.
  assert.deepEqual(HEALTH.components.filter((c) => c.critical).map((c) => c.id), []);
  // Third-party APIs are judged by real calls only, never probed.
  assert.ok(HEALTH.components.filter((c) => c.kind === "third_party").every((c) => !c.probe));
});

test("web3lens health: without settings nothing is down, and missing settings are named", async () => {
  resetUsage();
  const report = await buildHealthReport(HEALTH, {});
  assert.equal(report.status, "unknown");
  const db = report.components.find((c) => c.id === "database")!;
  assert.deepEqual(db.missingEnv, ["DATABASE_URL"]);
});

test("web3lens health: the route never shows the report without the token", async () => {
  const res = await healthResponse(new Request("https://web3lens.com/api/health"), HEALTH, { env: { HEALTH_MONITOR_TOKEN: "x".repeat(40) } });
  const body = (await res.json()) as Record<string, unknown>;
  assert.deepEqual(Object.keys(body).sort(), ["ok", "service", "timestamp"]);
});

test("web3lens health: provider calls are grouped by source", () => {
  assert.equal(providerComponent("GoPlus"), "security_providers");
  assert.equal(providerComponent("CoinGecko"), "price_providers");
  assert.equal(providerComponent("Ethereum RPC"), "chain_providers");
  assert.equal(providerComponent("Sourcify"), "chain_providers");
});
