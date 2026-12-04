import { supabaseConfigured } from './supabase';

export type AuthMode = 'supabase' | 'guest' | 'local';

const KEY_MODE = 'botanical_guardian_auth_mode';
const KEY_TOKEN = 'botanical_guardian_auth_token';
const KEY_USER_ID = 'botanical_guardian_userId';
const KEY_EMAIL = 'botanical_guardian_user_email';
const KEY_NAME = 'botanical_guardian_user_name';
const KEY_ONBOARDED = 'botanical_guardian_onboarded';

const SYNTHETIC_TOKEN_RE = /^(?:guest_token_|token_)/i;

type SessionScopeListener = () => void;
const sessionScopeListeners = new Set<SessionScopeListener>();

/** Subscribes caches (e.g. signed URL cache) to auth mode/account transitions and sign-out. */
export function onSessionScopeChange(listener: SessionScopeListener): () => void {
  sessionScopeListeners.add(listener);
  return () => {
    sessionScopeListeners.delete(listener);
  };
}

function notifySessionScopeChange(): void {
  for (const listener of sessionScopeListeners) {
    try {
      listener();
    } catch {}
  }
}

function safeGet(key: string): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function safeSet(key: string, value: string): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, value);
  } catch {}
}

function safeRemove(key: string): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(key);
  } catch {}
}

function expireAccessCookie(): void {
  try {
    if (typeof document !== 'undefined') {
      document.cookie = 'sb-access-token=; path=/; max-age=0; SameSite=Lax';
    }
  } catch {}
}

function writeAccessCookie(token: string): void {
  try {
    if (typeof document !== 'undefined') {
      document.cookie = `sb-access-token=${encodeURIComponent(token)}; path=/; max-age=2592000; SameSite=Lax`;
    }
  } catch {}
}

export function isSyntheticToken(token: string | null | undefined): boolean {
  if (!token) return false;
  return SYNTHETIC_TOKEN_RE.test(token.trim());
}

/**
 * Scrubs legacy synthetic bearer tokens (`guest_token_*`, `token_*`) persisted by
 * older builds so they are never sent as Supabase Authorization headers or cookies.
 */
export function clearLegacySyntheticToken(): void {
  const token = safeGet(KEY_TOKEN);
  const storedMode = safeGet(KEY_MODE);
  if (token && isSyntheticToken(token)) {
    if (!storedMode) {
      safeSet(KEY_MODE, token.startsWith('guest_token_') ? 'guest' : 'local');
    }
    safeRemove(KEY_TOKEN);
    expireAccessCookie();
  }
}

export function getAuthMode(): AuthMode | null {
  clearLegacySyntheticToken();
  const explicit = safeGet(KEY_MODE);
  if (explicit === 'supabase' || explicit === 'guest' || explicit === 'local') {
    return explicit;
  }
  const token = safeGet(KEY_TOKEN);
  const userId = safeGet(KEY_USER_ID);
  if (token && !isSyntheticToken(token) && userId?.startsWith('sb_')) {
    return 'supabase';
  }
  if (userId) return 'local';
  return null;
}

/**
 * Returns a real Supabase JWT strictly when in 'supabase' mode (never guest or local
 * synthetic tokens). Returns null for guest and local-only sessions.
 */
export function getBearerToken(): string | null {
  clearLegacySyntheticToken();
  const mode = getAuthMode();
  if (mode !== 'supabase') return null;
  const token = safeGet(KEY_TOKEN);
  if (!token || isSyntheticToken(token)) return null;
  return token;
}

/** Builds Authorization headers only when carrying a real Supabase JWT. */
export function authHeaders(): Record<string, string> {
  const token = getBearerToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/**
 * True when protected cloud endpoints can be called:
 * - Supabase configured AND holding a real Supabase JWT ('supabase' mode), or
 * - Self-hosted mode where Supabase is not configured on the client.
 */
export function hasCloudAuth(): boolean {
  if (!supabaseConfigured) {
    return getAuthMode() !== null || Boolean(safeGet(KEY_TOKEN));
  }
  return getAuthMode() === 'supabase' && Boolean(getBearerToken());
}

/**
 * True when the visitor has entered the app via any session mode (Supabase, guest,
 * or device-local ledger) for local-first routes such as Vault, Library, and Lab.
 */
export function hasEnteredSanctuary(): boolean {
  clearLegacySyntheticToken();
  const mode = getAuthMode();
  if (mode !== null) return true;
  return Boolean(safeGet(KEY_USER_ID));
}

export function persistSupabaseSession(
  userId: string,
  userEmail: string,
  displayName: string,
  accessToken?: string,
): void {
  const prevMode = safeGet(KEY_MODE);
  const prevUserId = safeGet(KEY_USER_ID);
  const changedIdentity = prevMode !== 'supabase' || prevUserId !== userId;

  safeSet(KEY_MODE, 'supabase');
  if (accessToken && !isSyntheticToken(accessToken)) {
    safeSet(KEY_TOKEN, accessToken);
    writeAccessCookie(accessToken);
  } else {
    safeRemove(KEY_TOKEN);
    expireAccessCookie();
  }
  safeSet(KEY_USER_ID, userId);
  safeSet(KEY_EMAIL, userEmail);
  safeSet(KEY_NAME, displayName);
  safeSet(KEY_ONBOARDED, '1');
  if (changedIdentity) {
    notifySessionScopeChange();
  }
}

export function persistGuestSession(userId: string, userEmail: string, displayName: string): void {
  safeSet(KEY_MODE, 'guest');
  safeRemove(KEY_TOKEN);
  expireAccessCookie();
  safeSet(KEY_USER_ID, userId);
  safeSet(KEY_EMAIL, userEmail);
  safeSet(KEY_NAME, displayName);
  safeSet(KEY_ONBOARDED, '1');
  notifySessionScopeChange();
}

export function persistLocalSession(userId: string, userEmail: string, displayName: string): void {
  safeSet(KEY_MODE, 'local');
  safeRemove(KEY_TOKEN);
  expireAccessCookie();
  safeSet(KEY_USER_ID, userId);
  safeSet(KEY_EMAIL, userEmail);
  safeSet(KEY_NAME, displayName);
  safeSet(KEY_ONBOARDED, '1');
  notifySessionScopeChange();
}

export function clearAuthSessionState(options: { clearIdentity?: boolean } = {}): void {
  safeRemove(KEY_MODE);
  safeRemove(KEY_TOKEN);
  safeRemove(KEY_ONBOARDED);
  expireAccessCookie();
  if (options.clearIdentity) {
    safeRemove(KEY_USER_ID);
  }
  notifySessionScopeChange();
}

export function cloudSignInRequiredMessage(featureName: string): string {
  return `Sign in with a Sanctuary account to use ${featureName}. Guest and local-only sessions stay on this device.`;
}
