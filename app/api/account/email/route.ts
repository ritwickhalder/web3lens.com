import { accountError, accountJson, isSameOrigin, readJson } from '@/lib/server/account-http';
import { accountsConfigured } from '@/lib/server/env';
import { isOptedOut, optIn, optOut } from '@/lib/server/lifecycle-mail';
import { currentUser } from '@/lib/server/session';

/** GET/PATCH /api/account/email { promoEmails }: the account-page switch for promotional emails (same opt-out as the link). */
export async function GET(request: Request) {
  if (!accountsConfigured()) return accountError(request, 'Accounts are not available yet.', 503);
  const who = await currentUser(request.headers);
  if (!who) return accountError(request, 'Not signed in', 401);
  return accountJson(request, { promoEmails: !(await isOptedOut(who.user.id)) });
}

export async function PATCH(request: Request) {
  if (!accountsConfigured()) return accountError(request, 'Accounts are not available yet.', 503);
  if (!isSameOrigin(request)) return accountError(request, 'Forbidden', 403);
  const who = await currentUser(request.headers);
  if (!who) return accountError(request, 'Not signed in', 401);
  const body = await readJson<{ promoEmails?: unknown }>(request);
  if (typeof body?.promoEmails !== 'boolean') return accountError(request, 'promoEmails must be true or false.', 400);
  if (body.promoEmails) await optIn(who.user.id);
  else await optOut(who.user.id);
  return accountJson(request, { promoEmails: body.promoEmails });
}
