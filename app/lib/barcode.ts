/**
 * Client-side barcode product lookup with a localStorage cache.
 *
 * A scanned barcode is first looked up in the cache (keyed by barcode, with a timestamp)
 * so a repeat scan costs nothing. On a miss it calls the server route /api/product/:barcode
 * (the only place that talks to Open Food Facts). No AI call is ever made on this path.
 */
import { STORAGE_KEYS, type MealAnalysis } from '../types';
import type { OffProduct } from './openFoodFacts';
import { buildBarcodeAnalysis, buildStoredProductAnalysis } from './openFoodFacts';
import { productStore } from './productStore';
import { recordScanOutcome } from './scanStats';

export type BarcodeLookupError = 'bad_barcode' | 'not_found' | 'timeout' | 'network' | 'other';

export interface BarcodeLookupResult {
  product?: OffProduct;
  /** True when the product came from the local cache (no network / no cost). */
  cached?: boolean;
  error?: BarcodeLookupError;
}

interface CacheEntry {
  product: OffProduct;
  ts: number;
}

// Cached products are refreshed after 30 days to avoid indefinite staleness.
const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function readCache(): Record<string, CacheEntry> {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.BARCODE_CACHE);
    return raw ? (JSON.parse(raw) as Record<string, CacheEntry>) : {};
  } catch {
    return {};
  }
}

function writeCache(cache: Record<string, CacheEntry>) {
  try {
    localStorage.setItem(STORAGE_KEYS.BARCODE_CACHE, JSON.stringify(cache));
  } catch {
    /* ignore quota errors — cache is a best-effort optimization */
  }
}

export function getCachedProduct(barcode: string): OffProduct | null {
  const entry = readCache()[barcode];
  if (!entry) return null;
  if (Date.now() - entry.ts > CACHE_TTL_MS) return null;
  return entry.product;
}

function cacheProduct(product: OffProduct) {
  const cache = readCache();
  cache[product.barcode] = { product, ts: Date.now() };
  writeCache(cache);
}

/**
 * Look up a product by barcode: cache first, then the server route. Successful results
 * are cached. Error kinds are distinct so the UI can tailor its message and always offer
 * the photo-the-label fallback.
 */
export async function lookupProduct(barcode: string): Promise<BarcodeLookupResult> {
  const code = barcode.trim();
  if (!/^\d{8,14}$/.test(code)) return { error: 'bad_barcode' };

  const cached = getCachedProduct(code);
  if (cached) return { product: cached, cached: true };

  let res: Response;
  try {
    res = await fetch(`/api/product/${code}`, { headers: { Accept: 'application/json' } });
  } catch {
    return { error: 'network' };
  }

  if (res.ok) {
    try {
      const data = (await res.json()) as { product: OffProduct };
      if (data?.product) {
        cacheProduct(data.product);
        return { product: data.product };
      }
    } catch {
      return { error: 'other' };
    }
    return { error: 'other' };
  }

  const data = await res.json().catch(() => ({} as { error?: string }));
  switch (data?.error) {
    case 'bad_barcode':
      return { error: 'bad_barcode' };
    case 'not_found':
      return { error: 'not_found' };
    case 'timeout':
      return { error: 'timeout' };
    case 'network':
    case 'off_error':
      return { error: 'network' };
    default:
      return { error: 'other' };
  }
}

// ─── Full scan resolution (store → OFF → photo fallback) ────────────────────────
/**
 * Resolve a scanned barcode into something the UI can render, recording coverage stats:
 *  1. `local` — served instantly from my photographed-product store (no network, no AI).
 *  2. `off`   — served from Open Food Facts (cache or network) with usable data.
 *  3. `needs_photo` — not found, or found with no ingredient data → photograph the label.
 *  4. `error` — a transient failure (bad barcode / timeout / network) the UI can retry.
 *
 * Never presents a missing product as "no allergens": a no-data product routes to the
 * photo fallback (and the built analysis is risk "possible", never "none_detected").
 */
export type ScanResolution =
  | { kind: 'local'; analysis: MealAnalysis }
  | { kind: 'off'; analysis: MealAnalysis }
  | { kind: 'needs_photo'; barcode: string; reason: 'not_found' | 'no_data' }
  | { kind: 'error'; error: BarcodeLookupError };

export async function resolveScan(
  barcode: string,
  allergies: string[],
  language: string
): Promise<ScanResolution> {
  const code = barcode.trim();
  if (!/^\d{8,14}$/.test(code)) return { kind: 'error', error: 'bad_barcode' };

  // 1) My own photographed-product store — instant, no network, no AI.
  const stored = await productStore.get(code);
  if (stored) {
    recordScanOutcome('local');
    return { kind: 'local', analysis: buildStoredProductAnalysis(stored, allergies, { lang: language }) };
  }

  // 2) Open Food Facts (cache then network).
  const res = await lookupProduct(code);
  if (res.product) {
    const analysis = buildBarcodeAnalysis(res.product, allergies, { lang: language });
    // Found but with no usable ingredient data → coverage miss → photograph the label.
    if (analysis.barcodeProduct?.dataIncomplete) {
      recordScanOutcome('failed');
      return { kind: 'needs_photo', barcode: code, reason: 'no_data' };
    }
    recordScanOutcome('off');
    return { kind: 'off', analysis };
  }

  // 3) Not found → coverage miss → photo fallback. Transient errors bubble up to retry.
  if (res.error === 'not_found') {
    recordScanOutcome('failed');
    return { kind: 'needs_photo', barcode: code, reason: 'not_found' };
  }
  return { kind: 'error', error: res.error ?? 'other' };
}
