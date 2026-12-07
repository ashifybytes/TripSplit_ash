import type {
  CurrencyCode,
  Expense,
  ExpenseCategory,
  Trip,
  TripMember,
} from './types.ts';

export interface CurrencyMeta {
  code: CurrencyCode;
  symbol: string;
  decimals: number;
  minorFactor: number;
  label: string;
  usdRate: number;
}

export const CURRENCIES: Record<CurrencyCode, CurrencyMeta> = {
  USD: { code: 'USD', symbol: '$', decimals: 2, minorFactor: 100, label: 'US Dollar (USD)', usdRate: 1 },
  EUR: { code: 'EUR', symbol: '€', decimals: 2, minorFactor: 100, label: 'Euro (EUR)', usdRate: 0.92 },
  GBP: { code: 'GBP', symbol: '£', decimals: 2, minorFactor: 100, label: 'British Pound (GBP)', usdRate: 0.79 },
  INR: { code: 'INR', symbol: '₹', decimals: 2, minorFactor: 100, label: 'Indian Rupee (INR)', usdRate: 84.5 },
  JPY: { code: 'JPY', symbol: '¥', decimals: 0, minorFactor: 1, label: 'Japanese Yen (JPY)', usdRate: 151 },
  CAD: { code: 'CAD', symbol: 'CA$', decimals: 2, minorFactor: 100, label: 'Canadian Dollar (CAD)', usdRate: 1.4 },
  AUD: { code: 'AUD', symbol: 'A$', decimals: 2, minorFactor: 100, label: 'Australian Dollar (AUD)', usdRate: 1.54 },
  THB: { code: 'THB', symbol: '฿', decimals: 2, minorFactor: 100, label: 'Thai Baht (THB)', usdRate: 34.4 },
  SGD: { code: 'SGD', symbol: 'S$', decimals: 2, minorFactor: 100, label: 'Singapore Dollar (SGD)', usdRate: 1.34 },
  CHF: { code: 'CHF', symbol: 'CHF ', decimals: 2, minorFactor: 100, label: 'Swiss Franc (CHF)', usdRate: 0.88 },
  AED: { code: 'AED', symbol: 'AED ', decimals: 2, minorFactor: 100, label: 'UAE Dirham (AED)', usdRate: 3.67 },
};

export const EXPENSE_CATEGORIES: ExpenseCategory[] = [
  'Stay',
  'Food',
  'Transport',
  'Activities',
  'Shopping',
  'Other',
];

export function getCurrencyMeta(code: CurrencyCode): CurrencyMeta {
  return CURRENCIES[code] ?? CURRENCIES.USD;
}

export function getDefaultExchangeRate(from: CurrencyCode, to: CurrencyCode): number {
  if (from === to) return 1;
  const fromMeta = getCurrencyMeta(from);
  const toMeta = getCurrencyMeta(to);
  const raw = toMeta.usdRate / fromMeta.usdRate;
  return Math.round(raw * 10000) / 10000;
}

export function convertMinorAmount(
  amountMinor: number,
  from: CurrencyCode,
  to: CurrencyCode,
  rate?: number
): number {
  if (from === to && (rate === undefined || rate === 1)) return amountMinor;
  const effectiveRate =
    rate !== undefined && Number.isFinite(rate) && rate > 0
      ? rate
      : getDefaultExchangeRate(from, to);
  const fromFactor = getCurrencyMeta(from).minorFactor;
  const toFactor = getCurrencyMeta(to).minorFactor;
  const major = amountMinor / fromFactor;
  return Math.round(major * effectiveRate * toFactor);
}

export function toMinorUnits(majorAmount: number, currency: CurrencyCode): number {
  const { minorFactor } = getCurrencyMeta(currency);
  if (!Number.isFinite(majorAmount)) return 0;
  return Math.round(majorAmount * minorFactor);
}

export function fromMinorUnits(minorAmount: number, currency: CurrencyCode): number {
  const { minorFactor } = getCurrencyMeta(currency);
  return minorAmount / minorFactor;
}

export function formatMoney(
  minorAmount: number,
  currency: CurrencyCode,
  options?: { showSign?: boolean; compact?: boolean }
): string {
  const { decimals, minorFactor } = getCurrencyMeta(currency);
  const absMajor = Math.abs(minorAmount) / minorFactor;
  const formatted = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
    notation: options?.compact && absMajor >= 10000 ? 'compact' : 'standard',
  }).format(absMajor);

  if (minorAmount < 0) {
    return `-${formatted}`;
  }
  if (options?.showSign && minorAmount > 0) {
    return `+${formatted}`;
  }
  return formatted;
}

export interface TimelineEligibility {
  eligible: boolean;
  reason?: 'not_joined_yet' | 'already_left';
}

