'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useLanguage } from '../../components/LanguageProvider';
import { createClient } from '../../lib/supabase/client';
import { STORAGE_KEYS } from '../../types';

const MIN_PASSWORD = 8;

/**
 * Set a new password after following a reset email. The link lands on /auth/callback,
 * which exchanges the code for a (recovery) session and redirects here; so by the time
 * this page renders the user should have a session. If not, the link was invalid/expired.
 */
export default function ResetPasswordPage() {
  const router = useRouter();
  const { t } = useLanguage();

  const [checking, setChecking] = useState(true);
  const [hasSession, setHasSession] = useState(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<'short' | 'mismatch' | 'generic' | null>(null);

  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getSession().then(({ data }) => {
      setHasSession(!!data.session);
      setChecking(false);
    });
  }, []);

  const save = async () => {
    if (password.length < MIN_PASSWORD) {
      setError('short');
      return;
    }
    if (password !== confirm) {
      setError('mismatch');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const supabase = createClient();
      const { error: updErr } = await supabase.auth.updateUser({ password });
      if (updErr) {
        setError('generic');
        return;
      }
      const hasProfile = !!localStorage.getItem(STORAGE_KEYS.PROFILE);
      router.replace(hasProfile ? '/dashboard' : '/onboarding');
    } catch {
      setError('generic');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen app-bg flex flex-col">
      <header className="bg-white/90 dark:bg-gray-900/90 backdrop-blur-xl border-b border-gray-200/70 dark:border-gray-800/70">
        <div className="max-w-lg mx-auto px-4 py-3.5 flex items-center gap-3">
          <span className="w-11 h-11 flex items-center justify-center text-2xl">🔒</span>
          <h1 className="text-lg font-bold text-gray-900 dark:text-gray-100">{t('reset.title')}</h1>
        </div>
      </header>

      <main className="flex-1 max-w-lg w-full mx-auto px-4 py-8">
        <div className="bg-white dark:bg-gray-900 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-800 p-6 animate-fade-slide-up">
          {checking ? (
            <p className="text-sm text-gray-500 dark:text-gray-400 text-center animate-pulse">{t('reset.checking')}</p>
          ) : !hasSession ? (
            <div className="text-center space-y-3">
              <div className="text-4xl">⚠️</div>
              <p className="text-sm text-gray-600 dark:text-gray-300">{t('reset.noSession')}</p>
              <button onClick={() => router.replace('/login')} className="press text-sm font-semibold text-green-600 dark:text-green-400 underline">
                {t('reset.requestNew')}
              </button>
            </div>
          ) : (
            <>
              <h2 className="text-xl font-bold text-gray-900 dark:text-gray-100 text-center mb-1">{t('reset.title')}</h2>
              <p className="text-sm text-gray-500 dark:text-gray-400 text-center mb-5">{t('reset.subtitle')}</p>

              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">{t('login.passwordLabel')}</label>
                <button type="button" onClick={() => setShowPassword((v) => !v)} className="press text-xs font-medium text-gray-500 dark:text-gray-400">
                  {showPassword ? t('login.hide') : t('login.show')}
                </button>
              </div>
              <input
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                autoFocus
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error) setError(null);
                }}
                placeholder={t('login.passwordPlaceholder')}
                className="w-full px-4 py-3 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent"
              />

              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mt-4 mb-1.5">{t('login.confirmLabel')}</label>
              <input
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => {
                  setConfirm(e.target.value);
                  if (error) setError(null);
                }}
                onKeyDown={(e) => e.key === 'Enter' && !busy && save()}
                placeholder={t('login.confirmPlaceholder')}
                className="w-full px-4 py-3 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent"
              />

              {error && (
                <p className="mt-3 text-sm text-red-500">
                  {error === 'short' ? t('login.error.password_short') : error === 'mismatch' ? t('login.error.password_mismatch') : t('reset.error')}
                </p>
              )}

              <button
                onClick={save}
                disabled={busy}
                className="cta-green press w-full mt-5 disabled:opacity-60 text-white font-bold text-base py-4 rounded-2xl flex items-center justify-center gap-2.5"
              >
                {busy ? <span className="animate-pulse">{t('reset.saving')}</span> : <><span className="text-xl">🔒</span> {t('reset.save')}</>}
              </button>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
