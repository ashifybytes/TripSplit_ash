import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { AlertCircle, ShieldAlert, X } from 'lucide-react';
import { WashiTapeStrip } from './ScrapbookStickers.tsx';
import {
  CURRENCIES,
  EXPENSE_CATEGORIES,
  computeExpenseShares,
  convertExpenseCurrency,
  convertMinorAmount,
  formatMoney,
  fromMinorUnits,
  getCurrencyMeta,
  getDefaultExchangeRate,
  isMemberTimelineEligible,
  toMinorUnits,
} from '../shared/accounting.ts';
import type {
  CurrencyCode,
  Expense,
  ExpenseCategory,
  SplitMode,
  Trip,
  TripMember,
} from '../shared/types.ts';

interface ExpenseModalProps {
  isOpen: boolean;
  trip: Trip;
  displayCurrency: CurrencyCode;
  activeMember: TripMember | null;
  editingExpense: Expense | null;
  onClose: () => void;
  onSave: (
    payload: {
      title: string;
      amountMinor: number;
      category: ExpenseCategory;
      occurredAt: string;
      paidByMemberId: string;
      splitMode: SplitMode;
      participantIds: string[];
      exactSharesMinor: Record<string, number>;
      isUpfront: boolean;
      overriddenMemberIds: string[];
      stopId: string | null;
      notes: string;
    },
    editingId?: string
  ) => Promise<void>;
}

