'use client';

import { useMemo, useState } from 'react';
import type { MealAnalysis, Nutriments, RiskLevel } from '../types';
import { nutritionForServing } from '../lib/openFoodFacts';
import { CUSTOM_PREFIX } from '../lib/allergens';
import { nonMandatoryUserAllergens, isMandatoryInRegion, type RegionId } from '../lib/regions';
import { TFunction } from '../i18n/translations';

const RISK_STYLES: Record<RiskLevel, string> = {
  detected: 'bg-red-50 dark:bg-red-950 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800',
  possible: 'bg-amber-50 dark:bg-amber-950 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-800',
  none_detected: 'bg-gray-50 dark:bg-gray-800 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-700',
};

function allergenLabel(id: string, t: TFunction): string {
  return id.startsWith(CUSTOM_PREFIX) ? id.slice(CUSTOM_PREFIX.length) : t('allergen.' + id);
}

function round1(v: number | undefined, f: number): number | undefined {
  return v == null ? undefined : Math.round(v * f * 10) / 10;
}

/**
 * Barcode result/review. Reuses the meal analysis data model (source "barcode") and shows
 * the product, the code-computed allergen verdict, region-specific label warnings, and the
 * nutrition for an adjustable serving (defaults to 100 g). No AI call is involved. On save
 * it hands back the analysis with nutrition recomputed for the chosen serving.
 *
 * Works for products from Open Food Facts AND from a previous photo of mine (identified by
 * `analysis.barcodeProduct.source`): everything is read off `barcodeProduct`, not a raw OFF
 * payload, so the same screen serves both without a network dependency.
 */
