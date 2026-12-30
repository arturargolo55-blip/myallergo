'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { AuthError } from '@supabase/supabase-js';
import { useLanguage } from '../components/LanguageProvider';
import { createClient } from '../lib/supabase/client';
import { STORAGE_KEYS } from '../types';

type Mode = 'signin' | 'signup' | 'forgot';
type FormError =
  | 'invalid_email'
  | 'password_short'
  | 'password_mismatch'
  | 'invalid_credentials'
  | 'email_taken'
  | 'not_confirmed'
  | 'weak_password'
  | 'rate_limited'
  | 'network'
  | 'generic'
  | null;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD = 8;

/** 0–3: used only as a hint; the only hard rule is length >= 8 (no composition rules). */
function passwordScore(pw: string): number {
  let score = 0;
  if (pw.length >= MIN_PASSWORD) score++;
  if (pw.length >= 12) score++;
  if (/[^a-zA-Z]/.test(pw) && /[a-zA-Z]/.test(pw)) score++;
  return Math.min(3, score);
}

export default function LoginPage() {
  const router = useRouter();
  const { t } = useLanguage();

  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<FormError>(null);
  // Post-submit confirmations: a sent sign-up confirmation or a sent reset email.
  const [notice, setNotice] = useState<'confirm_email' | 'reset_sent' | null>(null);
  const [expiredLink, setExpiredLink] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('error')) setExpiredLink(true);
  }, []);

  const switchMode = (next: Mode) => {
    setMode(next);
    setError(null);
    setNotice(null);
    setExpiredLink(false);
    setConfirm('');
  };

  const mapAuthError = (e: AuthError, ctx: Mode): FormError => {
    if (e.status === 429 || e.code === 'over_request_rate_limit' || /rate limit/i.test(e.message)) return 'rate_limited';
    if (e.code === 'email_not_confirmed' || /not confirmed/i.test(e.message)) return 'not_confirmed';
    if (ctx === 'signup') {
      if (e.code === 'user_already_exists' || e.code === 'email_exists' || /already registered|already been registered/i.test(e.message)) return 'email_taken';
      if (e.code === 'weak_password' || /password/i.test(e.message)) return 'weak_password';
    }
    // Sign-in: never reveal whether the email exists — one generic message.
    if (ctx === 'signin') return 'invalid_credentials';
    return 'generic';
  };

  const afterSignedIn = () => {
    // Keep local data (migration comes next): first-time users → onboarding.
    const hasProfile = !!localStorage.getItem(STORAGE_KEYS.PROFILE);
    router.replace(hasProfile ? '/dashboard' : '/onboarding');
  };

  const submit = async () => {
    const addr = email.trim();
    if (!EMAIL_RE.test(addr)) {
      setError('invalid_email');
      return;
    }
    const supabase = createClient();
    setError(null);
    setBusy(true);
    try {
      if (mode === 'forgot') {
        const { error } = await supabase.auth.resetPasswordForEmail(addr, {
          redirectTo: `${window.location.origin}/auth/callback?next=/auth/reset`,
        });
        if (error) {
          setError(error.status === 429 ? 'rate_limited' : 'generic');
          return;
        }
        setNotice('reset_sent');
        return;
      }

      if (password.length < MIN_PASSWORD) {
        setError('password_short');
        return;
      }

      if (mode === 'signup') {
        if (password !== confirm) {
          setError('password_mismatch');
          return;
        }
        const { data, error } = await supabase.auth.signUp({
          email: addr,
          password,
          options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
        });
        if (error) {
          setError(mapAuthError(error, 'signup'));
          return;
        }
        // Enumeration-safe signUp returns a user with no identities for an existing email.
        if (data.user && data.user.identities && data.user.identities.length === 0) {
          setError('email_taken');
          return;
        }
        if (data.session) {
          afterSignedIn(); // email confirmation disabled → signed in immediately
          return;
        }
        setNotice('confirm_email'); // confirmation required → check inbox
        return;
      }

      // Sign in.
      const { error } = await supabase.auth.signInWithPassword({ email: addr, password });
      if (error) {
        setError(mapAuthError(error, 'signin'));
        return;
      }
      afterSignedIn();
    } catch {
      setError('network');
    } finally {
      setBusy(false);
    }
  };

  const errorText = (e: Exclude<FormError, null>): string => t('login.error.' + e);

  // ─── Sent-notice screens ──────────────────────────────────────────────────────
  if (notice) {
    return (
      <Shell t={t} title={t('login.title')}>
        <div className="text-center space-y-3">
          <div className="w-16 h-16 bg-gradient-to-br from-green-500 via-emerald-500 to-teal-500 rounded-3xl flex items-center justify-center mx-auto shadow-lg shadow-emerald-500/40">
            <span className="text-3xl">✉️</span>
          </div>
          <h2 className="text-xl font-bold text-gray-900 dark:text-gray-100">
            {notice === 'confirm_email' ? t('login.confirmTitle') : t('login.resetSentTitle')}
          </h2>
          <p className="text-sm text-gray-600 dark:text-gray-300">
            {notice === 'confirm_email'
              ? t('login.confirmBody', { email: email.trim() })
              : t('login.resetSentBody', { email: email.trim() })}
          </p>
          <button onClick={() => switchMode('signin')} className="press text-sm font-semibold text-green-600 dark:text-green-400 underline">
            {t('login.backToSignin')}
          </button>
        </div>
      </Shell>
    );
  }

  const isForgot = mode === 'forgot';
  const isSignup = mode === 'signup';
  const score = passwordScore(password);

  return (
    <Shell t={t} title={isSignup ? t('login.signupTitle') : t('login.title')}>
      <div className="w-16 h-16 bg-gradient-to-br from-green-500 via-emerald-500 to-teal-500 rounded-3xl flex items-center justify-center mx-auto mb-5 shadow-lg shadow-emerald-500/40">
        <span className="text-3xl">🌿</span>
      </div>

      <h2 className="text-xl font-bold text-gray-900 dark:text-gray-100 text-center mb-1">
        {isForgot ? t('login.forgotTitle') : isSignup ? t('login.signupTitle') : t('login.title')}
      </h2>
      <p className="text-sm text-gray-500 dark:text-gray-400 text-center mb-2">
        {isForgot ? t('login.forgotBody') : t('login.subtitle')}
      </p>
      {!isForgot && <p className="text-xs text-green-700 dark:text-green-400 text-center mb-5">{t('login.valueProp')}</p>}

      {expiredLink && (
        <p className="mb-4 text-sm text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-900 rounded-xl px-3 py-2">
          {t('login.errorExpiredLink')}
        </p>
      )}

      {/* Email */}
      <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">{t('login.emailLabel')}</label>
      <input
        type="email"
        inputMode="email"
        autoComplete="email"
        autoFocus
        value={email}
        onChange={(e) => {
          setEmail(e.target.value);
          if (error) setError(null);
        }}
        onKeyDown={(e) => e.key === 'Enter' && isForgot && !busy && submit()}
        placeholder={t('login.emailPlaceholder')}
        className="w-full px-4 py-3 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent"
      />

      {/* Password (not on forgot) */}
      {!isForgot && (
        <>
          <div className="flex items-center justify-between mt-4 mb-1.5">
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">{t('login.passwordLabel')}</label>
            <button type="button" onClick={() => setShowPassword((v) => !v)} className="press text-xs font-medium text-gray-500 dark:text-gray-400">
              {showPassword ? t('login.hide') : t('login.show')}
            </button>
          </div>
          <input
            type={showPassword ? 'text' : 'password'}
            autoComplete={isSignup ? 'new-password' : 'current-password'}
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              if (error) setError(null);
            }}
            onKeyDown={(e) => e.key === 'Enter' && !isSignup && !busy && submit()}
            placeholder={t('login.passwordPlaceholder')}
            className="w-full px-4 py-3 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent"
          />

          {isSignup && (
            <div className="mt-2">
              <div className="flex gap-1" aria-hidden>
                {[0, 1, 2].map((i) => (
                  <span
                    key={i}
                    className={`h-1 flex-1 rounded-full ${
                      password.length === 0
                        ? 'bg-gray-200 dark:bg-gray-700'
                        : i < score
                        ? score >= 3
                          ? 'bg-green-500'
                          : score === 2
                          ? 'bg-amber-500'
                          : 'bg-red-500'
                        : 'bg-gray-200 dark:bg-gray-700'
                    }`}
                  />
                ))}
              </div>
              <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">
                {password.length === 0
                  ? t('login.passwordHint')
                  : score >= 3
                  ? t('login.strengthStrong')
                  : score === 2
                  ? t('login.strengthMedium')
                  : t('login.strengthWeak')}
              </p>
            </div>
          )}

          {isSignup && (
            <>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mt-4 mb-1.5">{t('login.confirmLabel')}</label>
              <input
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => {
                  setConfirm(e.target.value);
                  if (error) setError(null);
                }}
                onKeyDown={(e) => e.key === 'Enter' && !busy && submit()}
                placeholder={t('login.confirmPlaceholder')}
                className="w-full px-4 py-3 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent"
              />
            </>
          )}

          {!isSignup && (
            <button onClick={() => switchMode('forgot')} className="press text-xs font-medium text-green-600 dark:text-green-400 mt-2">
              {t('login.forgot')}
            </button>
          )}
        </>
      )}

      {error && <p className="mt-3 text-sm text-red-500">{errorText(error)}</p>}

      <button
        onClick={submit}
        disabled={busy}
        className="cta-green press w-full mt-5 disabled:opacity-60 text-white font-bold text-base py-4 rounded-2xl flex items-center justify-center gap-2.5"
      >
        {busy ? (
          <span className="animate-pulse">{t('login.working')}</span>
        ) : isForgot ? (
          <><span className="text-xl">✉️</span> {t('login.sendReset')}</>
        ) : isSignup ? (
          <><span className="text-xl">✨</span> {t('login.signUp')}</>
        ) : (
          <><span className="text-xl">→</span> {t('login.signIn')}</>
        )}
      </button>

      {/* Mode switch */}
      <div className="mt-5 text-center text-sm text-gray-500 dark:text-gray-400">
        {isForgot ? (
          <button onClick={() => switchMode('signin')} className="press font-semibold text-green-600 dark:text-green-400">
            {t('login.backToSignin')}
          </button>
        ) : isSignup ? (
          <button onClick={() => switchMode('signin')} className="press font-semibold">
            {t('login.toSignin')}
          </button>
        ) : (
          <button onClick={() => switchMode('signup')} className="press font-semibold">
            {t('login.toSignup')}
          </button>
        )}
      </div>
    </Shell>
  );
}

function Shell({ t, title, children }: { t: ReturnType<typeof useLanguage>['t']; title: string; children: React.ReactNode }) {
  return (
    <div className="min-h-screen app-bg flex flex-col">
      <header className="bg-white/90 dark:bg-gray-900/90 backdrop-blur-xl border-b border-gray-200/70 dark:border-gray-800/70">
        <div className="max-w-lg mx-auto px-4 py-3.5 flex items-center gap-3">
          <span className="w-11 h-11 flex items-center justify-center text-2xl">🌿</span>
          <h1 className="text-lg font-bold text-gray-900 dark:text-gray-100">{title}</h1>
        </div>
      </header>
      <main className="flex-1 max-w-lg w-full mx-auto px-4 py-8">
        <div className="bg-white dark:bg-gray-900 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-800 p-6 animate-fade-slide-up">
          {children}
        </div>
      </main>
    </div>
  );
}
