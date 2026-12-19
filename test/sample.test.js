import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { parseSample } from '../src/api.js';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = JSON.parse(readFileSync(join(here, 'fixtures', 'sample.json'), 'utf8'));

test('parseSample extracts metrics from the catalog fixture', () => {
  const parsed = parseSample(fixture);
  assert.equal(parsed.chain, 'btc');
  assert.equal(parsed.title, 'Bitcoin Network');
  assert.equal(parsed.asOf, '2026-12-18');
  assert.equal(parsed.transactions.value, 742708);
  assert.equal(parsed.transactions.unit, 'count');
  assert.equal(parsed.activeAddresses.value, 674718);
  assert.equal(parsed.fees.value, 2.86069738);
  assert.equal(parsed.fees.unit, 'BTC');
  assert.match(parsed.note, /Free sample/);
});

test('parseSample tolerates a bare data object', () => {
  const parsed = parseSample(fixture.data);
  assert.equal(parsed.title, 'Bitcoin Network');
  assert.equal(parsed.transactions.value, 742708);
});

test('parseSample rejects non-object responses', () => {
  assert.throws(() => parseSample(null), TypeError);
});
