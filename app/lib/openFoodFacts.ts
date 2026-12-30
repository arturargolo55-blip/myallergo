/**
 * Open Food Facts (OFF) normalization + language-independent allergen mapping.
 *
 * OFF returns canonical, language-agnostic allergen tags like "en:milk", "en:gluten",
 * "en:soybeans" regardless of the product's country or language. We map those to the
 * app's canonical allergen IDs (lib/allergens) via a single explicit table — the PRIMARY
 * source of truth. The existing ingredient-text cross-check runs as a SECONDARY source,
 * in every language the product provides. The two are combined by UNION (safer).
 *
 * Pure + isomorphic: no network, no DOM. The HTTP call lives in the API route.
 */
import type { StoredProduct } from './productStore';
import {
  crossCheckAllergens,
  computeRiskLevel,
  type AllergenMatch,
} from './allergens';
import type { MealAnalysis, Nutriments } from '../types';

// ─── Normalized product shape ───────────────────────────────────────────────────
export interface OffProduct {
  barcode: string;
  name?: string;
  brand?: string;
  quantity?: string;
  imageUrl?: string;
  /** Ingredient text per language key ("main" for the unsuffixed field, else ISO code). */
  ingredientsText: Record<string, string>;
  /** Canonical allergen tags, e.g. ["en:milk", "en:gluten"]. */
  allergenTags: string[];
  /** Canonical "may contain" / traces tags. */
  tracesTags: string[];
  nutriments: Nutriments;
  /** OFF completeness score 0..1 and raw states, for data-quality messaging. */
  completeness?: number;
}

// ─── Canonical OFF allergen tag → app allergen ID ────────────────────────────────
// Single explicit mapping table. OFF's canonical prefix is "en:" even for non-English
// products. Individual tree-nut / gluten-grain tags collapse to their group ID. Any tag
// NOT in this table is treated as UNKNOWN (logged, surfaced) — never silently dropped.
export const OFF_ALLERGEN_TO_ID: Record<string, string> = {
  'en:gluten': 'gluten',
  'en:wheat': 'gluten',
  'en:barley': 'gluten',
  'en:rye': 'gluten',
  'en:oats': 'gluten',
  'en:spelt': 'gluten',
  'en:kamut': 'gluten',
  'en:crustaceans': 'crustaceans',
  'en:eggs': 'egg',
  'en:egg': 'egg',
  'en:fish': 'fish',
  'en:peanuts': 'peanut',
  'en:peanut': 'peanut',
  'en:soybeans': 'soy',
  'en:soya': 'soy',
  'en:soy': 'soy',
  'en:milk': 'milk',
  'en:nuts': 'tree_nuts',
  'en:tree-nuts': 'tree_nuts',
  'en:almonds': 'tree_nuts',
  'en:hazelnuts': 'tree_nuts',
  'en:walnuts': 'tree_nuts',
  'en:cashew-nuts': 'tree_nuts',
  'en:pistachios': 'tree_nuts',
  'en:pecan-nuts': 'tree_nuts',
  'en:macadamia-nuts': 'tree_nuts',
  'en:brazil-nuts': 'tree_nuts',
  'en:pine-nuts': 'tree_nuts',
  'en:celery': 'celery',
  'en:mustard': 'mustard',
  'en:sesame-seeds': 'sesame',
  'en:sesame': 'sesame',
  'en:sulphur-dioxide-and-sulphites': 'sulphites',
  'en:sulfur-dioxide-and-sulphites': 'sulphites',
  'en:sulphites': 'sulphites',
  'en:lupin': 'lupin',
  'en:molluscs': 'molluscs',
};

export interface TagMapResult {
  /** Mapped canonical allergen IDs (deduped, order-preserving). */
  ids: string[];
  /** Tags the table does not know — surfaced, never treated as "absence". */
  unknown: string[];
}

/** Map OFF allergen/traces tags to canonical allergen IDs; collect unknown tags. */
export function mapAllergenTags(tags: string[] | undefined): TagMapResult {
  const ids: string[] = [];
  const seen = new Set<string>();
  const unknown: string[] = [];
  for (const raw of tags ?? []) {
    const tag = raw.trim().toLowerCase();
    if (!tag) continue;
    const id = OFF_ALLERGEN_TO_ID[tag];
    if (!id) {
      unknown.push(tag);
      continue;
    }
    if (!seen.has(id)) {
      seen.add(id);
      ids.push(id);
    }
  }
  return { ids, unknown };
}

