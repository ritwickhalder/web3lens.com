import { accountsConfigured } from '@/lib/server/env';
import { optOut, verifyEmailUnsubscribe } from '@/lib/server/lifecycle-mail';

/**
 * POST: RFC 8058 one-click unsubscribe from mail clients (the List-Unsubscribe header), which opts out directly.
 * GET: footer links in emails sent before the /unsubscribe page existed; they now land on that page, which asks for
 * one confirm click, so a link scanner opening the URL can't unsubscribe anyone.
 */
export async function GET(request: Request) {
  const t = new URL(request.url).searchParams.get('t') ?? '';
  return Response.redirect(new URL(`/unsubscribe?t=${encodeURIComponent(t)}`, request.url), 303);
}

export async function POST(request: Request) {
  const userId = verifyEmailUnsubscribe(new URL(request.url).searchParams.get('t') ?? '');
  if (!accountsConfigured() || !userId) return Response.json({ error: 'invalid_link' }, { status: 400 });
  try {
    return (await optOut(userId)) ? Response.json({ ok: true }) : Response.json({ error: 'not_found' }, { status: 404 });
  } catch (e) {
    console.error('[email/unsubscribe]', e instanceof Error ? e.message : e);
    return Response.json({ error: 'try_again' }, { status: 503 });
  }
}
