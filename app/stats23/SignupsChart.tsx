'use client';

import { useState } from 'react';

type Day = { label: string; count: number };

/** One bar per day; hovering, tapping or focusing a bar shows that day's number above the chart. */
export function SignupsChart({ days }: { days: Day[] }) {
  const [selected, setSelected] = useState(days.length - 1);
  const max = Math.max(1, ...days.map((d) => d.count));
  const current = days[selected] ?? { label: '', count: 0 };

  return (
    <div>
      <p className="mb-3 flex items-baseline justify-between gap-4" aria-live="polite">
        <span className="text-sm text-muted">{selected === days.length - 1 ? 'Today' : current.label}</span>
        <span className="text-2xl font-extrabold tabular-nums">
          {current.count.toLocaleString('en-US')} <span className="text-xs font-medium text-muted">{current.count === 1 ? 'sign-up' : 'sign-ups'}</span>
        </span>
      </p>
      <div role="group" aria-label="Daily sign-ups, last 30 days" className="flex h-40 items-end gap-0.5 border-b border-line-strong sm:gap-1">
        {days.map((d, i) => (
          <button
            key={d.label}
            type="button"
            aria-label={`${d.label}: ${d.count} sign-ups`}
            aria-pressed={i === selected}
            onClick={() => setSelected(i)}
            onMouseEnter={() => setSelected(i)}
            onFocus={() => setSelected(i)}
            className="group flex h-full min-w-0 flex-1 items-end"
          >
            <span
              className={`block w-full rounded-t ${d.count === 0 ? 'bg-line' : i === selected ? 'bg-accent' : 'bg-accent/55 group-hover:bg-accent'}`}
              style={{ height: d.count === 0 ? 3 : `${Math.max(5, (d.count / max) * 100)}%` }}
            />
          </button>
        ))}
      </div>
      <div aria-hidden className="mt-2 flex justify-between text-xs text-muted">
        <span>{days[0]?.label}</span>
        <span>{days[Math.floor(days.length / 2)]?.label}</span>
        <span>Today</span>
      </div>
    </div>
  );
}
