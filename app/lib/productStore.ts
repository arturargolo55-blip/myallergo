/**
 * Local product store for barcodes I captured by photographing the label — the fallback
 * for products Open Food Facts doesn't have (coverage is very uneven: ~1M products in
 * France, ~31k in Brazil, almost nothing in many countries).
 *
 * Exposed as a {@link ProductRepository} with a clean async interface (get / put / list)
 * so the backend can later be swapped from localStorage to a server database WITHOUT
 * touching the UI. The async signature is deliberate: a remote DB will need it.
 */
import { STORAGE_KEYS, type Nutriments } from '../types';

/** A product I taught the app by photographing its label. Keyed by barcode. */
export interface StoredProduct {
  barcode: string;
  name?: string;
  brand?: string;
  /** Ingredient text per language key (e.g. { pt: "açúcar, leite…" }). */
  ingredientsText: Record<string, string>;
  /** Canonical allergen IDs found in the product (not filtered by the user's own list). */
  allergenIds: string[];
  nutritionPer100g?: Nutriments;
  source: 'user_photo';
  createdAt: string;
  /** App language at capture time (e.g. "pt"). */
  language: string;
  /** Best-effort country of capture (e.g. "BR"), for later coverage analysis. */
  country?: string;
}

export interface ProductRepository {
  get(barcode: string): Promise<StoredProduct | null>;
  put(product: StoredProduct): Promise<void>;
  list(): Promise<StoredProduct[]>;
}

// ─── localStorage implementation ────────────────────────────────────────────────
type StoreMap = Record<string, StoredProduct>;

function readAll(): StoreMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.PRODUCT_STORE);
    return raw ? (JSON.parse(raw) as StoreMap) : {};
  } catch {
    return {};
  }
}

function writeAll(map: StoreMap): void {
  try {
    localStorage.setItem(STORAGE_KEYS.PRODUCT_STORE, JSON.stringify(map));
  } catch {
    /* quota — best effort; the OFF path still works */
  }
}

class LocalStorageProductRepository implements ProductRepository {
  async get(barcode: string): Promise<StoredProduct | null> {
    return readAll()[barcode] ?? null;
  }

  async put(product: StoredProduct): Promise<void> {
    const map = readAll();
    map[product.barcode] = product;
    writeAll(map);
  }

  async list(): Promise<StoredProduct[]> {
    return Object.values(readAll()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
}

/** The app-wide product store. Swap this one line to change the backend. */
export const productStore: ProductRepository = new LocalStorageProductRepository();