// ─── Raw OFF v2 JSON → OffProduct ────────────────────────────────────────────────
type RawProduct = Record<string, unknown>;

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() ? v.trim() : undefined;
}
function num(v: unknown): number | undefined {
  const n = typeof v === 'string' ? parseFloat(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined;
}
function strArray(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}

/** Pull every `ingredients_text` / `ingredients_text_<lang>` field into a {lang: text} map. */
function extractIngredientTexts(raw: RawProduct): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    const m = /^ingredients_text(?:_([a-z]{2}))?$/.exec(key);
    if (!m) continue;
    const text = str(value);
    if (text) out[m[1] ?? 'main'] = text;
  }
  return out;
}

function extractNutriments(raw: RawProduct): Nutriments {
  const n = (raw.nutriments as Record<string, unknown>) ?? {};
  const out: Nutriments = {
    energyKcal_100g: num(n['energy-kcal_100g']),
    protein_100g: num(n['proteins_100g']),
    carbs_100g: num(n['carbohydrates_100g']),
    fat_100g: num(n['fat_100g']),
    sugars_100g: num(n['sugars_100g']),
    saturatedFat_100g: num(n['saturated-fat_100g']),
    salt_100g: num(n['salt_100g']),
    fiber_100g: num(n['fiber_100g']),
  };
  // Drop undefined keys for a clean, compact object.
  (Object.keys(out) as (keyof Nutriments)[]).forEach((k) => out[k] === undefined && delete out[k]);
  return out;
}

/** Normalize a raw OFF v2 `product` object into our stable {@link OffProduct} shape. */
export function normalizeOffProduct(raw: RawProduct, barcode: string): OffProduct {
  const imageUrl =
    str(raw.image_front_url) ?? str(raw.image_url) ?? str(raw.image_front_small_url);
  const brand = str(raw.brands)?.split(',')[0]?.trim();
  return {
    barcode,
    name: str(raw.product_name) ?? str(raw.generic_name),
    brand: brand || undefined,
    quantity: str(raw.quantity),
    imageUrl,
    ingredientsText: extractIngredientTexts(raw),
    allergenTags: strArray(raw.allergens_tags),
    tracesTags: strArray(raw.traces_tags),
    nutriments: extractNutriments(raw),
    completeness: num(raw.completeness),
  };
}

// ─── Nutrition scaling ────────────────────────────────────────────────────────────
/** Scale per-100 g nutriments to a serving (grams). Returns only the fields present. */
export function nutritionForServing(
  n: Nutriments | undefined,
  grams: number
): { calories?: number; macros?: { protein_g: number; carbs_g: number; fat_g: number } } {
  if (!n) return {};
  const f = grams / 100;
  const round1 = (v: number | undefined) => (v == null ? undefined : Math.round(v * f * 10) / 10);
  const hasMacro = n.protein_100g != null || n.carbs_100g != null || n.fat_100g != null;
  return {
    calories: n.energyKcal_100g != null ? Math.round(n.energyKcal_100g * f) : undefined,
    macros: hasMacro
      ? {
          protein_g: round1(n.protein_100g) ?? 0,
          carbs_g: round1(n.carbs_100g) ?? 0,
          fat_g: round1(n.fat_100g) ?? 0,
        }
      : undefined,
  };
}

// ─── Build the stored analysis from a scanned product (code owns allergens) ───────
const DEFAULT_SERVING_G = 100;

/** Keep one match per allergen, strongest strength wins (text name preferred for display). */
function dedupeByAllergen(matches: AllergenMatch[]): AllergenMatch[] {
  const best = new Map<string, AllergenMatch>();
  for (const m of matches) {
    const prev = best.get(m.allergenId);
    if (!prev || (prev.strength === 'possible' && m.strength === 'match')) best.set(m.allergenId, m);
  }
  return [...best.values()];
}

