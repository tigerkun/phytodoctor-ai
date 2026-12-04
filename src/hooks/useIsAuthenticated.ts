import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { clearLegacySyntheticToken, hasCloudAuth, hasEnteredSanctuary } from '../lib/authSession';

/**
 * Single source of truth for whether the visitor has an active app session
 * ('supabase', 'guest', or 'local') so local-first routes keep working while
 * synthetic tokens are never accepted as cloud Bearer credentials.
 */
export function useIsAuthenticated(): boolean {
  const [authed, setAuthed] = useState<boolean>(() => {
    clearLegacySyntheticToken();
    return hasEnteredSanctuary();
  });

  useEffect(() => {
    let mounted = true;
    if (supabase) {
      supabase.auth.getSession().then(({ data: { session } }) => {
        if (mounted) setAuthed(Boolean(session || hasEnteredSanctuary()));
      }).catch(() => {});
      const { data } = supabase.auth.onAuthStateChange((_event, session) => {
        if (mounted) setAuthed(Boolean(session || hasEnteredSanctuary()));
      });
      return () => {
        mounted = false;
        data.subscription.unsubscribe();
      };
    }
    return () => { mounted = false; };
  }, []);

  return authed;
}

/**
 * True only when a cloud-backed API session is present (live Supabase JWT when
 * Supabase is configured, or any active local session when Supabase is disabled).
 */
export function useHasCloudAuth(): boolean {
  const [cloudAuthed, setCloudAuthed] = useState<boolean>(() => hasCloudAuth());

  useEffect(() => {
    let mounted = true;
    if (supabase) {
      supabase.auth.getSession().then(({ data: { session } }) => {
        if (mounted) setCloudAuthed(Boolean(session?.access_token) || hasCloudAuth());
      }).catch(() => {});
      const { data } = supabase.auth.onAuthStateChange((_event, session) => {
        if (mounted) setCloudAuthed(Boolean(session?.access_token) || hasCloudAuth());
      });
      return () => {
        mounted = false;
        data.subscription.unsubscribe();
      };
    }
    return () => { mounted = false; };
  }, []);

  return cloudAuthed;
}
