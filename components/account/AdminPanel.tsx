'use client';

import { CaretLeft, CaretRight, MagnifyingGlass, X } from '@phosphor-icons/react/dist/ssr';
import { useEffect, useRef, useState } from 'react';
import { btnCls, ErrorText, ghostBtnCls, inputCls, Panel } from '@/components/tools/ui';
import { accountCall } from '@/lib/client/account';

type Found = {
  user: { id: string; email: string; name: string; createdAt: string };
  plan: { plan: string; source: string; until: string | null; trial: string };
  override: { plan: string; until: string | null } | null;
  suspended: boolean;
  subscriptions: { id: string; plan: string; status: string; endsAt: string | null; refunded: boolean }[];
  usage: Record<string, { used: number; limit: number }>;
  sessions: { id: string; createdAt: string; kind: string }[];
  actions: { action: string; detail: unknown; createdAt: string }[];
};

type Row = {
  id: string;
  email: string;
  name: string;
  image: string | null;
  createdAt: string;
  paid: string | null;
  override: { plan: string; until: string | null } | null;
  suspended: boolean;
  admin: boolean;
  sessions: number;
  lastActive: string | null;
  saved: number;
};
type Stats = { users: number; newThisWeek: number; paying: number; granted: number; suspended: number; signedIn: number };
type List = { total: number; page: number; pageSize: number; users: Row[]; stats: Stats };

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'paid', label: 'Paying' },
  { id: 'granted', label: 'Granted Pro' },
  { id: 'suspended', label: 'Suspended' },
  { id: 'admins', label: 'Admins' },
] as const;
type Filter = (typeof FILTERS)[number]['id'];

const d = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString() : '—');

function Badge({ children, tone = 'muted' }: { children: React.ReactNode; tone?: 'accent' | 'danger' | 'muted' }) {
  const cls = { accent: 'bg-accent text-ink', danger: 'border border-danger text-danger', muted: 'border border-line-strong text-muted' }[tone];
  return <span className={`rounded px-1.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wide ${cls}`}>{children}</span>;
}