/** Split an OFF ingredient blob into light display items (cosmetic; cross-check uses full text). */
function displayIngredients(text: string | undefined) {
  if (!text) return [] as { name: string; confidence: 'label' }[];
  return text
    .split(/,|;/)
    .map((s) => s.replace(/[_*]/g, '').trim())
    .filter((s) => s.length > 0 && s.length <= 60)
    .slice(0, 40)
    .map((name) => ({ name, confidence: 'label' as const }));
}

/**
 * Turn a normalized product into a stored {@link MealAnalysis} with sourceType "barcode".
 * Allergen verdict = UNION of (1) canonical tag mapping [primary] and (2) ingredient-text
 * cross-check in every available language [secondary]. Traces → "possible", never "detected".
 * No tags AND no ingredient text → risk "possible" with reason "ingredients_not_read".
 *
 * @param log optional sink for unknown tags (defaults to console.warn); injectable for tests.
 */
export function buildBarcodeAnalysis(
  product: OffProduct,
  userAllergenIds: string[],
  opts: { servingGrams?: number; lang?: string; log?: (msg: string, tags: string[]) => void } = {}
): MealAnalysis {
  const servingGrams = opts.servingGrams ?? DEFAULT_SERVING_G;
  const warn = opts.log ?? ((msg, tags) => console.warn(msg, tags));
  const userSet = new Set(userAllergenIds);

  // (1) PRIMARY — canonical allergen tags.
  const tagMap = mapAllergenTags(product.allergenTags);
  const traceMap = mapAllergenTags(product.tracesTags);
  const unknownTags = [...new Set([...tagMap.unknown, ...traceMap.unknown])];
  if (unknownTags.length) warn('[OFF] unknown allergen tags (treated as unknown, not absence):', unknownTags);

  const tagMatches: AllergenMatch[] = tagMap.ids
    .filter((id) => userSet.has(id))
    .map((id) => ({ allergenId: id, matchedTerm: id, ingredient: 'OFF tag', strength: 'match' }));
  const traceMatches: AllergenMatch[] = traceMap.ids
    .filter((id) => userSet.has(id))
    .map((id) => ({ allergenId: id, matchedTerm: id, ingredient: 'OFF traces', strength: 'possible' }));

  // (2) SECONDARY — ingredient-text cross-check in every language the product provides.
  const texts = Object.values(product.ingredientsText);
  const textMatches = crossCheckAllergens(texts, userAllergenIds);

  const detectedAllergens = dedupeByAllergen([...tagMatches, ...textMatches, ...traceMatches]);

  const hasTags = product.allergenTags.length > 0;
  const hasText = texts.length > 0;

  // Disagreement between the two sources (both ran meaningfully) → note the union.
  const tagIds = new Set(tagMatches.map((m) => m.allergenId));
  const textIds = new Set(textMatches.map((m) => m.allergenId));
  const disagree =
    hasTags && hasText && [...tagIds, ...textIds].some((id) => tagIds.has(id) !== textIds.has(id));

  let riskLevel = computeRiskLevel(detectedAllergens);
  let riskReason: MealAnalysis['riskReason'];
  if (!hasTags && !hasText) {
    // Can't read the ingredients at all → never claim "none detected".
    riskLevel = 'possible';
    riskReason = 'ingredients_not_read';
  }

  const displayText = product.ingredientsText[opts.lang ?? ''] ?? product.ingredientsText.main ?? Object.values(product.ingredientsText)[0];
  const { calories, macros } = nutritionForServing(product.nutriments, servingGrams);

  return {
    sourceType: 'barcode',
    ingredients: displayIngredients(displayText),
    calories,
    macros,
    macrosAreEstimate: false, // packaged-label facts, not an estimate
    traces: product.tracesTags,
    detectedAllergens,
    riskLevel,
    riskReason,
    allergenNote: disagree ? 'tag_text_union' : undefined,
    userEdited: false,
    analyzedAt: new Date().toISOString(),
    barcodeProduct: {
      barcode: product.barcode,
      name: product.name,
      brand: product.brand,
      quantity: product.quantity,
      imageUrl: product.imageUrl,
      nutrimentsPer100g: Object.keys(product.nutriments).length ? product.nutriments : undefined,
      servingGrams,
      dataIncomplete: !hasTags && !hasText,
      source: 'off',
    },
  };
}

