// `server-only` makes the bundler FAIL the build if this module is ever imported from a
// client component — the service-role key must never reach the browser.
import 'server-only';

import { createClient } from '@supabase/supabase-js';

/**
 * Service-role Supabase client (SECRET key, sb_secret_…). Bypasses Row Level Security, so
 * it must only ever run server-side (route handlers, server actions, cron). The import
 * guard above plus the runtime check below make accidental client bundling impossible.
 *
 * Call this lazily inside a handler, never at module top level, so the secret is read only
 * when actually needed on the server.
 */
export function createAdminClient() {
  if (typeof window !== 'undefined') {
    throw new Error('createAdminClient must never be called in the browser.');
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) {
    throw new Error('Supabase service-role env vars are not configured.');
  }
  return createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
