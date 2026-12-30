/**
 * Local barcode-scan coverage counters. Real numbers, not impressions: how many scans
 * were served by Open Food Facts, by my own photographed-product store, or fell through
 * entirely (not found / no ingredient data). Surfaced in the settings debug section.
 */
import { STORAGE_KEYS } from '../types';

export type ScanOutcome = 'off' | 'local' | 'failed';

export interface ScanStats {
  /** Served from Open Food Facts (cache or network) with usable data. */
  off: number;
  /** Served instantly from my photographed-product store. */
  local: number;
  /** Not found or found without ingredient data — routed to the photo fallback. */
  failed: number;
}

const ZERO: ScanStats = { off: 0, local: 0, failed: 0 };

export function getScanStats(): ScanStats {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.SCAN_STATS);
    if (!raw) return { ...ZERO };
    const parsed = JSON.parse(raw) as Partial<ScanStats>;
    return { off: parsed.off ?? 0, local: parsed.local ?? 0, failed: parsed.failed ?? 0 };
  } catch {
    return { ...ZERO };
  }
}

export function recordScanOutcome(outcome: ScanOutcome): void {
  try {
    const stats = getScanStats();
    stats[outcome] += 1;
    localStorage.setItem(STORAGE_KEYS.SCAN_STATS, JSON.stringify(stats));
  } catch {
    /* ignore quota errors — stats are best-effort */
  }
}

export function totalScans(stats: ScanStats): number {
  return stats.off + stats.local + stats.failed;
}
