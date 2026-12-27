/**
 * Regional mandatory-declaration allergen lists.
 *
 * Each region legally requires a fixed set of allergens to be declared on labels.
 * These are stored as DATA (canonical allergen IDs from lib/allergens), never encoded
 * in logic, so lists can be audited and extended without touching behavior.
 *
 * The user's own allergy list is independent of region: a user can be allergic to
 * something outside their region's mandatory list, and it must still be checked. The
 * region only decides which allergens are HIGHLIGHTED and whether to warn that a given
 * allergen may not appear on the label.
 */

export type RegionId = 'EU' | 'US' | 'BR' | 'UK' | 'CA' | 'ANZ' | 'JP';

export interface RegionDef {
  id: RegionId;
  /** Short flag/emoji for the settings UI. */
  emoji: string;
  /** Canonical allergen IDs that this region legally requires to be declared. */
  mandatory: string[];
}

/**
 * Mandatory-declaration lists per region, using canonical allergen IDs. Allergens the
 * app tracks but a region does not mandate are simply absent here (never silently
 * assumed present). Items the app has no canonical ID for (e.g. buckwheat) are omitted.
 */
export const REGIONS: RegionDef[] = [
  {
    // EU FIC Regulation (EU) No 1169/2011 — the "EU 14".
    id: 'EU',
    emoji: '🇪🇺',
    mandatory: [
      'gluten', 'crustaceans', 'egg', 'fish', 'peanut', 'soy', 'milk',
      'tree_nuts', 'celery', 'mustard', 'sesame', 'sulphites', 'lupin', 'molluscs',
    ],
  },
  {
    // US FALCPA + FASTER Act (2023) — the "big 9". Molluscs are not mandated.
    id: 'US',
    emoji: '🇺🇸',
    mandatory: ['milk', 'egg', 'fish', 'crustaceans', 'tree_nuts', 'peanut', 'gluten', 'soy', 'sesame'],
  },
  {
    // Brazil ANVISA RDC 26/2015 (latex is non-food, omitted).
    id: 'BR',
    emoji: '🇧🇷',
    mandatory: ['gluten', 'crustaceans', 'egg', 'fish', 'peanut', 'soy', 'milk', 'tree_nuts'],
  },
  {
    // UK retained FIC law — same 14 as the EU.
    id: 'UK',
    emoji: '🇬🇧',
    mandatory: [
      'gluten', 'crustaceans', 'egg', 'fish', 'peanut', 'soy', 'milk',
      'tree_nuts', 'celery', 'mustard', 'sesame', 'sulphites', 'lupin', 'molluscs',
    ],
  },
  {
    // Health Canada priority allergens (celery & lupin not mandated).
    id: 'CA',
    emoji: '🇨🇦',
    mandatory: [
      'milk', 'egg', 'fish', 'crustaceans', 'molluscs', 'tree_nuts', 'peanut',
      'sesame', 'soy', 'gluten', 'mustard', 'sulphites',
    ],
  },
  {
    // Australia/New Zealand (FSANZ) — celery & mustard not mandated.
    id: 'ANZ',
    emoji: '🇦🇺',
    mandatory: [
      'gluten', 'crustaceans', 'egg', 'fish', 'milk', 'tree_nuts', 'peanut',
      'soy', 'sesame', 'sulphites', 'lupin', 'molluscs',
    ],
  },
  {
    // Japan — 7 legally mandatory items (buckwheat has no canonical ID, omitted).
    id: 'JP',
    emoji: '🇯🇵',
    mandatory: ['crustaceans', 'gluten', 'egg', 'milk', 'peanut'],
  },
];

export const REGION_IDS = REGIONS.map((r) => r.id);
const REGION_BY_ID = new Map(REGIONS.map((r) => [r.id, r]));
export const DEFAULT_REGION: RegionId = 'EU';

export function getRegion(id: string | null | undefined): RegionDef {
  return (id && REGION_BY_ID.get(id as RegionId)) || REGION_BY_ID.get(DEFAULT_REGION)!;
}

/** True when this allergen must legally be declared on a label in the given region. */
export function isMandatoryInRegion(allergenId: string, region: RegionId): boolean {
  return getRegion(region).mandatory.includes(allergenId);
}

/**
 * Of the user's own allergens, those the region does NOT legally require on labels.
 * These warrant a "may not be declared — check the full ingredient list" warning.
 * Custom (free-text) allergens are always included, since no region mandates them.
 */
export function nonMandatoryUserAllergens(userAllergenIds: string[], region: RegionId): string[] {
  const mandatory = new Set(getRegion(region).mandatory);
  return userAllergenIds.filter((id) => !mandatory.has(id));
}

// ─── Locale → region inference ──────────────────────────────────────────────────
/** Map an ISO country code (from a browser locale like "pt-BR") to a region. */
const COUNTRY_TO_REGION: Record<string, RegionId> = {
  BR: 'BR',
  US: 'US', PR: 'US',
  GB: 'UK',
  CA: 'CA',
  AU: 'ANZ', NZ: 'ANZ',
  JP: 'JP',
  // EU / EEA members → EU.
  AT: 'EU', BE: 'EU', BG: 'EU', HR: 'EU', CY: 'EU', CZ: 'EU', DK: 'EU', EE: 'EU',
  FI: 'EU', FR: 'EU', DE: 'EU', GR: 'EU', HU: 'EU', IE: 'EU', IT: 'EU', LV: 'EU',
  LT: 'EU', LU: 'EU', MT: 'EU', NL: 'EU', PL: 'EU', PT: 'EU', RO: 'EU', SK: 'EU',
  SI: 'EU', ES: 'EU', SE: 'EU', IS: 'EU', NO: 'EU', LI: 'EU',
};

/**
 * Infer a region from a browser locale string (e.g. "en-US", "pt-BR", "fr").
 * Falls back to DEFAULT_REGION when no country is present or recognized.
 */
export function inferRegionFromLocale(locale: string | null | undefined): RegionId {
  if (!locale) return DEFAULT_REGION;
  const parts = locale.split('-');
  const country = parts.length > 1 ? parts[parts.length - 1].toUpperCase() : '';
  return COUNTRY_TO_REGION[country] ?? DEFAULT_REGION;
}
