// Local anomaly detection for the paid macro payload. No network here.

export function parseMacro(payload) {
  if (!payload || typeof payload !== 'object') throw new TypeError('macro: response is not an object');
  const rows = Array.isArray(payload.data) ? payload.data : payload.indicators;
  if (!Array.isArray(rows)) throw new TypeError('macro: expected a data array');
  return rows.map((row) => ({
    seriesId: String(row.seriesId ?? ''),
    label: String(row.label ?? ''),
    category: String(row.category ?? 'Other'),
    value: toNumberOrNull(row.value),
    unit: String(row.unit ?? ''),
    asOf: row.asOf == null ? null : String(row.asOf),
    priorValue: toNumberOrNull(row.priorValue),
    priorAsOf: row.priorAsOf == null ? null : String(row.priorAsOf),
    position: row.position == null ? null : Number(row.position),
    refreshedAt: row.refreshedAt == null ? null : String(row.refreshedAt),
  }));
}

function toNumberOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Percent change from priorValue to value. Direction is up/down/flat. */
export function changeRate(value, priorValue) {
  if (value === null || priorValue === null || value === undefined || priorValue === undefined) return null;
  if (priorValue === 0) return value === 0 ? 0 : null; // undefined base: report null, not Infinity
  return ((value - priorValue) / Math.abs(priorValue)) * 100;
}

export function directionOf(rate) {
  if (rate === null) return 'unknown';
  if (rate > 0) return 'up';
  if (rate < 0) return 'down';
  return 'flat';
}

/**
 * Group indicators by category, compute change rates and flag significant moves.
 * Default: |change| >= 5% OR an absolute delta >= 1 in the indicator's own unit.
 */
export function detectAnomalies(indicators, options = {}) {
  const {
    thresholdPct = 5,
    minAbsDelta = 1,
  } = options;

  const enriched = indicators.map((item) => {
    const rate = changeRate(item.value, item.priorValue);
    const delta = item.value !== null && item.priorValue !== null ? item.value - item.priorValue : null;
    const significant =
      rate !== null &&
      (Math.abs(rate) >= thresholdPct || (delta !== null && Math.abs(delta) >= minAbsDelta));
    return {
      ...item,
      delta,
      changePct: rate === null ? null : Number(rate.toFixed(2)),
      direction: directionOf(rate),
      significant,
    };
  });

  const byCategory = {};
  for (const item of enriched) {
    (byCategory[item.category] ??= []).push(item);
  }

  const flagged = enriched
    .filter((item) => item.significant)
    .sort((a, b) => Math.abs(b.changePct ?? 0) - Math.abs(a.changePct ?? 0));

  return {
    generatedAt: new Date().toISOString(),
    thresholds: { thresholdPct, minAbsDelta },
    byCategory,
    flagged,
    counts: { total: enriched.length, flagged: flagged.length, categories: Object.keys(byCategory).length },
  };
}

/** Compact, human-readable summary of the anomaly report. */
export function summarizeAnomalies(report) {
  const lines = [`Macro indicators: ${report.counts.total} across ${report.counts.categories} categories.`];
  if (report.flagged.length === 0) {
    lines.push('No significant changes detected at the configured thresholds.');
    return lines.join('\n');
  }
  lines.push(`Significant moves (${report.flagged.length}):`);
  for (const item of report.flagged) {
    const pct = item.changePct === null ? 'n/a' : `${item.changePct > 0 ? '+' : ''}${item.changePct}%`;
    lines.push(`- ${item.label} [${item.category}]: ${item.priorValue} -> ${item.value} ${item.unit} (${pct}, ${item.direction})`);
  }
  return lines.join('\n');
}
