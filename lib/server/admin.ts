/**
 * Admin tools: the user list, plan overrides and suspensions. Admins are the signed-in users whose email is the
 * owner's bootstrap address or in ADMIN_EMAILS (comma-separated); everyone else gets a 404, so the routes don't
 * reveal they exist. Every action is audited.
 */
import { and, count, desc, eq, gt, ilike, inArray, isNotNull, or, sql } from 'drizzle-orm';
import { getDb, schema } from '@/lib/db';
import { accountsConfigured } from '@/lib/server/env';
import { currentUser, meFor, planOf } from '@/lib/server/session';

/** The owner's Google account: always an admin, so /admin works before ADMIN_EMAILS is set on a deployment. */
export const BOOTSTRAP_ADMIN_EMAILS = ['geniusanalyser@gmail.com'];

export function adminEmails(): string[] {
  const fromEnv = (process.env.ADMIN_EMAILS ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return [...new Set([...BOOTSTRAP_ADMIN_EMAILS, ...fromEnv])];
}

export const isAdminEmail = (email: string) => adminEmails().includes(email.trim().toLowerCase());

export async function adminCaller(headers: Headers): Promise<{ id: string; email: string } | null> {
  if (!accountsConfigured()) return null;
  const who = await currentUser(headers);
  if (!who) return null;
  return isAdminEmail(who.user.email) ? { id: who.user.id, email: who.user.email } : null;
}

export async function findUser(email: string) {
  const [u] = await getDb().select().from(schema.user).where(sql`lower(${schema.user.email}) = lower(${email.trim()})`).limit(1);
  if (!u) return null;
  const db = getDb();
  const [profile] = await db.select().from(schema.userProfiles).where(eq(schema.userProfiles.userId, u.id)).limit(1);
  const p = await planOf(u);
  const sessions = await db
    .select({ id: schema.session.id, createdAt: schema.session.createdAt, expiresAt: schema.session.expiresAt, userAgent: schema.session.userAgent })
    .from(schema.session)
    .where(and(eq(schema.session.userId, u.id), gt(schema.session.expiresAt, new Date())));
  const actions = await db.select().from(schema.adminActions).where(eq(schema.adminActions.targetUserId, u.id)).orderBy(desc(schema.adminActions.createdAt)).limit(20);
  const me = await meFor(u);
  return {
    user: { id: u.id, email: u.email, name: u.name, createdAt: u.createdAt.toISOString() },
    plan: { plan: p.plan, source: p.source, until: p.until?.toISOString() ?? null, trial: p.trial.status },
    override: profile?.planOverride ? { plan: profile.planOverride, until: profile.overrideUntil?.toISOString() ?? null } : null,
    suspended: !!profile?.suspendedAt,
    subscriptions: p.rows.map((r) => ({ id: r.id, plan: r.plan, status: r.status, endsAt: r.endsAt?.toISOString() ?? null, refunded: !!r.refundedAt })),
    usage: me.usage,
    sessions: sessions.map((s) => ({ id: s.id, createdAt: s.createdAt.toISOString(), expiresAt: s.expiresAt.toISOString(), kind: s.userAgent?.startsWith('Web3Lens extension') ? 'extension' : 'web' })),
    actions: actions.map((a) => ({ action: a.action, detail: a.detail, createdAt: a.createdAt.toISOString() })),
  };
}

export type AdminAction =
  | { action: 'override'; plan: 'free' | 'pro' | 'lifetime'; until: Date | null }
  | { action: 'clearOverride' }
  | { action: 'suspend' }
  | { action: 'unsuspend' }
  | { action: 'revokeSessions' };

export async function applyAdminAction(adminId: string, targetId: string, a: AdminAction): Promise<boolean> {
  const db = getDb();
  const [target] = await db.select({ id: schema.user.id }).from(schema.user).where(eq(schema.user.id, targetId)).limit(1);
  if (!target) return false;
  const p = schema.userProfiles;
  const upsert = (set: Partial<typeof p.$inferInsert>) =>
    db
      .insert(p)
      .values({ userId: targetId, ...set })
      .onConflictDoUpdate({ target: p.userId, set: { ...set, updatedAt: new Date() } });
  switch (a.action) {
    case 'override':
      await upsert({ planOverride: a.plan, overrideUntil: a.until });
      break;
    case 'clearOverride':
      await upsert({ planOverride: null, overrideUntil: null });
      break;
    case 'suspend':
      await upsert({ suspendedAt: new Date() });
      // Suspension also ends every session; the session hook (lib/server/auth.ts) blocks new ones.
      await db.delete(schema.session).where(eq(schema.session.userId, targetId));
      break;
    case 'unsuspend':
      await upsert({ suspendedAt: null });
      break;
    case 'revokeSessions':
      await db.delete(schema.session).where(eq(schema.session.userId, targetId));
      break;
  }
  await db.insert(schema.adminActions).values({ adminUserId: adminId, targetUserId: targetId, action: a.action, detail: 'plan' in a ? { plan: a.plan, until: a.until?.toISOString() ?? null } : {} });
  return true;
}

export const USER_FILTERS = ['all', 'paid', 'granted', 'suspended', 'admins'] as const;
export type UserFilter = (typeof USER_FILTERS)[number];
export const USERS_PAGE_SIZE = 50;

/** Subscriptions that currently pay for Pro (the list's quick view; findUser resolves the exact plan). */
const PAYING = ['active', 'trialing', 'past_due'] as const;

/**
 * One page of users, newest first, searchable by email or name. Each row carries a summary (paid plan, override,
 * suspension, live sessions, saved items); the full picture comes from findUser when a row is opened.
 */
export async function listUsers({ q = '', filter = 'all' as UserFilter, page = 1, now = new Date() } = {}) {
  const db = getDb();
  const u = schema.user;
  const p = schema.userProfiles;
  const term = q.trim().slice(0, 200);
  const conds = [];
  if (term) conds.push(or(ilike(u.email, `%${term}%`), ilike(u.name, `%${term}%`)));
  const paidIds = db
    .select({ id: schema.subscriptions.userId })
    .from(schema.subscriptions)
    .where(and(isNotNull(schema.subscriptions.userId), inArray(schema.subscriptions.status, [...PAYING]), sql`${schema.subscriptions.refundedAt} is null`));
  if (filter === 'paid') conds.push(inArray(u.id, sql`(${paidIds})`));
  if (filter === 'granted') conds.push(and(isNotNull(p.planOverride), or(sql`${p.overrideUntil} is null`, gt(p.overrideUntil, now))));
  if (filter === 'suspended') conds.push(isNotNull(p.suspendedAt));
  if (filter === 'admins') conds.push(inArray(sql`lower(${u.email})`, adminEmails()));
  const where = conds.length ? and(...conds) : undefined;

  const [{ total }] = await db.select({ total: count() }).from(u).leftJoin(p, eq(p.userId, u.id)).where(where);
  const safePage = Math.max(1, Math.min(page, Math.max(1, Math.ceil(total / USERS_PAGE_SIZE))));
  const rows = await db
    .select({ id: u.id, email: u.email, name: u.name, image: u.image, createdAt: u.createdAt, planOverride: p.planOverride, overrideUntil: p.overrideUntil, suspendedAt: p.suspendedAt })
    .from(u)
    .leftJoin(p, eq(p.userId, u.id))
    .where(where)
    .orderBy(desc(u.createdAt), u.id)
    .limit(USERS_PAGE_SIZE)
    .offset((safePage - 1) * USERS_PAGE_SIZE);

  const ids = rows.map((r) => r.id);
  const [subs, sessions, saved] = ids.length
    ? await Promise.all([
        db
          .select({ userId: schema.subscriptions.userId, plan: schema.subscriptions.plan, status: schema.subscriptions.status })
          .from(schema.subscriptions)
          .where(and(inArray(schema.subscriptions.userId, ids), inArray(schema.subscriptions.status, [...PAYING]), sql`${schema.subscriptions.refundedAt} is null`)),
        db
          .select({ userId: schema.session.userId, n: count(), last: sql<Date | string | null>`max(${schema.session.updatedAt})` })
          .from(schema.session)
          .where(and(inArray(schema.session.userId, ids), gt(schema.session.expiresAt, now)))
          .groupBy(schema.session.userId),
        db
          .select({ userId: schema.savedItems.userId, n: count() })
          .from(schema.savedItems)
          .where(and(inArray(schema.savedItems.userId, ids), sql`${schema.savedItems.deletedAt} is null`))
          .groupBy(schema.savedItems.userId),
      ])
    : [[], [], []];
  const admins = new Set(adminEmails());
  const iso = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString() : null);

  return {
    total,
    page: safePage,
    pageSize: USERS_PAGE_SIZE,
    users: rows.map((r) => {
      const overrideLive = !!r.planOverride && (!r.overrideUntil || r.overrideUntil > now);
      const sess = sessions.find((s) => s.userId === r.id);
      return {
        id: r.id,
        email: r.email,
        name: r.name,
        image: r.image,
        createdAt: r.createdAt.toISOString(),
        paid: subs.find((s) => s.userId === r.id)?.plan ?? null,
        override: overrideLive ? { plan: r.planOverride!, until: iso(r.overrideUntil) } : null,
        suspended: !!r.suspendedAt,
        admin: admins.has(r.email.toLowerCase()),
        sessions: Number(sess?.n ?? 0),
        lastActive: iso(sess?.last),
        saved: Number(saved.find((s) => s.userId === r.id)?.n ?? 0),
      };
    }),
  };
}