/** Every user, newest first: search, quick filters, paging; a row opens the full record below. */
function UsersList({ onOpen, openId, reloadKey }: { onOpen: (email: string) => void; openId: string | null; reloadKey: number }) {
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [page, setPage] = useState(1);
  const [list, setList] = useState<List | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The request this view wants; `loaded` is the one the table shows, so "loading" needs no state set in the effect.
  const key = `${new URLSearchParams({ q: query, filter, page: String(page) })}#${reloadKey}`;
  const [loaded, setLoaded] = useState<string | null>(null);
  const loading = loaded !== key;

  useEffect(() => {
    let live = true;
    accountCall<List>(`/api/admin/users?${key.split('#')[0]}`, 'GET')
      .then((l) => live && (setList(l), setError(null)))
      .catch((err: Error) => live && setError(err.message))
      .finally(() => live && setLoaded(key));
    return () => {
      live = false;
    };
  }, [key]);

  const pages = list ? Math.max(1, Math.ceil(list.total / list.pageSize)) : 1;
  const stats = list?.stats;

  return (
    <div className="space-y-4">
      {stats && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          {(
            [
              ['Users', stats.users],
              ['New this week', stats.newThisWeek],
              ['Signed in now', stats.signedIn],
              ['Paying', stats.paying],
              ['Granted Pro', stats.granted],
              ['Suspended', stats.suspended],
            ] as const
          ).map(([label, n]) => (
            <div key={label} className="rounded-2xl border border-line bg-ink-2 p-4">
              <p className="label">{label}</p>
              <p className="mt-1 text-2xl font-extrabold tracking-tight">{n.toLocaleString()}</p>
            </div>
          ))}
        </div>
      )}
      <Panel title="Users" aside={list && <span className="text-sm font-bold text-faint">{list.total.toLocaleString()} {list.total === 1 ? 'user' : 'users'}</span>}>
        <form
          className="mb-3 flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setQuery(q.trim());
          }}
        >
          <label htmlFor="admin-q" className="sr-only">
            Search users
          </label>
          <input id="admin-q" className={`${inputCls} max-w-sm font-sans`} placeholder="Search email or name" value={q} onChange={(e) => setQ(e.target.value)} />
          <button type="submit" className={btnCls}>
            <MagnifyingGlass aria-hidden weight="bold" className="size-4" /> Search
          </button>
          {query && (
            <button
              type="button"
              className={ghostBtnCls}
              onClick={() => {
                setQ('');
                setQuery('');
                setPage(1);
              }}
            >
              <X aria-hidden weight="bold" className="size-4" /> Clear
            </button>
          )}
        </form>
        <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Filter users">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={filter === f.id}
              onClick={() => {
                setFilter(f.id);
                setPage(1);
              }}
              className="h-9 rounded-full border border-line px-3.5 text-sm font-bold text-fg/80 transition-colors hover:border-line-strong aria-pressed:border-accent aria-pressed:bg-ink-3 aria-pressed:text-accent"
            >
              {f.label}
            </button>
          ))}
        </div>
        {error && <div className="mb-3"><ErrorText>{error}</ErrorText></div>}
        <div className="-mx-5 overflow-x-auto sm:-mx-6">
          <table className={`w-full min-w-[760px] text-left text-sm ${loading ? 'opacity-60' : ''}`}>
            <thead>
              <tr className="border-y border-line text-xs uppercase tracking-wide text-faint">
                <th className="px-5 py-2.5 font-extrabold sm:pl-6">User</th>
                <th className="px-3 py-2.5 font-extrabold">Plan</th>
                <th className="px-3 py-2.5 font-extrabold">Joined</th>
                <th className="px-3 py-2.5 font-extrabold">Last active</th>
                <th className="px-3 py-2.5 text-right font-extrabold">Sessions</th>
                <th className="px-5 py-2.5 text-right font-extrabold sm:pr-6">Saved</th>
              </tr>
            </thead>
            <tbody>
              {list?.users.map((u) => (
                <tr
                  key={u.id}
                  onClick={() => onOpen(u.email)}
                  aria-selected={openId === u.id}
                  className="cursor-pointer border-b border-line transition-colors hover:bg-ink-3 aria-selected:bg-ink-3"
                >
                  <td className="px-5 py-2.5 sm:pl-6">
                    <button type="button" className="flex min-w-0 items-center gap-3 text-left" onClick={(e) => (e.stopPropagation(), onOpen(u.email))}>
                      {u.image ? (
                        // eslint-disable-next-line @next/next/no-img-element -- Google avatar, any host
                        <img src={u.image} alt="" referrerPolicy="no-referrer" className="size-8 shrink-0 rounded-full border border-line object-cover" />
                      ) : (
                        <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-ink-3 text-xs font-extrabold uppercase text-muted">
                          {(u.name || u.email).slice(0, 1)}
                        </span>
                      )}
                      <span className="min-w-0">
                        <span className="block truncate font-bold text-fg">{u.name || '—'}</span>
                        <span className="block truncate text-xs font-semibold text-muted">{u.email}</span>
                      </span>
                    </button>
                  </td>
                  <td className="px-3 py-2.5">
                    <span className="flex flex-wrap gap-1">
                      {u.paid ? <Badge tone="accent">{u.paid}</Badge> : u.override ? <Badge tone="accent">{u.override.plan} · granted</Badge> : <Badge>Free</Badge>}
                      {u.admin && <Badge>Admin</Badge>}
                      {u.suspended && <Badge tone="danger">Suspended</Badge>}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 font-semibold text-muted">{d(u.createdAt)}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 font-semibold text-muted">{d(u.lastActive)}</td>
                  <td className="px-3 py-2.5 text-right font-bold">{u.sessions}</td>
                  <td className="px-5 py-2.5 text-right font-bold sm:pr-6">{u.saved}</td>
                </tr>
              ))}
              {list && list.users.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-6 py-8 text-center font-semibold text-muted">
                    No users match.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {list && pages > 1 && (
          <div className="mt-4 flex items-center justify-between gap-2">
            <button type="button" className={ghostBtnCls} disabled={page <= 1 || loading} onClick={() => setPage((p) => p - 1)}>
              <CaretLeft aria-hidden weight="bold" className="size-4" /> Previous
            </button>
            <span className="text-sm font-bold text-muted">
              Page {list.page} of {pages}
            </span>
            <button type="button" className={ghostBtnCls} disabled={page >= pages || loading} onClick={() => setPage((p) => p + 1)}>
              Next <CaretRight aria-hidden weight="bold" className="size-4" />
            </button>
          </div>
        )}
      </Panel>
    </div>
  );
}

