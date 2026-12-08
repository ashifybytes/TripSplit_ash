import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient, User } from '@supabase/supabase-js';

export interface AuthUserInfo {
  id: string;
  email: string | null;
  isAnonymous: boolean;
}

function isConfiguredValue(val: unknown): val is string {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!trimmed) return false;
  if (
    trimmed.startsWith('MY_') ||
    trimmed.startsWith('YOUR_') ||
    trimmed.includes('your-project-ref') ||
    trimmed.includes('placeholder')
  ) {
    return false;
  }
  return true;
}

const SUPABASE_URL = import.meta.env?.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = import.meta.env?.VITE_SUPABASE_ANON_KEY;

let cachedClient: SupabaseClient | null = null;

export function isSupabaseConfigured(): boolean {
  return (
    isConfiguredValue(SUPABASE_URL) &&
    SUPABASE_URL.startsWith('https://') &&
    isConfiguredValue(SUPABASE_ANON_KEY)
  );
}

export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  if (!cachedClient) {
    cachedClient = createClient(SUPABASE_URL.trim(), SUPABASE_ANON_KEY.trim(), {
      realtime: {
        params: {
          eventsPerSecond: 10,
        },
      },
    });
  }
  return cachedClient;
}

function toAuthUserInfo(user: User | null | undefined): AuthUserInfo | null {
  if (!user) return null;
  return {
    id: user.id,
    email: user.email ?? null,
    isAnonymous: Boolean(user.is_anonymous),
  };
}

export async function getAuthSessionUser(): Promise<AuthUserInfo | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  const { data, error } = await client.auth.getSession();
  if (error) return null;
  return toAuthUserInfo(data.session?.user);
}

export function onAuthUserChange(callback: (user: AuthUserInfo | null) => void): () => void {
  const client = getSupabaseClient();
  if (!client) return () => {};
  const {
    data: { subscription },
  } = client.auth.onAuthStateChange((_event, session) => {
    callback(toAuthUserInfo(session?.user));
  });
  return () => {
    subscription.unsubscribe();
  };
}

export async function signInWithEmail(email: string, password: string): Promise<AuthUserInfo> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error('Supabase authentication is not configured in this environment.');
  }
  const { data, error } = await client.auth.signInWithPassword({
    email: email.trim(),
    password,
  });
  if (error) throw new Error(error.message);
  const info = toAuthUserInfo(data.user);
  if (!info) throw new Error('Unable to sign in right now.');
  return info;
}

export async function signUpWithEmail(
  email: string,
  password: string
): Promise<{ user: AuthUserInfo | null; needsEmailConfirmation: boolean }> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error('Supabase authentication is not configured in this environment.');
  }
  const { data, error } = await client.auth.signUp({
    email: email.trim(),
    password,
  });
  if (error) throw new Error(error.message);
  return {
    user: toAuthUserInfo(data.session?.user ?? data.user),
    needsEmailConfirmation: !data.session,
  };
}

export async function signInAnonymouslyGuest(): Promise<AuthUserInfo> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error('Supabase authentication is not configured in this environment.');
  }
  const { data, error } = await client.auth.signInAnonymously();
  if (error) throw new Error(error.message);
  const info = toAuthUserInfo(data.user);
  if (!info) throw new Error('Guest session could not be started.');
  return info;
}

export async function signOutUser(): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const { error } = await client.auth.signOut();
  if (error) throw new Error(error.message);
}
