// Vercel AI SDK tool() wrappers. Each executable function is also usable
// directly by the CLI with no model/key configured.
import { tool } from 'ai';
import { z } from 'zod';
import { getCalendar, getMacro, getFreeSample as fetchFreeSample } from './api.js';
import { buildWatchlist, filterEvents, toICS, CATEGORIES } from './calendar.js';
import { detectAnomalies, summarizeAnomalies } from './macro.js';

const categorySchema = z.enum(CATEGORIES);

export const getEconomicCalendar = tool({
  description:
    'Fetch the paid Blockchain IQ economic/crypto calendar (next 90 days), then locally filter by importance/category/region and build 7- and 14-day watchlists with a reminder schedule and optional RFC 5545 ICS text.',
  inputSchema: z.object({
    minImportance: z.number().int().min(1).max(3).default(2).describe('Minimum importance 1-3 (default 2).'),
    categories: z.array(categorySchema).optional().describe('Only these categories.'),
    regions: z.array(z.string()).optional().describe('Only these regions, e.g. ["US"].'),
    withinDays: z.number().int().min(0).max(90).optional().describe('Only events within N days from today.'),
    listDays: z.union([z.literal(7), z.literal(14)]).default(7).describe('Watchlist horizon: 7 or 14 days.'),
    includeIcs: z.boolean().default(false).describe('Include an ICS calendar string for the watchlist.'),
    fromDate: z.string().optional().describe('ISO date to use as "today" (defaults to now).'),
  }),
  execute: async (input = {}) => {
    const minImportance = input.minImportance ?? 2;
    const listDays = input.listDays ?? 7;
    const fromDate = input.fromDate ? new Date(input.fromDate) : new Date();
    const events = await getCalendar({ env: input.env });
    const filtered = filterEvents(events, {
      minImportance,
      categories: input.categories,
      regions: input.regions,
      withinDays: input.withinDays,
      fromDate,
    });
    const watchlist = buildWatchlist(filtered, { minImportance: 1, fromDate });
    const horizon = listDays === 14 ? watchlist.next14 : watchlist.next7;
    const result = {
      generatedAt: watchlist.generatedAt,
      filters: {
        minImportance,
        categories: input.categories ?? null,
        regions: input.regions ?? null,
        withinDays: input.withinDays ?? null,
      },
      totalEvents: events.length,
      filteredCount: filtered.length,
      watchlist: horizon,
      reminders: listDays === 7 ? watchlist.reminders : [],
    };
    if (input.includeIcs) result.ics = toICS(horizon, { now: fromDate });
    return result;
  },
});

export const getMacroSnapshot = tool({
  description:
    'Fetch the paid Blockchain IQ US macro snapshot, then locally compute value-vs-priorValue change rate and direction, group by category, and flag significant moves.',
  inputSchema: z.object({
    thresholdPct: z.number().min(0).default(5).describe('Flag |change| >= this percent (default 5).'),
    minAbsDelta: z.number().min(0).default(1).describe('Or flag an absolute delta >= this in the indicator unit.'),
    category: z.string().optional().describe('Only include this category.'),
  }),
  execute: async (input = {}) => {
    const indicators = await getMacro({ env: input.env });
    const scoped = input.category ? indicators.filter((i) => i.category === input.category) : indicators;
    const report = detectAnomalies(scoped, {
      thresholdPct: input.thresholdPct ?? 5,
      minAbsDelta: input.minAbsDelta ?? 1,
    });
    return { ...report, summary: summarizeAnomalies(report) };
  },
});

export const getFreeSample = tool({
  description:
    'Call the free Blockchain IQ sample endpoint to verify connectivity and integration before any paid call. No private key required.',
  inputSchema: z.object({}),
  execute: async (input = {}) => fetchFreeSample({ env: input.env }),
});

export const TOOL_SET = {
  getEconomicCalendar,
  getMacroSnapshot,
  getFreeSample,
};

export function listTools() {
  return Object.entries(TOOL_SET).map(([name, definition]) => ({
    name,
    description: definition.description,
    inputSchema: definition.inputSchema,
  }));
}