export function AdminPanel() {
  const [email, setEmail] = useState('');
  const [found, setFound] = useState<Found | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [plan, setPlan] = useState<'pro' | 'lifetime' | 'free'>('pro');
  const [until, setUntil] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const detailRef = useRef<HTMLDivElement>(null);

  async function search(e?: React.FormEvent, target = email, scroll = false) {
    e?.preventDefault();
    setError(null);
    try {
      setFound(await accountCall<Found>(`/api/admin/users?email=${encodeURIComponent(target.trim())}`, 'GET'));
      if (scroll) requestAnimationFrame(() => detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    } catch (err) {
      setFound(null);
      setError((err as Error).message);
    }
  }

  async function act(body: Record<string, unknown>, confirmText?: string) {
    if (!found || (confirmText && !window.confirm(confirmText))) return;
    setError(null);
    try {
      await accountCall(`/api/admin/users/${encodeURIComponent(found.user.id)}`, 'POST', body);
      await search(undefined, found.user.email);
      setReloadKey((k) => k + 1);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div className="space-y-4">
      <UsersList
        openId={found?.user.id ?? null}
        reloadKey={reloadKey}
        onOpen={(e) => {
          setEmail(e);
          void search(undefined, e, true);
        }}
      />
      <div ref={detailRef} className="scroll-mt-24" />
      <Panel title="Open a user by exact email">
        <form className="flex flex-wrap gap-2" onSubmit={search}>
          <label htmlFor="admin-email" className="sr-only">
            Email
          </label>
          <input id="admin-email" className={`${inputCls} max-w-sm font-sans`} placeholder="user@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
          <button type="submit" className={btnCls}>
            Search
          </button>
        </form>
        {error && <div className="mt-3"><ErrorText>{error}</ErrorText></div>}
      </Panel>
      {found && (
        <>
          <Panel title={found.user.email}>
            <dl className="grid grid-cols-1 gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
              <div><dt className="text-faint">Name</dt><dd className="font-bold">{found.user.name}</dd></div>
              <div><dt className="text-faint">Joined</dt><dd className="font-bold">{d(found.user.createdAt)}</dd></div>
              <div><dt className="text-faint">Plan</dt><dd className="font-bold">{found.plan.plan} ({found.plan.source}{found.plan.until ? `, until ${d(found.plan.until)}` : ''})</dd></div>
              <div><dt className="text-faint">Trial</dt><dd className="font-bold">{found.plan.trial}</dd></div>
              <div><dt className="text-faint">Override</dt><dd className="font-bold">{found.override ? `${found.override.plan}${found.override.until ? ` until ${d(found.override.until)}` : ''}` : 'none'}</dd></div>
              <div><dt className="text-faint">Status</dt><dd className={`font-bold ${found.suspended ? 'text-danger' : ''}`}>{found.suspended ? 'Suspended' : 'Active'}</dd></div>
              <div><dt className="text-faint">Usage today</dt><dd className="font-bold">{Object.entries(found.usage).map(([k, v]) => `${k} ${v.used}/${v.limit}`).join(' · ')}</dd></div>
              <div><dt className="text-faint">Sessions</dt><dd className="font-bold">{found.sessions.length} ({found.sessions.filter((s) => s.kind === 'extension').length} extension)</dd></div>
            </dl>
            {found.subscriptions.length > 0 && (
              <ul className="mt-4 space-y-1 text-sm">
                {found.subscriptions.map((s) => (
                  <li key={s.id} className="font-mono text-[13px]">
                    {s.id} · {s.plan} · {s.status}
                    {s.refunded ? ' · refunded' : ''} · ends {d(s.endsAt)}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <Panel title="Actions">
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-sm font-bold">
                Plan
                <select value={plan} onChange={(e) => setPlan(e.target.value as typeof plan)} className="ml-2 h-10 rounded-lg border border-line-strong bg-ink px-2 text-sm font-semibold">
                  <option value="pro">Pro</option>
                  <option value="lifetime">Lifetime</option>
                  <option value="free">Force Free</option>
                </select>
              </label>
              <label className="text-sm font-bold">
                Until
                <input type="date" value={until} onChange={(e) => setUntil(e.target.value)} className="ml-2 h-10 rounded-lg border border-line-strong bg-ink px-2 text-sm font-semibold" />
              </label>
              <button type="button" className={btnCls} onClick={() => void act({ action: 'override', plan, until: until ? new Date(`${until}T23:59:59Z`).toISOString() : null })}>
                Set override
              </button>
              {found.override && (
                <button type="button" className={ghostBtnCls} onClick={() => void act({ action: 'clearOverride' })}>
                  Clear override
                </button>
              )}
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" className={ghostBtnCls} onClick={() => void act({ action: 'revokeSessions' }, 'Sign this user out everywhere?')}>
                Sign out everywhere
              </button>
              {found.suspended ? (
                <button type="button" className={ghostBtnCls} onClick={() => void act({ action: 'unsuspend' })}>
                  Unsuspend
                </button>
              ) : (
                <button type="button" className={`${ghostBtnCls} hover:border-danger hover:text-danger`} onClick={() => void act({ action: 'suspend' }, `Suspend ${found.user.email}? They are signed out and can't sign in until unsuspended.`)}>
                  Suspend
                </button>
              )}
            </div>
          </Panel>
          {found.actions.length > 0 && (
            <Panel title="Audit trail">
              <ul className="space-y-1 text-sm">
                {found.actions.map((a, i) => (
                  <li key={i}>
                    <span className="font-bold">{a.action}</span> <span className="text-muted">{new Date(a.createdAt).toLocaleString()}</span> <span className="font-mono text-[12px] text-faint">{JSON.stringify(a.detail)}</span>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </>
      )}
    </div>
  );
}
