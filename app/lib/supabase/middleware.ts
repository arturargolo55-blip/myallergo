/**
 * Session refresh for middleware. Runs on every matched request: reads the auth cookies,
 * lets Supabase rotate an expired access token, and writes the refreshed cookies onto the
 * response so both the browser and server clients stay in sync. Uses the anon key only.
 */
import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

export async function updateSession(request: NextRequest): Promise<NextResponse> {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    }
  );

  // Touch the user to trigger a token refresh when needed (do not run logic between
  // createServerClient and getUser, per Supabase SSR guidance).
  await supabase.auth.getUser();

  return response;
}
