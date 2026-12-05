/**
 * The owner's "new sale" email: one per new purchase (a first subscription payment or a lifetime purchase; renewals
 * are not emailed), sent from the Paddle webhook to PAYMENT_NOTIFY_TO. The same env name and default inbox are used
 * by all of the owner's sites.
 *
 * Never missed: the payment_notifications row is claimed before SMTP, a failed or skipped send is retried by the next
 * webhook for the same transaction and by the daily email cron (resendUnsentPaymentNotifications), and if the table
 * can't be written at all the email is still sent, untracked (a possible duplicate beats a missed sale).
 */
import { and, countDistinct, eq, gte, inArray, lt, or, sql } from 'drizzle-orm';
import { SITE } from '@/config/site';
import { escapeHtml, headerSafe } from '@/lib/contact';
import { getDb, schema } from '@/lib/db';
import { serverEnv } from '@/lib/server/env';
import { mailer, mailSender } from '@/lib/server/mailer';
import { planOfPrice, type Catalog, type PaddleEvent } from '@/lib/server/paddle';

/** Owner's billing inbox. The same default and env name (PAYMENT_NOTIFY_TO) in every one of the owner's sites. */
export const DEFAULT_PAYMENT_NOTIFY_TO = 'centpagecom@gmail.com';

/**
 * PAYMENT_NOTIFY_TO (comma separated), else the owner's billing inbox. Invalid entries are dropped and an unusable
 * value falls back to the default, so a typo in Vercel can never mean "send to nobody".
 */
export function paymentNotifyRecipients(): string[] {
  const configured = (process.env.PAYMENT_NOTIFY_TO ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s));
  return configured.length ? [...new Set(configured)] : [DEFAULT_PAYMENT_NOTIFY_TO];
}

