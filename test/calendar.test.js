import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseCalendar,
  daysUntil,
  filterEvents,
  buildWatchlist,
  toICS,
} from '../src/calendar.js';

const FROM = new Date('2026-12-19T00:00:00Z');

const payload = {
  count: 5,
  data: [
    { id: 'a', date: '2026-12-20', time: '08:30', category: 'Macro', region: 'US', title: 'CPI, core', detail: 'Line1\nLine2; x', importance: 3, firm: true, source: 'BLS', sourceUrl: 'https://example.com/a' },
    { id: 'b', date: '2026-12-22', time: '14:00', category: 'Monetary', region: 'US', title: 'FOMC', detail: 'Rate decision', importance: 3, firm: true, source: 'Fed' },
    { id: 'c', date: '2026-12-25', time: null, category: 'Crypto', region: 'EU', title: 'Holiday', detail: 'Low impact', importance: 1, firm: false, source: 'X' },
    { id: 'd', date: '2027-01-02', time: '09:00', category: 'Treasury', region: 'US', title: 'Auction', detail: 'Coupon', importance: 2, firm: true, source: 'UST' },
    { id: 'e', date: '2027-02-10', time: '10:00', category: 'Regulatory', region: 'US', title: 'Far event', detail: 'Beyond 14d', importance: 3, firm: true, source: 'SEC' },
  ],
};

test('parseCalendar normalizes a catalog-shaped payload', () => {
  const events = parseCalendar(payload);
  assert.equal(events.length, 5);
  assert.equal(events[0].title, 'CPI, core');
  assert.equal(events[2].time, null);
  assert.equal(events[0].importance, 3);
});

test('daysUntil computes whole UTC days', () => {
  assert.equal(daysUntil('2026-12-20', FROM), 1);
  assert.equal(daysUntil('2026-12-19', FROM), 0);
  assert.equal(daysUntil('2027-01-03', FROM), 15);
  assert.equal(daysUntil('bad', FROM), null);
});

test('filterEvents applies importance, category, region and horizon', () => {
  const events = parseCalendar(payload);
  const high = filterEvents(events, { minImportance: 3, fromDate: FROM });
  assert.deepEqual(high.map((e) => e.id), ['a', 'b', 'e']);

  const usMacro = filterEvents(events, { categories: ['Macro'], regions: ['US'], fromDate: FROM });
  assert.deepEqual(usMacro.map((e) => e.id), ['a']);

  const within14 = filterEvents(events, { minImportance: 2, withinDays: 14, fromDate: FROM });
  assert.deepEqual(within14.map((e) => e.id), ['a', 'b', 'd']);
});

test('buildWatchlist produces 7/14 day lists and reminders', () => {
  const events = parseCalendar(payload);
  const watch = buildWatchlist(events, { minImportance: 2, fromDate: FROM });
  assert.deepEqual(watch.next7.map((e) => e.id), ['a', 'b']);
  assert.deepEqual(watch.next14.map((e) => e.id), ['a', 'b', 'd']);
  assert.equal(watch.counts.next7, 2);
  assert.equal(watch.reminders.length, 2);
  assert.equal(watch.reminders[0].schedule[0].offset, 'T-24h');
  assert.equal(watch.reminders[0].schedule[1].offset, 'T-1h');
  assert.equal(watch.reminders[0].schedule[1].when, '2026-12-20 07:30 ET');
});

test('toICS escapes text, uses ET time, and folds long lines', () => {
  const events = parseCalendar(payload);
  const ics = toICS([events[0]], { now: FROM });
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /VERSION:2\.0/);
  assert.match(ics, /BEGIN:VEVENT/);
  assert.match(ics, /UID:a@macro-event-radar/);
  assert.match(ics, /DTSTART;TZID=America\/New_York:20261220T083000/);
  assert.match(ics, /SUMMARY:\[Macro\] CPI\\, core/);
  assert.match(ics, /DESCRIPTION:.*Line1\\nLine2/);
  assert.match(ics, /END:VCALENDAR\r\n$/);
  // Every physical line must be <= 75 octets.
  for (const line of ics.split('\r\n')) {
    assert.ok(Buffer.byteLength(line, 'utf8') <= 75, `line too long: ${line}`);
  }
});

test('toICS handles all-day events for null time', () => {
  const events = parseCalendar(payload);
  const ics = toICS([events[2]], { now: FROM });
  assert.match(ics, /DTSTART;VALUE=DATE:20261225/);
  assert.match(ics, /DTEND;VALUE=DATE:20261226/);
});
