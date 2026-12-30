import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mapAllergenTags,
  normalizeOffProduct,
  nutritionForServing,
  buildBarcodeAnalysis,
  buildStoredProductAnalysis,
  storedProductFromAnalysis,
  type OffProduct,
} from './openFoodFacts.ts';
import type { StoredProduct } from './productStore.ts';
import type { MealAnalysis } from '../types.ts';

function product(partial: Partial<OffProduct>): OffProduct {
  return {
    barcode: '0000',
    ingredientsText: {},
    allergenTags: [],
    tracesTags: [],
    nutriments: {},
    ...partial,
  };
}

// Collect unknown-tag warnings instead of hitting the console.
function withLog() {
  const seen: string[][] = [];
  return { log: (_msg: string, tags: string[]) => seen.push(tags), seen };
}

test('mapAllergenTags: canonical tags map, tree-nut variants collapse', () => {
  const r = mapAllergenTags(['en:milk', 'en:almonds', 'en:hazelnuts', 'en:gluten']);
  assert.deepEqual(r.ids, ['milk', 'tree_nuts', 'gluten']); // tree-nut variants dedupe to one
  assert.deepEqual(r.unknown, []);
});

test('product with en:milk tag → milk detected (match)', () => {
  const a = buildBarcodeAnalysis(product({ allergenTags: ['en:milk'] }), ['milk', 'soy']);
  assert.equal(a.riskLevel, 'detected');
  assert.equal(a.detectedAllergens.find((m) => m.allergenId === 'milk')?.strength, 'match');
  assert.equal(a.riskReason, undefined);
});

test('product with traces only → possible, never detected', () => {
  const a = buildBarcodeAnalysis(product({ tracesTags: ['en:nuts'] }), ['tree_nuts']);
  assert.equal(a.riskLevel, 'possible');
  assert.equal(a.detectedAllergens.find((m) => m.allergenId === 'tree_nuts')?.strength, 'possible');
});

test('product with no data → possible + ingredients_not_read, never none_detected', () => {
  const a = buildBarcodeAnalysis(product({}), ['milk']);
  assert.equal(a.riskLevel, 'possible');
  assert.equal(a.riskReason, 'ingredients_not_read');
  assert.equal(a.barcodeProduct?.dataIncomplete, true);
});

test('French-only ingredients → text cross-check catches allergen (no tags needed)', () => {
  const a = buildBarcodeAnalysis(
    product({ ingredientsText: { fr: 'Farine de blé, lait écrémé, sucre' } }),
    ['milk', 'gluten']
  );
  assert.equal(a.riskLevel, 'detected');
  const ids = a.detectedAllergens.map((m) => m.allergenId);
  assert.ok(ids.includes('milk')); // "lait"
  assert.ok(ids.includes('gluten')); // "blé"
});

test('unknown tag is logged and treated as unknown, not as absence', () => {
  const { log, seen } = withLog();
  const a = buildBarcodeAnalysis(
    // a real ingredient text so the product is NOT "no data"
    product({ allergenTags: ['en:made-up-allergen'], ingredientsText: { en: 'water, sugar' } }),
    ['milk'],
    { log }
  );
  // the unknown tag was surfaced…
  assert.ok(seen.flat().includes('en:made-up-allergen'));
  // …and it did NOT produce a false "milk" detection, nor was it swallowed into "none".
  assert.equal(a.detectedAllergens.length, 0);
  assert.equal(a.riskLevel, 'none_detected'); // ingredients ARE readable, just no user-allergen hit
});

test('tag vs text disagreement → union + tag_text_union note', () => {
  // tags say milk; text additionally reveals soy ("soja") → union, noted.
  const a = buildBarcodeAnalysis(
    product({ allergenTags: ['en:milk'], ingredientsText: { en: 'milk, soja lecithin' } }),
    ['milk', 'soy']
  );
  const ids = a.detectedAllergens.map((m) => m.allergenId).sort();
  assert.deepEqual(ids, ['milk', 'soy']);
  assert.equal(a.allergenNote, 'tag_text_union');
});

test('agreement (same allergens both sources) → no union note', () => {
  const a = buildBarcodeAnalysis(
    product({ allergenTags: ['en:milk'], ingredientsText: { en: 'whole milk, sugar' } }),
    ['milk']
  );
  assert.equal(a.allergenNote, undefined);
});

test('detection is limited to the user’s own allergens', () => {
  const a = buildBarcodeAnalysis(product({ allergenTags: ['en:milk', 'en:eggs'] }), ['egg']);
  assert.deepEqual(a.detectedAllergens.map((m) => m.allergenId), ['egg']);
});

