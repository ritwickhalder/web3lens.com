import { timingSafeEqual } from 'node:crypto';
import { runLifecycleEmails } from '@/lib/server/lifecycle-mail';
import { resendUnsentPaymentNotifications } from '@/lib/server/payment-notify';

export const maxDuration = 300;

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET ?? '';
  const got = request.headers.get('authorization') ?? '';
  const expected = `Bearer ${secret}`;
  return !!secret && got.length === expected.length && timingSafeEqual(Buffer.from(got), Buffer.from(expected));
}

/**
 * Vercel Cron (vercel.json, daily): first resends any new-sale email to the owner that failed
 * (lib/server/payment-notify.ts), then the abandoned-checkout reminder, the trial-ended email and the upgrade nudge
 * (lib/server/lifecycle-mail.ts). The reminders do nothing until Pro is on sale and SMTP is set. Vercel sends
 * `Authorization: Bearer $CRON_SECRET`; anything else is 401. `?dryRun=1` lists who would be emailed.
 */
export async function GET(request: Request) {
  if (!authorized(request)) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  // Safety net first: resend any new-sale email SMTP dropped at webhook time (never throws).
  const dryRun = new URL(request.url).searchParams.get('dryRun') === '1';
  const paymentEmailsResent = dryRun ? 0 : await resendUnsentPaymentNotifications();
  try {
    const result = await runLifecycleEmails({ dryRun });
    return Response.json({ ok: true, paymentEmailsResent, ...result }, { headers: { 'cache-control': 'no-store' } });
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    console.error('[cron/emails] run failed', error);
    return Response.json({ ok: false, error }, { status: 500, headers: { 'cache-control': 'no-store' } });
  }
}
