'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useLanguage } from '../components/LanguageProvider';
import { createClient } from '../lib/supabase/client';

type Status = 'idle' | 'sending' | 'sent';
type ErrorKind = 'invalid_email' | 'rate_limited' | 'send_failed' | null;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function LoginPage() {
  const router = useRouter();
  const { t } = useLanguage();

  const [email, setEmail] = useState('');
  const [status, setStatus] = useState<Status>('idle');
  const [errorKind, setErrorKind] = useState<ErrorKind>(null);
  // Set when the magic link was expired/already used (callback redirected here).
  const [expiredLink, setExpiredLink] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('error')) setExpiredLink(true);
  }, []);

  const send = async () => {
    const trimmed = email.trim();
    if (!EMAIL_RE.test(trimmed)) {
      setErrorKind('invalid_email');
      return;
    }
    setErrorKind(null);
    setExpiredLink(false);
    setStatus('sending');

    const supabase = createClient();
    const { error } = await supabase.auth.signInWithOtp({
      email: trimmed,
      options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
    });

    if (error) {
      setStatus('idle');
      const rateLimited = error.status === 429 || /rate|too many|seconds/i.test(error.message);
      setErrorKind(rateLimited ? 'rate_limited' : 'send_failed');
      return;
    }
    setStatus('sent');
  };

  return (
    <div className="min-h-screen app-bg flex flex-col">
      <header className="bg-white/90 dark:bg-gray-900/90 backdrop-blur-xl border-b border-gray-200/70 dark:border-gray-800/70">
        <div className="max-w-lg mx-auto px-4 py-3.5 flex items-center gap-3">
          <button
            onClick={() => router.back()}
            className="press w-11 h-11 flex items-center justify-center rounded-2xl bg-gray-100/80 dark:bg-gray-800/80 hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-600 dark:text-gray-300 text-xl"
            aria-label={t('login.back')}
          >
            ←
          </button>
          <h1 className="text-lg font-bold text-gray-900 dark:text-gray-100">{t('login.title')}</h1>
        </div>
      </header>

      <main className="flex-1 max-w-lg w-full mx-auto px-4 py-8">
        <div className="bg-white dark:bg-gray-900 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-800 p-6 animate-fade-slide-up">
          <div className="w-16 h-16 bg-gradient-to-br from-green-500 via-emerald-500 to-teal-500 rounded-3xl flex items-center justify-center mx-auto mb-5 shadow-lg shadow-emerald-500/40">
            <span className="text-3xl">✉️</span>
          </div>

          {status === 'sent' ? (
            <div className="text-center space-y-3">
              <h2 className="text-xl font-bold text-gray-900 dark:text-gray-100">{t('login.sentTitle')}</h2>
              <p className="text-sm text-gray-600 dark:text-gray-300">{t('login.sentBody', { email: email.trim() })}</p>
              <p className="text-xs text-gray-400 dark:text-gray-500">{t('login.checkSpam')}</p>
              <button
                onClick={() => {
                  setStatus('idle');
                  setErrorKind(null);
                }}
                className="press text-sm font-semibold text-green-600 dark:text-green-400 underline"
              >
                {t('login.resend')}
              </button>
            </div>
          ) : (
            <>
              <h2 className="text-xl font-bold text-gray-900 dark:text-gray-100 text-center mb-1">{t('login.title')}</h2>
              <p className="text-sm text-gray-500 dark:text-gray-400 text-center mb-5">{t('login.subtitle')}</p>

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
                  if (errorKind) setErrorKind(null);
                }}
                onKeyDown={(e) => e.key === 'Enter' && status !== 'sending' && send()}
                placeholder={t('login.emailPlaceholder')}
                className="w-full px-4 py-3 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent"
              />

              {errorKind && (
                <p className="mt-2 text-sm text-red-500">
                  {errorKind === 'invalid_email'
                    ? t('login.errorInvalidEmail')
                    : errorKind === 'rate_limited'
                    ? t('login.errorRateLimited')
                    : t('login.errorSendFailed')}
                </p>
              )}

              <button
                onClick={send}
                disabled={status === 'sending'}
                className="cta-green press w-full mt-5 disabled:opacity-60 text-white font-bold text-base py-4 rounded-2xl flex items-center justify-center gap-2.5"
              >
                {status === 'sending' ? (
                  <span className="animate-pulse">{t('login.sending')}</span>
                ) : (
                  <><span className="text-xl">✨</span> {t('login.send')}</>
                )}
              </button>
            </>
          )}
        </div>

        {/* Login does not gate the app — a signed-out user keeps everything locally. */}
        <button
          onClick={() => router.push('/dashboard')}
          className="press w-full mt-4 py-2.5 text-sm font-medium text-gray-500 dark:text-gray-400 rounded-xl hover:bg-gray-100 dark:hover:bg-gray-800"
        >
          {t('login.back')}
        </button>
      </main>
    </div>
  );
}