export function isMemberTimelineEligible(
  member: TripMember,
  occurredAtIso: string
): TimelineEligibility {
  const txTime = Date.parse(occurredAtIso);
  const joinedTime = Date.parse(member.joinedAt);
  const leftTime = member.leftAt ? Date.parse(member.leftAt) : Number.POSITIVE_INFINITY;

  if (Number.isNaN(txTime) || Number.isNaN(joinedTime)) {
    return { eligible: true };
  }
  if (txTime < joinedTime) {
    return { eligible: false, reason: 'not_joined_yet' };
  }
  if (Number.isFinite(leftTime) && txTime > leftTime) {
    return { eligible: false, reason: 'already_left' };
  }
  return { eligible: true };
}

export interface ExpenseShareResult {
  sharesMinor: Record<string, number>;
  activeParticipants: string[];
  excludedByTimeline: string[];
  validationError?: string;
}

export function computeExpenseShares(
  expense: Expense,
  members: TripMember[]
): ExpenseShareResult {
  const memberMap = new Map<string, TripMember>(members.map((m) => [m.id, m]));
  const overriddenSet = new Set(expense.overriddenMemberIds ?? []);
  const uniqueRequested = Array.from(new Set(expense.participantIds ?? []));

  const activeParticipants: string[] = [];
  const excludedByTimeline: string[] = [];

  for (const id of uniqueRequested) {
    const member = memberMap.get(id);
    if (!member) continue;
    const timeline = isMemberTimelineEligible(member, expense.occurredAt);
    if (timeline.eligible || overriddenSet.has(id)) {
      activeParticipants.push(id);
    } else {
      excludedByTimeline.push(id);
    }
  }

  if (!Number.isFinite(expense.amountMinor) || expense.amountMinor <= 0) {
    return {
      sharesMinor: {},
      activeParticipants: [],
      excludedByTimeline,
      validationError: 'Expense amount must be greater than zero.',
    };
  }

  if (activeParticipants.length === 0) {
    return {
      sharesMinor: {},
      activeParticipants: [],
      excludedByTimeline,
      validationError: 'Select at least one eligible participant.',
    };
  }

  const sortedParticipants = [...activeParticipants].sort((a, b) => a.localeCompare(b));
  const sharesMinor: Record<string, number> = {};

  if (expense.splitMode === 'equal') {
    const count = sortedParticipants.length;
    const base = Math.floor(expense.amountMinor / count);
    const remainder = expense.amountMinor % count;

    for (let i = 0; i < count; i++) {
      const id = sortedParticipants[i];
      sharesMinor[id] = base + (i < remainder ? 1 : 0);
    }

    return {
      sharesMinor,
      activeParticipants: sortedParticipants,
      excludedByTimeline,
    };
  }

  let assignedSum = 0;
  for (const id of sortedParticipants) {
    const rawNum = Number(expense.exactSharesMinor?.[id] ?? 0);
    if (!Number.isFinite(rawNum) || rawNum < 0) {
      return {
        sharesMinor: {},
        activeParticipants: sortedParticipants,
        excludedByTimeline,
        validationError: 'Exact shares must be valid non-negative amounts.',
      };
    }
    const raw = Math.round(rawNum);
    sharesMinor[id] = raw;
    assignedSum += raw;
  }

  if (assignedSum !== expense.amountMinor) {
    return {
      sharesMinor,
      activeParticipants: sortedParticipants,
      excludedByTimeline,
      validationError: `Exact shares sum (${assignedSum}) does not match expense total (${expense.amountMinor}).`,
    };
  }

  return {
    sharesMinor,
    activeParticipants: sortedParticipants,
    excludedByTimeline,
  };
}

export interface MemberFinancialSummary {
  member: TripMember;
  paidMinor: number;
  consumedMinor: number;
  netMinor: number;
  expensesPaidCount: number;
  expensesSharedCount: number;
}

export interface CategoryBreakdownItem {
  category: ExpenseCategory;
  amountMinor: number;
  percentage: number;
  count: number;
}

export interface DailySpendItem {
  date: string;
  label: string;
  amountMinor: number;
  count: number;
}

export interface SettlementTransfer {
  transferKey: string;
  fromMemberId: string;
  toMemberId: string;
  amountMinor: number;
  isSettled: boolean;
  settledAt: string | null;
  settledByMemberId: string | null;
}

export interface TripFinancialReport {
  totalCostMinor: number;
  perPersonAverageMinor: number;
  expenseCount: number;
  memberSummaries: MemberFinancialSummary[];
  categoryBreakdown: CategoryBreakdownItem[];
  dailyTrend: DailySpendItem[];
  settlementTransfers: SettlementTransfer[];
  settledTransferCount: number;
  pendingTransferCount: number;
  totalSettlementVolumeMinor: number;
}

