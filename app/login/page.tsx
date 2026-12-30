'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { AuthError } from '@supabase/supabase-js';
import { useLanguage } from '../components/LanguageProvider';
import { createClient } from '../lib/supabase/client';
import { STORAGE_KEYS } from '../types';

type Step = 'email' | 'code';
type EmailError = 'invalid_email' | 'rate_limited' | 'send_failed' | null;
type CodeError = 'wrong_code' | 'expired' | 'too_many_attempts' | 'rate_limited' | 'verify_failed' | null;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CODE_LENGTH = 6;
const RESEND_COOLDOWN_S = 60;

export default function LoginPage() {
  const router = useRouter();
  const { t } = useLanguage();

  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [emailError, setEmailError] = useState<EmailError>(null);
  const [codeError, setCodeError] = useState<CodeError>(null);
  const [cooldown, setCooldown] = useState(0);
  // Set when a magic link (link-based email) was expired/already used.
  const [expiredLink, setExpiredLink] = useState(false);
  const codeInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('error')) setExpiredLink(true);
  }, []);

  // Resend cooldown ticker.
  useEffect(() => {
    if (cooldown <= 0) return;
    const id = setInterval(() => setCooldown((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(id);
  }, [cooldown]);

  const requestCode = useCallback(
    async (addr: string): Promise<boolean> => {
      const supabase = createClient();
      const { error } = await supabase.auth.signInWithOtp({
        email: addr,
        options: {
          shouldCreateUser: true,
          // Keep link-based emails working too; the typed code is the primary path.
          emailRedirectTo: `${window.location.origin}/auth/callback`,
        },
      });
      if (error) {
        const e = error as AuthError;
        const rateLimited = e.status === 429 || /rate|too many|seconds/i.test(e.message);
        setEmailError(rateLimited ? 'rate_limited' : 'send_failed');
        return false;
      }
      return true;
    },
    []
  );

  const sendToEmail = async () => {
    const trimmed = email.trim();
    if (!EMAIL_RE.test(trimmed)) {
      setEmailError('invalid_email');
      return;
    }
    setEmailError(null);
    setExpiredLink(false);
    setSending(true);
    const ok = await requestCode(trimmed);
    setSending(false);
    if (ok) {
      setStep('code');
      setCode('');
      setCodeError(null);
      setCooldown(RESEND_COOLDOWN_S);
    }
  };

  const resend = async () => {
    if (cooldown > 0 || sending) return;
    setCodeError(null);
    setSending(true);
    const ok = await requestCode(email.trim());
    setSending(false);
    if (ok) setCooldown(RESEND_COOLDOWN_S);
  };

  const verify = useCallback(
    async (token: string) => {
      if (verifying) return;
      setVerifying(true);
      setCodeError(null);
      const supabase = createClient();
      const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token, type: 'email' });
      if (error) {
        setVerifying(false);
        setCode('');
        const e = error as AuthError;
        if (e.code === 'otp_expired') setCodeError('expired');
        else if (e.status === 429 || e.code === 'over_request_rate_limit') setCodeError('too_many_attempts');
        else if (e.status === 403 || e.code === 'otp_disabled' || /invalid|expired/i.test(e.message)) setCodeError('wrong_code');
        else setCodeError('verify_failed');
        return;
      }
      // Signed in. Keep local data (migration comes next): first-time users (no local
      // profile) go to onboarding, returning users to the dashboard.
      const hasProfile = !!localStorage.getItem(STORAGE_KEYS.PROFILE);
      router.replace(hasProfile ? '/dashboard' : '/onboarding');
    },
    [email, verifying, router]
  );

  const onCodeChange = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, CODE_LENGTH);
    setCode(digits);
    if (codeError) setCodeError(null);
    if (digits.length === CODE_LENGTH) void verify(digits); // auto-submit when complete
  };

  const changeEmail = () => {
    setStep('email');
    setCode('');
    setCodeError(null);
    setCooldown(0);
  };

  return (
    <div className="min-h-screen app-bg flex flex-col">
      <header className="bg-white/90 dark:bg-gray-900/90 backdrop-blur-xl border-b border-gray-200/70 dark:border-gray-800/70">
        <div className="max-w-lg mx-auto px-4 py-3.5 flex items-center gap-3">
          {step === 'code' ? (
            <button
              onClick={changeEmail}
              className="press w-11 h-11 flex items-center justify-center rounded-2xl bg-gray-100/80 dark:bg-gray-800/80 hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-600 dark:text-gray-300 text-xl"
              aria-label={t('login.changeEmail')}
            >
              ←
            </button>
          ) : (
            <span className="w-11 h-11 flex items-center justify-center text-2xl">🌿</span>
          )}
          <h1 className="text-lg font-bold text-gray-900 dark:text-gray-100">{t('login.title')}</h1>
        </div>
      </header>

      <main className="flex-1 max-w-lg w-full mx-auto px-4 py-8">
        <div className="bg-white dark:bg-gray-900 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-800 p-6 animate-fade-slide-up">
          <div className="w-16 h-16 bg-gradient-to-br from-green-500 via-emerald-500 to-teal-500 rounded-3xl flex items-center justify-center mx-auto mb-5 shadow-lg shadow-emerald-500/40">
            <span className="text-3xl">{step === 'code' ? '🔑' : '✉️'}</span>
          </div>

          {step === 'email' ? (
            <>
              <h2 className="text-xl font-bold text-gray-900 dark:text-gray-100 text-center mb-1">{t('login.title')}</h2>
              <p className="text-sm text-gray-500 dark:text-gray-400 text-center mb-2">{t('login.subtitle')}</p>
              <p className="text-xs text-green-700 dark:text-green-400 text-center mb-5">{t('login.valueProp')}</p>

              {expiredLink && (
                <p className="mb-4 text-sm text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-900 rounded-xl px-3 py-2">
                  {t('login.errorExpiredLink')}
                </p>
              )}

              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">{t('login.emailLabel')}</label>
              <input
                type="email"
                inputMode="email"
                autoComplete="email"
                autoFocus
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (emailError) setEmailError(null);
                }}
                onKeyDown={(e) => e.key === 'Enter' && !sending && sendToEmail()}
                placeholder={t('login.emailPlaceholder')}
                className="w-full px-4 py-3 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent"
              />

              {emailError && (
                <p className="mt-2 text-sm text-red-500">
                  {emailError === 'invalid_email'
                    ? t('login.errorInvalidEmail')
                    : emailError === 'rate_limited'
                    ? t('login.errorRateLimited')
                    : t('login.errorSendFailed')}
                </p>
              )}

              <button
                onClick={sendToEmail}
                disabled={sending}
                className="cta-green press w-full mt-5 disabled:opacity-60 text-white font-bold text-base py-4 rounded-2xl flex items-center justify-center gap-2.5"
              >
                {sending ? <span className="animate-pulse">{t('login.sending')}</span> : <><span className="text-xl">✨</span> {t('login.send')}</>}
              </button>
            </>
          ) : (
            <>
              <h2 className="text-xl font-bold text-gray-900 dark:text-gray-100 text-center mb-1">{t('login.codeTitle')}</h2>
              <p className="text-sm text-gray-500 dark:text-gray-400 text-center mb-1">{t('login.codeBody', { email: email.trim() })}</p>
              <button onClick={changeEmail} className="press block mx-auto text-xs font-semibold text-green-600 dark:text-green-400 underline mb-5">
                {t('login.changeEmail')}
              </button>

              <input
                ref={codeInputRef}
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                autoFocus
                maxLength={CODE_LENGTH}
                value={code}
                onChange={(e) => onCodeChange(e.target.value)}
                aria-label={t('login.codeLabel')}
                disabled={verifying}
                className="w-full px-4 py-4 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 text-center text-3xl font-bold tracking-[0.5em] tabular-nums focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent disabled:opacity-60"
                placeholder="••••••"
              />

              {verifying && <p className="mt-3 text-sm text-gray-500 dark:text-gray-400 text-center animate-pulse">{t('login.verifying')}</p>}

              {codeError && (
                <p className="mt-3 text-sm text-red-500 text-center">
                  {codeError === 'wrong_code'
                    ? t('login.errorWrongCode')
                    : codeError === 'expired'
                    ? t('login.errorCodeExpired')
                    : codeError === 'too_many_attempts'
                    ? t('login.errorTooManyAttempts')
                    : codeError === 'rate_limited'
                    ? t('login.errorRateLimited')
                    : t('login.errorVerifyFailed')}
                </p>
              )}

              <div className="mt-5 text-center">
                <button
                  onClick={resend}
                  disabled={cooldown > 0 || sending}
                  className="press text-sm font-semibold text-green-600 dark:text-green-400 disabled:text-gray-400 dark:disabled:text-gray-600 disabled:no-underline underline"
                >
                  {cooldown > 0 ? t('login.resendIn', { s: cooldown }) : sending ? t('login.sending') : t('login.resend')}
                </button>
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
