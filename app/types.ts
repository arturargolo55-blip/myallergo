export type MealType =
  | 'cafe-da-manha'
  | 'lanche-da-manha'
  | 'almoco'
  | 'lanche-da-tarde'
  | 'jantar'
  | 'lanche-extra';

export interface MealTypeInfo {
  value: MealType;
  label: string;
  icon: string;
}

export const MEAL_TYPES: MealTypeInfo[] = [
  { value: 'cafe-da-manha', label: 'Café da manhã', icon: '☕' },
  { value: 'lanche-da-manha', label: 'Lanche da manhã', icon: '🍎' },
  { value: 'almoco', label: 'Almoço', icon: '🍽️' },
  { value: 'lanche-da-tarde', label: 'Lanche da tarde', icon: '🍊' },
  { value: 'jantar', label: 'Jantar', icon: '🌙' },
  { value: 'lanche-extra', label: 'Lanche extra', icon: '🍪' },
];

export interface UserProfile {
  name: string;
  allergies: string[];
  createdAt: string;
}

export type ReactionIntensity = 'leve' | 'moderada' | 'grave';

export const REACTION_INTENSITIES: { value: ReactionIntensity; label: string; emoji: string }[] = [
  { value: 'leve', label: 'Leve', emoji: '🟡' },
  { value: 'moderada', label: 'Moderada', emoji: '🟠' },
  { value: 'grave', label: 'Grave', emoji: '🔴' },
];

export type AnalysisStatus = 'pending' | 'done' | 'error';

export interface MealMacros {
  protein_g: number;
  carbs_g: number;
  fat_g: number;
}

/**
 * Per-ingredient confidence, highest first:
 * - `stated`: the user explicitly wrote it (text wins over photo inference)
 * - `label`: read off a packaged-food label
 * - `likely`: clearly present in a plate/photo
 * - `uncertain`: plausible but unsure
 */
export type IngredientConfidence = 'stated' | 'label' | 'likely' | 'uncertain';

export interface AnalyzedIngredient {
  name: string;
  confidence: IngredientConfidence;
  /** Estimated quantity, e.g. amount 2 unit "eggs", or amount 10 unit "g". */
  amount?: number;
  unit?: string;
}

/** A code-generated allergen hit (produced by lib/allergens.ts, NOT by the model). */
export interface AllergenMatch {
  allergenId: string;
  matchedTerm: string;
  ingredient: string;
  strength: 'match' | 'possible';
}

export type AnalysisSourceType = 'label' | 'plate' | 'text' | 'barcode';
export type RiskLevel = 'none_detected' | 'possible' | 'detected';

/** Nutrition facts per 100 g / 100 ml, as read from a packaged product (Open Food Facts). */
export interface Nutriments {
  energyKcal_100g?: number;
  protein_100g?: number;
  carbs_100g?: number;
  fat_100g?: number;
  sugars_100g?: number;
  saturatedFat_100g?: number;
  salt_100g?: number;
  fiber_100g?: number;
}

/** Packaged-product facts attached to a barcode-scanned meal (reused across re-scales). */
export interface BarcodeProductInfo {
  barcode: string;
  name?: string;
  brand?: string;
  quantity?: string;
  imageUrl?: string;
  /** Per-100 g nutriments kept so the user can re-scale the serving later. */
  nutrimentsPer100g?: Nutriments;
  /** Serving the shown nutrition refers to (grams). Defaults to 100; user-adjustable. */
  servingGrams: number;
  /** True when the product exists but has no usable ingredient data. */
  dataIncomplete?: boolean;
  /** Where the product data came from: Open Food Facts, or a previous photo of mine. */
  source?: 'off' | 'user_photo';
}

/** A low/estimate/high calorie band. `estimate` is the point value shown by default. */
export interface CalorieRange {
  min: number;
  estimate: number;
  max: number;
  /** Short reason shown when the band is wide (e.g. unknown amount of oil). */
  reason?: string;
}

/** Fixed set of things the model may ask about (stable ids, language-agnostic). */
export type ClarifyingQuestionId = 'added_fat_amount' | 'portion_size' | 'sauce_type' | 'cooking_method';
export const CLARIFYING_QUESTION_IDS: ClarifyingQuestionId[] = [
  'added_fat_amount',
  'portion_size',
  'sauce_type',
  'cooking_method',
];

/** One short question (user's language) with a stable id and optional quick-pick answers. */
export interface ClarifyingQuestion {
  id: ClarifyingQuestionId;
  text: string;
  options?: string[];
}

/** A question the user has already answered (kept on the meal so it's never re-asked). */
export interface Clarification {
  id: ClarifyingQuestionId;
  question: string;
  answer: string;
  ts: string;
}

export const MAX_CLARIFY_ROUNDS = 2;

