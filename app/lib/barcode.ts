/**
 * Client-side barcode product lookup with a localStorage cache.
 *
 * A scanned barcode is first looked up in the cache (keyed by barcode, with a timestamp)
 * so a repeat scan costs nothing. On a miss it calls the server route /api/product/:barcode
 * (the only place that talks to Open Food Facts). No AI call is ever made on this path.
 */
import { STORAGE_KEYS } from '../types';
import type { OffProduct } from './openFoodFacts';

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
