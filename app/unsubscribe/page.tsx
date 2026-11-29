import Link from 'next/link';
import { redirect } from 'next/navigation';
import { PageShell } from '@/components/content/PageShell';
import { pageMetadata } from '@/lib/metadata';
import { accountsConfigured } from '@/lib/server/env';
import { isOptedOut, optOut, verifyEmailUnsubscribe } from '@/lib/server/lifecycle-mail';

export const metadata = pageMetadata({
  title: 'Unsubscribe',
  description: 'Stop promotional emails from Web3Lens.',
  path: '/unsubscribe',
  noindex: true,
});
export const dynamic = 'force-dynamic';

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const one = (v: string | string[] | undefined) => (typeof v === 'string' ? v : '');

/** Server action behind the single confirm button. The signed token is checked again here. */
async function confirmUnsubscribe(form: FormData) {
  'use server';
  const t = String(form.get('t') ?? '');
  const userId = accountsConfigured() ? verifyEmailUnsubscribe(t) : null;
  if (!userId) redirect('/unsubscribe');
  const ok = await optOut(userId).catch(() => false);
  redirect(`/unsubscribe?t=${encodeURIComponent(t)}&${ok ? 'done=1' : 'error=1'}`);
}

/**
 * The link at the bottom of every promotional email. Opening it changes nothing; one click on "Unsubscribe" does it.
 * No sign-in needed. Watchlist alerts have their own switch.
 */
export default async function UnsubscribePage({ searchParams }: Props) {
  const sp = await searchParams;
  const t = one(sp.t);
  const userId = accountsConfigured() ? verifyEmailUnsubscribe(t) : null;
  const done = !!userId && one(sp.done) === '1' && (await isOptedOut(userId).catch(() => false));
  const title = !userId ? "That link didn't work" : done ? "You're unsubscribed" : 'Unsubscribe from promotional emails';
  const body = !userId
    ? 'This unsubscribe link is damaged or expired. Reply to any of our emails and we will take you off the list.'
    : done
      ? 'You will no longer get promotional emails from Web3Lens. You can turn them back on from your account page. Watchlist alerts have their own switch on your watchlist.'
      : 'Stop all promotional emails from Web3Lens (Pro offers and checkout reminders)? Account emails and watchlist alerts are not affected.';
  return (
    <PageShell layout="stacked" title={title}>
      <div className="max-w-xl border border-line bg-ink-2 p-6">
        <p className="text-muted">{body}</p>
        {userId && !done ? (
          <form action={confirmUnsubscribe} className="mt-5">
            <input type="hidden" name="t" value={t} />
            <button type="submit" className="bg-accent px-5 py-2.5 text-sm font-bold text-ink hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
              Unsubscribe
            </button>
            {one(sp.error) === '1' && <p className="mt-3 text-sm font-bold text-redline">We could not save that right now. Please try again in a minute.</p>}
          </form>
        ) : (
          <Link href="/" className="mt-5 inline-block text-sm font-bold text-accent underline">
            Back to Web3Lens
          </Link>
        )}
      </div>
    </PageShell>
  );
}
