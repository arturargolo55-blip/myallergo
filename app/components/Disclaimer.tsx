'use client';

import { TFunction } from '../i18n/translations';
import { useLanguage } from './LanguageProvider';

/**
 * The safety-disclaimer text block, shared by the onboarding step, the first-run gate,
 * and the "Legal & safety" settings entry so the wording stays in one place.
 */
export function DisclaimerContent({ t }: { t: TFunction }) {
  const bullets = ['disclaimer.b1', 'disclaimer.b2', 'disclaimer.b3', 'disclaimer.b4'];
  return (
    <div>
      <p className="text-sm text-gray-600 dark:text-gray-300 leading-relaxed">{t('disclaimer.intro')}</p>
      <ul className="mt-3 space-y-2">
        {bullets.map((key) => (
          <li key={key} className="flex gap-2 text-sm text-gray-600 dark:text-gray-300 leading-relaxed">
            <span className="text-green-600 dark:text-green-400 flex-shrink-0">•</span>
            <span>{t(key)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Modal wrapper. When `onAccept` is given it's a gate ("I understand" required to
 * continue, no dismiss). Otherwise it's a read-only view opened from settings ("Close").
 */
export function DisclaimerModal({ onAccept, onClose }: { onAccept?: () => void; onClose?: () => void }) {
  const { t } = useLanguage();
  const gate = !!onAccept;
  return (
    <div
      className="fixed inset-0 z-[60] bg-black/50 animate-fade-in flex items-center justify-center p-4"
      onClick={gate ? undefined : onClose}
    >
      <div
        className="relative w-full max-w-md bg-white dark:bg-gray-900 rounded-3xl shadow-xl border border-gray-100 dark:border-gray-800 p-6 animate-scale-in"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="flex items-center gap-2 mb-4">
          <span className="text-2xl">🌿</span>
          <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100">{t('disclaimer.title')}</h2>
        </div>

        <DisclaimerContent t={t} />

        <div className="mt-6">
          {gate ? (
            <button onClick={onAccept} className="cta-green press w-full text-white font-semibold py-3.5 rounded-2xl">
              {t('disclaimer.agree')}
            </button>
          ) : (
            <button
              onClick={onClose}
              className="press w-full py-3.5 rounded-2xl border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 text-sm font-semibold hover:bg-gray-50 dark:hover:bg-gray-800"
            >
              {t('disclaimer.close')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