export function BarcodeReview({
  analysis,
  allergies,
  region,
  t,
  saving,
  onSave,
  onRescan,
  onCancel,
}: {
  analysis: MealAnalysis;
  allergies: string[];
  region: RegionId;
  t: TFunction;
  saving: boolean;
  onSave: (analysis: MealAnalysis) => void;
  onRescan: () => void;
  onCancel: () => void;
}) {
  const bp = analysis.barcodeProduct;
  const fromPhoto = bp?.source === 'user_photo';
  const [grams, setGrams] = useState<number>(bp?.servingGrams ?? 100);

  const n: Nutriments = bp?.nutrimentsPer100g ?? {};
  const f = grams / 100;
  const { calories, macros } = useMemo(() => nutritionForServing(n, grams), [n, grams]);
  const sugars = round1(n.sugars_100g, f);
  const salt = round1(n.salt_100g, f);
  const satFat = round1(n.saturatedFat_100g, f);
  const fiber = round1(n.fiber_100g, f);
  const hasNutrition = calories != null || !!macros;

  const detectedIds = [...new Set(analysis.detectedAllergens.map((m) => m.allergenId))];
  const nonMandatory = nonMandatoryUserAllergens(allergies, region);

  const save = () => {
    const finalAnalysis: MealAnalysis = {
      ...analysis,
      calories,
      macros,
      barcodeProduct: analysis.barcodeProduct
        ? { ...analysis.barcodeProduct, servingGrams: grams }
        : undefined,
    };
    onSave(finalAnalysis);
  };

  return (
    <div className="min-h-screen app-bg">
      <header className="bg-white/90 dark:bg-gray-900/90 backdrop-blur-xl border-b border-gray-200/70 dark:border-gray-800/70 sticky top-0 z-10">
        <div className="max-w-lg mx-auto px-4 py-3.5 flex items-center gap-3">
          <button
            onClick={onCancel}
            className="press w-11 h-11 flex items-center justify-center rounded-2xl bg-gray-100/80 dark:bg-gray-800/80 hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-600 dark:text-gray-300 text-xl"
          >
            ←
          </button>
          <h1 className="text-lg font-bold text-gray-900 dark:text-gray-100">{t('scan.result.title')}</h1>
        </div>
      </header>

      <main className="max-w-lg mx-auto px-4 py-6 space-y-4 pb-28">
        {/* Source banner: be explicit when this came from a previous photo, not OFF. */}
        {fromPhoto && (
          <div className="bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-900 rounded-2xl px-4 py-3 flex items-start gap-2.5">
            <span className="text-lg flex-shrink-0">📸</span>
            <div className="min-w-0">
              <p className="text-sm font-medium text-blue-800 dark:text-blue-300">{t('scan.fromPhoto.title')}</p>
              <button onClick={onRescan} className="press text-xs font-semibold text-blue-700 dark:text-blue-400 underline mt-0.5">
                {t('scan.fromPhoto.correct')}
              </button>
            </div>
          </div>
        )}

        {/* Product identity */}
        <div className="bg-white dark:bg-gray-900 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-800 p-5 flex gap-4 items-center">
          {bp?.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={bp.imageUrl} alt="" className="w-20 h-20 rounded-xl object-cover border border-gray-200 dark:border-gray-700 flex-shrink-0" />
          ) : (
            <span className="icon-tile w-20 h-20 bg-gray-100 dark:bg-gray-800 text-3xl flex-shrink-0 shadow-none">{fromPhoto ? '📸' : '🏷️'}</span>
          )}
          <div className="min-w-0">
            <p className="font-bold text-gray-900 dark:text-gray-100 leading-tight">{bp?.name || t('scan.result.unnamed')}</p>
            {bp?.brand && <p className="text-sm text-gray-500 dark:text-gray-400">{bp.brand}</p>}
            {bp?.quantity && <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">{bp.quantity}</p>}
            <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-1 tabular-nums">#{bp?.barcode}</p>
          </div>
        </div>

        {/* Allergen verdict */}
        <div className="bg-white dark:bg-gray-900 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-800 p-5 space-y-2.5">
          <span className={`inline-block text-xs font-semibold px-2.5 py-1 rounded-full border ${RISK_STYLES[analysis.riskLevel]}`}>
            {t('risk.' + analysis.riskLevel)}
          </span>

          {detectedIds.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {detectedIds.map((id) => (
                <span
                  key={id}
                  className="text-xs bg-amber-50 dark:bg-amber-950 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800 px-2 py-0.5 rounded-full"
                >
                  ⚠️ {allergenLabel(id, t)}
                  {!id.startsWith(CUSTOM_PREFIX) && !isMandatoryInRegion(id, region) && (
                    <span className="opacity-70"> · {t('scan.notMandatoryShort')}</span>
                  )}
                </span>
              ))}
            </div>
          )}

          {analysis.riskReason === 'ingredients_not_read' && (
            <p className="text-xs text-amber-600 dark:text-amber-500">{t('scan.ingredientsNotRead')}</p>
          )}
          {analysis.riskLevel === 'none_detected' && detectedIds.length === 0 && (
            <p className="text-xs text-gray-400 dark:text-gray-500">{t('risk.none_detected.note')}</p>
          )}
          {analysis.allergenNote === 'tag_text_union' && (
            <p className="text-xs text-gray-400 dark:text-gray-500">{t('scan.unionNote')}</p>
          )}

          {/* Region label-coverage warning (independent of what was detected) */}
          {nonMandatory.length > 0 && (
            <p className="text-xs text-amber-600 dark:text-amber-500">
              {t('scan.regionWarning', {
                region: t('region.' + region),
                allergens: nonMandatory.map((id) => allergenLabel(id, t)).join(', '),
              })}
            </p>
          )}
        </div>

        {/* Nutrition for an adjustable serving */}
        <div className="bg-white dark:bg-gray-900 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-800 p-5 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{t('scan.nutrition')}</p>
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                min={1}
                value={grams}
                onChange={(e) => setGrams(Math.max(1, Math.round(Number(e.target.value) || 0)))}
                className="w-20 px-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 text-sm text-right tabular-nums focus:outline-none focus:ring-2 focus:ring-green-500"
              />
              <span className="text-sm text-gray-500 dark:text-gray-400">g</span>
            </div>
          </div>

          {hasNutrition ? (
            <div className="grid grid-cols-2 gap-2 text-sm">
              {calories != null && <NutriCell label={t('scan.calories')} value={`${calories} ${t('ai.kcal')}`} />}
              {macros && <NutriCell label={t('scan.protein')} value={`${macros.protein_g} g`} />}
              {macros && <NutriCell label={t('scan.carbs')} value={`${macros.carbs_g} g`} />}
              {macros && <NutriCell label={t('scan.fat')} value={`${macros.fat_g} g`} />}
              {sugars != null && <NutriCell label={t('scan.sugars')} value={`${sugars} g`} />}
              {satFat != null && <NutriCell label={t('scan.satFat')} value={`${satFat} g`} />}
              {fiber != null && <NutriCell label={t('scan.fiber')} value={`${fiber} g`} />}
              {salt != null && <NutriCell label={t('scan.salt')} value={`${salt} g`} />}
            </div>
          ) : (
            <p className="text-xs text-gray-400 dark:text-gray-500">{t('scan.noNutrition')}</p>
          )}
        </div>

        {/* Ingredients (if any) */}
        {analysis.ingredients && analysis.ingredients.length > 0 && (
          <div className="bg-white dark:bg-gray-900 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-800 p-5">
            <p className="text-sm font-semibold text-gray-900 dark:text-gray-100 mb-1.5">{t('scan.ingredients')}</p>
            <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed">
              {analysis.ingredients.map((i) => i.name).join(', ')}
            </p>
          </div>
        )}

        <p className="text-[11px] text-gray-400 dark:text-gray-500 italic px-1">{t('disclaimer.resultLine')}</p>

        <button
          onClick={onRescan}
          className="press w-full py-2.5 text-sm font-medium text-gray-500 dark:text-gray-400 rounded-xl hover:bg-gray-100 dark:hover:bg-gray-800"
        >
          🔄 {fromPhoto ? t('scan.fromPhoto.correct') : t('scan.rescan')}
        </button>
      </main>

      {/* Save bar */}
      <div className="fixed bottom-0 left-0 right-0 bg-white/90 dark:bg-gray-900/90 backdrop-blur-xl border-t border-gray-200/70 dark:border-gray-800/70 px-4 py-4">
        <div className="max-w-lg mx-auto">
          <button
            onClick={save}
            disabled={saving}
            className="cta-green press w-full disabled:opacity-60 text-white font-bold text-base py-4 rounded-2xl flex items-center justify-center gap-2.5"
          >
            {saving ? <span className="animate-pulse">{t('log.saving')}</span> : <><span className="text-xl">💾</span> {t('log.save')}</>}
          </button>
        </div>
      </div>
    </div>
  );
}

function NutriCell({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-gray-50 dark:bg-gray-800">
      <span className="text-gray-500 dark:text-gray-400">{label}</span>
      <span className="font-semibold text-gray-900 dark:text-gray-100 tabular-nums">{value}</span>
    </div>
  );
}
