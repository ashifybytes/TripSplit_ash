import { useState } from 'react';
import { formatMoney } from '../shared/accounting.ts';
import type {
  CategoryBreakdownItem,
  DailySpendItem,
  MemberFinancialSummary,
} from '../shared/accounting.ts';
import type { CurrencyCode, ExpenseCategory } from '../shared/types.ts';

const CATEGORY_COLORS: Record<ExpenseCategory, string> = {
  Stay: '#1F2A44',
  Food: '#D04B3A',
  Transport: '#0F766E',
  Activities: '#C68B2C',
  Shopping: '#9E2A48',
  Other: '#6B5E54',
};

export function CategoryBreakdownChart({
  items,
  totalMinor,
  currency,
}: {
  items: CategoryBreakdownItem[];
  totalMinor: number;
  currency: CurrencyCode;
}) {
  if (items.length === 0 || totalMinor === 0) {
    return (
      <div className="py-10 text-center text-sm text-[#66574C]">
        No category spending recorded yet.
      </div>
    );
  }

  const size = 160;
  const strokeWidth = 22;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  let cumulative = 0;

  return (
    <div className="flex flex-col sm:flex-row items-center gap-6">
      <div className="relative w-40 h-40 shrink-0 flex items-center justify-center">
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="-rotate-90"
          role="img"
          aria-label="Category spending distribution"
        >
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="#EAE0CE"
            strokeWidth={strokeWidth}
          />
          {items.map((item) => {
            const fraction = item.amountMinor / totalMinor;
            const dash = fraction * circumference;
            const offset = -cumulative * circumference;
            cumulative += fraction;
            return (
              <circle
                key={item.category}
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke={CATEGORY_COLORS[item.category]}
                strokeWidth={strokeWidth}
                strokeDasharray={`${Math.max(dash - 2, 1)} ${circumference}`}
                strokeDashoffset={offset}
                strokeLinecap="butt"
              />
            );
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-3">
          <span className="text-[11px] font-medium text-[#66574C]">Total</span>
          <span className="font-mono-num text-sm font-semibold text-[#261B15] truncate max-w-[100px]">
            {formatMoney(totalMinor, currency, { compact: true })}
          </span>
        </div>
      </div>

      <div className="w-full space-y-2.5">
        {items.map((item) => (
          <div key={item.category} className="space-y-1">
            <div className="flex items-center justify-between text-sm">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  aria-hidden="true"
                  className="w-2.5 h-2.5 rounded-sm shrink-0"
                  style={{ backgroundColor: CATEGORY_COLORS[item.category] }}
                />
                <span className="font-medium text-[#261B15] truncate">{item.category}</span>
                <span className="text-xs text-[#66574C]">· {item.count}</span>
              </div>
              <div className="flex items-center gap-2.5 shrink-0 font-mono-num">
                <span className="text-xs text-[#66574C]">{item.percentage.toFixed(1)}%</span>
                <span className="font-semibold text-[#261B15]">
                  {formatMoney(item.amountMinor, currency)}
                </span>
              </div>
            </div>
            <div className="h-1.5 w-full bg-[#EAE0CE] rounded-full overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${Math.max(item.percentage, 2)}%`,
                  backgroundColor: CATEGORY_COLORS[item.category],
                }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function DailySpendChart({
  days,
  currency,
}: {
  days: DailySpendItem[];
  currency: CurrencyCode;
}) {
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);

  if (days.length === 0) {
    return (
      <div className="py-10 text-center text-sm text-[#66574C]">
        No daily spending trend available yet.
      </div>
    );
  }

  const maxMinor = Math.max(...days.map((d) => d.amountMinor), 1);
  const activeDay =
    selectedIndex !== null && days[selectedIndex]
      ? days[selectedIndex]
      : days.reduce((best, cur) => (cur.amountMinor > best.amountMinor ? cur : best), days[0]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between text-xs text-[#66574C] border-b border-[#EAE0CE] pb-2.5">
        <span>
          {selectedIndex !== null ? 'Selected day' : 'Peak spend day'}:{' '}
          <strong className="text-[#261B15] font-medium">{activeDay.label}</strong> ({activeDay.count}{' '}
          {activeDay.count === 1 ? 'expense' : 'expenses'})
        </span>
        <span className="font-mono-num font-semibold text-[#261B15]">
          {formatMoney(activeDay.amountMinor, currency)}
        </span>
      </div>

      <div className="h-44 flex items-end gap-2 sm:gap-3 pt-4">
        {days.map((day, idx) => {
          const heightPct = Math.max(Math.round((day.amountMinor / maxMinor) * 100), 6);
          const isHighlighted =
            selectedIndex !== null
              ? selectedIndex === idx
              : day.date === activeDay.date;
          return (
            <button
              key={day.date}
              type="button"
              onClick={() => setSelectedIndex(idx === selectedIndex ? null : idx)}
              className="flex-1 min-w-0 h-full flex flex-col items-center justify-end gap-2 group cursor-pointer focus-visible:outline-none"
            >
              <span className="font-mono-num text-[11px] text-[#66574C] group-hover:text-[#261B15] truncate max-w-full">
                {formatMoney(day.amountMinor, currency, { compact: true })}
              </span>
              <div className="w-full max-w-[44px] flex-1 flex items-end">
                <div
                  className={`w-full rounded-t-xl transition-all duration-200 ${
                    isHighlighted
                      ? 'bg-[#BD384B]'
                      : 'bg-[#D8C5A9] group-hover:bg-[#C6A880]'
                  }`}
                  style={{ height: `${heightPct}%` }}
                />
              </div>
              <span
                className={`text-[11px] truncate max-w-full ${
                  isHighlighted ? 'font-semibold text-[#261B15]' : 'text-[#66574C]'
                }`}
              >
                {day.label}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function PaidVsConsumedChart({
  summaries,
  currency,
}: {
  summaries: MemberFinancialSummary[];
  currency: CurrencyCode;
}) {
  const maxVal = Math.max(
    ...summaries.flatMap((s) => [s.paidMinor, s.consumedMinor]),
    1
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-5 text-xs text-[#5E4E42]">
        <div className="flex items-center gap-1.5">
          <span className="w-3 h-2 rounded-xs bg-[#1F2A44] inline-block" aria-hidden="true" />
          <span>Out-of-pocket Paid</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="w-3 h-2 rounded-xs bg-[#D04B3A] inline-block" aria-hidden="true" />
          <span>Actual Share Consumed</span>
        </div>
      </div>

      <div className="divide-y divide-[#EAE0CE]">
        {summaries.map(({ member, paidMinor, consumedMinor, netMinor }) => {
          const paidPct = Math.round((paidMinor / maxVal) * 100);
          const consumedPct = Math.round((consumedMinor / maxVal) * 100);
          return (
            <div key={member.id} className="py-3 first:pt-0 last:pb-0 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-6 h-6 rounded-full text-[11px] font-semibold text-white flex items-center justify-center shrink-0 border border-[#FFFDF8]"
                    style={{ backgroundColor: member.color }}
                  >
                    {member.name.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="font-medium text-[#261B15] truncate">{member.name}</span>
                </div>
                <div className="flex items-center gap-4 text-xs font-mono-num">
                  <span className="text-[#5E4E42]">
                    Paid <strong className="text-[#261B15]">{formatMoney(paidMinor, currency)}</strong>
                  </span>
                  <span className="text-[#5E4E42]">
                    Share{' '}
                    <strong className="text-[#261B15]">{formatMoney(consumedMinor, currency)}</strong>
                  </span>
                  <span
                    className={`font-semibold ${
                      netMinor > 0
                        ? 'text-[#15803D]'
                        : netMinor < 0
                          ? 'text-[#BE123C]'
                          : 'text-[#5E4E42]'
                    }`}
                  >
                    {netMinor > 0 ? 'Owed ' : netMinor < 0 ? 'Owes ' : 'Settled '}
                    {formatMoney(Math.abs(netMinor), currency)}
                  </span>
                </div>
              </div>

              <div className="space-y-1">
                <div className="h-2 w-full bg-[#EAE0CE] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#1F2A44] rounded-full transition-all duration-300"
                    style={{ width: `${paidPct}%` }}
                  />
                </div>
                <div className="h-2 w-full bg-[#EAE0CE] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#D04B3A] rounded-full transition-all duration-300"
                    style={{ width: `${consumedPct}%` }}
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