/**
 * Build a stored {@link MealAnalysis} from a product I captured by photographing the
 * label (source "user_photo"). The allergen verdict is the UNION of (1) the allergen IDs
 * saved with the product and (2) a fresh ingredient-text cross-check against the user's
 * CURRENT allergy list (so a changed allergy list is respected). Risk is "possible" with
 * reason "ingredients_not_read" when there is no ingredient text and no saved allergens.
 */
export function buildStoredProductAnalysis(
  stored: StoredProduct,
  userAllergenIds: string[],
  opts: { servingGrams?: number; lang?: string } = {}
): MealAnalysis {
  const servingGrams = opts.servingGrams ?? DEFAULT_SERVING_G;
  const userSet = new Set(userAllergenIds);

  // (1) Allergen IDs saved with the product, filtered to the user's own list.
  const savedMatches: AllergenMatch[] = stored.allergenIds
    .filter((id) => userSet.has(id))
    .map((id) => ({ allergenId: id, matchedTerm: id, ingredient: 'your photo', strength: 'match' }));

  // (2) Fresh text cross-check in every language the saved product has.
  const texts = Object.values(stored.ingredientsText);
  const textMatches = crossCheckAllergens(texts, userAllergenIds);

  const detectedAllergens = dedupeByAllergen([...savedMatches, ...textMatches]);

  const hasText = texts.length > 0;
  const hasAllergens = stored.allergenIds.length > 0;
  const savedIds = new Set(savedMatches.map((m) => m.allergenId));
  const textIds = new Set(textMatches.map((m) => m.allergenId));
  const disagree =
    hasText && hasAllergens && [...savedIds, ...textIds].some((id) => savedIds.has(id) !== textIds.has(id));

  let riskLevel = computeRiskLevel(detectedAllergens);
  let riskReason: MealAnalysis['riskReason'];
  if (!hasText && !hasAllergens) {
    riskLevel = 'possible';
    riskReason = 'ingredients_not_read';
  }

  const displayText = stored.ingredientsText[opts.lang ?? ''] ?? Object.values(stored.ingredientsText)[0];
  const { calories, macros } = nutritionForServing(stored.nutritionPer100g, servingGrams);

  return {
    sourceType: 'barcode',
    ingredients: displayIngredients(displayText),
    calories,
    macros,
    macrosAreEstimate: false,
    traces: [],
    detectedAllergens,
    riskLevel,
    riskReason,
    allergenNote: disagree ? 'tag_text_union' : undefined,
    userEdited: false,
    analyzedAt: new Date().toISOString(),
    barcodeProduct: {
      barcode: stored.barcode,
      name: stored.name,
      brand: stored.brand,
      nutrimentsPer100g: stored.nutritionPer100g,
      servingGrams,
      dataIncomplete: !hasText && !hasAllergens,
      source: 'user_photo',
    },
  };
}

/**
 * Extract a {@link StoredProduct} from a successful photo analysis, so the next scan of
 * this barcode is served instantly from the local store (no AI, no network).
 */
export function storedProductFromAnalysis(
  analysis: MealAnalysis,
  params: { barcode: string; name?: string; language: string; country?: string }
): StoredProduct {
  const ingredientText = (analysis.ingredients ?? []).map((i) => i.name).join(', ');
  const allergenIds = [...new Set((analysis.detectedAllergens ?? []).map((m) => m.allergenId))];
  // Label nutrition (macrosAreEstimate === false) is the only kind honest enough to keep.
  const nutritionPer100g =
    !analysis.macrosAreEstimate && (analysis.calories != null || analysis.macros)
      ? {
          energyKcal_100g: analysis.calories ?? undefined,
          protein_100g: analysis.macros?.protein_g,
          carbs_100g: analysis.macros?.carbs_g,
          fat_100g: analysis.macros?.fat_g,
        }
      : undefined;

  return {
    barcode: params.barcode,
    name: params.name?.trim() || undefined,
    ingredientsText: ingredientText ? { [params.language]: ingredientText } : {},
    allergenIds,
    nutritionPer100g,
    source: 'user_photo',
    createdAt: new Date().toISOString(),
    language: params.language,
    country: params.country,
  };
}