/** Headline numbers for the top of /admin. */
export async function adminStats(now = new Date()) {
  const db = getDb();
  const weekAgo = new Date(now.getTime() - 7 * 864e5);
  const [[users], [newThisWeek], [paying], [granted], [suspended], [activeSessions]] = await Promise.all([
    db.select({ n: count() }).from(schema.user),
    db.select({ n: count() }).from(schema.user).where(gt(schema.user.createdAt, weekAgo)),
    db
      .select({ n: sql<number>`count(distinct ${schema.subscriptions.userId})` })
      .from(schema.subscriptions)
      .where(and(isNotNull(schema.subscriptions.userId), inArray(schema.subscriptions.status, [...PAYING]), sql`${schema.subscriptions.refundedAt} is null`)),
    db
      .select({ n: count() })
      .from(schema.userProfiles)
      .where(and(isNotNull(schema.userProfiles.planOverride), or(sql`${schema.userProfiles.overrideUntil} is null`, gt(schema.userProfiles.overrideUntil, now)))),
    db.select({ n: count() }).from(schema.userProfiles).where(isNotNull(schema.userProfiles.suspendedAt)),
    db.select({ n: sql<number>`count(distinct ${schema.session.userId})` }).from(schema.session).where(gt(schema.session.expiresAt, now)),
  ]);
  return {
    users: Number(users!.n),
    newThisWeek: Number(newThisWeek!.n),
    paying: Number(paying!.n),
    granted: Number(granted!.n),
    suspended: Number(suspended!.n),
    signedIn: Number(activeSessions!.n),
  };
}
