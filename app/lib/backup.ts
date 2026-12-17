/**
 * Export / import of all local user data as a single JSON file.
 *
 * Everything lives in localStorage today, so this is the only way to survive a cleared
 * browser. The pure functions (buildBackup / validateBackup / computeImport) carry no DOM
 * dependency and are unit-tested; readAppState / writeAppState / downloadBackup /
 * importBackupText wrap them with localStorage + file I/O for the UI.
 *
 * SECURITY: the backup contains only user content (profile, meals, reactions, chats).
 * It never includes the API key or any secret — those live server-side, not in storage.
 */
import { z } from 'zod';
import { MealLog, STORAGE_KEYS, UserProfile } from '../types';
import { StoredChatMessage } from './chatStore';

export const BACKUP_SCHEMA_VERSION = 1;
const SUPPORTED_SCHEMA_VERSIONS = [1];
// Mirrors package.json "version" (stamped into the file for forward diagnostics).
export const APP_VERSION = '0.1.0';

type ChatMap = Record<string, StoredChatMessage[]>;

/** The slice of local state that a backup captures. */
export interface AppState {
  profile: UserProfile | null;
  logs: MealLog[];
  chats: ChatMap;
}

export interface Backup extends AppState {
  schemaVersion: number;
  exportedAt: string;
  appVersion: string;
}

export type ImportMode = 'replace' | 'merge';
export type BackupError = 'invalid' | 'unsupported_version';

export interface ImportSummary {
  mode: ImportMode;
  meals: number;
  reactions: number;
  chatMessages: number;
}

// ─── Validation schema ──────────────────────────────────────────────────────────
// Objects are validated on their identity/core fields but kept permissive (passthrough)
// so unknown/optional fields (e.g. a richer analysis) round-trip without being dropped.
const ProfileZ = z
  .object({ name: z.string(), allergies: z.array(z.string()), createdAt: z.string() })
  .passthrough();

const MealLogZ = z
  .object({
    id: z.string(),
    mealName: z.string(),
    createdAt: z.string(),
    hasReaction: z.boolean(),
    symptoms: z.array(z.string()),
  })
  .passthrough();

const ChatMessageZ = z
  .object({ role: z.enum(['user', 'assistant']), text: z.string(), ts: z.string() })
  .passthrough();

const BackupZ = z.object({
  schemaVersion: z.number(),
  exportedAt: z.string(),
  appVersion: z.string(),
  profile: ProfileZ.nullable(),
  logs: z.array(MealLogZ),
  chats: z.record(z.string(), z.array(ChatMessageZ)),
});

// ─── Pure core (no DOM) ──────────────────────────────────────────────────────────
export function buildBackup(state: AppState, now: Date = new Date()): Backup {
  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: now.toISOString(),
    appVersion: APP_VERSION,
    profile: state.profile,
    logs: state.logs,
    chats: state.chats,
  };
}

/**
 * Validate a parsed object against the backup schema. An unknown/newer schemaVersion is
 * refused up front (`unsupported_version`) so we never import partially; structural
 * problems are `invalid`.
 */
export function validateBackup(raw: unknown): { ok: true; data: Backup } | { ok: false; error: BackupError } {
  const version = (raw as { schemaVersion?: unknown } | null | undefined)?.schemaVersion;
  if (typeof version === 'number' && Number.isFinite(version) && !SUPPORTED_SCHEMA_VERSIONS.includes(version)) {
    return { ok: false, error: 'unsupported_version' };
  }
  const parsed = BackupZ.safeParse(raw);
  if (!parsed.success) return { ok: false, error: 'invalid' };
  if (!SUPPORTED_SCHEMA_VERSIONS.includes(parsed.data.schemaVersion)) {
    return { ok: false, error: 'unsupported_version' };
  }
  // Validated shape is permissive (passthrough); cast through unknown to the app types.
  return { ok: true, data: parsed.data as unknown as Backup };
}

function summarize(logs: MealLog[], chats: ChatMap, mode: ImportMode): ImportSummary {
  return {
    mode,
    meals: logs.filter((l) => !l.hasReaction).length,
    reactions: logs.filter((l) => l.hasReaction).length,
    chatMessages: Object.values(chats).reduce((n, arr) => n + arr.length, 0),
  };
}

/**
 * Compute the next state for an import (atomic — caller only writes on success).
 * - replace: the backup becomes the whole state; summary counts everything replaced.
 * - merge: keep existing entries, add logs whose id is new and chat conversations whose
 *   meal id isn't already present; summary counts only what was added.
 */
export function computeImport(
  current: AppState,
  incoming: Backup,
  mode: ImportMode
): { next: AppState; summary: ImportSummary } {
  if (mode === 'replace') {
    const next: AppState = { profile: incoming.profile, logs: incoming.logs, chats: incoming.chats };
    return { next, summary: summarize(incoming.logs, incoming.chats, 'replace') };
  }

  const existingIds = new Set(current.logs.map((l) => l.id));
  const addedLogs = incoming.logs.filter((l) => !existingIds.has(l.id));

  const mergedChats: ChatMap = { ...current.chats };
  const addedChats: ChatMap = {};
  for (const [mealId, msgs] of Object.entries(incoming.chats)) {
    if (!(mealId in current.chats)) {
      mergedChats[mealId] = msgs;
      addedChats[mealId] = msgs;
    }
  }

  const next: AppState = {
    profile: current.profile ?? incoming.profile,
    logs: [...current.logs, ...addedLogs],
    chats: mergedChats,
  };
  return { next, summary: summarize(addedLogs, addedChats, 'merge') };
}

// ─── localStorage + file I/O (browser only) ──────────────────────────────────────
function readJSON<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function readAppState(): AppState {
  return {
    profile: readJSON<UserProfile>(STORAGE_KEYS.PROFILE),
    logs: readJSON<MealLog[]>(STORAGE_KEYS.LOGS) ?? [],
    chats: readJSON<ChatMap>(STORAGE_KEYS.CHATS) ?? {},
  };
}

export function writeAppState(state: AppState): void {
  if (state.profile) localStorage.setItem(STORAGE_KEYS.PROFILE, JSON.stringify(state.profile));
  else localStorage.removeItem(STORAGE_KEYS.PROFILE);
  localStorage.setItem(STORAGE_KEYS.LOGS, JSON.stringify(state.logs));
  localStorage.setItem(STORAGE_KEYS.CHATS, JSON.stringify(state.chats));
}

/** Build the backup from current local state and trigger a file download. */
export function downloadBackup(): void {
  const backup = buildBackup(readAppState());
  const date = new Date().toISOString().slice(0, 10);
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `myallergo-backup-${date}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Parse + validate a file's text, then apply it atomically. Nothing is written on failure. */
export function importBackupText(
  text: string,
  mode: ImportMode
): { ok: true; summary: ImportSummary } | { ok: false; error: BackupError } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: 'invalid' };
  }
  const result = validateBackup(raw);
  if (!result.ok) return result;
  const { next, summary } = computeImport(readAppState(), result.data, mode);
  writeAppState(next);
  return { ok: true, summary };
}
