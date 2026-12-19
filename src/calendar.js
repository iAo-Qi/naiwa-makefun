// Local, deterministic processing of the paid calendar payload. No network here.

const DAY_MS = 86_400_000;
const CATEGORIES = ['Macro', 'Monetary', 'Treasury', 'Regulatory', 'Crypto'];

export function parseCalendar(payload) {
  if (!payload || typeof payload !== 'object') throw new TypeError('calendar: response is not an object');
  const rows = Array.isArray(payload.data) ? payload.data : payload.events;
  if (!Array.isArray(rows)) throw new TypeError('calendar: expected a data array');
  return rows.map((row) => ({
    id: String(row.id ?? ''),
    date: String(row.date ?? ''),
    time: row.time == null ? null : String(row.time),
    category: String(row.category ?? 'Other'),
    region: String(row.region ?? ''),
    title: String(row.title ?? ''),
    detail: String(row.detail ?? ''),
    importance: Number(row.importance ?? 1),
    firm: Boolean(row.firm),
    source: String(row.source ?? ''),
    sourceUrl: row.sourceUrl == null ? null : String(row.sourceUrl),
    updatedAt: row.updatedAt == null ? null : String(row.updatedAt),
  }));
}

/** Whole UTC days from `fromDate` (default now) to an event date YYYY-MM-DD. */
export function daysUntil(dateStr, fromDate = new Date()) {
  const target = Date.parse(`${dateStr}T00:00:00Z`);
  if (!Number.isFinite(target)) return null;
  const base = fromDate instanceof Date ? fromDate : new Date(fromDate);
  const today = Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate());
  return Math.round((target - today) / DAY_MS);
}

export function filterEvents(events, options = {}) {
  const {
    minImportance = 1,
    categories,
    regions,
    withinDays,
    fromDate = new Date(),
    firmOnly = false,
  } = options;
  const catSet = categories?.length ? new Set(categories) : null;
  const regionSet = regions?.length ? new Set(regions) : null;

  return events.filter((event) => {
    if (Number(event.importance) < minImportance) return false;
    if (catSet && !catSet.has(event.category)) return false;
    if (regionSet && !regionSet.has(event.region)) return false;
    if (firmOnly && !event.firm) return false;
    if (withinDays !== undefined) {
      const d = daysUntil(event.date, fromDate);
      if (d === null || d < 0 || d > withinDays) return false;
    }
    return true;
  });
}

/** Build 7-day and 14-day high-importance watchlists plus a reminder timetable. */
export function buildWatchlist(events, options = {}) {
  const { minImportance = 2, fromDate = new Date() } = options;
  const upcoming = filterEvents(events, { minImportance, withinDays: 14, fromDate })
    .sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? ''));

  const decorate = (event) => ({ ...event, daysUntil: daysUntil(event.date, fromDate) });
  const next7 = upcoming.filter((e) => daysUntil(e.date, fromDate) <= 7).map(decorate);
  const next14 = upcoming.map(decorate);

  const reminders = next7.map((event) => ({
    id: event.id,
    title: event.title,
    date: event.date,
    timeEt: event.time,
    importance: event.importance,
    schedule: [
      { offset: 'T-24h', when: `${shiftDate(event.date, -1)} ${event.time ?? '09:00'} ET` },
      { offset: 'T-1h', when: `${event.date} ${minusOneHour(event.time)} ET` },
    ],
  }));

  return {
    generatedAt: new Date().toISOString(),
    minImportance,
    windowDays: 14,
    next7,
    next14,
    reminders,
    counts: { next7: next7.length, next14: next14.length, reminders: reminders.length },
  };
}

function shiftDate(dateStr, days) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function minusOneHour(hhmm) {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return '08:00';
  const [h, m] = hhmm.split(':').map(Number);
  const total = (h * 60 + m - 60 + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

// ---- iCalendar generation -------------------------------------------------

function escapeIcs(value) {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

/** Fold lines at 75 octets, continuing with a single space (RFC 5545). */
function foldLine(line) {
  const chunks = [];
  let current = '';
  let bytes = 0;
  for (const char of line) {
    const size = Buffer.byteLength(char, 'utf8');
    if (bytes + size > 75) {
      chunks.push(current);
      current = ' ';
      bytes = 1;
    }
    current += char;
    bytes += size;
  }
  chunks.push(current);
  return chunks.join('\r\n');
}

function utcStamp(date) {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

/** Generate an RFC 5545 VCALENDAR with one VEVENT per event. */
export function toICS(events, options = {}) {
  const {
    calendarName = 'Macro Event Radar',
    productId = '-//Macro Event Radar//EN',
    now = new Date(),
    includeAllDay = false,
  } = options;
  const stamp = utcStamp(now);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:${productId}`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcs(calendarName)}`,
  ];

  for (const event of events) {
    const date = String(event.date ?? '').replace(/-/g, '');
    if (!/^\d{8}$/.test(date)) continue;
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${escapeIcs(event.id || `${date}-${event.title}`)}@macro-event-radar`);
    lines.push(`DTSTAMP:${stamp}`);
    if (event.time && /^\d{2}:\d{2}$/.test(event.time) && !includeAllDay) {
      const start = `${date}T${event.time.replace(':', '')}00`;
      const end = `${date}T${minusOneHourPlus(event.time)}00`;
      lines.push(`DTSTART;TZID=America/New_York:${start}`);
      lines.push(`DTEND;TZID=America/New_York:${end}`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${date}`);
      lines.push(`DTEND;VALUE=DATE:${shiftDate(event.date, 1).replace(/-/g, '')}`);
    }
    lines.push(`SUMMARY:${escapeIcs(`[${event.category}] ${event.title}`)}`);
    const description = [event.detail, event.source && `Source: ${event.source}`, `Importance: ${event.importance}/3`]
      .filter(Boolean)
      .join(' — ');
    lines.push(`DESCRIPTION:${escapeIcs(description)}`);
    if (event.region) lines.push(`LOCATION:${escapeIcs(event.region)}`);
    if (event.sourceUrl) lines.push(`URL:${escapeIcs(event.sourceUrl)}`);
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return `${lines.map(foldLine).join('\r\n')}\r\n`;
}

function minusOneHourPlus(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  const total = (h * 60 + m + 60) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}${String(total % 60).padStart(2, '0')}`;
}

export { CATEGORIES };
