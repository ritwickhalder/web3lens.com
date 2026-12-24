import type { ReactNode } from 'react';
import { PageShell } from '@/components/content/PageShell';
import { pageMetadata } from '@/lib/metadata';
import { loadStats23 } from '@/lib/server/stats23';
import { STATS_TIME_ZONE, type StatsPageData, type StatsPlanDot } from '@/lib/stats23-core';
import { SignupsChart } from './SignupsChart';

/**
 * Public account numbers (the same sections as the owner's other sites' /stats23). Anyone with the URL can see it, but
 * it stays out of search: noindex here, an X-Robots-Tag header (next.config.ts), and it is not in the sitemap.
 * robots.txt doesn't list it: a crawler that may not fetch the page never sees the noindex.
 */
export const metadata = pageMetadata({ title: 'Platform stats', description: 'Sign-ups and plans on Web3Lens.', path: '/stats23', noindex: true, nofollow: true });
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const DOTS: Record<StatsPlanDot, string> = {
  slate: 'bg-faint',
  cyan: 'bg-accent',
  amber: 'bg-redline',
  emerald: 'bg-muted',
  pink: 'bg-fg',
  sky: 'bg-accent-hover',
};

const fmt = (n: number | string | null) => (n === null ? '—' : typeof n === 'number' ? n.toLocaleString('en-US') : n);
const pct = (part: number, whole: number) => {
  const v = whole > 0 ? (part / whole) * 100 : 0;
  return v === 0 ? '0%' : v < 1 ? `${v.toFixed(1)}%` : `${Math.round(v)}%`;
};
const istLabel = (ms: number, options: Intl.DateTimeFormatOptions) => new Date(ms).toLocaleString('en-US', { ...options, timeZone: STATS_TIME_ZONE });

/** "▲ 20% vs prior 7d"; "new" when there is nothing to compare with. */
function change(current: number, previous: number, label: string): string {
  if (previous === 0) return `${current > 0 ? '▲ new' : '0%'} ${label}`;
  const v = Math.round(((current - previous) / previous) * 100);
  return `${v > 0 ? '▲ ' : v < 0 ? '▼ ' : ''}${Math.abs(v)}% ${label}`;
}

function Tile({ label, value, note }: { label: string; value: number; note: string }) {
  return (
    <div className="rounded-xl border border-line bg-ink-2 p-4 sm:p-5">
      <p className="label">{label}</p>
      <p className="mt-1.5 text-3xl font-extrabold tracking-tight tabular-nums">{fmt(value)}</p>
      <p className="mt-1 text-[13px] text-muted">{note}</p>
    </div>
  );
}

function Card({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-line bg-ink-2 p-5 sm:p-6">
      <h2 className="text-lg font-extrabold tracking-tight">{title}</h2>
      <p className="mb-4 mt-0.5 text-sm text-muted">{subtitle}</p>
      {children}
    </section>
  );
}

function Rows({ rows }: { rows: { label: string; value: string }[] }) {
  return (
    <dl className="divide-y divide-line">
      {rows.map((r) => (
        <div key={r.label} className="flex items-baseline justify-between gap-4 py-2.5">
          <dt className="text-sm text-muted">{r.label}</dt>
          <dd className="font-extrabold tabular-nums">{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Stats({ data }: { data: StatsPageData }) {
  const { signups: s, active, highlight, activity } = data;
  return (
    <div className="space-y-4">
      <section aria-label="Totals and sign-ups" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Tile label="Users" value={data.totalUsers} note={`+${fmt(s.last7)} this week`} />
        <Tile label="Paid" value={data.paidUsers} note={`${pct(data.paidUsers, data.totalUsers)} of users`} />
        <Tile label="Today" value={s.today} note="since 12:00 AM IST" />
        <Tile label="Yesterday" value={s.yesterday} note={change(s.yesterday, s.dayBeforeYesterday, 'vs day before')} />
        <Tile label="7 days" value={s.last7} note={change(s.last7, s.prev7, 'vs prior 7d')} />
        <Tile label="30 days" value={s.last30} note={change(s.last30, s.prev30, 'vs prior 30d')} />
      </section>

      <Card title="Daily sign-ups" subtitle="Last 30 days, India time. Hover or tab to a day for its number.">
        <SignupsChart days={data.daily.map((d) => ({ label: istLabel(d.dayStart, { month: 'short', day: 'numeric' }), count: d.count }))} />
      </Card>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Card title="Plans" subtitle="Trials count as Free; “Granted” plans were given, not bought">
          <dl className="divide-y divide-line">
            {data.plans.map((p) => (
              <div key={p.label} className="flex items-baseline justify-between gap-4 py-2.5">
                <dt className="flex items-center gap-2 text-sm text-muted">
                  <span aria-hidden className={`size-2.5 rounded-full ${DOTS[p.dot]}`} />
                  {p.label}
                </dt>
                <dd className="font-extrabold tabular-nums">
                  {fmt(p.value)} <span className="ml-1 text-xs font-medium text-muted">{pct(p.value, data.totalUsers)}</span>
                </dd>
              </div>
            ))}
          </dl>
        </Card>
        {active && (
          <Card title="Active users" subtitle={active.subtitle}>
            <Rows
              rows={[
                { label: 'Last 7 days', value: fmt(active.last7) },
                { label: 'Last 30 days', value: fmt(active.last30) },
              ]}
            />
          </Card>
        )}
        {highlight && (
          <Card title={highlight.title} subtitle={highlight.subtitle}>
            <Rows rows={[{ label: highlight.valueLabel, value: fmt(highlight.value) }, ...highlight.rows.map((r) => ({ label: r.label, value: fmt(r.value) }))]} />
          </Card>
        )}
        {activity && (
          <Card title={activity.title} subtitle={`${activity.subtitle}: 7 days / 30 days`}>
            <Rows rows={activity.rows.map((r) => ({ label: r.label, value: `${fmt(r.d7)} / ${fmt(r.d30)}` }))} />
          </Card>
        )}
      </div>
    </div>
  );
}

export default async function Stats23Page() {
  const data = await loadStats23();
  return (
    <PageShell
      layout="stacked"
      eyebrow="Stats"
      title="Platform stats"
      lead={data ? `Numbers as of ${istLabel(data.generatedAt, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} IST.` : undefined}
    >
      {data ? <Stats data={data} /> : <p className="text-muted">Stats are temporarily unavailable. Try again in a few minutes.</p>}
    </PageShell>
  );
}
