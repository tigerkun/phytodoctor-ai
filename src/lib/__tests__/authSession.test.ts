import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const supabaseState = vi.hoisted(() => ({ configured: true }));

vi.mock('../supabase', () => ({
  get supabaseConfigured() {
    return supabaseState.configured;
  },
  supabase: null,
}));

import {
  authHeaders,
  clearAuthSessionState,
  clearLegacySyntheticToken,
  getAuthMode,
  getBearerToken,
  hasCloudAuth,
  hasEnteredSanctuary,
  isSyntheticToken,
  onSessionScopeChange,
  persistGuestSession,
  persistLocalSession,
  persistSupabaseSession,
} from '../authSession';

function stubBrowserGlobals() {
  const store = new Map<string, string>();
  const cookies: string[] = [];
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
  });
  vi.stubGlobal('document', {
    set cookie(v: string) {
      cookies.push(v);
    },
    get cookie() {
      return cookies.join('; ');
    },
  });
  return { store, cookies };
}

describe('authSession mode separation', () => {
  beforeEach(() => {
    supabaseState.configured = true;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('persists guest mode without synthetic bearer tokens or auth cookies', () => {
    const { store, cookies } = stubBrowserGlobals();
    persistGuestSession('guest_abc', 'guest@phytodoctor.local', 'Garden Visitor');

    expect(getAuthMode()).toBe('guest');
    expect(hasEnteredSanctuary()).toBe(true);
    expect(hasCloudAuth()).toBe(false);
    expect(getBearerToken()).toBeNull();
    expect(authHeaders()).toEqual({});
    expect(store.get('botanical_guardian_auth_token')).toBeUndefined();
    expect(cookies.some((c) => c.startsWith('sb-access-token=;') && c.includes('max-age=0'))).toBe(true);
  });

  it('persists local-only mode without synthetic tokens or cloud auth', () => {
    const { store } = stubBrowserGlobals();
    persistLocalSession('sb_local-1', 'local@phytodoctor.local', 'Keeper');

    expect(getAuthMode()).toBe('local');
    expect(hasEnteredSanctuary()).toBe(true);
    expect(hasCloudAuth()).toBe(false);
    expect(getBearerToken()).toBeNull();
    expect(authHeaders()).toEqual({});
    expect(store.get('botanical_guardian_auth_token')).toBeUndefined();
  });

  it('persists supabase mode with a real JWT and sets Authorization header', () => {
    const { cookies } = stubBrowserGlobals();
    persistSupabaseSession('sb_11111111-2222-3333-4444-555555555555', 'keeper@example.com', 'Keeper', 'jwt.header.sig');

    expect(getAuthMode()).toBe('supabase');
    expect(hasEnteredSanctuary()).toBe(true);
    expect(hasCloudAuth()).toBe(true);
    expect(getBearerToken()).toBe('jwt.header.sig');
    expect(authHeaders()).toEqual({ Authorization: 'Bearer jwt.header.sig' });
    expect(cookies.some((c) => c.includes('sb-access-token=jwt.header.sig'))).toBe(true);

    // Account switch notifies session scope listeners
    let scopeChanges = 0;
    const unsubscribe = onSessionScopeChange(() => { scopeChanges += 1; });
    persistSupabaseSession('sb_99999999-2222-3333-4444-555555555555', 'other@example.com', 'Other', 'jwt.other.sig');
    expect(scopeChanges).toBe(1);

    clearAuthSessionState({ clearIdentity: true });
    expect(scopeChanges).toBe(2);
    unsubscribe();
    expect(getAuthMode()).toBeNull();
    expect(getBearerToken()).toBeNull();
    expect(hasEnteredSanctuary()).toBe(false);
  });

  it('scrubs legacy guest_token_ and token_ values instead of sending Bearer headers', () => {
    expect(isSyntheticToken('guest_token_123')).toBe(true);
    expect(isSyntheticToken('token_abc')).toBe(true);
    expect(isSyntheticToken('eyJhbGciOiJIUzI1NiJ9.payload.sig')).toBe(false);

    const { store } = stubBrowserGlobals();
    store.set('botanical_guardian_auth_token', 'guest_token_999');
    store.set('botanical_guardian_userId', 'guest_999');

    clearLegacySyntheticToken();
    expect(store.get('botanical_guardian_auth_token')).toBeUndefined();
    expect(getAuthMode()).toBe('guest');
    expect(getBearerToken()).toBeNull();
    expect(authHeaders()).toEqual({});

    store.set('botanical_guardian_auth_mode', '');
    store.set('botanical_guardian_auth_token', 'token_777');
    store.set('botanical_guardian_userId', 'sb_local777');
    expect(getAuthMode()).toBe('local');
    expect(store.get('botanical_guardian_auth_token')).toBeUndefined();
    expect(authHeaders()).toEqual({});
  });

  it('server apiGate explicitly rejects synthetic tokens and Privacy page reflects Batch 1 architecture', () => {
    const serverSrc = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
    const privacySrc = fs.readFileSync(path.resolve(process.cwd(), 'src/pages/Privacy.tsx'), 'utf8');

    // Scan found expected structures
    expect(serverSrc).toContain('function apiGate');
    expect(privacySrc).toContain('Privacy Policy');

    // Server explicitly rejects synthetic tokens and provides guest lane for /api/identify
    expect(serverSrc).toMatch(/\^\(\?:guest_token_\|token_\)/);
    expect(serverSrc).toContain('async function apiOrGuestGate');
    expect(serverSrc).toMatch(/app\.post\(["']\/api\/identify["'][^\n]+apiOrGuestGate/);

    // Privacy page distinguishes storage layers, scan_reports retention, guest_ip_hash, and Sign out vs Clear vs Delete
    expect(privacySrc).toContain('plant-photos');
    expect(privacySrc).toContain('scan_reports');
    expect(privacySrc).toContain('guest_ip_hash');
    expect(privacySrc).toContain('90 days');
    expect(privacySrc).toContain('Sign out');
    expect(privacySrc).toContain('Start Fresh');
    expect(privacySrc).toContain('not currently a self-service button');
    expect(privacySrc).toContain('privacy@phytodoctor.app');

    // Guest AI chat surfaces clear sign-in messaging when not cloud-authenticated
    const assistantSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/pages/Assistant.tsx'), 'utf8');
    const floatingSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/FloatingAssistant.tsx'), 'utf8');
    expect(assistantSrc).toContain('Gardener AI chat requires a signed-in Sanctuary account');
    expect(floatingSrc).toContain('Sign in with a Sanctuary account to use Gardener AI chat.');

    // Home dashboard delegates plant loading to PlantService.fetchPlants so guest/local plants persist on reload
    const homeSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/pages/Home.tsx'), 'utf8');
    expect(homeSrc).toContain('PlantService.fetchPlants()');
    expect(homeSrc).not.toMatch(/\.from\(['"]plants['"]\)/);
  });
});
