import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { KeyRound, LogIn, Sparkles, UserCheck, X } from 'lucide-react';
import {
  isSupabaseConfigured,
  signInAnonymouslyGuest,
  signInWithEmail,
  signUpWithEmail,
} from '../lib/supabase.ts';
import type { AuthUserInfo } from '../lib/supabase.ts';
import { WashiTapeStrip } from './ScrapbookStickers.tsx';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAuthenticated: (user: AuthUserInfo) => void;
}

export function AuthModal({ isOpen, onClose, onAuthenticated }: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [guestLoading, setGuestLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const supabaseEnabled = isSupabaseConfigured();

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setNotice(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      if (mode === 'login') {
        const user = await signInWithEmail(email, password);
        onAuthenticated(user);
        onClose();
      } else {
        const res = await signUpWithEmail(email, password);
        if (res.needsEmailConfirmation) {
          setNotice(
            'Account created. Check your inbox to confirm your email, or continue instantly as a Guest below.'
          );
        } else if (res.user) {
          onAuthenticated(res.user);
          onClose();
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGuestSignIn() {
    setError(null);
    setNotice(null);
    setGuestLoading(true);
    try {
      const user = await signInAnonymouslyGuest();
      onAuthenticated(user);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Anonymous guest login is unavailable. Ensure Anonymous Sign-In is enabled in Supabase Auth.'
      );
    } finally {
      setGuestLoading(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-[#211610]/58 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="relative w-full sm:max-w-md bg-[#FDF9F0] rounded-t-3xl sm:rounded-2xl border border-[#CBB799] p-5 sm:p-6 space-y-4 shadow-2xl">
        <WashiTapeStrip tone="sage" className="hidden sm:block absolute -top-2 left-8 -rotate-2" />

        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-[#BD384B]" aria-hidden="true" />
            <h2 id="auth-modal-title" className="font-display text-lg font-bold text-[#261B15]">
              Traveler Passport
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#66574C] hover:bg-[#EFE4D2] cursor-pointer"
            aria-label="Close passport dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="text-xs text-[#5E4E42]">
          Sign in to keep your created and joined trips private to your passport across devices,
          or start right away with a one-click guest pass.
        </p>

        {!supabaseEnabled && (
          <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900">
            Supabase URL and anon key are not configured in this preview environment. Trips created
            or joined here are saved safely in your local browser storage.
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-800"
          >
            {error}
          </div>
        )}

        {notice && (
          <div
            role="status"
            className="rounded-xl bg-teal-50 border border-teal-200 px-3.5 py-2.5 text-xs text-teal-900"
          >
            {notice}
          </div>
        )}

        {/* Quick 1-click Guest Pass */}
        <button
          type="button"
          onClick={handleGuestSignIn}
          disabled={!supabaseEnabled || guestLoading || submitting}
          className="btn-ticket-teal w-full min-h-[44px] px-4 py-2.5 rounded-xl text-sm font-semibold disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          <Sparkles className="w-4 h-4" aria-hidden="true" />
          <span>{guestLoading ? 'Starting Guest Pass...' : 'Continue as Guest (No Email)'}</span>
        </button>

        <div className="flex items-center gap-3 text-[11px] uppercase tracking-wider text-[#7D6B5D]">
          <span className="flex-1 h-px bg-[#DFD0B7]" aria-hidden="true" />
          <span>or use email</span>
          <span className="flex-1 h-px bg-[#DFD0B7]" aria-hidden="true" />
        </div>

        {/* Mode Toggle */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`min-h-[38px] rounded-xl text-xs font-semibold cursor-pointer ${
              mode === 'login' ? 'btn-ticket-ink' : 'btn-kraft-tag'
            }`}
          >
            Log In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('signup');
              setError(null);
            }}
            className={`min-h-[38px] rounded-xl text-xs font-semibold cursor-pointer ${
              mode === 'signup' ? 'btn-ticket-ink' : 'btn-kraft-tag'
            }`}
          >
            Sign Up
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="space-y-1">
            <label htmlFor="auth-email" className="block text-xs font-semibold text-[#4A3B31]">
              Email Address
            </label>
            <input
              id="auth-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="traveler@example.com"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-sm text-[#261B15] placeholder:text-[#857262] focus:outline-none focus:ring-2 focus:ring-[#BD384B]"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="auth-password" className="block text-xs font-semibold text-[#4A3B31]">
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              required
              minLength={6}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 6 characters"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-[#CBB799] bg-[#FFFDF8] text-sm text-[#261B15] placeholder:text-[#857262] focus:outline-none focus:ring-2 focus:ring-[#BD384B]"
            />
          </div>

          <button
            type="submit"
            disabled={!supabaseEnabled || submitting || guestLoading}
            className="btn-ticket-coral w-full min-h-[44px] px-5 py-2.5 rounded-xl text-sm font-semibold disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            {mode === 'login' ? (
              <LogIn className="w-4 h-4" aria-hidden="true" />
            ) : (
              <UserCheck className="w-4 h-4" aria-hidden="true" />
            )}
            <span>
              {submitting
                ? mode === 'login'
                  ? 'Logging In...'
                  : 'Creating Account...'
                : mode === 'login'
                  ? 'Log In'
                  : 'Create Account'}
            </span>
          </button>
        </form>
      </div>
    </div>
  );
}
