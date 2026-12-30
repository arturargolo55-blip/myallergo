/**
 * Session refresh + route gating for middleware. On every matched request it reads the
 * auth cookies, lets Supabase rotate an expired access token, writes the refreshed cookies
 * onto the response, and then enforces access: signed-out users are sent to /login;
 * signed-in users on /login are sent into the app. Uses the anon key only.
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
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const path = request.nextUrl.pathname;
  // /login and /auth/* must stay reachable while signed out; API routes are left to run
  // (redirecting a fetch to an HTML page would break it).
  const isAuthRoute = path === '/login' || path.startsWith('/auth');
  const isApi = path.startsWith('/api');

  // Signed out → the app requires sign-in. Send to /login.
  if (!user && !isAuthRoute && !isApi) {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    return NextResponse.redirect(url);
  }

  // Signed in but on /login → into the app. The dashboard forwards first-time users
  // (no local profile) to onboarding, so returning users land on the dashboard.
  if (user && path === '/login') {
    const url = request.nextUrl.clone();
    url.pathname = '/dashboard';
    const redirect = NextResponse.redirect(url);
    response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    return redirect;
  }

  return response;
}
