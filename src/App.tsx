import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import type { User } from '@supabase/supabase-js';
import {
  AlertTriangle,
  ArrowRightLeft,
  Check,
  Coins,
  KeyRound,
  LogIn,
  LogOut,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Ticket,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import * as api from './lib/api.ts';
import { ApiError } from './lib/api.ts';
import { getSupabaseClient, isSupabaseConfigured } from './lib/supabase.ts';
import { getGoogleMapsApiKey } from './lib/mapsConfig.ts';
import { DREAM_ROAD_POSTER } from './lib/travelMedia.ts';
import {
  CURRENCIES,
  computeTripFinancials,
  convertReportCurrency,
  getDefaultExchangeRate,
} from './shared/accounting.ts';
import type { CurrencyCode, Expense, Trip, TripMember } from './shared/types.ts';
import { ExpenseModal } from './components/ExpenseModal.tsx';
import { ExpensesView } from './components/ExpensesView.tsx';
import { OverviewView } from './components/OverviewView.tsx';
import { RoutePlannerView } from './components/RoutePlannerView.tsx';
import { SettlementView } from './components/SettlementView.tsx';
import { TopNav } from './components/TopNav.tsx';
import type { AppTab } from './components/TopNav.tsx';
import { TripSwitcher } from './components/TripSwitcher.tsx';
import {
  CreateTripModal,
  InviteShareModal,
  JoinTripModal,
  MemberManageModal,
  TripSettingsModal,
} from './components/TripModals.tsx';

const KNOWN_TRIPS_STORAGE_KEY = 'tripsplit_known_trip_ids_v1';
const DEMO_TRIP_ID = 'trip_amalfi_2026';

function readKnownTripIds(): string[] {
  try {
    const raw = window.localStorage.getItem(KNOWN_TRIPS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === 'string' && id.trim().length > 0);
  } catch {
    return [];
  }
}

function rememberTripId(tripId: string): string[] {
  const current = readKnownTripIds();
  if (current.includes(tripId)) return current;
  const next = [...current, tripId];
  try {
    window.localStorage.setItem(KNOWN_TRIPS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota or private mode errors
  }
  return next;
}

function TripLoadingSkeleton() {
  return (
    <div className="space-y-8 animate-pulse" aria-label="Loading trip workspace">
      <div className="h-48 sm:h-56 rounded-3xl bg-[#E9DAC3]/75 border border-[#D9C9B0]" />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-24 rounded-2xl scrapbook-paper p-5 space-y-2">
            <div className="h-3 w-20 bg-[#E6D6BF] rounded" />
            <div className="h-6 w-28 bg-[#DFCBB0] rounded" />
            <div className="h-3 w-24 bg-[#EFE4D2] rounded" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 h-72 rounded-2xl scrapbook-paper" />
        <div className="lg:col-span-5 h-72 rounded-2xl scrapbook-paper" />
      </div>
    </div>
  );
}

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAuthSuccess: (user: User | null) => void;
}

function AuthModal({ isOpen, onClose, onAuthSuccess }: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [guestLoading, setGuestLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const supabase = getSupabaseClient();

  async function handleEmailSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    if (!supabase) {
      setErrorMsg('Supabase Auth is not configured in this environment.');
      return;
    }

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setErrorMsg('Please enter both an email address and password.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({
          email: trimmedEmail,
          password,
        });
        if (error) {
          setErrorMsg(error.message);
          return;
        }
        if (data.session?.user) {
          onAuthSuccess(data.session.user);
          setEmail('');
          setPassword('');
          onClose();
        } else {
          setInfoMsg('Account created. You can now sign in with your email and password.');
          setMode('login');
        }
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: trimmedEmail,
          password,
        });
        if (error) {
          setErrorMsg(error.message);
          return;
        }
        onAuthSuccess(data.user ?? null);
        setEmail('');
        setPassword('');
        onClose();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGuestSignIn() {
    setErrorMsg(null);
    setInfoMsg(null);

    if (!supabase) {
      setErrorMsg('Supabase Auth is not configured in this environment.');
      return;
    }

    setGuestLoading(true);
    try {
      const { data, error } = await supabase.auth.signInAnonymously();
      if (error) {
        setErrorMsg(
          error.message.includes('anonymous')
            ? 'Guest sign-in is disabled in Supabase. Enable Anonymous Sign-Ins or use email/password.'
            : error.message
        );
        return;
      }
      onAuthSuccess(data.user ?? null);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not start guest session.');
    } finally {
      setGuestLoading(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#261B15]/50 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="scrapbook-paper w-full max-w-md rounded-2xl p-6 space-y-5 shadow-xl border border-[#CBB799]">
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#0F766E]">
              <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Traveler Pass</span>
            </span>
            <h2 id="auth-modal-title" className="font-display text-xl font-bold text-[#261B15] mt-0.5">
              {mode === 'login' ? 'Sign in to TripSplit' : 'Create your TripSplit account'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-[#5E4E42] hover:bg-[#EFE4D2] cursor-pointer"
            aria-label="Close sign in dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#EFE4D2] border border-[#D9C9B0]">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setErrorMsg(null);
              setInfoMsg(null);
            }}
            className={`min-h-[36px] rounded-lg text-xs font-semibold transition cursor-pointer ${
              mode === 'login'
                ? 'bg-[#FFFDF8] text-[#261B15] shadow-xs'
                : 'text-[#66574C] hover:text-[#261B15]'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('signup');
              setErrorMsg(null);
              setInfoMsg(null);
            }}
            className={`min-h-[36px] rounded-lg text-xs font-semibold transition cursor-pointer ${
              mode === 'signup'
                ? 'bg-[#FFFDF8] text-[#261B15] shadow-xs'
                : 'text-[#66574C] hover:text-[#261B15]'
            }`}
          >
            Sign Up
          </button>
        </div>

        {errorMsg && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-900">
            {errorMsg}
          </div>
        )}

        {infoMsg && (
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs text-emerald-900">
            {infoMsg}
          </div>
        )}

        <form onSubmit={handleEmailSubmit} className="space-y-3.5">
          <div>
            <label htmlFor="auth-email" className="block text-xs font-semibold text-[#3D3027] mb-1">
              Email
            </label>
            <input
              id="auth-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="traveler@example.com"
              className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-sm text-[#261B15] focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
            />
          </div>

          <div>
            <label
              htmlFor="auth-password"
              className="block text-xs font-semibold text-[#3D3027] mb-1"
            >
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 6 characters"
              className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-sm text-[#261B15] focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
            />
          </div>

          <button
            type="submit"
            disabled={submitting || guestLoading}
            className="btn-ticket-ink w-full min-h-[42px] px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-60 cursor-pointer"
          >
            {mode === 'login' ? (
              <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>
              {submitting
                ? mode === 'login'
                  ? 'Signing in...'
                  : 'Creating account...'
                : mode === 'login'
                  ? 'Sign In with Email'
                  : 'Create Account'}
            </span>
          </button>
        </form>

        <div className="pt-3 border-t border-[#DFD0B7] space-y-2">
          <button
            type="button"
            onClick={handleGuestSignIn}
            disabled={submitting || guestLoading}
            className="btn-ticket-teal w-full min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-60 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{guestLoading ? 'Starting Guest Session...' : 'Continue as Guest'}</span>
          </button>
          <p className="text-[11px] text-[#66574C] text-center">
            Guest sessions get a temporary account ID so your created or joined trips stay linked to you.
          </p>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const [trips, setTrips] = useState<Trip[]>([]);
  const [activeTripId, setActiveTripId] = useState<string | null>(null);
  const [activeMemberByTrip, setActiveMemberByTrip] = useState<Record<string, string>>({});
  const [displayCurrencyByTrip, setDisplayCurrencyByTrip] = useState<Record<string, CurrencyCode>>({});
  const [customFxRateInputs, setCustomFxRateInputs] = useState<Record<string, string>>({});
  const [applyingCurrency, setApplyingCurrency] = useState(false);
  const [loadingDemoTrip, setLoadingDemoTrip] = useState(false);

  const [activeTab, setActiveTab] = useState<AppTab>('overview');
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);
  const [bgImageBroken, setBgImageBroken] = useState(false);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [retryingAction, setRetryingAction] = useState(false);
  const lastFailedActionRef = useRef<(() => Promise<Trip>) | null>(null);
  const [syncWarning, setSyncWarning] = useState(false);

  // Modals state
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [createTripOpen, setCreateTripOpen] = useState(false);
  const [joinTripOpen, setJoinTripOpen] = useState(false);
  const [initialJoinCode, setInitialJoinCode] = useState<string | undefined>(undefined);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [memberModalOpen, setMemberModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<TripMember | null>(null);

  const mapsApiKey = getGoogleMapsApiKey();
  const supabaseReady = isSupabaseConfigured();

  // Track Supabase Auth session
  useEffect(() => {
    const client = getSupabaseClient();
    if (!client) return;

    let active = true;
    client.auth.getSession().then(({ data }) => {
      if (active) {
        setAuthUser(data.session?.user ?? null);
      }
    });

    const { data: listener } = client.auth.onAuthStateChange((_event, session) => {
      if (active) {
        setAuthUser(session?.user ?? null);
      }
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  // Listen for Google Maps Demo Key quota / auth events
  useEffect(() => {
    const handler = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handler);
    return () => window.removeEventListener('gmp-quota-exceeded', handler);
  }, []);

  const loadAllTrips = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const knownIds = readKnownTripIds();
      const userId = authUser?.id ?? null;

      const list = await api.fetchTrips();
      const allowedSet = new Set(knownIds);

      const filtered = list.filter((t) => {
        if (allowedSet.has(t.id)) return true;
        if (userId && t.ownerId === userId) return true;
        if (userId && Array.isArray(t.memberUserIds) && t.memberUserIds.includes(userId)) {
          return true;
        }
        return false;
      });

      setTrips(filtered);
      setActiveTripId((prev) => {
        if (prev && filtered.some((t) => t.id === prev)) return prev;
        return filtered[0]?.id ?? null;
      });
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load trips.');
    } finally {
      setLoading(false);
    }
  }, [authUser?.id]);

  useEffect(() => {
    loadAllTrips();
  }, [loadAllTrips]);

  // Detect ?join=CODE invite link on initial load
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('join');
    if (code && code.trim()) {
      setInitialJoinCode(code.trim().toUpperCase());
      setJoinTripOpen(true);
    }
  }, []);

  const activeTrip = useMemo(
    () => trips.find((t) => t.id === activeTripId) ?? null,
    [trips, activeTripId]
  );

  const activeMember = useMemo(() => {
    if (!activeTrip) return null;
    const savedId = activeMemberByTrip[activeTrip.id];
    const savedMember = savedId
      ? activeTrip.members.find((m) => m.id === savedId) ?? null
      : null;
    if (savedMember) return savedMember;

    if (authUser?.id) {
      const matchedUserMember = activeTrip.members.find((m) => m.userId === authUser.id);
      if (matchedUserMember) return matchedUserMember;
    }

    return (
      activeTrip.members.find((m) => m.role === 'admin') ??
      activeTrip.members[0] ??
      null
    );
  }, [activeTrip, activeMemberByTrip, authUser?.id]);

  const displayCurrency: CurrencyCode = useMemo(() => {
    if (!activeTrip) return 'USD';
    return displayCurrencyByTrip[activeTrip.id] ?? activeTrip.baseCurrency;
  }, [activeTrip, displayCurrencyByTrip]);

  const fxPairKey = activeTrip ? `${activeTrip.baseCurrency}->${displayCurrency}` : 'USD->USD';
  const defaultFxRate = activeTrip
    ? getDefaultExchangeRate(activeTrip.baseCurrency, displayCurrency)
    : 1;
  const fxRateInput = customFxRateInputs[fxPairKey] ?? String(defaultFxRate);
  const parsedFxRate = Number.parseFloat(fxRateInput);
  const effectiveFxRate =
    Number.isFinite(parsedFxRate) && parsedFxRate > 0 ? parsedFxRate : defaultFxRate;

  const applyUpdatedTrip = useCallback((updated: Trip) => {
    rememberTripId(updated.id);
    setTrips((prev) => {
      const exists = prev.some((t) => t.id === updated.id);
      if (!exists) return [updated, ...prev];
      return prev.map((t) => (t.id === updated.id ? updated : t));
    });
  }, []);

  async function handleSignOut() {
    const client = getSupabaseClient();
    if (!client) return;
    setSigningOut(true);
    setActionError(null);
    try {
      const { error } = await client.auth.signOut();
      if (error) {
        setActionError(error.message);
      } else {
        setAuthUser(null);
      }
    } finally {
      setSigningOut(false);
    }
  }

  async function handleLoadDemoTrip() {
    setLoadingDemoTrip(true);
    setActionError(null);
    try {
      const demoTrip = await api.fetchTrip(DEMO_TRIP_ID);
      rememberTripId(demoTrip.id);
      applyUpdatedTrip(demoTrip);
      setActiveTripId(demoTrip.id);
      setActiveTab('overview');
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Could not load the sample demo trip.'
      );
    } finally {
      setLoadingDemoTrip(false);
    }
  }

  // Real-time sync for active trip (Supabase Realtime, SSE, or local fallback)
  useEffect(() => {
    if (!activeTripId) return;
    setSyncWarning(false);
    return api.subscribeToTripUpdates(activeTripId, applyUpdatedTrip, setSyncWarning);
  }, [activeTripId, applyUpdatedTrip]);

  const baseReport = useMemo(() => {
    if (!activeTrip) return null;
    return computeTripFinancials(activeTrip);
  }, [activeTrip]);

  const report = useMemo(() => {
    if (!baseReport || !activeTrip) return null;
    if (displayCurrency === activeTrip.baseCurrency && effectiveFxRate === 1) {
      return baseReport;
    }
    return convertReportCurrency(
      baseReport,
      activeTrip.baseCurrency,
      displayCurrency,
      effectiveFxRate
    );
  }, [baseReport, activeTrip, displayCurrency, effectiveFxRate]);

  function handleMutationError(err: unknown): never {
    if (err instanceof ApiError) {
      if (err.latestTrip) {
        applyUpdatedTrip(err.latestTrip);
      }
      setActionError(err.message);
      throw err;
    }
    const msg = err instanceof Error ? err.message : 'Something went wrong.';
    setActionError(msg);
    throw err;
  }

  async function runTripAction(action: () => Promise<Trip>): Promise<Trip> {
    setActionError(null);
    lastFailedActionRef.current = null;
    try {
      const updated = await action();
      applyUpdatedTrip(updated);
      return updated;
    } catch (err) {
      lastFailedActionRef.current = action;
      handleMutationError(err);
    }
  }

  async function handleRetryLastAction() {
    const fn = lastFailedActionRef.current;
    if (!fn || retryingAction) return;
    setRetryingAction(true);
    try {
      await runTripAction(fn);
    } catch {
      // actionError banner remains visible with updated error message
    } finally {
      setRetryingAction(false);
    }
  }

  const actorId = activeMember?.id ?? '';
  const isAdmin = activeMember?.role === 'admin';
  const isPreviewConverted = Boolean(activeTrip && displayCurrency !== activeTrip.baseCurrency);

  const authLabel = authUser
    ? authUser.is_anonymous
      ? `Guest (${authUser.id.slice(0, 6)})`
      : authUser.email || `User (${authUser.id.slice(0, 6)})`
    : 'Not signed in';

  async function handleApplyCurrencyAsBase() {
    if (!activeTrip || !isAdmin || displayCurrency === activeTrip.baseCurrency) return;
    setApplyingCurrency(true);
    try {
      await runTripAction(() =>
        api.changeTripCurrency(activeTrip.id, actorId, {
          baseCurrency: displayCurrency,
          convertAmounts: true,
          exchangeRate: effectiveFxRate,
          expectedVersion: activeTrip.version,
        })
      );
    } finally {
      setApplyingCurrency(false);
    }
  }

  const workspace = (
    <div className="relative min-h-screen flex flex-col text-[#261B15] pb-20 md:pb-10">
      {/* Coastal Highway Poster over Warm Parchment Desk Atmosphere */}
      <div
        aria-hidden="true"
        className="fixed inset-0 -z-10 pointer-events-none overflow-hidden bg-gradient-to-b from-[#F6E8D8] via-[#F2D9CE] to-[#EADACA]"
      >
        {!bgImageBroken && (
          <img
            src={DREAM_ROAD_POSTER}
            alt=""
            referrerPolicy="no-referrer"
            onError={() => setBgImageBroken(true)}
            className="w-full h-full object-cover object-[50%_72%] opacity-78 scale-[1.01]"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-b from-[#FBF4E9]/58 via-[#F8E7D9]/36 to-[#F5E6D3]/62" />
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_28%,rgba(255,226,184,0.34),transparent_62%)]" />
      </div>

      {mapsQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      <TopNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onAddExpense={() => {
          setEditingExpense(null);
          setExpenseModalOpen(true);
        }}
        isTripClosed={!activeTrip || activeTrip.status === 'closed'}
      />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-5 space-y-5">
        {/* Kraft Desk Workspace Controls Strip */}
        <section
          aria-label="Workspace controls"
          className="relative z-20 kraft-strip rounded-2xl px-4 sm:px-5 py-3.5 space-y-3"
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              {trips.length > 0 && (
                <TripSwitcher
                  trips={trips}
                  activeTripId={activeTripId}
                  onSelectTrip={setActiveTripId}
                />
              )}

              <button
                type="button"
                onClick={() => setCreateTripOpen(true)}
                className="btn-ticket-ink min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>New Trip</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setInitialJoinCode(undefined);
                  setJoinTripOpen(true);
                }}
                className="btn-kraft-tag min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Ticket className="w-3.5 h-3.5 text-[#0F766E]" aria-hidden="true" />
                <span>Join Code</span>
              </button>

              {supabaseReady && (
                <div className="inline-flex items-center gap-1.5">
                  {authUser ? (
                    <>
                      <span className="min-h-[36px] px-2.5 py-1 rounded-xl bg-[#FFFDF8] border border-[#CBB799] text-xs font-medium text-[#3D3027] inline-flex items-center gap-1.5">
                        <KeyRound className="w-3.5 h-3.5 text-[#0F766E]" aria-hidden="true" />
                        <span className="truncate max-w-[160px]">{authLabel}</span>
                      </span>
                      <button
                        type="button"
                        onClick={handleSignOut}
                        disabled={signingOut}
                        className="btn-kraft-tag min-h-[36px] px-3 py-1 rounded-xl text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-60 cursor-pointer"
                      >
                        <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{signingOut ? 'Signing out...' : 'Sign Out'}</span>
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setAuthModalOpen(true)}
                      className="btn-kraft-tag min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <LogIn className="w-3.5 h-3.5 text-[#C84B31]" aria-hidden="true" />
                      <span>Sign In / Guest</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {activeTrip && activeMember && (
              <div className="flex flex-wrap items-center gap-3 justify-between lg:justify-end">
                {/* Currency Switcher */}
                <div className="flex items-center gap-2">
                  <label
                    htmlFor="currency-switcher"
                    className="text-xs font-medium text-[#5E4E42] inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    <Coins className="w-3.5 h-3.5 text-[#C84B31]" aria-hidden="true" />
                    <span>Currency</span>
                  </label>
                  <select
                    id="currency-switcher"
                    value={displayCurrency}
                    onChange={(e) => {
                      const next = e.target.value as CurrencyCode;
                      setDisplayCurrencyByTrip((prev) => ({
                        ...prev,
                        [activeTrip.id]: next,
                      }));
                    }}
                    className="min-h-[40px] px-2.5 py-1.5 rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-xs font-semibold text-[#261B15] focus:outline-none focus:ring-2 focus:ring-[#BD384B] cursor-pointer"
                  >
                    {Object.values(CURRENCIES).map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code} ({c.symbol.trim()})
                      </option>
                    ))}
                  </select>
                </div>

                {/* Active Traveler Switcher */}
                <div className="flex items-center gap-2">
                  <label
                    htmlFor="member-switcher"
                    className="text-xs font-medium text-[#5E4E42] inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    <UserCheck className="w-3.5 h-3.5 text-[#0F766E]" aria-hidden="true" />
                    <span>Acting as</span>
                  </label>
                  <select
                    id="member-switcher"
                    value={activeMember.id}
                    onChange={(e) =>
                      setActiveMemberByTrip((prev) => ({
                        ...prev,
                        [activeTrip.id]: e.target.value,
                      }))
                    }
                    className="min-h-[40px] px-3 py-1.5 rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-xs font-semibold text-[#261B15] focus:outline-none focus:ring-2 focus:ring-[#BD384B]"
                  >
                    {activeTrip.members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({m.role === 'admin' ? 'Trip Admin' : 'Member'})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
          </div>

          {/* Live FX Rate & Base Currency Conversion Bar when viewing in another currency */}
          {isPreviewConverted && activeTrip && (
            <div className="pt-2.5 border-t border-[#DFD0B7] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-2 text-[#5E4E42]">
                <ArrowRightLeft className="w-3.5 h-3.5 text-[#0F766E] shrink-0" aria-hidden="true" />
                <span>
                  Viewing amounts in <strong className="text-[#261B15]">{displayCurrency}</strong>{' '}
                  (trip base: <strong>{activeTrip.baseCurrency}</strong>)
                </span>
                <span aria-hidden="true" className="text-[#CBB799]">|</span>
                <label htmlFor="fx-rate-input" className="inline-flex items-center gap-1.5">
                  <span className="font-mono-num">1 {activeTrip.baseCurrency} =</span>
                  <input
                    id="fx-rate-input"
                    type="number"
                    step="0.0001"
                    min="0.0001"
                    value={fxRateInput}
                    onChange={(e) =>
                      setCustomFxRateInputs((prev) => ({
                        ...prev,
                        [fxPairKey]: e.target.value,
                      }))
                    }
                    className="w-24 min-h-[32px] px-2 py-1 rounded-lg border border-[#CBB799] bg-[#FFFDF8] font-mono-num text-xs font-semibold text-[#261B15] focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                  />
                  <span className="font-mono-num font-semibold text-[#261B15]">{displayCurrency}</span>
                </label>
                {customFxRateInputs[fxPairKey] !== undefined && (
                  <button
                    type="button"
                    onClick={() =>
                      setCustomFxRateInputs((prev) => {
                        const copy = { ...prev };
                        delete copy[fxPairKey];
                        return copy;
                      })
                    }
                    className="inline-flex items-center gap-1 text-[#5E4E42] hover:text-[#261B15] underline cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    <span>Default rate</span>
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    setDisplayCurrencyByTrip((prev) => ({
                      ...prev,
                      [activeTrip.id]: activeTrip.baseCurrency,
                    }))
                  }
                  className="btn-kraft-tag min-h-[34px] px-3 py-1 rounded-lg font-medium cursor-pointer"
                >
                  Back to {activeTrip.baseCurrency}
                </button>

                {isAdmin && (
                  <button
                    type="button"
                    onClick={handleApplyCurrencyAsBase}
                    disabled={applyingCurrency}
                    className="btn-ticket-teal min-h-[34px] px-3.5 py-1 rounded-lg disabled:opacity-60 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {applyingCurrency
                        ? 'Converting...'
                        : `Set ${displayCurrency} as Trip Base`}
                    </span>
                  </button>
                )}
              </div>
            </div>
          )}
        </section>

        {/* Banners for Errors or Sync Warnings */}
        {loadError && (
          <div className="rounded-2xl bg-rose-50 border border-rose-200 px-4 py-3.5 flex items-center justify-between gap-3 text-sm text-rose-900">
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{loadError}</span>
            </div>
            <button
              type="button"
              onClick={loadAllTrips}
              className="min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold bg-white border border-rose-200 text-rose-800 hover:bg-rose-100 inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Retry</span>
            </button>
          </div>
        )}

        {actionError && (
          <div className="rounded-2xl bg-rose-50 border border-rose-200 px-4 py-3 flex items-center justify-between gap-3 text-sm text-rose-900">
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{actionError}</span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {lastFailedActionRef.current && (
                <button
                  type="button"
                  onClick={handleRetryLastAction}
                  disabled={retryingAction}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold bg-white border border-rose-200 text-rose-800 hover:bg-rose-100 disabled:opacity-60 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${retryingAction ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>{retryingAction ? 'Retrying...' : 'Retry'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setActionError(null);
                  lastFailedActionRef.current = null;
                }}
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-rose-700 hover:bg-rose-100 cursor-pointer"
                aria-label="Dismiss error"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {syncWarning && activeTrip && (
          <div className="rounded-2xl bg-amber-50 border border-amber-200 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-amber-900">
            <span>Live sync paused — changes may need a manual refresh.</span>
            <button
              type="button"
              onClick={async () => {
                try {
                  const latest = await api.fetchTrip(activeTrip.id);
                  applyUpdatedTrip(latest);
                  setSyncWarning(false);
                } catch {
                  // Keep banner visible
                }
              }}
              className="font-semibold underline shrink-0 cursor-pointer"
            >
              Sync Now
            </button>
          </div>
        )}

        {/* Main Content */}
        {loading ? (
          <TripLoadingSkeleton />
        ) : !activeTrip || !report ? (
          <section className="scrapbook-paper rounded-2xl p-10 text-center space-y-4">
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#261B15]">
              Plan your next travel journal &amp; group split
            </h1>
            <p className="text-sm text-[#66574C] max-w-md mx-auto">
              Create a collaborative multi-stop itinerary, track live shared expenses, and settle
              up with minimized transfers.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => setCreateTripOpen(true)}
                className="btn-ticket-coral min-h-[44px] px-5 py-2.5 rounded-xl text-sm font-semibold cursor-pointer"
              >
                Create First Trip
              </button>
              <button
                type="button"
                onClick={() => setJoinTripOpen(true)}
                className="btn-kraft-tag min-h-[44px] px-5 py-2.5 rounded-xl text-sm font-semibold cursor-pointer"
              >
                Join with Code
              </button>
              {supabaseReady && !authUser && (
                <button
                  type="button"
                  onClick={() => setAuthModalOpen(true)}
                  className="btn-kraft-tag min-h-[44px] px-5 py-2.5 rounded-xl text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <LogIn className="w-4 h-4 text-[#C84B31]" aria-hidden="true" />
                  <span>Sign In / Guest</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleLoadDemoTrip}
                disabled={loadingDemoTrip}
                className="btn-ticket-teal min-h-[44px] px-5 py-2.5 rounded-xl text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
              >
                <Sparkles className="w-4 h-4" aria-hidden="true" />
                <span>{loadingDemoTrip ? 'Loading Demo...' : 'Load Demo Trip'}</span>
              </button>
            </div>
          </section>
        ) : (
          <>
            {activeTab === 'overview' && (
              <OverviewView
                trip={activeTrip}
                report={report}
                displayCurrency={displayCurrency}
                activeMember={activeMember}
                onNavigate={setActiveTab}
                onAddExpense={() => {
                  setEditingExpense(null);
                  setExpenseModalOpen(true);
                }}
                onOpenInvite={() => setInviteOpen(true)}
                onOpenSettings={() => setSettingsOpen(true)}
                onOpenAddMember={() => {
                  setEditingMember(null);
                  setMemberModalOpen(true);
                }}
                onEditMember={(member) => {
                  setEditingMember(member);
                  setMemberModalOpen(true);
                }}
              />
            )}

            {activeTab === 'route' && (
              <RoutePlannerView
                trip={activeTrip}
                onAddStop={(payload) =>
                  runTripAction(() => api.addStop(activeTrip.id, actorId, payload))
                }
                onUpdateStop={(stopId, payload) =>
                  runTripAction(() => api.updateStop(activeTrip.id, actorId, stopId, payload))
                }
                onReorderStop={(stopId, direction) =>
                  runTripAction(() =>
                    api.reorderStop(activeTrip.id, actorId, stopId, direction)
                  )
                }
                onDeleteStop={(stopId) =>
                  runTripAction(() => api.deleteStop(activeTrip.id, actorId, stopId))
                }
              />
            )}

            {activeTab === 'expenses' && (
              <ExpensesView
                trip={activeTrip}
                report={report}
                displayCurrency={displayCurrency}
                fxRate={effectiveFxRate}
                activeMember={activeMember}
                onAddExpense={() => {
                  setEditingExpense(null);
                  setExpenseModalOpen(true);
                }}
                onEditExpense={(exp) => {
                  setEditingExpense(exp);
                  setExpenseModalOpen(true);
                }}
                onDeleteExpense={(expenseId) =>
                  runTripAction(() => api.deleteExpense(activeTrip.id, actorId, expenseId))
                }
              />
            )}

            {activeTab === 'settle' && (
              <SettlementView
                trip={activeTrip}
                report={report}
                displayCurrency={displayCurrency}
                activeMember={activeMember}
                onCloseTrip={() =>
                  runTripAction(() => api.closeTrip(activeTrip.id, actorId))
                }
                onReopenTrip={() =>
                  runTripAction(() => api.reopenTrip(activeTrip.id, actorId))
                }
                onToggleSettlement={(transferKey) =>
                  runTripAction(() =>
                    api.toggleSettlement(activeTrip.id, actorId, transferKey)
                  )
                }
              />
            )}
          </>
        )}
      </main>

      <AuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthSuccess={(user) => setAuthUser(user)}
      />

      {/* Modals */}
      {activeTrip && (
        <>
          <ExpenseModal
            isOpen={expenseModalOpen}
            trip={activeTrip}
            displayCurrency={displayCurrency}
            activeMember={activeMember}
            editingExpense={editingExpense}
            onClose={() => {
              setExpenseModalOpen(false);
              setEditingExpense(null);
            }}
            onSave={async (payload, editingId) => {
              if (editingId) {
                await runTripAction(() =>
                  api.updateExpense(activeTrip.id, actorId, editingId, payload)
                );
              } else {
                await runTripAction(() =>
                  api.addExpense(activeTrip.id, actorId, payload)
                );
              }
            }}
          />

          <InviteShareModal
            isOpen={inviteOpen}
            trip={activeTrip}
            onClose={() => setInviteOpen(false)}
          />

          <TripSettingsModal
            isOpen={settingsOpen}
            trip={activeTrip}
            onClose={() => setSettingsOpen(false)}
            onSave={(payload) =>
              runTripAction(() => api.updateTripSettings(activeTrip.id, actorId, payload))
            }
            onChangeCurrency={async (payload) => {
              const updated = await runTripAction(() =>
                api.changeTripCurrency(activeTrip.id, actorId, payload)
              );
              setDisplayCurrencyByTrip((prev) => ({
                ...prev,
                [activeTrip.id]: payload.baseCurrency,
              }));
              return updated;
            }}
          />

          <MemberManageModal
            isOpen={memberModalOpen}
            trip={activeTrip}
            editingMember={editingMember}
            onClose={() => {
              setMemberModalOpen(false);
              setEditingMember(null);
            }}
            onAddMember={(payload) =>
              runTripAction(() => api.addMember(activeTrip.id, actorId, payload))
            }
            onUpdateMember={(memberId, payload) =>
              runTripAction(() =>
                api.updateMember(activeTrip.id, actorId, memberId, payload)
              )
            }
          />
        </>
      )}

      <CreateTripModal
        isOpen={createTripOpen}
        onClose={() => setCreateTripOpen(false)}
        onCreate={async (payload) => {
          setActionError(null);
          const { trip, memberId } = await api.createTrip(payload);
          rememberTripId(trip.id);
          applyUpdatedTrip(trip);
          setActiveMemberByTrip((prev) => ({ ...prev, [trip.id]: memberId }));
          setActiveTripId(trip.id);
          setActiveTab('overview');
          setCreateTripOpen(false);
        }}
      />

      <JoinTripModal
        isOpen={joinTripOpen}
        initialJoinCode={initialJoinCode}
        onClose={() => {
          setJoinTripOpen(false);
          setInitialJoinCode(undefined);
        }}
        onJoin={async (payload) => {
          setActionError(null);
          const { trip, memberId } = await api.joinTrip(payload);
          rememberTripId(trip.id);
          applyUpdatedTrip(trip);
          setActiveMemberByTrip((prev) => ({ ...prev, [trip.id]: memberId }));
          setActiveTripId(trip.id);
          setActiveTab('overview');
          setJoinTripOpen(false);
          setInitialJoinCode(undefined);
        }}
      />
    </div>
  );

  if (!mapsApiKey) {
    return workspace;
  }

  return <APIProvider apiKey={mapsApiKey}>{workspace}</APIProvider>;
}