export function computeSettlementPlan(
  memberSummaries: MemberFinancialSummary[],
  settledTransfers: Record<string, { settledAt: string; settledByMemberId: string }>
): SettlementTransfer[] {
  interface BalanceNode {
    memberId: string;
    amountMinor: number;
  }

  const creditors: BalanceNode[] = [];
  const debtors: BalanceNode[] = [];

  for (const summary of memberSummaries) {
    if (summary.netMinor > 0) {
      creditors.push({ memberId: summary.member.id, amountMinor: summary.netMinor });
    } else if (summary.netMinor < 0) {
      debtors.push({ memberId: summary.member.id, amountMinor: -summary.netMinor });
    }
  }

  creditors.sort(
    (a, b) => b.amountMinor - a.amountMinor || a.memberId.localeCompare(b.memberId)
  );
  debtors.sort(
    (a, b) => b.amountMinor - a.amountMinor || a.memberId.localeCompare(b.memberId)
  );

  const transfers: SettlementTransfer[] = [];
  let cIdx = 0;
  let dIdx = 0;

  while (cIdx < creditors.length && dIdx < debtors.length) {
    const creditor = creditors[cIdx];
    const debtor = debtors[dIdx];
    const transferAmount = Math.min(creditor.amountMinor, debtor.amountMinor);

    if (transferAmount > 0) {
      const transferKey = `${debtor.memberId}->${creditor.memberId}`;
      const settled = settledTransfers[transferKey];
      transfers.push({
        transferKey,
        fromMemberId: debtor.memberId,
        toMemberId: creditor.memberId,
        amountMinor: transferAmount,
        isSettled: Boolean(settled),
        settledAt: settled?.settledAt ?? null,
        settledByMemberId: settled?.settledByMemberId ?? null,
      });
    }

    creditor.amountMinor -= transferAmount;
    debtor.amountMinor -= transferAmount;

    if (creditor.amountMinor === 0) cIdx++;
    if (debtor.amountMinor === 0) dIdx++;
  }

  return transfers;
}

function formatShortDayLabel(isoDate: string): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return isoDate;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

export function computeTripFinancials(trip: Trip): TripFinancialReport {
  const ledger = new Map<
    string,
    {
      member: TripMember;
      paidMinor: number;
      consumedMinor: number;
      expensesPaidCount: number;
      expensesSharedCount: number;
    }
  >();

  for (const member of trip.members) {
    ledger.set(member.id, {
      member,
      paidMinor: 0,
      consumedMinor: 0,
      expensesPaidCount: 0,
      expensesSharedCount: 0,
    });
  }

  const categoryTotals = new Map<ExpenseCategory, { amountMinor: number; count: number }>();
  for (const cat of EXPENSE_CATEGORIES) {
    categoryTotals.set(cat, { amountMinor: 0, count: 0 });
  }

  const dailyTotals = new Map<string, { amountMinor: number; count: number }>();

  let totalCostMinor = 0;

  for (const expense of trip.expenses) {
    totalCostMinor += expense.amountMinor;

    const catEntry = categoryTotals.get(expense.category) ?? { amountMinor: 0, count: 0 };
    catEntry.amountMinor += expense.amountMinor;
    catEntry.count += 1;
    categoryTotals.set(expense.category, catEntry);

    const dayKey = expense.occurredAt.slice(0, 10);
    const dayEntry = dailyTotals.get(dayKey) ?? { amountMinor: 0, count: 0 };
    dayEntry.amountMinor += expense.amountMinor;
    dayEntry.count += 1;
    dailyTotals.set(dayKey, dayEntry);

    const payerEntry = ledger.get(expense.paidByMemberId);
    if (payerEntry) {
      payerEntry.paidMinor += expense.amountMinor;
      payerEntry.expensesPaidCount += 1;
    }

    const { sharesMinor } = computeExpenseShares(expense, trip.members);
    for (const [memberId, shareMinor] of Object.entries(sharesMinor)) {
      const participantEntry = ledger.get(memberId);
      if (participantEntry) {
        participantEntry.consumedMinor += shareMinor;
        participantEntry.expensesSharedCount += 1;
      }
    }
  }

  const memberSummaries: MemberFinancialSummary[] = Array.from(ledger.values()).map((entry) => ({
    member: entry.member,
    paidMinor: entry.paidMinor,
    consumedMinor: entry.consumedMinor,
    netMinor: entry.paidMinor - entry.consumedMinor,
    expensesPaidCount: entry.expensesPaidCount,
    expensesSharedCount: entry.expensesSharedCount,
  }));

  const categoryBreakdown: CategoryBreakdownItem[] = Array.from(categoryTotals.entries())
    .map(([category, data]) => ({
      category,
      amountMinor: data.amountMinor,
      percentage:
        totalCostMinor > 0 ? Math.round((data.amountMinor / totalCostMinor) * 1000) / 10 : 0,
      count: data.count,
    }))
    .filter((item) => item.amountMinor > 0 || item.count > 0)
    .sort((a, b) => b.amountMinor - a.amountMinor);

  const dailyTrend: DailySpendItem[] = Array.from(dailyTotals.entries())
    .sort(([dateA], [dateB]) => dateA.localeCompare(dateB))
    .map(([date, data]) => ({
      date,
      label: formatShortDayLabel(date),
      amountMinor: data.amountMinor,
      count: data.count,
    }));

  const settlementTransfers = computeSettlementPlan(
    memberSummaries,
    trip.settledTransfers ?? {}
  );

  const memberCount = Math.max(trip.members.length, 1);
  const perPersonAverageMinor = Math.round(totalCostMinor / memberCount);
  const settledTransferCount = settlementTransfers.filter((t) => t.isSettled).length;
  const pendingTransferCount = settlementTransfers.length - settledTransferCount;
  const totalSettlementVolumeMinor = settlementTransfers.reduce(
    (sum, t) => sum + t.amountMinor,
    0
  );

  return {
    totalCostMinor,
    perPersonAverageMinor,
    expenseCount: trip.expenses.length,
    memberSummaries,
    categoryBreakdown,
    dailyTrend,
    settlementTransfers,
    settledTransferCount,
    pendingTransferCount,
    totalSettlementVolumeMinor,
  };
}

