import { useState } from 'react';
import {
  ArrowRight,
  Calendar,
  Check,
  Copy,
  Edit3,
  Link2,
  MapPin,
  Settings,
  Shield,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  DESK_FLATLAY_PHOTO,
  DREAM_ROAD_POSTER,
  NEW_YORK_SKYLINE_DUSK,
  PLANE_WINDOW_PHOTO,
  SCRAPBOOK_COLLAGE_PHOTO,
  SKYLINE_FLIGHT_PHOTO,
  TRAVEL_COLLAGE_STAMPS,
  VINTAGE_MAP_STAMPS,
  VINTAGE_MAP_STEAMBOAT,
} from '../lib/travelMedia.ts';
import { formatMoney } from '../shared/accounting.ts';
import type { TripFinancialReport } from '../shared/accounting.ts';
import type { CurrencyCode, Trip, TripMember } from '../shared/types.ts';
import {
  CompassSticker,
  PaperclipPin,
  PassportCancellationMark,
  PolaroidMemoryCard,
  PostageStampBadge,
  WashiTapeStrip,
} from './ScrapbookStickers.tsx';
import type { AppTab } from './TopNav.tsx';

interface OverviewViewProps {
  trip: Trip;
  report: TripFinancialReport;
  displayCurrency: CurrencyCode;
  activeMember: TripMember | null;
  onNavigate: (tab: AppTab) => void;
  onAddExpense: () => void;
  onOpenInvite: () => void;
  onOpenSettings: () => void;
  onOpenAddMember: () => void;
  onEditMember: (member: TripMember) => void;
}

function formatDateShort(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(dt);
}

function formatRange(startDate: string, endDate: string): string {
  const s = new Date(`${startDate}T00:00:00`);
  const e = new Date(`${endDate}T00:00:00`);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) {
    return `${startDate} – ${endDate}`;
  }
  const fmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
  return `${fmt.format(s)} – ${fmt.format(e)}, ${e.getFullYear()}`;
}