test('nutritionForServing scales per-100g to the serving', () => {
  const r = nutritionForServing(
    { energyKcal_100g: 500, protein_100g: 10, carbs_100g: 60, fat_100g: 25 },
    50
  );
  assert.equal(r.calories, 250);
  assert.deepEqual(r.macros, { protein_g: 5, carbs_g: 30, fat_g: 12.5 });
});

// ─── Stored (user_photo) products ──────────────────────────────────────────────
function stored(partial: Partial<StoredProduct>): StoredProduct {
  return {
    barcode: '999',
    ingredientsText: {},
    allergenIds: [],
    source: 'user_photo',
    createdAt: '2026-01-01T00:00:00.000Z',
    language: 'pt',
    ...partial,
  };
}

test('buildStoredProductAnalysis: saved allergen + text, marked user_photo', () => {
  const a = buildStoredProductAnalysis(
    stored({ allergenIds: ['milk'], ingredientsText: { pt: 'açúcar, leite em pó' } }),
    ['milk', 'soy']
  );
  assert.equal(a.sourceType, 'barcode');
  assert.equal(a.barcodeProduct?.source, 'user_photo');
  assert.equal(a.riskLevel, 'detected');
  assert.ok(a.detectedAllergens.some((m) => m.allergenId === 'milk'));
});

test('buildStoredProductAnalysis: respects the user’s CURRENT allergy list', () => {
  // Saved product says milk, but the current user isn’t allergic to milk → not flagged.
  const a = buildStoredProductAnalysis(stored({ allergenIds: ['milk'] }), ['peanut']);
  assert.deepEqual(a.detectedAllergens, []);
});

test('buildStoredProductAnalysis: no text & no saved allergens → possible / ingredients_not_read', () => {
  const a = buildStoredProductAnalysis(stored({}), ['milk']);
  assert.equal(a.riskLevel, 'possible');
  assert.equal(a.riskReason, 'ingredients_not_read');
});

test('storedProductFromAnalysis: extracts text, allergens, keeps only label nutrition', () => {
  const base: MealAnalysis = {
    sourceType: 'label',
    ingredients: [
      { name: 'wheat flour', confidence: 'label' },
      { name: 'milk', confidence: 'label' },
    ],
    calories: 450,
    macros: { protein_g: 8, carbs_g: 60, fat_g: 20 },
    macrosAreEstimate: false, // label facts → kept
    detectedAllergens: [
      { allergenId: 'gluten', matchedTerm: 'wheat', ingredient: 'wheat flour', strength: 'match' },
      { allergenId: 'milk', matchedTerm: 'milk', ingredient: 'milk', strength: 'match' },
    ],
    riskLevel: 'detected',
    userEdited: false,
    analyzedAt: '2026-01-01T00:00:00.000Z',
  };
  const p = storedProductFromAnalysis(base, { barcode: '123', name: 'Cookies', language: 'en', country: 'BR' });
  assert.equal(p.barcode, '123');
  assert.equal(p.name, 'Cookies');
  assert.equal(p.source, 'user_photo');
  assert.equal(p.country, 'BR');
  assert.equal(p.ingredientsText.en, 'wheat flour, milk');
  assert.deepEqual(p.allergenIds.sort(), ['gluten', 'milk']);
  assert.equal(p.nutritionPer100g?.energyKcal_100g, 450);

  // Estimated (plate) nutrition is NOT stored as per-100g facts.
  const est = storedProductFromAnalysis({ ...base, macrosAreEstimate: true }, { barcode: '123', language: 'en' });
  assert.equal(est.nutritionPer100g, undefined);
});

test('normalizeOffProduct: pulls multi-language text, brand, nutriments', () => {
  const raw = {
    product_name: 'Cookies',
    brands: 'ACME, SubBrand',
    quantity: '200 g',
    image_front_url: 'https://img/front.jpg',
    ingredients_text: 'wheat flour, milk',
    ingredients_text_fr: 'farine de blé, lait',
    allergens_tags: ['en:gluten', 'en:milk'],
    traces_tags: ['en:nuts'],
    nutriments: { 'energy-kcal_100g': 480, proteins_100g: 7, carbohydrates_100g: 60, fat_100g: 22 },
    completeness: 0.8,
  };
  const p = normalizeOffProduct(raw, '123');
  assert.equal(p.barcode, '123');
  assert.equal(p.name, 'Cookies');
  assert.equal(p.brand, 'ACME'); // first brand only
  assert.equal(p.ingredientsText.main, 'wheat flour, milk');
  assert.equal(p.ingredientsText.fr, 'farine de blé, lait');
  assert.deepEqual(p.allergenTags, ['en:gluten', 'en:milk']);
  assert.equal(p.nutriments.energyKcal_100g, 480);
  assert.equal(p.nutriments.protein_100g, 7);
});