export function convertReportCurrency(
  report: TripFinancialReport,
  fromCurrency: CurrencyCode,
  toCurrency: CurrencyCode,
  rate: number
): TripFinancialReport {
  if (fromCurrency === toCurrency && rate === 1) return report;

  const conv = (amt: number) => convertMinorAmount(amt, fromCurrency, toCurrency, rate);

  const convertedTransfers = report.settlementTransfers.map((t) => ({
    ...t,
    amountMinor: conv(t.amountMinor),
  }));

  return {
    ...report,
    totalCostMinor: conv(report.totalCostMinor),
    perPersonAverageMinor: conv(report.perPersonAverageMinor),
    memberSummaries: report.memberSummaries.map((s) => {
      const paidMinor = conv(s.paidMinor);
      const consumedMinor = conv(s.consumedMinor);
      return {
        ...s,
        paidMinor,
        consumedMinor,
        netMinor: paidMinor - consumedMinor,
      };
    }),
    categoryBreakdown: report.categoryBreakdown.map((c) => ({
      ...c,
      amountMinor: conv(c.amountMinor),
    })),
    dailyTrend: report.dailyTrend.map((d) => ({
      ...d,
      amountMinor: conv(d.amountMinor),
    })),
    settlementTransfers: convertedTransfers,
    totalSettlementVolumeMinor: convertedTransfers.reduce((sum, t) => sum + t.amountMinor, 0),
  };
}

export function convertExpenseCurrency(
  expense: Expense,
  from: CurrencyCode,
  to: CurrencyCode,
  rate?: number
): Expense {
  if (from === to && (rate === undefined || rate === 1)) return expense;

  const convertedAmount = Math.max(1, convertMinorAmount(expense.amountMinor, from, to, rate));
  if (expense.splitMode !== 'exact') {
    return {
      ...expense,
      amountMinor: convertedAmount,
    };
  }

  const exactSource = expense.exactSharesMinor ?? {};
  const participantScopedKeys = Array.from(new Set(expense.participantIds ?? []))
    .filter((id) => Object.prototype.hasOwnProperty.call(exactSource, id))
    .sort((a, b) => a.localeCompare(b));
  const keys =
    participantScopedKeys.length > 0
      ? participantScopedKeys
      : Object.keys(exactSource).sort((a, b) => a.localeCompare(b));

  if (keys.length === 0) {
    return {
      ...expense,
      amountMinor: convertedAmount,
    };
  }

  const nextExact: Record<string, number> = {};
  let sum = 0;
  for (const key of keys) {
    const val = Math.max(0, convertMinorAmount(exactSource[key] ?? 0, from, to, rate));
    nextExact[key] = val;
    sum += val;
  }

  let diff = convertedAmount - sum;
  if (diff !== 0) {
    const step = diff > 0 ? 1 : -1;
    let idx = 0;
    let guard = 0;
    while (diff !== 0 && guard < keys.length * 100) {
      const key = keys[idx % keys.length];
      if (step > 0 || (nextExact[key] ?? 0) > 0) {
        nextExact[key] = (nextExact[key] ?? 0) + step;
        diff -= step;
      }
      idx++;
      guard++;
    }
  }

  return {
    ...expense,
    amountMinor: convertedAmount,
    exactSharesMinor: nextExact,
  };
}
