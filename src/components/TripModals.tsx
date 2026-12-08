import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Check, Copy, Link2, Users, X } from 'lucide-react';
import { CURRENCIES } from '../shared/accounting.ts';
import { lookupTripByCode } from '../lib/api.ts';
import type { JoinCodePreview } from '../lib/api.ts';
import type {
  CurrencyCode,
  MemberRole,
  TravelMode,
  Trip,
  TripMember,
} from '../shared/types.ts';
import { TRAVEL_MODE_OPTIONS } from '../shared/travelModes.ts';
import { PostageStampBadge, WashiTapeStrip } from './ScrapbookStickers.tsx';

function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(
    dt.getHours()
  )}:${pad(dt.getMinutes())}`;
}

export function CreateTripModal({
  isOpen,
  onClose,
  onCreate,
}: {
  isOpen: boolean;
  onClose: () => void;
  onCreate: (payload: {
    name: string;
    origin: string;
    destination: string;
    startDate: string;
    endDate: string;
    baseCurrency: CurrencyCode;
    adminName: string;
    initialTravelMode: TravelMode;
  }) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [origin, setOrigin] = useState('');
  const [destination, setDestination] = useState('');
  const [startDate, setStartDate] = useState('2026-12-10');
  const [endDate, setEndDate] = useState('2026-12-15');
  const [baseCurrency, setBaseCurrency] = useState<CurrencyCode>('USD');
  const [adminName, setAdminName] = useState('');
  const [initialTravelMode, setInitialTravelMode] = useState<TravelMode>('car');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await onCreate({
        name: name.trim(),
        origin: origin.trim(),
        destination: destination.trim(),
        startDate,
        endDate,
        baseCurrency,
        adminName: adminName.trim() || 'Trip Organizer',
        initialTravelMode,
      });
      setName('');
      setOrigin('');
      setDestination('');
      setAdminName('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create trip.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-[#211610]/58 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-trip-title"
    >
      <div className="relative w-full sm:max-w-lg bg-[#FDF9F0] rounded-t-3xl sm:rounded-2xl border border-[#CBB799] p-5 sm:p-6 max-h-[92vh] overflow-y-auto space-y-4 shadow-2xl">
        <WashiTapeStrip tone="ochre" className="hidden sm:block absolute -top-2 left-8 -rotate-2" />
        <div className="flex items-center justify-between gap-3">
          <h2 id="create-trip-title" className="font-display text-lg font-bold text-[#261B15]">
            Create New Trip
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#66574C] hover:bg-[#EFE4D2] cursor-pointer"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-sm text-rose-800">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="space-y-1">
            <label htmlFor="new-trip-name" className="block text-xs font-semibold text-[#4A3B31]">
              Trip Name
            </label>
            <input
              id="new-trip-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Kyoto Autumn Rail Loop"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-sm text-[#261B15] placeholder:text-[#857262] focus:outline-none focus:ring-2 focus:ring-[#BD384B]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="new-trip-origin" className="block text-xs font-semibold text-[#4A3B31]">
                Origin
              </label>
              <input
                id="new-trip-origin"
                type="text"
                required
                value={origin}
                onChange={(e) => setOrigin(e.target.value)}
                placeholder="e.g. Tokyo"
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-sm text-[#261B15] placeholder:text-[#857262] focus:outline-none focus:ring-2 focus:ring-[#BD384B]"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="new-trip-dest" className="block text-xs font-semibold text-[#4A3B31]">
                Destination
              </label>
              <input
                id="new-trip-dest"
                type="text"
                required
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
                placeholder="e.g. Osaka"
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-sm text-[#261B15] placeholder:text-[#857262] focus:outline-none focus:ring-2 focus:ring-[#BD384B]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="new-trip-start" className="block text-xs font-semibold text-[#4A3B31]">
                Start Date
              </label>
              <input
                id="new-trip-start"
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-sm text-[#261B15] focus:outline-none focus:ring-2 focus:ring-[#BD384B]"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="new-trip-end" className="block text-xs font-semibold text-[#4A3B31]">
                End Date
              </label>
              <input
                id="new-trip-end"
                type="date"
                required
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-sm text-[#261B15] focus:outline-none focus:ring-2 focus:ring-[#BD384B]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="new-trip-currency" className="block text-xs font-semibold text-[#4A3B31]">
                Base Currency
              </label>
              <select
                id="new-trip-currency"
                value={baseCurrency}
                onChange={(e) => setBaseCurrency(e.target.value as CurrencyCode)}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-sm text-[#261B15] focus:outline-none focus:ring-2 focus:ring-[#BD384B]"
              >
                {Object.values(CURRENCIES).map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="new-trip-mode" className="block text-xs font-semibold text-[#4A3B31]">
                Primary Travel Mode
              </label>
              <select
                id="new-trip-mode"
                value={initialTravelMode}
                onChange={(e) => setInitialTravelMode(e.target.value as TravelMode)}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-sm text-[#261B15] focus:outline-none focus:ring-2 focus:ring-[#BD384B]"
              >
                {TRAVEL_MODE_OPTIONS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor="new-trip-admin" className="block text-xs font-semibold text-[#4A3B31]">
              Your Name (Trip Admin)
            </label>
            <input
              id="new-trip-admin"
              type="text"
              required
              value={adminName}
              onChange={(e) => setAdminName(e.target.value)}
              placeholder="e.g. Alex Rivera"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-sm text-[#261B15] placeholder:text-[#857262] focus:outline-none focus:ring-2 focus:ring-[#BD384B]"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="btn-kraft-tag min-h-[44px] px-4 py-2 rounded-xl text-sm font-medium cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="btn-ticket-coral min-h-[44px] px-5 py-2 rounded-xl text-sm font-semibold disabled:opacity-60 cursor-pointer"
            >
              {submitting ? 'Creating...' : 'Create Trip'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function JoinTripModal({
  isOpen,
  initialCode,
  onClose,
  onJoin,
}: {
  isOpen: boolean;
  initialCode?: string;
  onClose: () => void;
  onJoin: (payload: { joinCode: string; name: string; joinedAt?: string }) => Promise<void>;
}) {
  const [joinCode, setJoinCode] = useState(initialCode || '');
  const [name, setName] = useState('');
  const [joinedAtLocal, setJoinedAtLocal] = useState(toLocalInput(new Date().toISOString()));
  const [preview, setPreview] = useState<JoinCodePreview | null>(null);
  const [lookingUp, setLookingUp] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen && initialCode) {
      setJoinCode(initialCode);
      handleLookup(initialCode);
    }
  }, [isOpen, initialCode]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  async function handleLookup(codeValue: string) {
    if (!codeValue.trim()) return;
    setLookingUp(true);
    setError(null);
    try {
      const info = await lookupTripByCode(codeValue);
      setPreview(info);
    } catch (err) {
      setPreview(null);
      setError(err instanceof Error ? err.message : 'Code not found.');
    } finally {
      setLookingUp(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await onJoin({
        joinCode: joinCode.trim(),
        name: name.trim(),
        joinedAt: joinedAtLocal ? new Date(joinedAtLocal).toISOString() : undefined,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not join trip.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-[#211610]/58 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="join-trip-title"
    >
      <div className="w-full sm:max-w-md bg-[#FDF9F0] rounded-t-3xl sm:rounded-2xl border border-[#CBB799] p-5 sm:p-6 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between gap-3">
          <h2 id="join-trip-title" className="font-display text-lg font-bold text-[#261B15]">
            Join Trip via Code
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#66574C] hover:bg-[#EFE4D2] cursor-pointer"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-sm text-rose-800">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1">
            <label htmlFor="join-code-input" className="block text-xs font-semibold text-[#4A3B31]">
              Join Code
            </label>
            <div className="flex gap-2">
              <input
                id="join-code-input"
                type="text"
                required
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="e.g. AML-4829"
                className="flex-1 min-h-[44px] px-3.5 py-2 rounded-xl border border-[#CBB799] bg-[#FFFDF8] font-mono-num text-sm text-[#261B15] placeholder:text-[#857262] uppercase tracking-wider focus:outline-none focus:ring-2 focus:ring-[#BD384B]"
              />
              <button
                type="button"
                onClick={() => handleLookup(joinCode)}
                disabled={lookingUp}
                className="btn-airmail min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
              >
                {lookingUp ? 'Checking...' : 'Preview'}
              </button>
            </div>
          </div>

          {preview && (
            <div className="scrapbook-inset rounded-xl p-3.5 space-y-1">
              <div className="font-semibold text-sm text-[#261B15]">{preview.name}</div>
              <div className="text-xs text-[#66574C]">
                {preview.origin} to {preview.destination} · {preview.memberCount} members ·{' '}
                {preview.baseCurrency}
              </div>
            </div>
          )}

          <div className="space-y-1">
            <label htmlFor="join-member-name" className="block text-xs font-semibold text-[#4A3B31]">
              Your Display Name
            </label>
            <input
              id="join-member-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Jordan Kim"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-sm text-[#261B15] placeholder:text-[#857262] focus:outline-none focus:ring-2 focus:ring-[#BD384B]"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="join-date-input" className="block text-xs font-semibold text-[#4A3B31]">
              Joining Date &amp; Time
            </label>
            <input
              id="join-date-input"
              type="datetime-local"
              value={joinedAtLocal}
              onChange={(e) => setJoinedAtLocal(e.target.value)}
              className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-sm text-[#261B15] focus:outline-none focus:ring-2 focus:ring-[#BD384B]"
            />
            <p className="text-[11px] text-[#66574C]">
              Expenses dated before your join time are automatically excluded from your balance.
            </p>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="btn-kraft-tag min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="btn-ticket-teal min-h-[44px] px-5 py-2 rounded-xl text-sm font-semibold disabled:opacity-60 cursor-pointer"
            >
              {submitting ? 'Joining...' : 'Join Trip'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function InviteShareModal({
  isOpen,
  trip,
  onClose,
}: {
  isOpen: boolean;
  trip: Trip;
  onClose: () => void;
}) {
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const shareUrl = `${window.location.origin}/?join=${encodeURIComponent(trip.joinCode)}`;

  async function copyText(text: string, kind: 'link' | 'code') {
    try {
      await navigator.clipboard.writeText(text);
      if (kind === 'link') {
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 2000);
      } else {
        setCopiedCode(true);
        setTimeout(() => setCopiedCode(false), 2000);
      }
    } catch {
      // Ignore clipboard failures
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-[#211610]/58 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="invite-modal-title"
    >
      <div className="w-full sm:max-w-md bg-[#FDF9F0] rounded-t-3xl sm:rounded-2xl border border-[#CBB799] p-5 sm:p-6 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Link2 className="w-5 h-5 text-[#BD384B]" aria-hidden="true" />
            <h2 id="invite-modal-title" className="font-display text-lg font-bold text-[#261B15]">
              Invite Travelers
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#66574C] hover:bg-[#EFE4D2] cursor-pointer"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="text-sm text-[#5E4E42]">
          Share this invite link or join pass with your group. Late joiners automatically track
          their exact join date.
        </p>

        <div className="space-y-3">
          <div className="scrapbook-inset rounded-xl p-3.5 space-y-2">
            <div className="text-xs font-medium text-[#66574C]">Shareable Invite Link</div>
            <div className="text-xs font-mono-num text-[#261B15] break-all">{shareUrl}</div>
            <button
              type="button"
              onClick={() => copyText(shareUrl, 'link')}
              className="btn-ticket-coral w-full min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {copiedLink ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>{copiedLink ? 'Invite Link Copied' : 'Copy Invite Link'}</span>
            </button>
          </div>

          <div className="scrapbook-inset rounded-xl p-3.5 flex items-center justify-between gap-3">
            <PostageStampBadge code={trip.joinCode} subtitle="JOIN PASS" tone="coral" />
            <button
              type="button"
              onClick={() => copyText(trip.joinCode, 'code')}
              className="btn-kraft-tag min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {copiedCode ? <Check className="w-4 h-4 text-[#15803D]" /> : <Copy className="w-4 h-4" />}
              <span>{copiedCode ? 'Copied' : 'Copy Code'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function TripSettingsModal({
  isOpen,
  trip,
  onClose,
  onSave,
  onChangeCurrency,
}: {
  isOpen: boolean;
  trip: Trip;
  onClose: () => void;
  onSave: (payload: {
    name: string;
    origin: string;
    destination: string;
    startDate: string;
    endDate: string;
    baseCurrency: CurrencyCode;
    expectedVersion: number;
  }) => Promise<Trip>;
  onChangeCurrency: (payload: {
    baseCurrency: CurrencyCode;
    convertAmounts: boolean;
    expectedVersion: number;
  }) => Promise<Trip>;
}) {
  const [name, setName] = useState(trip.name);
  const [origin, setOrigin] = useState(trip.origin);
  const [destination, setDestination] = useState(trip.destination);
  const [startDate, setStartDate] = useState(trip.startDate);
  const [endDate, setEndDate] = useState(trip.endDate);
  const [baseCurrency, setBaseCurrency] = useState<CurrencyCode>(trip.baseCurrency);
  const [convertAmounts, setConvertAmounts] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setName(trip.name);
      setOrigin(trip.origin);
      setDestination(trip.destination);
      setStartDate(trip.startDate);
      setEndDate(trip.endDate);
      setBaseCurrency(trip.baseCurrency);
      setConvertAmounts(true);
      setError(null);
    }
  }, [isOpen, trip]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const currencyChanged = baseCurrency !== trip.baseCurrency;
      const savedTrip = await onSave({
        name: name.trim(),
        origin: origin.trim(),
        destination: destination.trim(),
        startDate,
        endDate,
        baseCurrency: currencyChanged ? trip.baseCurrency : baseCurrency,
        expectedVersion: trip.version,
      });
      if (currencyChanged) {
        await onChangeCurrency({
          baseCurrency,
          convertAmounts,
          expectedVersion: savedTrip.version,
        });
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update settings.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-[#211610]/58 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="trip-settings-title"
    >
      <div className="w-full sm:max-w-lg bg-[#FDF9F0] rounded-t-3xl sm:rounded-2xl border border-[#CBB799] p-5 sm:p-6 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between gap-3">
          <h2 id="trip-settings-title" className="font-display text-lg font-bold text-[#261B15]">
            Trip Settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#66574C] hover:bg-[#EFE4D2] cursor-pointer"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-sm text-rose-800">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="space-y-1">
            <label htmlFor="set-trip-name" className="block text-xs font-semibold text-[#4A3B31]">
              Trip Name
            </label>
            <input
              id="set-trip-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-sm text-[#261B15] focus:outline-none focus:ring-2 focus:ring-[#BD384B]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="set-origin" className="block text-xs font-semibold text-[#4A3B31]">
                Origin
              </label>
              <input
                id="set-origin"
                type="text"
                required
                value={origin}
                onChange={(e) => setOrigin(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-sm text-[#261B15] focus:outline-none focus:ring-2 focus:ring-[#BD384B]"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="set-dest" className="block text-xs font-semibold text-[#4A3B31]">
                Destination
              </label>
              <input
                id="set-dest"
                type="text"
                required
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-sm text-[#261B15] focus:outline-none focus:ring-2 focus:ring-[#BD384B]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="set-start" className="block text-xs font-semibold text-[#4A3B31]">
                Start Date
              </label>
              <input
                id="set-start"
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-sm text-[#261B15] focus:outline-none focus:ring-2 focus:ring-[#BD384B]"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="set-end" className="block text-xs font-semibold text-[#4A3B31]">
                End Date
              </label>
              <input
                id="set-end"
                type="date"
                required
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-sm text-[#261B15] focus:outline-none focus:ring-2 focus:ring-[#BD384B]"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor="set-currency" className="block text-xs font-semibold text-[#4A3B31]">
              Base Currency
            </label>
            <select
              id="set-currency"
              value={baseCurrency}
              onChange={(e) => setBaseCurrency(e.target.value as CurrencyCode)}
              className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-sm text-[#261B15] focus:outline-none focus:ring-2 focus:ring-[#BD384B]"
            >
              {Object.values(CURRENCIES).map((c) => (
                <option key={c.code} value={c.code}>
                  {c.label}
                </option>
              ))}
            </select>
            {baseCurrency !== trip.baseCurrency && (
              <label className="flex items-center gap-2 pt-1.5 text-xs text-[#4A3B31] cursor-pointer">
                <input
                  type="checkbox"
                  checked={convertAmounts}
                  onChange={(e) => setConvertAmounts(e.target.checked)}
                  className="w-4 h-4 rounded border-[#CBB799] text-[#BD384B] focus:ring-[#BD384B]"
                />
                <span>
                  Convert existing expense amounts from {trip.baseCurrency} to {baseCurrency}
                </span>
              </label>
            )}
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="btn-kraft-tag min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="btn-ticket-ink min-h-[44px] px-5 py-2 rounded-xl text-sm font-semibold disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'Saving...' : 'Save Settings'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function MemberManageModal({
  isOpen,
  trip,
  editingMember,
  onClose,
  onAddMember,
  onUpdateMember,
}: {
  isOpen: boolean;
  trip: Trip;
  editingMember: TripMember | null;
  onClose: () => void;
  onAddMember: (payload: {
    name: string;
    role: MemberRole;
    joinedAt: string;
    leftAt: string | null;
  }) => Promise<unknown>;
  onUpdateMember: (
    memberId: string,
    payload: {
      name: string;
      role: MemberRole;
      joinedAt: string;
      leftAt: string | null;
    }
  ) => Promise<unknown>;
}) {
  const [name, setName] = useState('');
  const [role, setRole] = useState<MemberRole>('member');
  const [joinedLocal, setJoinedLocal] = useState('');
  const [hasLeft, setHasLeft] = useState(false);
  const [leftLocal, setLeftLocal] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    if (editingMember) {
      setName(editingMember.name);
      setRole(editingMember.role);
      setJoinedLocal(toLocalInput(editingMember.joinedAt));
      setHasLeft(Boolean(editingMember.leftAt));
      setLeftLocal(
        editingMember.leftAt
          ? toLocalInput(editingMember.leftAt)
          : toLocalInput(new Date().toISOString())
      );
    } else {
      setName('');
      setRole('member');
      setJoinedLocal(`${trip.startDate}T08:00`);
      setHasLeft(false);
      setLeftLocal(`${trip.endDate}T18:00`);
    }
  }, [isOpen, editingMember, trip]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const payload = {
        name: name.trim(),
        role,
        joinedAt: new Date(joinedLocal).toISOString(),
        leftAt: hasLeft && leftLocal ? new Date(leftLocal).toISOString() : null,
      };
      if (editingMember) {
        await onUpdateMember(editingMember.id, payload);
      } else {
        await onAddMember(payload);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save member.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-[#211610]/58 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="member-modal-title"
    >
      <div className="w-full sm:max-w-md bg-[#FDF9F0] rounded-t-3xl sm:rounded-2xl border border-[#CBB799] p-5 sm:p-6 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-[#0F766E]" aria-hidden="true" />
            <h2 id="member-modal-title" className="font-display text-lg font-bold text-[#261B15]">
              {editingMember ? 'Manage Traveler' : 'Add Traveler'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#66574C] hover:bg-[#EFE4D2] cursor-pointer"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-sm text-rose-800">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1">
            <label htmlFor="mem-name" className="block text-xs font-semibold text-[#4A3B31]">
              Traveler Name
            </label>
            <input
              id="mem-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Elena Gomez"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-sm text-[#261B15] placeholder:text-[#857262] focus:outline-none focus:ring-2 focus:ring-[#BD384B]"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="mem-role" className="block text-xs font-semibold text-[#4A3B31]">
              Role
            </label>
            <select
              id="mem-role"
              value={role}
              onChange={(e) => setRole(e.target.value as MemberRole)}
              className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-sm text-[#261B15] focus:outline-none focus:ring-2 focus:ring-[#BD384B]"
            >
              <option value="member">Member</option>
              <option value="admin">Trip Admin</option>
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="mem-joined" className="block text-xs font-semibold text-[#4A3B31]">
              Joined Trip Date &amp; Time
            </label>
            <input
              id="mem-joined"
              type="datetime-local"
              required
              value={joinedLocal}
              onChange={(e) => setJoinedLocal(e.target.value)}
              className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-sm text-[#261B15] focus:outline-none focus:ring-2 focus:ring-[#BD384B]"
            />
            <p className="text-[11px] text-[#66574C]">
              Expenses before this time exclude this member unless overridden by a Trip Admin.
            </p>
          </div>

          <div className="space-y-2 pt-2 border-t border-[#DFD1B8]">
            <label className="min-h-[44px] flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={hasLeft}
                onChange={(e) => setHasLeft(e.target.checked)}
                className="w-4 h-4 rounded border-[#CBB799] text-[#BD384B] focus:ring-[#BD384B]"
              />
              <span className="text-xs font-semibold text-[#261B15]">
                Mark traveler as departed early / inactive
              </span>
            </label>

            {hasLeft && (
              <div className="space-y-1">
                <label htmlFor="mem-left" className="block text-xs font-semibold text-[#4A3B31]">
                  Left Trip Date &amp; Time
                </label>
                <input
                  id="mem-left"
                  type="datetime-local"
                  required
                  value={leftLocal}
                  onChange={(e) => setLeftLocal(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-sm text-[#261B15] focus:outline-none focus:ring-2 focus:ring-[#BD384B]"
                />
                <p className="text-[11px] text-[#66574C]">
                  Subsequent expenses after this timestamp exclude them automatically.
                </p>
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="btn-kraft-tag min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="btn-ticket-ink min-h-[44px] px-5 py-2 rounded-xl text-sm font-semibold disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'Saving...' : editingMember ? 'Save Changes' : 'Add Traveler'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
