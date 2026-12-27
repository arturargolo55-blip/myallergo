import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  REGIONS,
  getRegion,
  isMandatoryInRegion,
  nonMandatoryUserAllergens,
  inferRegionFromLocale,
  DEFAULT_REGION,
} from './regions.ts';
import { ALLERGEN_IDS } from './allergens.ts';

test('every region references only canonical allergen IDs', () => {
  const valid = new Set(ALLERGEN_IDS);
  for (const r of REGIONS) {
    for (const id of r.mandatory) {
      assert.ok(valid.has(id), `region ${r.id} references unknown allergen "${id}"`);
    }
  }
});

test('region list sizes match the known legal counts', () => {
  assert.equal(getRegion('EU').mandatory.length, 14);
  assert.equal(getRegion('UK').mandatory.length, 14);
  assert.equal(getRegion('US').mandatory.length, 9);
  assert.equal(getRegion('BR').mandatory.length, 8);
  assert.equal(getRegion('JP').mandatory.length, 5);
});

test('isMandatoryInRegion: sesame is US-mandatory, celery is not', () => {
  assert.equal(isMandatoryInRegion('sesame', 'US'), true);
  assert.equal(isMandatoryInRegion('celery', 'US'), false);
  assert.equal(isMandatoryInRegion('celery', 'EU'), true);
  assert.equal(isMandatoryInRegion('molluscs', 'US'), false);
});

test('nonMandatoryUserAllergens: flags allergens not required in the region', () => {
  // celery is not mandatory in the US → should be flagged for a label warning.
  assert.deepEqual(nonMandatoryUserAllergens(['milk', 'celery'], 'US'), ['celery']);
  // in the EU, both are mandatory → nothing flagged.
  assert.deepEqual(nonMandatoryUserAllergens(['milk', 'celery'], 'EU'), []);
});

test('nonMandatoryUserAllergens: custom (free-text) allergens are always flagged', () => {
  assert.deepEqual(nonMandatoryUserAllergens(['milk', 'custom:carrot'], 'EU'), ['custom:carrot']);
});

test('inferRegionFromLocale: maps countries, falls back to default', () => {
  assert.equal(inferRegionFromLocale('pt-BR'), 'BR');
  assert.equal(inferRegionFromLocale('en-US'), 'US');
  assert.equal(inferRegionFromLocale('en-GB'), 'UK');
  assert.equal(inferRegionFromLocale('fr-FR'), 'EU');
  assert.equal(inferRegionFromLocale('ja-JP'), 'JP');
  assert.equal(inferRegionFromLocale('en-AU'), 'ANZ');
  assert.equal(inferRegionFromLocale('en'), DEFAULT_REGION); // no country
  assert.equal(inferRegionFromLocale('xx-ZZ'), DEFAULT_REGION); // unknown country
  assert.equal(inferRegionFromLocale(null), DEFAULT_REGION);
});

test('getRegion falls back to the default for unknown ids', () => {
  assert.equal(getRegion('NOPE').id, DEFAULT_REGION);
  assert.equal(getRegion(null).id, DEFAULT_REGION);
});
