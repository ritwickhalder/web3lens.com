import { adminCaller, adminStats, findUser, listUsers, USER_FILTERS, type UserFilter } from '@/lib/server/admin';

const notFound = () => Response.json({ error: 'Not found' }, { status: 404 });
const noStore = { 'cache-control': 'no-store' };

/**
 * Admins only.
 * GET /api/admin/users?email=…: one user's plan, subscriptions, usage, sessions and audit trail.
 * GET /api/admin/users?q=…&filter=all|paid|granted|suspended|admins&page=N: a page of users plus headline stats.
 */
export async function GET(request: Request) {
  if (!(await adminCaller(request.headers))) return notFound();
  const params = new URL(request.url).searchParams;
  const email = params.get('email');
  if (email !== null) {
    if (!email.includes('@') || email.length > 200) return Response.json({ error: 'Enter an email.' }, { status: 400 });
    const found = await findUser(email);
    return found ? Response.json(found, { headers: noStore }) : Response.json({ error: 'No user with that email.' }, { status: 404 });
  }
  const filter = (USER_FILTERS as readonly string[]).includes(params.get('filter') ?? '') ? (params.get('filter') as UserFilter) : 'all';
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);
  const [list, stats] = await Promise.all([listUsers({ q: params.get('q') ?? '', filter, page }), adminStats()]);
  return Response.json({ ...list, stats }, { headers: noStore });
}
