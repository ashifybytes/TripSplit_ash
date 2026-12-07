import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Lock,
  Unlock,
} from 'lucide-react';
import { formatMoney } from '../shared/accounting.ts';
import type { TripFinancialReport } from '../shared/accounting.ts';
import type { CurrencyCode, Trip, TripMember } from '../shared/types.ts';
import { STARRY_VAN_PHOTO } from '../lib/travelMedia.ts';
import {
  CategoryBreakdownChart,
  DailySpendChart,
  PaidVsConsumedChart,
} from './Charts.tsx';
import {
  PaperclipPin,
  PassportCancellationMark,
  PolaroidMemoryCard,
  WashiTapeStrip,
} from './ScrapbookStickers.tsx';

interface SettlementViewProps {
  trip: Trip;
  report: TripFinancialReport;
  displayCurrency: CurrencyCode;
  activeMember: TripMember | null;
  onCloseTrip: () => Promise<unknown>;
  onReopenTrip: () => Promise<unknown>;
  onToggleSettlement: (transferKey: string) => Promise<unknown>;
}

export function SettlementView({
  trip,
  report,
  displayCurrency,
  activeMember,
  onCloseTrip,
  onReopenTrip,
  onToggleSettlement,
}: SettlementViewProps) {
  const [closing, setClosing] = useState(false);
  const [togglingKey, setTogglingKey] = useState<string | null>(null);
  const [copiedSummary, setCopiedSummary] = useState(false);

  const memberMap = useMemo(
    () => new Map(trip.members.map((m) => [m.id, m])),
    [trip.members]
  );

  const isAdmin = activeMember?.role === 'admin';
  const isClosed = trip.status === 'closed';

  async function handleCloseOrReopen() {
    setClosing(true);
    try {
      if (isClosed) {
        await onReopenTrip();
      } else {
        await onCloseTrip();
      }
    } catch {
      // Handled globally by actionError banner with retry
    } finally {
      setClosing(false);
    }
  }

  async function handleToggle(transferKey: string) {
    setTogglingKey(transferKey);
    try {
      await onToggleSettlement(transferKey);
    } catch {
      // Handled globally by actionError banner with retry
    } finally {
      setTogglingKey(null);
    }
  }

  async function handleCopySummary() {
    const lines = [
      `${trip.name} — Settlement Plan (${displayCurrency})`,
      `Total Trip Cost: ${formatMoney(report.totalCostMinor, displayCurrency)}`,
      `Average Per Person: ${formatMoney(report.perPersonAverageMinor, displayCurrency)}`,
      '',
      'Minimized Transfers:',
      ...(report.settlementTransfers.length === 0
        ? ['All balances are settled (0 transfers needed).']
        : report.settlementTransfers.map((t) => {
            const from = memberMap.get(t.fromMemberId)?.name ?? 'Traveler';
            const to = memberMap.get(t.toMemberId)?.name ?? 'Traveler';
            const state = t.isSettled ? ' [Settled]' : '';
            return `- ${from} pays ${to}: ${formatMoney(t.amountMinor, displayCurrency)}${state}`;
          })),
    ];

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedSummary(true);
      setTimeout(() => setCopiedSummary(false), 2000);
    } catch {
      // Ignore clipboard permission errors cleanly
    }
  }

  return (
    <div className="space-y-6">
      {/* Header Banner inspired by Starry Van Camp & Passport Closure Certificate */}
      <section className="relative rounded-3xl overflow-hidden bg-[#22192A] text-white border-4 border-[#FFFDF8] shadow-[0_18px_38px_-16px_rgba(34,25,42,0.55)] p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <PassportCancellationMark
          label={isClosed ? 'SETTLED & SEALED' : 'LIVE SUMMARY'}
          className="hidden lg:block absolute right-72 -top-3 w-24 h-24 text-amber-100/20 -rotate-12"
        />

        <div className="flex items-center gap-4 min-w-0 relative z-10">
          <div className="hidden sm:block">
            <PolaroidMemoryCard
              src={STARRY_VAN_PHOTO}
              alt="Camper van beneath starry night sky"
              tilt="-rotate-2"
              tapeTone="coral"
              sizeClass="w-14 h-16"
            />
          </div>
          <div className="space-y-1 min-w-0">
            <div className="text-xs font-medium text-amber-200/95">
              {isClosed ? 'Trip Closed & Locked' : 'Live End-of-Trip Preview'} · {displayCurrency}
              {displayCurrency !== trip.baseCurrency ? ` (base ${trip.baseCurrency})` : ''}
            </div>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-white">
              End-of-Trip Analysis &amp; Settlement
            </h1>
            <p className="text-sm text-amber-50/80">
              Minimized transfers resolve circular debts deterministically down to the exact cent.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0 relative z-10">
          <button
            type="button"
            onClick={handleCopySummary}
            className="btn-twilight-glass min-h-[44px] px-4 py-2 rounded-xl text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
          >
            {copiedSummary ? (
              <>
                <Check className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                <span>Copied Plan</span>
              </>
            ) : (
              <>
                <Copy className="w-4 h-4" aria-hidden="true" />
                <span>Copy Summary</span>
              </>
            )}
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={handleCloseOrReopen}
              disabled={closing}
              className={`min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer ${
                isClosed ? 'btn-kraft-tag' : 'btn-ticket-coral'
              }`}
            >
              {isClosed ? (
                <>
                  <Unlock className="w-4 h-4" aria-hidden="true" />
                  <span>{closing ? 'Reopening...' : 'Reopen Trip'}</span>
                </>
              ) : (
                <>
                  <Lock className="w-4 h-4" aria-hidden="true" />
                  <span>{closing ? 'Closing...' : 'Close Trip & Settle'}</span>
                </>
              )}
            </button>
          )}
        </div>
      </section>

      {/* 4 Summary Metrics */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="relative scrapbook-paper rounded-2xl p-4 sm:p-5 space-y-1">
          <WashiTapeStrip tone="ochre" className="hidden sm:block absolute -top-2 right-4 w-12 h-3 rotate-2" />
          <div className="text-xs font-medium text-[#66574C]">Total Trip Cost</div>
          <div className="font-mono-num text-2xl font-bold text-[#261B15]">
            {formatMoney(report.totalCostMinor, displayCurrency)}
          </div>
          <div className="text-xs text-[#66574C]">{report.expenseCount} total expenses</div>
        </div>

        <div className="scrapbook-paper rounded-2xl p-4 sm:p-5 space-y-1">
          <div className="text-xs font-medium text-[#66574C]">Per-Person Average</div>
          <div className="font-mono-num text-2xl font-bold text-[#261B15]">
            {formatMoney(report.perPersonAverageMinor, displayCurrency)}
          </div>
          <div className="text-xs text-[#66574C]">{trip.members.length} travelers</div>
        </div>

        <div className="scrapbook-paper rounded-2xl p-4 sm:p-5 space-y-1">
          <div className="text-xs font-medium text-[#66574C]">Simplified Transfers</div>
          <div className="font-mono-num text-2xl font-bold text-[#261B15]">
            {report.settlementTransfers.length}
          </div>
          <div className="text-xs text-[#66574C]">
            Total volume {formatMoney(report.totalSettlementVolumeMinor, displayCurrency)}
          </div>
        </div>

        <div className="scrapbook-paper rounded-2xl p-4 sm:p-5 space-y-1">
          <div className="text-xs font-medium text-[#66574C]">Settlement Progress</div>
          <div className="font-mono-num text-2xl font-bold text-[#261B15]">
            {report.settlementTransfers.length === 0
              ? '100%'
              : `${report.settledTransferCount} / ${report.settlementTransfers.length}`}
          </div>
          <div className="text-xs text-[#66574C]">
            {report.pendingTransferCount === 0
              ? 'All transfers completed'
              : `${report.pendingTransferCount} pending`}
          </div>
        </div>
      </section>

      {/* Minimized Settlement Plan */}
      <section className="relative scrapbook-paper rounded-2xl p-5 sm:p-6 space-y-4">
        <PaperclipPin className="hidden sm:block absolute -top-4 right-7" />

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EAE0CE] pb-4 pr-8">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#261B15]">
              Minimized Settlement Plan
            </h2>
            <p className="text-xs text-[#66574C] mt-0.5">
              Exact who-pays-whom instructions after canceling circular debts.
            </p>
          </div>
          <span className="text-xs font-mono-num font-medium text-[#5E4E42]">
            {report.settledTransferCount} settled · {report.pendingTransferCount} remaining
          </span>
        </div>

        {report.settlementTransfers.length === 0 ? (
          <div className="py-8 text-center space-y-2">
            <CheckCircle2 className="w-10 h-10 text-[#15803D] mx-auto" aria-hidden="true" />
            <div className="font-display text-base font-semibold text-[#261B15]">
              Everyone is squared up
            </div>
            <p className="text-sm text-[#66574C]">
              No transfers are needed based on the current expenses.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#EAE0CE]">
            {report.settlementTransfers.map((transfer) => {
              const fromMember = memberMap.get(transfer.fromMemberId);
              const toMember = memberMap.get(transfer.toMemberId);
              const isLoading = togglingKey === transfer.transferKey;

              return (
                <div
                  key={transfer.transferKey}
                  className={`py-4 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                    transfer.isSettled ? 'opacity-70' : ''
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="w-9 h-9 rounded-full text-xs font-bold text-white flex items-center justify-center shrink-0 border-2 border-[#FFFDF8] shadow-xs"
                      style={{ backgroundColor: fromMember?.color ?? '#1E293B' }}
                      aria-hidden="true"
                    >
                      {(fromMember?.name ?? '?').slice(0, 1).toUpperCase()}
                    </div>

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-[#261B15]">
                        <span className={transfer.isSettled ? 'line-through' : ''}>
                          {fromMember?.name ?? 'Traveler'}
                        </span>
                        <ArrowRight className="w-4 h-4 text-[#8E7C6D] shrink-0" aria-hidden="true" />
                        <span className={transfer.isSettled ? 'line-through' : ''}>
                          {toMember?.name ?? 'Traveler'}
                        </span>
                      </div>
                      <div className="text-xs text-[#66574C]">
                        {transfer.isSettled && transfer.settledAt
                          ? `Marked settled ${new Date(transfer.settledAt).toLocaleDateString()}`
                          : 'Direct settlement transfer'}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0">
                    <span className="font-mono-num text-lg font-bold text-[#261B15]">
                      {formatMoney(transfer.amountMinor, displayCurrency)}
                    </span>

                    <button
                      type="button"
                      onClick={() => handleToggle(transfer.transferKey)}
                      disabled={isLoading}
                      className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                        transfer.isSettled
                          ? 'bg-emerald-50 text-[#15803D] border border-emerald-300 hover:bg-emerald-100'
                          : 'btn-ticket-ink'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>
                        {isLoading
                          ? 'Updating...'
                          : transfer.isSettled
                            ? 'Settled'
                            : 'Mark as settled'}
                      </span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Charts Row: Category Breakdown & Day-Wise Trend */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="scrapbook-paper rounded-2xl p-5 sm:p-6 space-y-4">
          <div>
            <h2 className="font-display text-base font-semibold text-[#261B15]">
              Category Breakdown
            </h2>
            <p className="text-xs text-[#66574C] mt-0.5">
              Where the group budget went across Stay, Food, Transport, and Activities.
            </p>
          </div>
          <CategoryBreakdownChart
            items={report.categoryBreakdown}
            totalMinor={report.totalCostMinor}
            currency={displayCurrency}
          />
        </section>

        <section className="scrapbook-paper rounded-2xl p-5 sm:p-6 space-y-4">
          <div>
            <h2 className="font-display text-base font-semibold text-[#261B15]">
              Day-Wise Spending Trend
            </h2>
            <p className="text-xs text-[#66574C] mt-0.5">
              Tap any day bar to inspect exact daily spend and transaction count.
            </p>
          </div>
          <DailySpendChart days={report.dailyTrend} currency={displayCurrency} />
        </section>
      </div>

      {/* Paid vs Consumed Comparison */}
      <section className="scrapbook-paper rounded-2xl p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="font-display text-base font-semibold text-[#261B15]">
            Paid vs. Consumed Comparison
          </h2>
          <p className="text-xs text-[#66574C] mt-0.5">
            Out-of-pocket payments compared against each traveler&apos;s actual consumed share.
          </p>
        </div>
        <PaidVsConsumedChart
          summaries={report.memberSummaries}
          currency={displayCurrency}
        />
      </section>
    </div>
  );
}
