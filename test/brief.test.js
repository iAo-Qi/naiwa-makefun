import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBrief, humanSummary, enhanceBrief } from '../src/brief.js';

const TEST_ENV = { EVM_PRIVATE_KEY: `0x${'11'.repeat(32)}` };

const calendarPayload = {
  count: 2,
  data: [
    { id: 'a', date: '2026-12-20', time: '08:30', category: 'Macro', region: 'US', title: 'CPI', detail: 'Inflation', importance: 3, firm: true, source: 'BLS' },
    { id: 'b', date: '2026-12-25', time: null, category: 'Crypto', region: 'EU', title: 'Holiday', detail: 'low', importance: 1, firm: false, source: 'X' },
  ],
};
const macroPayload = {
  count: 2,
  data: [
    { seriesId: 'CPIAUCSL', label: 'CPI y/y', category: 'Inflation', value: 3.4, unit: '%', asOf: '2026-08-01', priorValue: 3.0, priorAsOf: '2026-07-01' },
    { seriesId: 'DGS10', label: '10Y', category: 'Rates', value: 4.5, unit: '%', asOf: '2026-08-01', priorValue: 4.5, priorAsOf: '2026-07-01' },
  ],
};

function stubFetch() {
  return async (request) => {
    const url = typeof request === 'string' ? request : request.url;
    const body = url.includes('/calendar') ? calendarPayload : macroPayload;
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  };
}

test('buildBrief combines calendar + macro into a structured brief', async () => {
  const brief = await buildBrief({
    env: TEST_ENV,
    fetchImpl: stubFetch(),
    fromDate: '2026-12-19T00:00:00Z',
  });
  assert.equal(brief.events.total, 2);
  assert.equal(brief.events.next7.length, 1);
  assert.equal(brief.events.next7[0].title, 'CPI');
  assert.equal(brief.macro.counts.flagged, 1);
  assert.equal(brief.counts.highImportanceNext7, 1);
  assert.equal(brief.counts.macroFlagged, 1);
});

test('humanSummary renders the local summary', async () => {
  const brief = await buildBrief({ env: TEST_ENV, fetchImpl: stubFetch(), fromDate: '2026-12-19T00:00:00Z' });
  const text = humanSummary(brief);
  assert.match(text, /Macro Event Radar/);
  assert.match(text, /High-importance events \(next 7 days\): 1/);
  assert.match(text, /CPI/);
  assert.match(text, /CPI y\/y \[Inflation\]/);
});

test('enhanceBrief degrades gracefully without any API key', async () => {
  const result = await enhanceBrief({}, { env: {} });
  assert.equal(result.enabled, false);
  assert.match(result.reason, /AI_GATEWAY_API_KEY|OPENAI_API_KEY/);
});