export function OverviewView({
  trip,
  report,
  displayCurrency,
  activeMember,
  onNavigate,
  onAddExpense,
  onOpenInvite,
  onOpenSettings,
  onOpenAddMember,
  onEditMember,
}: OverviewViewProps) {
  const [copiedCode, setCopiedCode] = useState(false);
  const [heroImageBroken, setHeroImageBroken] = useState(false);

  const isAdmin = activeMember?.role === 'admin';
  const activeTravelersCount = trip.members.filter((m) => !m.leftAt).length;
  const earlyLeaversCount = trip.members.length - activeTravelersCount;

  async function handleCopyCode() {
    try {
      await navigator.clipboard.writeText(trip.joinCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      onOpenInvite();
    }
  }

  return (
    <div className="space-y-8">
      {/* Scrapbook Postcard Hero with Washi Tape, Passport Stamp & Polaroid Keepsakes */}
      <section className="relative rounded-3xl bg-[#271824] text-white border-4 border-[#FFFDF8] shadow-[0_18px_38px_-16px_rgba(45,28,16,0.52)] p-6 sm:p-8 lg:min-h-[245px] flex flex-col justify-between gap-6">
        {/* Background Highway Poster (Clipped neatly inside frame) */}
        <div className="absolute inset-0 rounded-[20px] overflow-hidden pointer-events-none select-none">
          {!heroImageBroken && (
            <img
              src={DREAM_ROAD_POSTER}
              alt="Pink vintage convertible driving along a sunlit coastal highway"
              referrerPolicy="no-referrer"
              onError={() => setHeroImageBroken(true)}
              className="w-full h-full object-cover object-[50%_70%] opacity-65"
            />
          )}
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-r from-[#1D121D]/90 via-[#381C2F]/72 to-[#6B334B]/48"
          />
        </div>

        {/* Tactile Washi Tape Corners + Passport Cancellation Stamp */}
        <WashiTapeStrip
          tone="ochre"
          className="hidden sm:block absolute -top-2 left-8 -rotate-3 z-20"
        />
        <WashiTapeStrip
          tone="sage"
          className="hidden sm:block absolute -top-2 right-12 rotate-2 z-20"
        />
        <PassportCancellationMark
          label="TRAVEL LEDGER"
          className="hidden lg:block absolute top-4 right-56 w-24 h-24 text-amber-100/22 rotate-12 z-10"
        />

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="space-y-2.5 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-amber-100/90">
              <span className="italic font-display text-sm text-amber-200">
                {trip.status === 'closed' ? 'Archived trip journal' : 'Field notes & live ledger'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-num">{formatRange(trip.startDate, trip.endDate)}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-num">
                {displayCurrency}
                {displayCurrency !== trip.baseCurrency ? ` (base ${trip.baseCurrency})` : ''}
              </span>
            </div>

            <h1 className="font-display text-2xl sm:text-4xl font-bold tracking-tight text-[#FFFDF9] text-balance">
              {trip.name}
            </h1>

            <div className="flex flex-wrap items-center gap-2 text-sm text-amber-50/90">
              <MapPin className="w-4 h-4 text-amber-300 shrink-0" aria-hidden="true" />
              <span>
                {trip.origin} to {trip.destination}
              </span>
              <span aria-hidden="true" className="text-amber-200/50">·</span>
              <span className="font-mono-num">{trip.stops.length} stops</span>
              <span aria-hidden="true" className="text-amber-200/50">·</span>
              <span className="font-mono-num">{trip.members.length} travelers</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onOpenInvite}
              className="btn-airmail min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <Link2 className="w-4 h-4 text-[#BD384B]" aria-hidden="true" />
              <span>Invite Group</span>
            </button>

            {isAdmin && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="btn-twilight-glass min-h-[44px] px-4 py-2 rounded-xl text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                aria-label="Edit trip settings"
              >
                <Settings className="w-4 h-4" aria-hidden="true" />
                <span>Trip Settings</span>
              </button>
            )}

            <div className="text-xs text-amber-100/85 font-mono-num pl-1">
              Pass: <strong className="text-white tracking-wider">{trip.joinCode}</strong>
            </div>
          </div>
        </div>

        {/* Desktop Polaroid Keepsake Cluster (Showcases attached visual inspirations cleanly) */}
        <div className="hidden xl:flex items-center gap-3 absolute -top-5 right-6 z-20">
          <PolaroidMemoryCard
            src={PLANE_WINDOW_PHOTO}
            alt="Sunset airplane window with passport and coffee"
            caption="Window seat"
            tilt="-rotate-3"
            tapeTone="coral"
            sizeClass="w-16 h-16"
          />
          <PolaroidMemoryCard
            src={DESK_FLATLAY_PHOTO}
            alt="Postcard flatlay and route map"
            caption="Postcards"
            tilt="rotate-3"
            tapeTone="navy"
            sizeClass="w-16 h-16"
          />
        </div>
      </section>

      {/* 4-Column Archival Cream KPI Strip */}
      <section aria-label="Trip financial summary" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="relative scrapbook-paper rounded-2xl p-4 sm:p-5 space-y-1">
          <WashiTapeStrip tone="coral" className="hidden sm:block absolute -top-2 right-5 w-12 h-3 rotate-2" />
          <div className="text-xs font-medium text-[#66574C]">Total Trip Cost</div>
          <div className="font-mono-num text-2xl font-bold text-[#261B15]">
            {formatMoney(report.totalCostMinor, displayCurrency)}
          </div>
          <div className="text-xs text-[#66574C]">
            {report.expenseCount} {report.expenseCount === 1 ? 'expense logged' : 'expenses logged'}
          </div>
        </div>

        <div className="scrapbook-paper rounded-2xl p-4 sm:p-5 space-y-1">
          <div className="text-xs font-medium text-[#66574C]">Avg. Per Traveler</div>
          <div className="font-mono-num text-2xl font-bold text-[#261B15]">
            {formatMoney(report.perPersonAverageMinor, displayCurrency)}
          </div>
          <div className="text-xs text-[#66574C]">
            Across {trip.members.length} {trip.members.length === 1 ? 'member' : 'members'}
          </div>
        </div>

        <div className="scrapbook-paper rounded-2xl p-4 sm:p-5 space-y-1">
          <div className="text-xs font-medium text-[#66574C]">Group Timeline</div>
          <div className="font-mono-num text-2xl font-bold text-[#261B15]">
            {activeTravelersCount} active
          </div>
          <div className="text-xs text-[#66574C]">
            {earlyLeaversCount > 0
              ? `${earlyLeaversCount} departed early`
              : 'All travelers active'}
          </div>
        </div>

        <div className="relative scrapbook-paper rounded-2xl p-4 sm:p-5 space-y-1">
          <WashiTapeStrip tone="sage" className="hidden sm:block absolute -top-2 right-5 w-12 h-3 -rotate-2" />
          <div className="text-xs font-medium text-[#66574C]">Settlement Plan</div>
          <div className="font-mono-num text-2xl font-bold text-[#261B15]">
            {report.settlementTransfers.length === 0
              ? 'All Clear'
              : `${report.pendingTransferCount} pending`}
          </div>
          <div className="text-xs text-[#66574C]">
            {report.settlementTransfers.length === 0
              ? 'No transfers owed'
              : `${report.settledTransferCount} of ${report.settlementTransfers.length} settled`}
          </div>
        </div>
      </section>

      {/* Main 2-Column Scrapbook Desk Spread */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Live Member Balances Ledger Sheet */}
        <section className="relative lg:col-span-7 scrapbook-paper rounded-2xl p-5 sm:p-6 space-y-5">
          <PaperclipPin className="hidden sm:block absolute -top-4 right-7" />

          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EAE0CE] pb-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#261B15]">
                Live Group Balances
              </h2>
              <p className="text-xs text-[#66574C] mt-0.5">
                Real-time net positions reflecting join dates, exits, and split overrides.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('settle')}
              className="btn-kraft-tag min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <span>View Settlement Plan</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="divide-y divide-[#EAE0CE]">
            {report.memberSummaries.map(({ member, paidMinor, consumedMinor, netMinor }) => {
              const isSelf = activeMember?.id === member.id;
              return (
                <div
                  key={member.id}
                  className="py-3.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className="w-10 h-10 rounded-full text-sm font-semibold text-white flex items-center justify-center shrink-0 mt-0.5 border-2 border-[#FFFDF8] shadow-xs"
                      style={{ backgroundColor: member.color }}
                      aria-hidden="true"
                    >
                      {member.name.slice(0, 1).toUpperCase()}
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-[#261B15] truncate">
                          {member.name}
                        </span>
                        {isSelf && (
                          <span className="text-xs font-semibold text-[#9E2A48]">· You</span>
                        )}
                        <span className="text-xs text-[#66574C]">
                          · {member.role === 'admin' ? 'Trip Admin' : 'Member'}
                        </span>
                      </div>
                      <div className="text-xs text-[#66574C]">
                        Joined {formatDateShort(member.joinedAt)}
                        {member.leftAt ? ` · Left ${formatDateShort(member.leftAt)}` : ''}
                      </div>
                      <div className="text-xs text-[#66574C] font-mono-num">
                        Paid {formatMoney(paidMinor, displayCurrency)} · Consumed{' '}
                        {formatMoney(consumedMinor, displayCurrency)}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-3 pl-13 sm:pl-0 shrink-0">
                    <div className="text-left sm:text-right">
                      <div
                        className={`font-mono-num text-base font-bold ${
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
                        className={`text-xs font-semibold ${
                          netMinor > 0
                            ? 'text-[#15803D]'
                            : netMinor < 0
                              ? 'text-[#BE123C]'
                              : 'text-[#66574C]'
                        }`}
                      >
                        {netMinor > 0
                          ? 'Owed to them'
                          : netMinor < 0
                            ? 'Owes group'
                            : 'Settled'}
                      </div>
                    </div>

                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => onEditMember(member)}
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#66574C] hover:text-[#261B15] hover:bg-[#F4E9D6] transition-colors cursor-pointer"
                        aria-label={`Manage ${member.name}`}
                        title={`Manage ${member.name}`}
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Right: Postage Stamp Invite, Role Controls, Route & Keepsakes */}
        <div className="lg:col-span-5 space-y-6">
          <section className="scrapbook-paper rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-[#0F766E]" aria-hidden="true" />
                <h2 className="font-display text-base font-semibold text-[#261B15]">
                  Invite &amp; Member Access
                </h2>
              </div>
              {isAdmin && (
                <button
                  type="button"
                  onClick={onOpenAddMember}
                  disabled={trip.status === 'closed'}
                  className="btn-ticket-ink min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-semibold disabled:opacity-45 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Add Member</span>
                </button>
              )}
            </div>

            <div className="scrapbook-inset rounded-xl p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <PostageStampBadge code={trip.joinCode} subtitle="JOIN PASS" tone="coral" />
                <div className="hidden sm:block text-xs text-[#66574C]">
                  Share link or stamp code with late joiners
                </div>
              </div>
              <button
                type="button"
                onClick={handleCopyCode}
                className="btn-kraft-tag min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                {copiedCode ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#15803D]" aria-hidden="true" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Copy Code</span>
                  </>
                )}
              </button>
            </div>

            <div className="flex items-start gap-2.5 text-xs text-[#5E4E42]">
              <Shield className="w-4 h-4 text-[#BD384B] shrink-0 mt-0.5" aria-hidden="true" />
              <p>
                {isAdmin
                  ? 'You are acting as Trip Admin. You can edit trip dates, mark early departures, override late-joiner exclusions, and close & settle the trip.'
                  : 'You are viewing as a Member. You can add route stops, log expenses, and track balances. Switch to a Trip Admin profile to manage member timelines or close the trip.'}
              </p>
            </div>
          </section>

          {/* Route Quick Snapshot with Compass Sticker */}
          <section className="relative scrapbook-paper rounded-2xl p-5 sm:p-6 space-y-4">
            <CompassSticker className="hidden sm:block absolute -top-5 -right-3 w-12 h-12 rotate-12" />

            <div className="flex items-center justify-between gap-3 pr-8 sm:pr-10">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[#BD384B]" aria-hidden="true" />
                <h2 className="font-display text-base font-semibold text-[#261B15]">
                  Route Snapshot
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('route')}
                className="text-xs font-semibold text-[#9E2A48] hover:text-[#781E37] transition-colors cursor-pointer"
              >
                Edit route
              </button>
            </div>

            <ol className="space-y-2.5">
              {trip.stops.slice(0, 5).map((stop, idx) => (
                <li key={stop.id} className="flex items-center justify-between gap-3 text-sm">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="font-mono-num text-xs font-bold text-[#BD384B] w-5 shrink-0">
                      0{idx + 1}
                    </span>
                    <span className="font-medium text-[#261B15] truncate">{stop.name}</span>
                  </div>
                  <span className="text-xs text-[#66574C] whitespace-nowrap shrink-0">
                    {idx === 0
                      ? 'Origin'
                      : idx === trip.stops.length - 1
                        ? 'Destination'
                        : stop.travelModeToNext
                          ? `via ${stop.travelModeToNext}`
                          : 'Stop'}
                  </span>
                </li>
              ))}
            </ol>

            {trip.stops.length > 5 && (
              <p className="text-xs text-[#66574C]">
                + {trip.stops.length - 5} more stops in full route planner
              </p>
            )}
          </section>

          {/* Travel Scrapbook Keepsake Strip + Quick Wrap-Up Action */}
          <section className="rounded-2xl bg-[#B0A8F6] text-[#211934] border-2 border-[#8C80E8]/50 shadow-xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h3 className="font-display text-base font-semibold text-[#211934]">
                  Ready to wrap up?
                </h3>
                <p className="text-xs text-[#4A426E] mt-0.5">
                  Review category charts and settle with minimized transfers.
                </p>
              </div>
              <button
                type="button"
                onClick={
                  trip.expenses.length === 0 ? onAddExpense : () => onNavigate('settle')
                }
                className="btn-ticket-teal min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                {trip.expenses.length === 0 ? 'Log First Expense' : 'Close & Settle'}
              </button>
            </div>

            <div className="pt-4 border-t border-[#988FEF]/60 flex items-center gap-4 overflow-x-auto pb-2 scrollbar-thin">
              <PolaroidMemoryCard
                src={SKYLINE_FLIGHT_PHOTO}
                alt="Tokyo upward cityscape view framing an airplane"
                caption="Tokyo"
                tilt="-rotate-3"
                tapeTone="ochre"
                sizeClass="w-28 h-32"
              />
              <PolaroidMemoryCard
                src={TRAVEL_COLLAGE_STAMPS}
                alt="Travel stamp collage and passport"
                caption="Global"
                tilt="rotate-2"
                tapeTone="coral"
                sizeClass="w-28 h-32"
              />
              <PolaroidMemoryCard
                src={VINTAGE_MAP_STAMPS}
                alt="Vintage map stamps and air mail"
                caption="Stamps"
                tilt="-rotate-1"
                tapeTone="sage"
                sizeClass="w-28 h-32"
              />
              <PolaroidMemoryCard
                src={PLANE_WINDOW_PHOTO}
                alt="Airplane window glowing with golden sunset over clouds"
                caption="Window Seat"
                tilt="rotate-3"
                tapeTone="navy"
                sizeClass="w-28 h-32"
              />
              <PolaroidMemoryCard
                src={SCRAPBOOK_COLLAGE_PHOTO}
                alt="Vintage compass and suitcases"
                caption="Keepsake"
                tilt="-rotate-2"
                tapeTone="ochre"
                sizeClass="w-28 h-32"
              />
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
