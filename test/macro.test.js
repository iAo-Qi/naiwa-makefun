import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseMacro,
  changeRate,
  directionOf,
  detectAnomalies,
  summarizeAnomalies,
} from '../src/macro.js';

const payload = {
  count: 4,
  data: [
    { seriesId: 'CPIAUCSL', label: 'CPI y/y', category: 'Inflation', value: 3.4, unit: '%', asOf: '2026-08-01', priorValue: 3.0, priorAsOf: '2026-07-01', position: 2 },
    { seriesId: 'UNRATE', label: 'Unemployment', category: 'Employment', value: 4.2, unit: '%', asOf: '2026-08-01', priorValue: 4.1, priorAsOf: '2026-07-01' },
    { seriesId: 'DGS10', label: '10Y yield', category: 'Rates', value: 4.5, unit: '%', asOf: '2026-08-01', priorValue: 4.5, priorAsOf: '2026-07-01' },
    { seriesId: 'OIL', label: 'WTI', category: 'Commodities', value: 80, unit: 'USD', asOf: '2026-08-01', priorValue: 80, priorAsOf: '2026-07-01' },
  ],
};

test('parseMacro normalizes a catalog-shaped payload', () => {
  const rows = parseMacro(payload);
  assert.equal(rows.length, 4);
  assert.equal(rows[0].seriesId, 'CPIAUCSL');
  assert.equal(rows[0].value, 3.4);
});

test('changeRate and direction handle zero and missing bases', () => {
  assert.equal(changeRate(110, 100), 10);
  assert.equal(changeRate(90, 100), -10);
  assert.equal(changeRate(5, 0), null);
  assert.equal(changeRate(0, 0), 0);
  assert.equal(changeRate(null, 100), null);
  assert.equal(directionOf(10), 'up');
  assert.equal(directionOf(-1), 'down');
  assert.equal(directionOf(0), 'flat');
  assert.equal(directionOf(null), 'unknown');
});

test('detectAnomalies flags significant moves and groups by category', () => {
  const rows = parseMacro(payload);
  const report = detectAnomalies(rows, { thresholdPct: 5, minAbsDelta: 1 });
  // CPI: +13.3% -> flagged. UNRATE: +2.4% but abs delta 0.1 -> not flagged.
  assert.equal(report.counts.total, 4);
  assert.equal(report.counts.flagged, 1);
  assert.equal(report.flagged[0].seriesId, 'CPIAUCSL');
  assert.equal(report.flagged[0].changePct, 13.33);
  assert.equal(report.flagged[0].direction, 'up');
  assert.deepEqual(Object.keys(report.byCategory).sort(), ['Commodities', 'Employment', 'Inflation', 'Rates']);
  assert.equal(report.byCategory.Inflation[0].significant, true);
  assert.equal(report.byCategory.Employment[0].significant, false);
});

test('summarizeAnomalies renders a readable summary', () => {
  const report = detectAnomalies(parseMacro(payload), { thresholdPct: 5, minAbsDelta: 1 });
  const text = summarizeAnomalies(report);
  assert.match(text, /Macro indicators: 4/);
  assert.match(text, /CPI y\/y \[Inflation\]: 3 -> 3\.4 % \(\+13\.33%, up\)/);
});
