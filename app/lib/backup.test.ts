import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBackup,
  validateBackup,
  computeImport,
  BACKUP_SCHEMA_VERSION,
  type AppState,
} from './backup.ts';
import type { MealLog, UserProfile } from '../types.ts';

const meal = (id: string, over: Partial<MealLog> = {}): MealLog => ({
  id,
  mealName: `Meal ${id}`,
  description: '',
  createdAt: '2026-12-17T10:00:00.000Z',
  hasReaction: false,
  symptoms: [],
  ...over,
});

const sampleState = (): AppState => ({
  profile: { name: 'Ana', allergies: ['milk', 'soy'], createdAt: '2026-01-01T00:00:00.000Z' } as UserProfile,
  logs: [
    meal('1', { analysis: { sourceType: 'text', macrosAreEstimate: true, detectedAllergens: [], riskLevel: 'none_detected', userEdited: false, analyzedAt: '' } }),
    meal('2', { hasReaction: true, symptoms: ['hives'], reactionIntensity: 'leve' }),
  ],
  chats: { '1': [{ role: 'user', text: 'why?', ts: 't1' }, { role: 'assistant', text: 'because', ts: 't2' }] },
});

test('round-trip: export → JSON → import (replace) restores identical state', () => {
  const state = sampleState();
  const backup = buildBackup(state, new Date('2026-12-17T12:00:00.000Z'));
  const roundTripped = JSON.parse(JSON.stringify(backup)); // survives the file boundary

  const v = validateBackup(roundTripped);
  assert.ok(v.ok, 'backup should validate');
  if (!v.ok) return;

  const { next, summary } = computeImport({ profile: null, logs: [], chats: {} }, v.data, 'replace');
  assert.deepEqual(next, state); // profile + logs (with nested analysis) + chats all identical
  assert.deepEqual(summary, { mode: 'replace', meals: 1, reactions: 1, chatMessages: 2 });
});

test('rejects a malformed file as "invalid"', () => {
  assert.deepEqual(validateBackup({ nope: true }), { ok: false, error: 'invalid' });
  // Right version, but logs have the wrong shape.
  const bad = { schemaVersion: BACKUP_SCHEMA_VERSION, exportedAt: 'x', appVersion: 'x', profile: null, logs: [{ id: 5 }], chats: {} };
  assert.deepEqual(validateBackup(bad), { ok: false, error: 'invalid' });
});

test('rejects an unknown / newer schemaVersion', () => {
  const future = { schemaVersion: BACKUP_SCHEMA_VERSION + 1, exportedAt: 'x', appVersion: 'x', profile: null, logs: [], chats: {} };
  assert.deepEqual(validateBackup(future), { ok: false, error: 'unsupported_version' });
});

test('merge keeps existing entries and does not duplicate ids', () => {
  const current: AppState = {
    profile: { name: 'Ana', allergies: ['milk'], createdAt: '2026-01-01T00:00:00.000Z' } as UserProfile,
    logs: [meal('1'), meal('2', { hasReaction: true })],
    chats: { '1': [{ role: 'user', text: 'hi', ts: 't' }] },
  };
  const incoming = buildBackup({
    profile: { name: 'Other', allergies: ['egg'], createdAt: '2020-01-01T00:00:00.000Z' } as UserProfile,
    logs: [meal('2', { hasReaction: true }), meal('3'), meal('4', { hasReaction: true })], // 2 already exists
    chats: {
      '1': [{ role: 'user', text: 'dup conversation ignored', ts: 't' }],
      '3': [{ role: 'user', text: 'new', ts: 't' }],
    },
  });

  const { next, summary } = computeImport(current, incoming, 'merge');

  // id "2" not duplicated; "3" and "4" added.
  assert.deepEqual(next.logs.map((l) => l.id).sort(), ['1', '2', '3', '4']);
  // Existing profile + existing conversation "1" are kept (incoming ones ignored).
  assert.equal(next.profile?.name, 'Ana');
  assert.equal(next.chats['1'][0].text, 'hi');
  assert.equal(next.chats['3'][0].text, 'new');
  // Summary counts only what was added: meal "3" + reaction "4" + 1 new chat message.
  assert.deepEqual(summary, { mode: 'merge', meals: 1, reactions: 1, chatMessages: 1 });
});