export interface MealAnalysis {
  /** Whether the photo/input was a packaged-food label, a plate of food, or text only. */
  sourceType: AnalysisSourceType;
  ingredients?: AnalyzedIngredient[];
  /** Point estimate (kept in sync with calorieRange.estimate when a range is present). */
  calories?: number;
  calorieRange?: CalorieRange;
  macros?: MealMacros;
  /** Plate photos / text give estimates; labels give per-serving facts. */
  macrosAreEstimate: boolean;
  /** "may contain traces of…" statements (label mode), flagged separately. */
  traces?: string[];
  /** Generic model suggestions of allergens that MIGHT hide here — shown as suggestions only. */
  possibleHiddenAllergens?: string[];
  /** Model's clarifying question (user's language), with optional quick-pick options. */
  clarifyingQuestion?: ClarifyingQuestion;
  /** Questions the user has already answered — never re-ask these. */
  clarifications?: Clarification[];
  /** User tapped "Not now" — don't show a chip again unless re-analyzed from scratch. */
  clarifyDismissed?: boolean;
  /** Fraction of added cooking fat that ends up in the food (rest stays in the pan). */
  absorbedFraction?: number;
  /** Short note when the code sanity-check widened the calorie range. */
  calorieNote?: string;
  /** Code-generated allergen warnings cross-checked against the user's allergy IDs. */
  detectedAllergens: AllergenMatch[];
  riskLevel: RiskLevel;
  /** Why the risk is what it is, when not obvious. `ingredients_not_read`: no tags & no ingredient text. */
  riskReason?: 'ingredients_not_read';
  /** `tag_text_union`: the OFF allergen tags and the ingredient-text cross-check disagreed; we took the union. */
  allergenNote?: 'tag_text_union';
  /** Packaged-product facts (barcode source only). */
  barcodeProduct?: BarcodeProductInfo;
  /** True when the user corrected ingredients/allergens/macros before saving. */
  userEdited: boolean;
  analyzedAt: string;

  /** @deprecated v1 fields kept so older logs still render. */
  allergens?: string[];
  /** @deprecated v1 overall confidence. */
  confidence?: 'low' | 'medium' | 'high';
}

export type ReactionUrgency = 'routine' | 'monitor' | 'seek_care';

export interface ReactionAnalysis {
  assessment: string;
  possibleTriggers: string[];
  urgency: ReactionUrgency;
  confidence: 'low' | 'medium' | 'high';
  analyzedAt: string;
}

export interface MealLog {
  id: string;
  description: string;
  photoUrl?: string;
  symptoms: string[];
  hasReaction: boolean;
  mealName: string;
  mealType?: MealType;
  mealTime?: string;
  reactionIntensity?: ReactionIntensity;
  reactionNotes?: string;
  createdAt: string;
  analysis?: MealAnalysis;
  analysisStatus?: AnalysisStatus;
  reactionAnalysis?: ReactionAnalysis;
  reactionAnalysisStatus?: AnalysisStatus;
}

export type Likelihood = 'low' | 'medium' | 'high';

export interface PatternSuspect {
  name: string;
  likelihood: Likelihood;
  evidence: string;
  reactionCount: number;
}

export interface PatternInsight {
  suspects: PatternSuspect[];
  summary: string;
  disclaimer: string;
  generatedAt: string;
}

export const COMMON_ALLERGIES = [
  'Leite / Lactose',
  'Ovos',
  'Amendoim',
  'Nozes e castanhas',
  'Trigo / Glúten',
  'Soja',
  'Peixe',
  'Frutos do mar',
  'Gergelim',
];

export const COMMON_SYMPTOMS = [
  'Coceira na pele',
  'Urticária',
  'Inchaço',
  'Dificuldade para respirar',
  'Náusea',
  'Dor abdominal',
  'Diarreia',
  'Vômitos',
  'Tontura',
];

export const STORAGE_KEYS = {
  PROFILE: 'allergy-tracker-profile',
  LOGS: 'allergy-tracker-logs',
  AI_INSIGHTS: 'allergy-tracker-ai-insights',
  USAGE: 'allergy-tracker-ai-usage',
  CHAT_USAGE: 'allergy-tracker-ai-chat-usage',
  CHATS: 'allergy-tracker-chats',
  DISCLAIMER: 'allergy-tracker-disclaimer', // accepted disclaimer {version, acceptedAt}
  LAST_SAVED: 'allergy-tracker-last-saved', // transient: {id, at} to toast/highlight on Home
  PENDING_MEAL_ID: 'allergy-tracker-pending-meal-id', // idempotent id across Analyze retries/reloads
  REGION: 'allergy-tracker-region', // regional mandatory-allergen list (EU/US/BR/…)
  BARCODE_CACHE: 'allergy-tracker-barcode-cache', // {[barcode]: {product, ts}} — repeat scans cost nothing
  PRODUCT_STORE: 'allergy-tracker-product-store', // {[barcode]: StoredProduct} — products I captured by photo
  SCAN_STATS: 'allergy-tracker-scan-stats', // {off, local, failed} coverage counters
} as const;
