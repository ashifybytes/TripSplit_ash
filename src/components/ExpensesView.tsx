import { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Edit2,
  Plus,
  Receipt,
  Search,
  Trash2,
} from 'lucide-react';
import {
  EXPENSE_CATEGORIES,
  computeExpenseShares,
  convertMinorAmount,
  formatMoney,
  isMemberTimelineEligible,
} from '../shared/accounting.ts';
import type { TripFinancialReport } from '../shared/accounting.ts';
import type {
  CurrencyCode,
  Expense,
  ExpenseCategory,
  Trip,
  TripMember,
} from '../shared/types.ts';
import { SUNSET_WAVES_PHOTO } from '../lib/travelMedia.ts';
import {
  PaperclipPin,
  PolaroidMemoryCard,
  WashiTapeStrip,
} from './ScrapbookStickers.tsx';

interface ExpensesViewProps {
  trip: Trip;
  report: TripFinancialReport;
  displayCurrency: CurrencyCode;
  fxRate: number;
  activeMember: TripMember | null;
  onAddExpense: () => void;
  onEditExpense: (expense: Expense) => void;
  onDeleteExpense: (expenseId: string) => Promise<unknown>;
}

function formatDateTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(dt);
}

export function ExpensesView({
  trip,
  report,
  displayCurrency,
  fxRate,
  activeMember,
  onAddExpense,
  onEditExpense,
  onDeleteExpense,
}: ExpensesViewProps) {
  const isConverted = displayCurrency !== trip.baseCurrency;
  const toDisplayMinor = (baseMinor: number) =>
    isConverted
      ? convertMinorAmount(baseMinor, trip.baseCurrency, displayCurrency, fxRate)
      : baseMinor;
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'All' | ExpenseCategory>('All');
  const [upfrontOnly, setUpfrontOnly] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const memberMap = useMemo(
    () => new Map(trip.members.map((m) => [m.id, m])),
    [trip.members]
  );
  const stopMap = useMemo(
    () => new Map(trip.stops.map((s) => [s.id, s])),
    [trip.stops]
  );

  const filteredExpenses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...trip.expenses]
      .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt))
      .filter((exp) => {
        if (selectedCategory !== 'All' && exp.category !== selectedCategory) return false;
        if (upfrontOnly && !exp.isUpfront) return false;
        if (!q) return true;
        const payer = memberMap.get(exp.paidByMemberId)?.name.toLowerCase() ?? '';
        return (
          exp.title.toLowerCase().includes(q) ||
          exp.notes.toLowerCase().includes(q) ||
          payer.includes(q)
        );
      });
  }, [trip.expenses, searchQuery, selectedCategory, upfrontOnly, memberMap]);

  const isAdmin = activeMember?.role === 'admin';
  const isClosed = trip.status === 'closed';

  async function handleDelete(expenseId: string) {
    setDeletingId(expenseId);
    try {
      await onDeleteExpense(expenseId);
    } catch {
      // Handled globally by actionError banner with retry
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left: Expense Ledger & Filters */}
      <div className="lg:col-span-8 space-y-5">
        <div className="relative scrapbook-paper rounded-2xl p-5 sm:p-6 space-y-4">
          <WashiTapeStrip tone="coral" className="hidden sm:block absolute -top-2 left-8 -rotate-2" />

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-4 min-w-0">
              <div className="hidden sm:block">
                <PolaroidMemoryCard
                  src={SUNSET_WAVES_PHOTO}
                  alt="Warm sunset waves along the coast"
                  tilt="rotate-2"
                  tapeTone="sage"
                  sizeClass="w-14 h-16"
                />
              </div>
              <div className="min-w-0">
                <h1 className="font-display text-xl sm:text-2xl font-bold text-[#261B15]">
                  Trip Expenses
                </h1>
                <p className="text-sm text-[#66574C] mt-0.5">
                  {trip.expenses.length}{' '}
                  {trip.expenses.length === 1 ? 'entry' : 'entries'} · Total{' '}
                  <span className="font-mono-num font-semibold text-[#261B15]">
                    {formatMoney(report.totalCostMinor, displayCurrency)}
                  </span>
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onAddExpense}
              disabled={isClosed}
              className="btn-ticket-coral min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold disabled:opacity-45 disabled:cursor-not-allowed inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Log Expense</span>
            </button>
          </div>

          {/* Search + Filters */}
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search
                className="w-4 h-4 text-[#7D6B5D] absolute left-3.5 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search title, payer, or notes..."
                className="w-full min-h-[44px] pl-10 pr-3.5 py-2 rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-sm text-[#261B15] focus:outline-none focus:ring-2 focus:ring-[#BD384B]"
              />
            </div>

            <button
              type="button"
              onClick={() => setUpfrontOnly((v) => !v)}
              className={`min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap cursor-pointer ${
                upfrontOnly ? 'btn-ticket-ink' : 'btn-kraft-tag'
              }`}
            >
              {upfrontOnly ? 'Showing Upfront Costs' : 'Upfront Bookings Only'}
            </button>
          </div>

          {/* Category Filter Segmented Bar */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {(['All', ...EXPENSE_CATEGORIES] as const).map((cat) => {
              const active = selectedCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                    active ? 'btn-ticket-ink' : 'btn-kraft-tag'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>
        </div>

        {/* Expense Rows */}
        {filteredExpenses.length === 0 ? (
          <div className="scrapbook-paper rounded-2xl p-10 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-[#F7EFE0] border border-[#D2BE9E] text-[#BD384B] flex items-center justify-center mx-auto">
              <Receipt className="w-6 h-6" aria-hidden="true" />
            </div>
            <h2 className="font-display text-base font-semibold text-[#261B15]">
              {trip.expenses.length === 0
                ? 'No expenses logged yet'
                : 'No expenses match your filters'}
            </h2>
            <p className="text-sm text-[#66574C] max-w-md mx-auto">
              {trip.expenses.length === 0
                ? 'Log your first hotel booking, meal, cab, or group activity to start live balance tracking.'
                : 'Try clearing your search query or switching back to all categories.'}
            </p>
            {trip.expenses.length === 0 && !isClosed && (
              <button
                type="button"
                onClick={onAddExpense}
                className="btn-ticket-coral min-h-[44px] px-5 py-2.5 rounded-xl text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Log First Expense</span>
              </button>
            )}
          </div>
        ) : (
          <div className="scrapbook-paper rounded-2xl divide-y divide-[#EAE0CE]">
            {filteredExpenses.map((expense) => {
              const payer = memberMap.get(expense.paidByMemberId);
              const stop = expense.stopId ? stopMap.get(expense.stopId) : null;
              const shareResult = computeExpenseShares(expense, trip.members);
              const isExpanded = expandedId === expense.id;
              const canEdit =
                !isClosed && (isAdmin || expense.createdByMemberId === activeMember?.id);
              const hasOverrides = (expense.overriddenMemberIds ?? []).length > 0;

              return (
                <div key={expense.id} className="p-4 sm:p-5 space-y-3">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#66574C]">
                        <span className="font-semibold text-[#9E2A48]">{expense.category}</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatDateTime(expense.occurredAt)}</span>
                        {expense.isUpfront && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-semibold text-[#0F766E]">Upfront booking</span>
                          </>
                        )}
                        {stop && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{stop.name}</span>
                          </>
                        )}
                      </div>

                      <h3 className="font-display text-base font-semibold text-[#261B15]">
                        {expense.title}
                      </h3>

                      <div className="text-xs text-[#5E4E42]">
                        Paid by{' '}
                        <strong className="font-semibold text-[#261B15]">
                          {payer?.name ?? 'Unknown'}
                        </strong>{' '}
                        · {expense.splitMode === 'equal' ? 'Equal split' : 'Exact split'} among{' '}
                        {shareResult.activeParticipants.length}{' '}
                        {shareResult.activeParticipants.length === 1 ? 'person' : 'people'}
                        {hasOverrides ? ' · Admin timeline override applied' : ''}
                      </div>
                    </div>

                    <div className="text-right shrink-0 space-y-1">
                      <div className="font-mono-num text-base sm:text-lg font-bold text-[#261B15]">
                        {formatMoney(toDisplayMinor(expense.amountMinor), displayCurrency)}
                      </div>
                      {isConverted && (
                        <div className="font-mono-num text-[11px] text-[#7D6B5D]">
                          orig. {formatMoney(expense.amountMinor, trip.baseCurrency)}
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => setExpandedId(isExpanded ? null : expense.id)}
                        aria-expanded={isExpanded}
                        className="text-xs font-semibold text-[#9E2A48] hover:text-[#781E37] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <span>{isExpanded ? 'Hide split' : 'View split'}</span>
                        {isExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="pt-3 border-t border-[#EAE0CE] space-y-3">
                      {expense.notes && (
                        <p className="text-xs text-[#5E4E42]">{expense.notes}</p>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {trip.members.map((m) => {
                          const share = shareResult.sharesMinor[m.id];
                          const eligibility = isMemberTimelineEligible(m, expense.occurredAt);
                          const isOverridden = (expense.overriddenMemberIds ?? []).includes(m.id);
                          const isPayer = m.id === expense.paidByMemberId;

                          if (share === undefined && eligibility.eligible) return null;

                          return (
                            <div
                              key={m.id}
                              className="scrapbook-inset flex items-center justify-between text-xs py-2 px-3 rounded-xl"
                            >
                              <div className="min-w-0">
                                <span className="font-medium text-[#261B15]">{m.name}</span>
                                {isPayer && (
                                  <span className="text-[#66574C]"> · Payer own share</span>
                                )}
                                {!eligibility.eligible && isOverridden && (
                                  <span className="text-[#0F766E] font-medium">
                                    {' '}
                                    · Admin included
                                  </span>
                                )}
                                {!eligibility.eligible && !isOverridden && (
                                  <span className="text-[#7D6B5D]">
                                    {' '}
                                    ·{' '}
                                    {eligibility.reason === 'not_joined_yet'
                                      ? 'Joined later'
                                      : 'Left earlier'}
                                  </span>
                                )}
                              </div>
                              <span className="font-mono-num font-semibold text-[#261B15] shrink-0 ml-2">
                                {share !== undefined
                                  ? formatMoney(toDisplayMinor(share), displayCurrency)
                                  : 'Excluded'}
                              </span>
                            </div>
                          );
                        })}
                      </div>

                      {canEdit && (
                        <div className="flex items-center justify-end gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => onEditExpense(expense)}
                            className="btn-kraft-tag min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Edit2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(expense.id)}
                            disabled={deletingId === expense.id}
                            className="min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-semibold border border-rose-300 bg-[#FFFDF8] text-[#BE123C] hover:bg-rose-50 inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{deletingId === expense.id ? 'Removing...' : 'Delete'}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Right: Live Running Balances Ledger */}
      <aside className="relative lg:col-span-4 scrapbook-paper rounded-2xl p-5 sm:p-6 space-y-4 lg:sticky lg:top-20">
        <PaperclipPin className="hidden lg:block absolute -top-4 right-6" />

        <div>
          <h2 className="font-display text-base font-semibold text-[#261B15]">
            Live Running Balances
          </h2>
          <p className="text-xs text-[#66574C] mt-0.5">
            Updates instantaneously with every split.
          </p>
        </div>

        <div className="divide-y divide-[#EAE0CE]">
          {report.memberSummaries.map(({ member, netMinor, paidMinor, consumedMinor }) => (
            <div key={member.id} className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[#261B15] truncate">{member.name}</div>
                <div className="text-[11px] font-mono-num text-[#66574C]">
                  Paid {formatMoney(paidMinor, displayCurrency)} · Share{' '}
                  {formatMoney(consumedMinor, displayCurrency)}
                </div>
              </div>
              <div className="text-right shrink-0">
                <div
                  className={`font-mono-num text-sm font-bold ${
                    netMinor > 0
                      ? 'text-[#15803D]'
                      : netMinor < 0
                        ? 'text-[#BE123C]'
                        : 'text-[#5E4E42]'
                  }`}
                >
                  {netMinor > 0 ? '+' : netMinor < 0 ? '-' : ''}
                  {formatMoney(Math.abs(netMinor), displayCurrency)}
                </div>
                <div
                  className={`text-[11px] font-semibold ${
                    netMinor > 0
                      ? 'text-[#15803D]'
                      : netMinor < 0
                        ? 'text-[#BE123C]'
                        : 'text-[#66574C]'
                  }`}
                >
                  {netMinor > 0 ? 'Owed' : netMinor < 0 ? 'Owes' : 'Settled'}
                </div>
              </div>
            </div>
          ))}
        </div>
      </aside>
    </div>
  );
}
