import { NextResponse } from 'next/server';
import { createClient } from '../../lib/supabase/server';

export const runtime = 'nodejs';

/**
 * Magic-link landing: exchange the one-time code for a session (writing the auth cookies
 * via the cookie-based server client) and redirect into the app. On any failure — expired
 * or already-used link, provider error — bounce to /login?error=invalid so the login page
 * can explain it.
 */
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get('code');
  // Only allow same-origin relative redirects.
  const nextParam = searchParams.get('next');
  const next = nextParam && nextParam.startsWith('/') ? nextParam : '/dashboard';

  // Supabase can redirect back with an error (e.g. expired link) instead of a code.
  if (searchParams.get('error') || searchParams.get('error_description')) {
    return NextResponse.redirect(`${origin}/login?error=invalid`);
  }

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      // Respect the proxy host in production (Vercel sets x-forwarded-host).
      const forwardedHost = request.headers.get('x-forwarded-host');
      const base = process.env.NODE_ENV === 'development' || !forwardedHost ? origin : `https://${forwardedHost}`;
      return NextResponse.redirect(`${base}${next}`);
    }
  }

  return NextResponse.redirect(`${origin}/login?error=invalid`);
}
