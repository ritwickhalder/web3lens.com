/**
 * "Thank you for going Pro": one transactional email to the buyer per new purchase (template: pro-thank-you-template.ts).
 *
 * The Paddle webhook calls this only when notifyNewPurchase answered 'sent'. That happens once per transaction (the
 * payment_notifications row is claimed atomically) and only for a first payment, so simultaneous events, re-deliveries,
 * renewals and a recovered failed payment never send a second one.
 *
 * Best effort and never throws: access is already granted, and a failed send is only logged. Transactional, so it
 * ignores the product-email opt-out and has no unsubscribe link.
 */
import { eq } from 'drizzle-orm';
import { SITE } from '@/config/site';
import { getDb, schema } from '@/lib/db';
import { mailer, mailSender } from '@/lib/server/mailer';
import type { NewPurchase } from '@/lib/server/payment-notify';
import { PRO_THANK_YOU_SUBJECT, proThankYouHtml, proThankYouText } from '@/lib/server/pro-thank-you-template';

export async function sendProThankYou(p: Pick<NewPurchase, 'userId' | 'plan'>): Promise<'sent' | 'skipped' | 'failed'> {
  try {
    const transport = mailer();
    if (!transport || !p.userId) return 'skipped';
    const [u] = await getDb().select({ name: schema.user.name, email: schema.user.email }).from(schema.user).where(eq(schema.user.id, p.userId)).limit(1);
    if (!u?.email) return 'skipped';
    await transport.sendMail({
      from: `${SITE.name} <${mailSender()}>`,
      to: u.email,
      subject: PRO_THANK_YOU_SUBJECT,
      text: proThankYouText(u.name, p.plan),
      html: proThankYouHtml(u.name, p.plan),
    });
    return 'sent';
  } catch (e) {
    console.error('[pro-thank-you] send failed', e instanceof Error ? e.message : e);
    return 'failed';
  }
}
