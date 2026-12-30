import type { NextRequest } from 'next/server';
import { updateSession } from './app/lib/supabase/middleware';

/** Refresh the Supabase session cookie on every request (except static assets). */
export async function middleware(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  matcher: [
    /*
     * Match all request paths except static assets and image optimization files:
     *   _next/static, _next/image, favicon.ico, and common image extensions.
     */
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)',
  ],
};
