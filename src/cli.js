#!/usr/bin/env node
// CLI entry: node src/cli.js sample|calendar|macro|brief
import { pathToFileURL } from 'node:url';
import { getFreeSample } from './api.js';
import { getEconomicCalendar, getMacroSnapshot } from './tools.js';
import { buildBrief, humanSummary, enhanceBrief } from './brief.js';
import { PayError } from './pay.js';

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const flags = {};
  for (let i = 0; i < rest.length; i += 1) {
    const token = rest[i];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    const next = rest[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      flags[key] = next;
      i += 1;
    } else {
      flags[key] = true;
    }
  }
  return { command, flags };
}

function num(value, fallback) {
  if (value === undefined || value === true) return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

const USAGE = `Usage: node src/cli.js <command> [options]

Commands:
  sample    Free sample endpoint (no key needed)
  calendar  Paid economic calendar + local watchlist/ICS
  macro     Paid macro snapshot + local anomaly detection
  brief     Paid calendar + macro -> structured briefing

Common options:
  --min-importance N   Calendar minimum importance 1-3 (calendar, default 2)
  --within-days N      Calendar days-ahead filter (calendar)
  --list-days 7|14     Watchlist horizon (calendar, default 7)
  --from-date YYYY-MM-DD  Treat this date as "today"
  --ics                Include ICS text in calendar output
  --threshold-pct N    Macro anomaly threshold (brief/macro, default 5)
  --format json|text   Output format (default: json)

Environment:
  EVM_PRIVATE_KEY      Signing key for paid commands (never written to disk)
  MAX_PRICE_USD        Budget cap per payment (default 0.10)
  AI_GATEWAY_API_KEY / OPENAI_API_KEY  Optional LLM summary for brief
`;

function printJson(value) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

function fail(error) {
  const code = error instanceof PayError ? 1 : 1;
  process.stderr.write(`error: ${error?.message ?? String(error)}\n`);
  if (error instanceof PayError && error.name === 'MissingPrivateKeyError') {
    process.stderr.write('\nSee README.md for setup. Free path: node src/cli.js sample\n');
  }
  process.exitCode = code;
}

export async function main(argv = process.argv.slice(2)) {
  const { command, flags } = parseArgs(argv);
  if (!command || command === '--help' || command === '-h') {
    process.stdout.write(USAGE);
    return;
  }

  try {
    if (command === 'sample') {
      const data = await getFreeSample();
      if (flags.format === 'text') {
        process.stdout.write(
          `${data.title} (${data.chain}) as of ${data.asOf}\n` +
          `  transactions: ${data.transactions.value} ${data.transactions.unit}\n` +
          `  active addresses: ${data.activeAddresses.value} ${data.activeAddresses.unit}\n` +
          `  fees: ${data.fees.value} ${data.fees.unit}\n`
        );
      } else {
        printJson(data);
      }
      return;
    }

    if (command === 'calendar') {
      const result = await getEconomicCalendar.execute({
        minImportance: num(flags.minImportance, 2),
        withinDays: flags.withinDays === undefined ? undefined : num(flags.withinDays, 14),
        listDays: num(flags.listDays, 7) === 14 ? 14 : 7,
        includeIcs: Boolean(flags.ics),
        fromDate: typeof flags.fromDate === 'string' ? flags.fromDate : undefined,
      });
      if (flags.format === 'text') {
        process.stdout.write(`Events: ${result.filteredCount}/${result.totalEvents} after filters\n`);
        for (const e of result.watchlist) {
          process.stdout.write(`  ${e.date}${e.time ? ` ${e.time} ET` : ''} [I${e.importance}] ${e.title}\n`);
        }
        if (result.ics) process.stdout.write(`\n${result.ics}`);
      } else {
        printJson(result);
      }
      return;
    }

    if (command === 'macro') {
      const result = await getMacroSnapshot.execute({
        thresholdPct: num(flags.thresholdPct, 5),
      });
      if (flags.format === 'text') {
        process.stdout.write(`${result.summary}\n`);
      } else {
        printJson(result);
      }
      return;
    }

    if (command === 'brief') {
      const brief = await buildBrief({
        thresholdPct: num(flags.thresholdPct, 5),
        fromDate: typeof flags.fromDate === 'string' ? flags.fromDate : undefined,
      });
      const enhancement = await enhanceBrief(brief);
      const output = { ...brief, llm: enhancement };
      if (flags.format === 'text') {
        process.stdout.write(`${humanSummary(brief)}\n`);
        if (enhancement.enabled) process.stdout.write(`\nLLM summary:\n${enhancement.text}\n`);
        else process.stderr.write(`note: ${enhancement.reason}\n`);
      } else {
        printJson(output);
        process.stderr.write(`\n${humanSummary(brief)}\n`);
        if (!enhancement.enabled) process.stderr.write(`note: ${enhancement.reason}\n`);
      }
      return;
    }

    process.stderr.write(`error: unknown command "${command}"\n\n${USAGE}`);
    process.exitCode = 1;
  } catch (error) {
    fail(error);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
