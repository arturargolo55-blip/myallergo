'use client';

/**
 * Browser Supabase client (anon/publishable key only — safe to ship to the client).
 * Uses @supabase/ssr so the session is stored in cookies and shared with the server.
 */
import { createBrowserClient } from '@supabase/ssr';

export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );
}
