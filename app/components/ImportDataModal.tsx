'use client';

import { useRef, useState } from 'react';
import { useLanguage } from './LanguageProvider';
import { importBackupText, type BackupError, type ImportMode, type ImportSummary } from '../lib/backup';

type Stage = 'pick' | 'choose' | 'confirmReplace' | 'done' | 'error';

/**
 * Import flow: pick a file → choose Replace (with confirm) or Merge → apply atomically →
 * show a summary. On completion we reload so every view reflects the imported data.
 */
export function ImportDataModal({ onClose }: { onClose: () => void }) {
  const { t } = useLanguage();
  const fileRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState<string | null>(null);
  const [fileName, setFileName] = useState('');
  const [stage, setStage] = useState<Stage>('pick');
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const [error, setError] = useState<BackupError | null>(null);

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setText(await file.text());
    setStage('choose');
  };

  const apply = (mode: ImportMode) => {
    if (text == null) return;
    const res = importBackupText(text, mode);
    if (res.ok) {
      setSummary(res.summary);
      setStage('done');
    } else {
      setError(res.error);
      setStage('error');
    }
  };

  const btnSecondary =
    'press flex-1 py-3 rounded-xl border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400 text-sm font-medium hover:bg-gray-50 dark:hover:bg-gray-800';

  return (
    <div className="fixed inset-0 z-[60] bg-black/50 animate-fade-in flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="relative w-full max-w-md bg-white dark:bg-gray-900 rounded-3xl shadow-xl border border-gray-100 dark:border-gray-800 p-6 animate-scale-in"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100 mb-4">{t('import.title')}</h2>

        {stage === 'pick' && (
          <div>
            <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">{t('import.pickHint')}</p>
            <input ref={fileRef} type="file" accept="application/json,.json" onChange={onFile} className="hidden" />
            <button onClick={() => fileRef.current?.click()} className="cta-green press w-full text-white font-semibold py-3.5 rounded-2xl">
              {t('import.choose')}
            </button>
          </div>
        )}

        {stage === 'choose' && (
          <div>
            <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">{t('import.selected', { name: fileName })}</p>
            <div className="space-y-2">
              <button onClick={() => setStage('confirmReplace')} className="w-full text-left px-4 py-3 rounded-xl border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800">
                <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{t('import.replace')}</p>
                <p className="text-xs text-gray-500 dark:text-gray-400">{t('import.replaceDesc')}</p>
              </button>
              <button onClick={() => apply('merge')} className="w-full text-left px-4 py-3 rounded-xl border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800">
                <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{t('import.merge')}</p>
                <p className="text-xs text-gray-500 dark:text-gray-400">{t('import.mergeDesc')}</p>
              </button>
            </div>
            <button onClick={onClose} className={`${btnSecondary} w-full mt-3`}>
              {t('modal.cancel')}
            </button>
          </div>
        )}

        {stage === 'confirmReplace' && (
          <div>
            <p className="text-sm font-semibold text-gray-900 dark:text-gray-100 mb-1">{t('import.replaceConfirmTitle')}</p>
            <p className="text-sm text-gray-500 dark:text-gray-400 mb-5">{t('import.replaceConfirmBody')}</p>
            <div className="flex gap-3">
              <button onClick={() => setStage('choose')} className={btnSecondary}>
                {t('modal.cancel')}
              </button>
              <button onClick={() => apply('replace')} className="cta-red press flex-1 py-3 rounded-xl text-white text-sm font-semibold">
                {t('import.confirm')}
              </button>
            </div>
          </div>
        )}

        {stage === 'done' && summary && (
          <div>
            <p className="text-sm font-semibold text-gray-900 dark:text-gray-100 mb-1">{t('import.doneTitle')}</p>
            <p className="text-sm text-gray-500 dark:text-gray-400 mb-5">
              {t(summary.mode === 'replace' ? 'import.summaryReplaced' : 'import.summaryMerged', {
                meals: summary.meals,
                reactions: summary.reactions,
                chat: summary.chatMessages,
              })}
            </p>
            {/* Reload so every view reflects the imported data. */}
            <button onClick={() => window.location.reload()} className="cta-green press w-full text-white font-semibold py-3.5 rounded-2xl">
              {t('import.done')}
            </button>
          </div>
        )}

        {stage === 'error' && (
          <div>
            <p className="text-sm text-red-500 mb-5">{t(error === 'unsupported_version' ? 'import.errorVersion' : 'import.errorInvalid')}</p>
            <button onClick={onClose} className={`${btnSecondary} w-full`}>
              {t('modal.cancel')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
