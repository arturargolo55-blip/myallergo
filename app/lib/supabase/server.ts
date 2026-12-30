/**
 * Server Supabase client (anon/publishable key, cookie-based) for route handlers and
 * server components. Reads/writes the session through Next's cookie store so it stays in
 * sync with the browser client and the middleware. Never uses the service-role key.
 */
import { cookies } from 'next/headers';
import { createServerClient } from '@supabase/ssr';

export async function createClient() {
  const cookieStore = await cookies();

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
          } catch {
            // Called from a Server Component where cookies are read-only — safe to ignore,
            // because the middleware refreshes the session cookie on every request.
          }
        },
      },
    }
  );
}
