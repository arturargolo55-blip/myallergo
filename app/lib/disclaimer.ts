/**
 * Disclaimer acceptance storage.
 *
 * MyAllergo is an informational tool, never a medical device. The user must explicitly
 * accept the safety disclaimer before using the app. Acceptance (version + timestamp) is
 * kept behind this module so it can move to the database later alongside the profile.
 *
 * Bump CURRENT_DISCLAIMER_VERSION whenever the disclaimer text changes materially — users
 * who accepted an older version are shown it again.
 */
import { STORAGE_KEYS } from '../types';

export const CURRENT_DISCLAIMER_VERSION = 1;

export interface DisclaimerAcceptance {
  version: number;
  acceptedAt: string; // ISO timestamp
}

export function readDisclaimer(): DisclaimerAcceptance | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.DISCLAIMER);
    if (!raw) return null;
    const rec = JSON.parse(raw) as DisclaimerAcceptance;
    return typeof rec?.version === 'number' ? rec : null;
  } catch {
    return null;
  }
}

/** True when the disclaimer has never been accepted, or an older version was accepted. */
export function needsDisclaimer(): boolean {
  const rec = readDisclaimer();
  return !rec || rec.version < CURRENT_DISCLAIMER_VERSION;
}

/** Record acceptance of the current disclaimer version (idempotent). */
export function acceptDisclaimer(): DisclaimerAcceptance {
  const rec: DisclaimerAcceptance = {
    version: CURRENT_DISCLAIMER_VERSION,
    acceptedAt: new Date().toISOString(),
  };
  try {
    localStorage.setItem(STORAGE_KEYS.DISCLAIMER, JSON.stringify(rec));
  } catch {
    /* ignore quota errors */
  }
  return rec;
}
