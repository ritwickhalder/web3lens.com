/**
 * Numbers for the public /stats23 page and GET /api/stats23, which https://ritwick.com/stats23 adds up with the
 * owner's other sites. Read-only aggregates: no emails, addresses, chains or searches. Plans follow the same rules as
 * the product (lib/server/membership.ts). lib/stats23-core.ts (IST days, sign-up windows, the payload's shape) is
 * shared byte for byte with the other sites.
 */
import { count, gte, max, sql } from 'drizzle-orm';
import { getDb, schema } from '@/lib/db';
import { effectivePlan, planFor, TRIAL_DAYS, trialActive, trialKey, type SubscriptionRow } from '@/lib/server/membership';
import { cachedStatsLoader, countWithin, DAY_MS, signupStats, type StatsPageData } from '@/lib/stats23-core';

/** A failed optional query shows as "—" instead of taking the page down (its table may not be migrated yet). */
async function optional<T>(what: string, load: () => Promise<T>): Promise<T | null> {
  try {
    return await load();
  } catch (e) {
    console.warn(`[stats23] ${what} failed:`, e instanceof Error ? e.message : e);
    return null;
  }
}

export async function fetchStats23(now = new Date()): Promise<StatsPageData> {
  const db = getDb();
  const { user, session, subscriptions, trialClaims, userProfiles, checkoutIntents, uninstallFeedback } = schema;
  const ms = now.getTime();
  const since = (days: number) => new Date(ms - days * DAY_MS);
  /** Rows of the last 7 and 30 days. */
  const windows = (what: string, table: typeof checkoutIntents | typeof uninstallFeedback) =>
    optional(what, async () => {
      const [r] = await db
        .select({ d7: sql<number>`count(*) filter (where ${table.createdAt} >= ${since(7).toISOString()}::timestamptz)`.mapWith(Number), d30: count() })
        .from(table)
        .where(gte(table.createdAt, since(30)));
      return r!;
    });

  const [users, subs, profiles, trials, sessions, checkouts, uninstalls] = await Promise.all([
    db.select({ id: user.id, email: user.email, createdAt: user.createdAt }).from(user),
    db.select().from(subscriptions),
    db.select({ userId: userProfiles.userId, plan: userProfiles.planOverride, until: userProfiles.overrideUntil }).from(userProfiles),
    db.select().from(trialClaims),
    // A session in use is renewed at most once a day (lib/server/auth.ts), so this is accurate to a day.
    db.select({ userId: session.userId, last: max(session.updatedAt) }).from(session).groupBy(session.userId),
    windows('checkouts', checkoutIntents),
    windows('uninstall answers', uninstallFeedback),
  ]);

  const rowsOf = new Map<string, SubscriptionRow[]>();
  for (const s of subs) if (s.userId) rowsOf.set(s.userId, [...(rowsOf.get(s.userId) ?? []), s]);
  const overrideOf = new Map(profiles.map((p) => [p.userId, p]));
  const trialOf = new Map(trials.map((t) => [t.email, t]));

  // "Paid" is people who pay. A plan given by an admin is its own group, and trial users are on Free underneath.
  const plans = { free: 0, pro: 0, lifetime: 0, granted: 0 };
  let onTrial = 0;
  let converted = 0;
  for (const u of users) {
    const paddle = planFor(rowsOf.get(u.id) ?? [], now);
    const claim = trialOf.get(trialKey(u.email)) ?? null;
    const plan = effectivePlan(paddle, overrideOf.get(u.id) ?? null, now, claim);
    if (plan.source === 'trial' && trialActive(claim, now)) onTrial++;
    if (claim && paddle.plan !== 'free') converted++;
    if (plan.plan === 'free' || plan.source === 'trial') plans.free++;
    else if (paddle.plan !== 'free') plans[paddle.plan]++;
    else plans.granted++;
  }

  const { signups, daily } = signupStats(users.map((u) => u.createdAt.getTime()), ms);
  const seen = sessions.map((s) => s.last?.getTime() ?? NaN);
  const row = (r: { d7: number; d30: number } | null) => ({ d7: r?.d7 ?? null, d30: r?.d30 ?? null });

  return {
    generatedAt: ms,
    totalUsers: users.length,
    paidUsers: plans.pro + plans.lifetime,
    plans: [
      { label: 'Free', value: plans.free, dot: 'slate' },
      { label: 'Pro', value: plans.pro, dot: 'cyan' },
      { label: 'Lifetime', value: plans.lifetime, dot: 'amber' },
      { label: 'Granted', value: plans.granted, dot: 'pink' },
    ],
    signups,
    daily,
    active: { subtitle: 'Signed in on the website or an extension', last7: countWithin(seen, ms, 7), last30: countWithin(seen, ms, 30) },
    highlight: {
      title: 'Pro trial',
      subtitle: `${TRIAL_DAYS}-day free trial`,
      icon: 'sparkles',
      value: onTrial,
      valueLabel: onTrial === 1 ? 'user on trial now' : 'users on trial now',
      rows: [
        { label: 'Trials started, all time', value: trials.length },
        { label: 'Converted to paid', value: converted },
      ],
    },
    activity: {
      title: 'Activity',
      subtitle: 'Checkouts and uninstalls',
      rows: [
        { label: 'Checkouts started', icon: 'card', tone: 'blue', ...row(checkouts) },
        { label: 'Uninstall survey answers', icon: 'logout', tone: 'rose', ...row(uninstalls) },
      ],
    },
  };
}

/** Shared by the page and the JSON route: at most one read of the database a minute per server instance. */
export const loadStats23 = cachedStatsLoader(() => fetchStats23());