function toDatetimeLocalValue(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso.slice(0, 16);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(
    dt.getHours()
  )}:${pad(dt.getMinutes())}`;
}

export function ExpenseModal({
  isOpen,
  trip,
  displayCurrency,
  activeMember,
  editingExpense,
  onClose,
  onSave,
}: ExpenseModalProps) {
  const isAdmin = activeMember?.role === 'admin';

  const [entryCurrency, setEntryCurrency] = useState<CurrencyCode>(trip.baseCurrency);
  const [title, setTitle] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('Food');
  const [occurredAtLocal, setOccurredAtLocal] = useState('');
  const [paidByMemberId, setPaidByMemberId] = useState('');
  const [splitMode, setSplitMode] = useState<SplitMode>('equal');
  const [participantIds, setParticipantIds] = useState<string[]>([]);
  const [overriddenMemberIds, setOverriddenMemberIds] = useState<string[]>([]);
  const [exactInputs, setExactInputs] = useState<Record<string, string>>({});
  const [isUpfront, setIsUpfront] = useState(false);
  const [stopId, setStopId] = useState<string>('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const currencyMeta = getCurrencyMeta(entryCurrency);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    if (editingExpense) {
      setEntryCurrency(trip.baseCurrency);
      setTitle(editingExpense.title);
      setAmountInput(
        String(fromMinorUnits(editingExpense.amountMinor, trip.baseCurrency))
      );
      setCategory(editingExpense.category);
      setOccurredAtLocal(toDatetimeLocalValue(editingExpense.occurredAt));
      setPaidByMemberId(editingExpense.paidByMemberId);
      setSplitMode(editingExpense.splitMode);
      setParticipantIds(editingExpense.participantIds);
      setOverriddenMemberIds(editingExpense.overriddenMemberIds ?? []);
      const mappedExact: Record<string, string> = {};
      for (const [mId, minor] of Object.entries(editingExpense.exactSharesMinor ?? {})) {
        mappedExact[mId] = String(fromMinorUnits(minor, trip.baseCurrency));
      }
      setExactInputs(mappedExact);
      setIsUpfront(editingExpense.isUpfront);
      setStopId(editingExpense.stopId ?? '');
      setNotes(editingExpense.notes);
    } else {
      const defaultIso = `${trip.startDate}T12:00:00`;
      const nowIso = new Date().toISOString();
      const useStart =
        Date.parse(nowIso) < Date.parse(`${trip.startDate}T00:00:00Z`) ||
        Date.parse(nowIso) > Date.parse(`${trip.endDate}T23:59:59Z`);
      const initialLocal = toDatetimeLocalValue(useStart ? defaultIso : nowIso);
      const initialIso = new Date(initialLocal).toISOString();
      const eligibleIds = trip.members
        .filter((m) => isMemberTimelineEligible(m, initialIso).eligible)
        .map((m) => m.id);

      setEntryCurrency(displayCurrency);
      setTitle('');
      setAmountInput('');
      setCategory('Food');
      setOccurredAtLocal(initialLocal);
      setPaidByMemberId(activeMember?.id ?? trip.members[0]?.id ?? '');
      setSplitMode('equal');
      setParticipantIds(eligibleIds);
      setOverriddenMemberIds([]);
      setExactInputs({});
      setIsUpfront(false);
      setStopId('');
      setNotes('');
    }
  }, [isOpen, editingExpense, trip, activeMember, displayCurrency]);

  const occurredAtIso = useMemo(() => {
    if (!occurredAtLocal) return new Date().toISOString();
    const parsed = new Date(occurredAtLocal);
    return Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
  }, [occurredAtLocal]);

  // When creating a new expense and date changes, automatically re-sync timeline-eligible members
  function handleDateChange(nextLocal: string) {
    setOccurredAtLocal(nextLocal);
    if (!editingExpense) {
      const parsed = new Date(nextLocal);
      if (!Number.isNaN(parsed.getTime())) {
        const iso = parsed.toISOString();
        const eligibleIds = trip.members
          .filter((m) => isMemberTimelineEligible(m, iso).eligible)
          .map((m) => m.id);
        setParticipantIds(eligibleIds);
        setOverriddenMemberIds([]);
      }
    }
  }

  const amountMinor = useMemo(() => {
    const num = Number.parseFloat(amountInput);
    if (!Number.isFinite(num) || num <= 0) return 0;
    return toMinorUnits(num, entryCurrency);
  }, [amountInput, entryCurrency]);

  const exactSharesMinor = useMemo(() => {
    const out: Record<string, number> = {};
    for (const id of participantIds) {
      const val = Number.parseFloat(exactInputs[id] ?? '0');
      out[id] = Number.isFinite(val) && val >= 0 ? toMinorUnits(val, entryCurrency) : 0;
    }
    return out;
  }, [participantIds, exactInputs, entryCurrency]);

  const convertedBaseAmountMinor = useMemo(() => {
    if (amountMinor <= 0) return 0;
    if (entryCurrency === trip.baseCurrency) return amountMinor;
    return Math.max(1, convertMinorAmount(amountMinor, entryCurrency, trip.baseCurrency));
  }, [amountMinor, entryCurrency, trip.baseCurrency]);

  const previewSplit = useMemo(() => {
    const draft: Expense = {
      id: 'draft',
      title: title || 'Draft',
      amountMinor,
      category,
      occurredAt: occurredAtIso,
      paidByMemberId,
      splitMode,
      participantIds,
      exactSharesMinor,
      isUpfront,
      overriddenMemberIds,
      stopId: stopId || null,
      notes,
      createdByMemberId: activeMember?.id ?? '',
      createdAt: occurredAtIso,
    };
    return computeExpenseShares(draft, trip.members);
  }, [
    title,
    amountMinor,
    category,
    occurredAtIso,
    paidByMemberId,
    splitMode,
    participantIds,
    exactSharesMinor,
    isUpfront,
    overriddenMemberIds,
    stopId,
    notes,
    activeMember,
    trip.members,
  ]);

  const exactAssignedSum = useMemo(
    () =>
      previewSplit.activeParticipants.reduce(
        (sum, id) => sum + (exactSharesMinor[id] ?? 0),
        0
      ),
    [previewSplit.activeParticipants, exactSharesMinor]
  );

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  function toggleParticipant(member: TripMember) {
    const eligibility = isMemberTimelineEligible(member, occurredAtIso);
    if (!eligibility.eligible) {
      if (!isAdmin) return;
      const isCurrentlyOverridden = overriddenMemberIds.includes(member.id);
      if (isCurrentlyOverridden) {
        setOverriddenMemberIds((prev) => prev.filter((id) => id !== member.id));
        setParticipantIds((prev) => prev.filter((id) => id !== member.id));
      } else {
        setOverriddenMemberIds((prev) => [...prev, member.id]);
        setParticipantIds((prev) =>
          prev.includes(member.id) ? prev : [...prev, member.id]
        );
      }
      return;
    }

    setParticipantIds((prev) =>
      prev.includes(member.id)
        ? prev.filter((id) => id !== member.id)
        : [...prev, member.id]
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setError('Enter an expense title.');
      return;
    }
    if (amountMinor <= 0) {
      setError('Enter an amount greater than 0.');
      return;
    }
    if (previewSplit.validationError) {
      setError(previewSplit.validationError);
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const draftForSave: Expense = {
        id: editingExpense?.id ?? 'new',
        title: title.trim(),
        amountMinor,
        category,
        occurredAt: occurredAtIso,
        paidByMemberId,
        splitMode,
        participantIds: previewSplit.activeParticipants,
        exactSharesMinor: splitMode === 'exact' ? exactSharesMinor : {},
        isUpfront,
        overriddenMemberIds: overriddenMemberIds.filter((id) =>
          previewSplit.activeParticipants.includes(id)
        ),
        stopId: stopId || null,
        notes: notes.trim(),
        createdByMemberId: activeMember?.id ?? '',
        createdAt: occurredAtIso,
      };
      const normalizedExpense =
        entryCurrency === trip.baseCurrency
          ? draftForSave
          : convertExpenseCurrency(
              draftForSave,
              entryCurrency,
              trip.baseCurrency,
              getDefaultExchangeRate(entryCurrency, trip.baseCurrency)
            );

      await onSave(
        {
          title: normalizedExpense.title,
          amountMinor: normalizedExpense.amountMinor,
          category: normalizedExpense.category,
          occurredAt: normalizedExpense.occurredAt,
          paidByMemberId: normalizedExpense.paidByMemberId,
          splitMode: normalizedExpense.splitMode,
          participantIds: normalizedExpense.participantIds,
          exactSharesMinor: normalizedExpense.exactSharesMinor,
          isUpfront: normalizedExpense.isUpfront,
          overriddenMemberIds: normalizedExpense.overriddenMemberIds,
          stopId: normalizedExpense.stopId,
          notes: normalizedExpense.notes,
        },
        editingExpense?.id
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save expense.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-[#211610]/58 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="expense-modal-title"
    >
      <div className="relative w-full sm:max-w-xl bg-[#FDF9F0] rounded-t-3xl sm:rounded-2xl border border-[#CBB799] shadow-2xl max-h-[92vh] flex flex-col overflow-hidden">
        <WashiTapeStrip tone="coral" className="hidden sm:block absolute -top-2 left-10 -rotate-2 z-20" />

        {/* Modal Header */}
        <div className="px-5 sm:px-6 py-4 bg-[#F7EFE0] border-b border-[#DFD0B7] flex items-center justify-between gap-3 shrink-0">
          <div>
            <h2 id="expense-modal-title" className="font-display text-lg font-bold text-[#261B15]">
              {editingExpense ? 'Edit Ledger Entry' : 'Add Expense Entry'}
            </h2>
            <p className="text-[11px] text-[#66574C]">
              Splits &amp; rounding calculate deterministically to the exact cent.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#66574C] hover:bg-[#EAE0CE] cursor-pointer"
            aria-label="Close expense dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Notebook Spread Form Body */}
        <form onSubmit={handleSubmit} className="notebook-spread overflow-y-auto p-5 sm:p-6 space-y-5">
          {error && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-sm text-rose-800 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {/* Quick-tap Title Presets for new expense */}
          {!editingExpense && (
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { label: 'Hotel Booking', cat: 'Stay' as ExpenseCategory, upfront: true },
                { label: 'Group Dinner', cat: 'Food' as ExpenseCategory, upfront: false },
                { label: 'Cab / Fuel', cat: 'Transport' as ExpenseCategory, upfront: false },
                { label: 'Entry Tickets', cat: 'Activities' as ExpenseCategory, upfront: true },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setTitle(preset.label);
                    setCategory(preset.cat);
                    setIsUpfront(preset.upfront);
                  }}
                  className="btn-kraft-tag px-2.5 py-1 rounded-lg text-xs font-medium cursor-pointer"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
            <div className="sm:col-span-7 space-y-1.5">
              <label htmlFor="exp-title" className="block text-xs font-semibold text-[#3D3027]">
                Expense Title
              </label>
              <input
                id="exp-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Ferry tickets to Capri"
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-sm text-[#261B15] focus:outline-none focus:ring-2 focus:ring-[#BD384B]"
              />
            </div>

            <div className="sm:col-span-5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="exp-amount" className="block text-xs font-semibold text-[#3D3027]">
                  Amount ({entryCurrency})
                </label>
                <select
                  aria-label="Entry currency"
                  value={entryCurrency}
                  onChange={(e) => setEntryCurrency(e.target.value as CurrencyCode)}
                  className="text-xs font-semibold text-[#0F766E] bg-[#F4E9D6] rounded-lg px-2 py-0.5 border border-[#CBB799] focus:outline-none cursor-pointer"
                >
                  {Object.values(CURRENCIES).map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center rounded-xl border border-[#CBB799] bg-[#FFFDF8] focus-within:ring-2 focus-within:ring-[#BD384B]">
                <span className="pl-3.5 pr-1.5 font-mono-num text-sm font-semibold text-[#66574C] select-none shrink-0">
                  {currencyMeta.symbol.trim()}
                </span>
                <input
                  id="exp-amount"
                  type="number"
                  inputMode="decimal"
                  step={currencyMeta.decimals === 0 ? '1' : '0.01'}
                  min="0.01"
                  required
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  placeholder={currencyMeta.decimals === 0 ? '2500' : '45.00'}
                  className="w-full min-h-[42px] pr-3.5 py-2 bg-transparent font-mono-num text-sm font-semibold text-[#261B15] focus:outline-none"
                />
              </div>
              {entryCurrency !== trip.baseCurrency && convertedBaseAmountMinor > 0 && (
                <div className="text-[11px] font-mono-num text-[#0F766E] font-medium">
                  Saves as {formatMoney(convertedBaseAmountMinor, trip.baseCurrency)} ({trip.baseCurrency})
                </div>
              )}
            </div>
          </div>

          {/* Category Segmented Picker */}
          <div className="space-y-1.5">
            <span className="block text-xs font-semibold text-[#3D3027]">Category</span>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
              {EXPENSE_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`min-h-[40px] px-2 py-1.5 rounded-xl text-xs font-medium cursor-pointer ${
                    category === cat ? 'btn-ticket-ink' : 'btn-kraft-tag'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          {/* Date/Time & Paid By */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-1.5">
              <label htmlFor="exp-date" className="block text-xs font-semibold text-[#3D3027]">
                Date &amp; Time
              </label>
              <input
                id="exp-date"
                type="datetime-local"
                required
                value={occurredAtLocal}
                onChange={(e) => handleDateChange(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-sm text-[#261B15] focus:outline-none focus:ring-2 focus:ring-[#BD384B]"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="exp-payer" className="block text-xs font-semibold text-[#3D3027]">
                Paid By (Single Payer)
              </label>
              <select
                id="exp-payer"
                value={paidByMemberId}
                onChange={(e) => setPaidByMemberId(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-sm text-[#261B15] focus:outline-none focus:ring-2 focus:ring-[#BD384B]"
              >
                {trip.members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Linked Stop & Upfront Booking */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-center">
            <div className="space-y-1.5">
              <label htmlFor="exp-stop" className="block text-xs font-semibold text-[#3D3027]">
                Route Stop (Optional)
              </label>
              <select
                id="exp-stop"
                value={stopId}
                onChange={(e) => setStopId(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-sm text-[#261B15] focus:outline-none focus:ring-2 focus:ring-[#BD384B]"
              >
                <option value="">General trip expense</option>
                {trip.stops.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <label className="min-h-[44px] flex items-center gap-2.5 pt-4 sm:pt-5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={isUpfront}
                onChange={(e) => setIsUpfront(e.target.checked)}
                className="w-4 h-4 rounded border-[#CBB799] text-[#BD384B] focus:ring-[#BD384B]"
              />
              <span className="text-xs font-medium text-[#3D3027]">
                Upfront fixed cost (hotel, rental, ticket)
              </span>
            </label>
          </div>

          {/* Split Mode & Participants */}
          <div className="space-y-3 pt-2 border-t border-[#DFD0B7]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#3D3027]">Split Among</span>
              <div className="inline-flex p-1 rounded-xl bg-[#EFE4D2] border border-[#D2BE9E]">
                <button
                  type="button"
                  onClick={() => setSplitMode('equal')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    splitMode === 'equal'
                      ? 'bg-[#FFFDF8] text-[#261B15] shadow-xs'
                      : 'text-[#66574C] hover:text-[#261B15]'
                  }`}
                >
                  Equal Split
                </button>
                <button
                  type="button"
                  onClick={() => setSplitMode('exact')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    splitMode === 'exact'
                      ? 'bg-[#FFFDF8] text-[#261B15] shadow-xs'
                      : 'text-[#66574C] hover:text-[#261B15]'
                  }`}
                >
                  Exact Amounts
                </button>
              </div>
            </div>

            <div className="space-y-2">
              {trip.members.map((member) => {
                const eligibility = isMemberTimelineEligible(member, occurredAtIso);
                const isOverridden = overriddenMemberIds.includes(member.id);
                const isChecked =
                  participantIds.includes(member.id) &&
                  (eligibility.eligible || isOverridden);
                const computedShare = previewSplit.sharesMinor[member.id];

                return (
                  <div
                    key={member.id}
                    className={`rounded-xl border p-3 flex items-center justify-between gap-3 ${
                      isChecked
                        ? 'border-[#CBB799] bg-[#FFFDF8]'
                        : 'border-[#DFD0B7] bg-[#F5ECDC]/80'
                    }`}
                  >
                    <label className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        disabled={!eligibility.eligible && !isAdmin}
                        onChange={() => toggleParticipant(member)}
                        className="w-4 h-4 rounded border-[#CBB799] text-[#BD384B] focus:ring-[#BD384B] disabled:opacity-40"
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-[#261B15] truncate">
                          {member.name}
                        </div>
                        {!eligibility.eligible && (
                          <div className="text-[11px] text-amber-800 inline-flex items-center gap-1">
                            <ShieldAlert className="w-3 h-3 shrink-0" aria-hidden="true" />
                            <span>
                              {eligibility.reason === 'not_joined_yet'
                                ? 'Joined after expense date'
                                : 'Left before expense date'}
                              {isOverridden
                                ? ' · Admin override active'
                                : isAdmin
                                  ? ' · Check to Admin override'
                                  : ' · Trip Admin override required'}
                            </span>
                          </div>
                        )}
                      </div>
                    </label>

                    <div className="shrink-0">
                      {splitMode === 'exact' && isChecked ? (
                        <input
                          type="number"
                          inputMode="decimal"
                          step={currencyMeta.decimals === 0 ? '1' : '0.01'}
                          min="0"
                          value={exactInputs[member.id] ?? ''}
                          onChange={(e) =>
                            setExactInputs((prev) => ({
                              ...prev,
                              [member.id]: e.target.value,
                            }))
                          }
                          placeholder="0.00"
                          className="w-24 min-h-[38px] px-2.5 py-1 rounded-lg border border-[#CBB799] bg-[#FFFDF8] font-mono-num text-xs font-semibold text-right text-[#261B15] focus:outline-none focus:ring-2 focus:ring-[#BD384B]"
                          aria-label={`Exact share for ${member.name}`}
                        />
                      ) : (
                        <span className="font-mono-num text-xs font-semibold text-[#3D3027]">
                          {isChecked && amountMinor > 0 && computedShare !== undefined
                            ? formatMoney(computedShare, entryCurrency)
                            : '—'}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {splitMode === 'exact' && amountMinor > 0 && (
              <div
                className={`text-xs font-mono-num flex items-center justify-between px-3 py-2 rounded-xl border ${
                  exactAssignedSum === amountMinor
                    ? 'bg-emerald-50 border-emerald-200 text-[#15803D]'
                    : 'bg-amber-50 border-amber-200 text-amber-900'
                }`}
              >
                <span>
                  Assigned: {formatMoney(exactAssignedSum, entryCurrency)} /{' '}
                  {formatMoney(amountMinor, entryCurrency)}
                </span>
                <span className="font-semibold">
                  {exactAssignedSum === amountMinor
                    ? 'Exact match'
                    : `${formatMoney(amountMinor - exactAssignedSum, entryCurrency)} remaining`}
                </span>
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="exp-notes" className="block text-xs font-semibold text-[#3D3027]">
              Notes (Optional)
            </label>
            <input
              id="exp-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Receipt ref, table split context..."
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-sm text-[#261B15] focus:outline-none focus:ring-2 focus:ring-[#BD384B]"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#DFD0B7]">
            <button
              type="button"
              onClick={onClose}
              className="btn-kraft-tag min-h-[44px] px-4 py-2 rounded-xl text-sm font-medium cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="btn-ticket-coral min-h-[44px] px-5 py-2 rounded-xl text-sm font-semibold disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'Saving...' : editingExpense ? 'Save Changes' : 'Save Expense'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
