// Structured brief combining calendar + macro. Fully local by default; the
// LLM summary is an optional enhancement gated on an API key.
import { getCalendar, getMacro } from './api.js';
import { buildWatchlist } from './calendar.js';
import { detectAnomalies, summarizeAnomalies } from './macro.js';

export async function buildBrief(options = {}) {
  const env = options.env ?? process.env;
  const fromDate = options.fromDate ? new Date(options.fromDate) : new Date();
  const [events, indicators] = await Promise.all([
    getCalendar({ env, fetchImpl: options.fetchImpl }),
    getMacro({ env, fetchImpl: options.fetchImpl }),
  ]);

  const watchlist = buildWatchlist(events, { minImportance: 2, fromDate });
  const anomalies = detectAnomalies(indicators, {
    thresholdPct: options.thresholdPct ?? 5,
    minAbsDelta: options.minAbsDelta ?? 1,
  });

  return {
    generatedAt: new Date().toISOString(),
    window: { from: fromDate.toISOString().slice(0, 10), highImportanceDays: 7, watchDays: 14 },
    events: {
      total: events.length,
      next7: watchlist.next7,
      next14: watchlist.next14,
      reminders: watchlist.reminders,
    },
    macro: anomalies,
    counts: {
      highImportanceNext7: watchlist.counts.next7,
      highImportanceNext14: watchlist.counts.next14,
      macroFlagged: anomalies.counts.flagged,
    },
  };
}

export function humanSummary(brief) {
  const lines = [
    'Macro Event Radar — briefing',
    `Generated: ${brief.generatedAt}`,
    '',
    `High-importance events (next 7 days): ${brief.events.next7.length}`,
  ];
  for (const event of brief.events.next7) {
    lines.push(`  - ${event.date}${event.time ? ` ${event.time} ET` : ''} [I${event.importance}] ${event.title} (${event.region || 'global'})`);
  }
  if (brief.events.next7.length === 0) lines.push('  (none)');
  lines.push('');
  lines.push(summarizeAnomalies(brief.macro));
  return lines.join('\n');
}

/** Optional LLM enhancement. Returns { enabled:false, reason } when no key. */
export async function enhanceBrief(brief, options = {}) {
  const env = options.env ?? process.env;
  const gatewayKey = env.AI_GATEWAY_API_KEY;
  const openaiKey = env.OPENAI_API_KEY;

  if (!gatewayKey && !openaiKey) {
    return {
      enabled: false,
      reason: 'No AI_GATEWAY_API_KEY or OPENAI_API_KEY set — using local summary only.',
    };
  }

  try {
    const { generateText } = await import('ai');
    let model;
    if (gatewayKey) {
      const { gateway } = await import('ai');
      model = gateway('openai/gpt-4o-mini');
    } else {
      const { createOpenAI } = await import('@ai-sdk/openai');
      model = createOpenAI({ apiKey: openaiKey })('gpt-4o-mini');
    }
    const { text } = await generateText({
      model,
      prompt: [
        'You are a macro research assistant. Summarize the following structured briefing in 4-6 concise bullet points.',
        'Do not invent facts; use only the supplied data. Plain text, no markdown headings.',
        '',
        JSON.stringify({
          events: brief.events.next7.map((e) => ({
            date: e.date, time: e.time, title: e.title, importance: e.importance, region: e.region,
          })),
          flagged: brief.macro.flagged.map((m) => ({
            label: m.label, value: m.value, priorValue: m.priorValue, changePct: m.changePct, unit: m.unit,
          })),
        }),
      ].join('\n'),
    });
    return { enabled: true, text };
  } catch (error) {
    return {
      enabled: false,
      reason: `LLM enhancement unavailable (${error?.message ?? error}); using local summary only.`,
    };
  }
}