export interface NewPurchase {
  paddleId: string;
  userId: string | null;
  customerId: string | null;
  plan: 'monthly' | 'yearly' | 'lifetime';
  amount: string | null;
  occurredAt: Date;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

// Paddle totals are in the currency's minor unit; these have none.
const ZERO_DECIMAL = new Set(['JPY', 'KRW']);

function formatAmount(total: unknown, currency: unknown): string | null {
  const n = Number(str(total) ?? total);
  const cur = str(currency);
  if (!Number.isFinite(n) || !cur) return null;
  return `${(ZERO_DECIMAL.has(cur) ? n : n / 100).toFixed(ZERO_DECIMAL.has(cur) ? 0 : 2)} ${cur}`;
}

/**
 * The new purchase in a verified Paddle event, or null: only `transaction.completed` for one of our prices, and
 * only a checkout (origin web/api), so renewals and mid-cycle plan changes don't send a "new sale" email.
 */
export function newPurchaseOf(event: PaddleEvent, catalog: Catalog): NewPurchase | null {
  if (event.event_type !== 'transaction.completed') return null;
  const d = event.data;
  const id = str(d.id);
  if (!id) return null;
  const origin = str(d.origin);
  if (origin ? origin !== 'web' && origin !== 'api' : !!d.subscription_id) return null;
  let plan: NewPurchase['plan'] | null = null;
  for (const i of Array.isArray(d.items) ? (d.items as { price?: { id?: unknown }; price_id?: unknown }[]) : []) {
    plan = planOfPrice(catalog, i?.price?.id ?? i?.price_id);
    if (plan) break;
  }
  if (!plan) return null;
  const userId = str((d.custom_data as { userId?: unknown } | null)?.userId);
  return {
    paddleId: id,
    userId: userId && userId.length <= 64 ? userId : null,
    customerId: str(d.customer_id),
    plan,
    amount: formatAmount(d.details?.totals?.grand_total ?? d.details?.totals?.total, d.currency_code),
    occurredAt: new Date(event.occurred_at),
  };
}

const PLAN_LABEL: Record<NewPurchase['plan'], string> = { monthly: 'Pro Monthly', yearly: 'Pro Yearly', lifetime: 'Lifetime' };

type DeliverResult = { status: 'sent' } | { status: 'skipped' } | { status: 'failed'; error: string };

/** Renders and sends the email. Never throws. */
async function deliver(p: NewPurchase): Promise<DeliverResult> {
  const t = mailer();
  if (!t) {
    console.warn('[payment-notify] SMTP not configured; owner email skipped');
    return { status: 'skipped' };
  }
  try {
    let buyer: { name: string; email: string; createdAt: Date } | null = null;
    let payingUsers: number | null = null;
    if (serverEnv.databaseUrl) {
      // Extra context only: a failed lookup must not stop the email.
      try {
        if (p.userId) {
          const [u] = await getDb()
            .select({ name: schema.user.name, email: schema.user.email, createdAt: schema.user.createdAt })
            .from(schema.user)
            .where(eq(schema.user.id, p.userId))
            .limit(1);
          buyer = u ?? null;
        }
        const s = schema.subscriptions;
        const [c] = await getDb()
          .select({ n: countDistinct(s.userId) })
          .from(s)
          .where(and(inArray(s.status, ['active', 'trialing', 'past_due']), sql`${s.refundedAt} is null`));
        payingUsers = c?.n ?? null;
      } catch (e) {
        console.warn('[payment-notify] lookup failed', e instanceof Error ? e.message : e);
      }
    }
    const label = PLAN_LABEL[p.plan];
    const who = buyer ? `${buyer.name} <${buyer.email}>` : 'No Web3Lens account matched (check custom_data in Paddle)';
    const lines: [string, string][] = [
      ['Plan', label],
      ['Amount', p.amount ?? 'unknown'],
      ['Customer', who],
      ...(buyer ? ([['Joined', buyer.createdAt.toISOString().slice(0, 10)]] as [string, string][]) : []),
      ['Paid at', p.occurredAt.toISOString()],
      ...(payingUsers !== null ? ([['Paying users now', String(payingUsers)]] as [string, string][]) : []),
      ['Paddle transaction', p.paddleId],
      ...(p.customerId ? ([['Paddle customer', p.customerId]] as [string, string][]) : []),
    ];
    const subject = headerSafe(`New Web3Lens sale: ${label}${p.amount ? `, ${p.amount}` : ''}`).slice(0, 200);
    const text = [`A new purchase on ${SITE.name}.`, '', ...lines.map(([k, v]) => `${k}: ${v}`), '', `Admin: ${SITE.url}/admin`].join('\n');
    const html =
      `<p>A new purchase on ${escapeHtml(SITE.name)}.</p><table cellpadding="4">` +
      lines.map(([k, v]) => `<tr><td><b>${escapeHtml(k)}</b></td><td>${escapeHtml(v)}</td></tr>`).join('') +
      `</table><p><a href="${SITE.url}/admin">Open admin</a></p>`;
    await t.sendMail({ from: `${SITE.name} <${mailSender()}>`, to: paymentNotifyRecipients().join(', '), subject, text, html });
    return { status: 'sent' };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    console.error('[payment-notify] SMTP send failed', error);
    return { status: 'failed', error };
  }
}

const pn = schema.paymentNotifications;

/** Sends for a claimed row and records the outcome on it, so the resend cron can pick up failures. */
async function sendClaimed(p: NewPurchase): Promise<'sent' | 'failed' | 'skipped'> {
  const r = await deliver(p);
  await getDb()
    .update(pn)
    .set(r.status === 'sent' ? { status: 'sent', error: null, sentAt: new Date() } : { status: r.status, error: r.status === 'failed' ? r.error.slice(0, 800) : null })
    .where(eq(pn.paddleId, p.paddleId))
    .catch((e) => console.warn('[payment-notify] status update failed', e instanceof Error ? e.message : e));
  return r.status;
}

export type NotifyResult = 'ignored' | 'sent' | 'duplicate' | 'failed' | 'skipped' | 'untracked';

/** Called by the Paddle webhook for every verified event. Never throws. */
export async function notifyNewPurchase(event: PaddleEvent, catalog: Catalog): Promise<NotifyResult> {
  const p = newPurchaseOf(event, catalog);
  if (!p) return 'ignored';
  if (!serverEnv.databaseUrl) {
    await deliver(p);
    return 'untracked';
  }
  try {
    const db = getDb();
    const values = { paddleId: p.paddleId, userId: p.userId, customerId: p.customerId, plan: p.plan, amount: p.amount, occurredAt: p.occurredAt };
    let claimed = (await db.insert(pn).values(values).onConflictDoNothing().returning({ id: pn.paddleId })).length > 0;
    // Already claimed: take it back only if that attempt didn't send (conditional, so two retries can't both send).
    if (!claimed) claimed = (await db.update(pn).set({ status: 'pending', error: null }).where(and(eq(pn.paddleId, p.paddleId), inArray(pn.status, ['failed', 'skipped']))).returning({ id: pn.paddleId })).length > 0;
    if (!claimed) return 'duplicate';
  } catch (e) {
    // The table is unreachable (or not migrated yet): send anyway rather than lose the sale.
    console.error('[payment-notify] claim failed; sending untracked', e instanceof Error ? e.message : e);
    await deliver(p);
    return 'untracked';
  }
  return sendClaimed(p);
}

/** A 'pending' row younger than this may still be mid-send in the webhook. */
const PENDING_GRACE_MS = 15 * 60_000;
const RESEND_WINDOW_MS = 7 * 86_400_000;

/**
 * Safety net, run by the daily email cron: resends every purchase of the last week the owner was not emailed about
 * (SMTP failed or was not configured, or the function died mid-send). Never throws.
 */
export async function resendUnsentPaymentNotifications(now = new Date()): Promise<number> {
  if (!serverEnv.databaseUrl) return 0;
  try {
    const db = getDb();
    const stale = new Date(now.getTime() - PENDING_GRACE_MS);
    const rows = await db
      .select()
      .from(pn)
      .where(and(gte(pn.createdAt, new Date(now.getTime() - RESEND_WINDOW_MS)), or(inArray(pn.status, ['failed', 'skipped']), and(eq(pn.status, 'pending'), lt(pn.createdAt, stale)))))
      .orderBy(pn.createdAt)
      .limit(20);
    let sent = 0;
    for (const r of rows) {
      // Take the row only if nobody else did meanwhile (conditional on the status we read).
      const taken = await db.update(pn).set({ status: 'pending' }).where(and(eq(pn.paddleId, r.paddleId), eq(pn.status, r.status))).returning({ id: pn.paddleId });
      if (!taken.length) continue;
      const result = await sendClaimed({ paddleId: r.paddleId, userId: r.userId, customerId: r.customerId, plan: r.plan as NewPurchase['plan'], amount: r.amount, occurredAt: r.occurredAt });
      if (result === 'sent') sent++;
    }
    return sent;
  } catch (e) {
    console.warn('[payment-notify] resend failed', e instanceof Error ? e.message : e);
    return 0;
  }
}
