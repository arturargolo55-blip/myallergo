import { NextResponse } from 'next/server';
import { normalizeOffProduct } from '../../../lib/openFoodFacts';

export const runtime = 'nodejs';

// Open Food Facts asks every app to send an identifying User-Agent.
const USER_AGENT = 'MyAllergo/1.0 (allergy-tracker; packaged-food allergen lookup)';
const OFF_TIMEOUT_MS = 8000;

// EAN-8, UPC-E (8), UPC-A (12), EAN-13 (13). Accept 8–14 digits.
const BARCODE_RE = /^\d{8,14}$/;

/**
 * GET /api/product/:barcode
 * Looks the barcode up on Open Food Facts v2 (server-side, never from the browser) and
 * returns a normalized product. The browser caches the result by barcode so repeat scans
 * cost nothing. Distinct errors: invalid barcode, not found, timeout, upstream/network.
 */
export async function GET(_request: Request, ctx: { params: Promise<{ barcode: string }> }) {
  const { barcode } = await ctx.params;
  if (!BARCODE_RE.test(barcode)) {
    return NextResponse.json({ error: 'bad_barcode', message: 'Barcode must be 8–14 digits.' }, { status: 400 });
  }

  const url = `https://world.openfoodfacts.org/api/v2/product/${barcode}.json`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), OFF_TIMEOUT_MS);

  let res: Response;
  try {
    res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
    });
  } catch (err) {
    clearTimeout(timeout);
    const aborted = err instanceof DOMException && err.name === 'AbortError';
    return NextResponse.json(
      { error: aborted ? 'timeout' : 'network', message: 'Open Food Facts could not be reached.' },
      { status: aborted ? 504 : 502 }
    );
  }
  clearTimeout(timeout);

  if (res.status === 404) {
    return NextResponse.json({ error: 'not_found', message: 'Product not found.' }, { status: 404 });
  }
  if (!res.ok) {
    return NextResponse.json({ error: 'off_error', message: 'Open Food Facts returned an error.' }, { status: 502 });
  }

  let data: { status?: number; product?: Record<string, unknown> };
  try {
    data = await res.json();
  } catch {
    return NextResponse.json({ error: 'off_error', message: 'Invalid response from Open Food Facts.' }, { status: 502 });
  }

  // OFF v2: status 0 (or missing product) means not found.
  if (data.status === 0 || !data.product) {
    return NextResponse.json({ error: 'not_found', message: 'Product not found.' }, { status: 404 });
  }

  const product = normalizeOffProduct(data.product, barcode);
  return NextResponse.json({ product });
}
