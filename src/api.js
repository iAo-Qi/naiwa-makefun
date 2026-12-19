// Blockchain IQ endpoint clients. Thin: transport in pay.js, processing in
// calendar.js / macro.js. Base URL is overridable for local tests.
import { freeGetJson, paidGetJson } from './pay.js';
import { parseCalendar } from './calendar.js';
import { parseMacro } from './macro.js';

export const DEFAULT_BASE_URL = 'https://www.blockchainiq.co';
const SAMPLE_PATH = '/api/x402/v1/sample';
const CALENDAR_PATH = '/api/x402/v1/calendar';
const MACRO_PATH = '/api/x402/v1/macro';

export function baseUrlFromEnv(env = process.env) {
  return (env.BLOCKCHAINIQ_BASE_URL ?? DEFAULT_BASE_URL).replace(/\/$/, '');
}

export function parseSample(payload) {
  if (!payload || typeof payload !== 'object') throw new TypeError('sample: response is not an object');
  const data = payload.data ?? payload;
  const metric = (value) => ({
    value: value?.value ?? null,
    unit: value?.unit ?? null,
    basis: value?.basis ?? null,
  });
  return {
    chain: data.chain ?? null,
    dashboardSlug: data.dashboardSlug ?? null,
    title: data.title ?? null,
    asOf: data.asOf ?? null,
    refreshedAt: data.refreshedAt ?? null,
    transactions: metric(data.transactions),
    activeAddresses: metric(data.activeAddresses),
    fees: metric(data.fees),
    note: payload.note ?? null,
    credit: payload.credit ?? null,
  };
}

export async function getFreeSample(options = {}) {
  const env = options.env ?? process.env;
  const url = `${baseUrlFromEnv(env)}${SAMPLE_PATH}`;
  const payload = await freeGetJson(url, { ...options, env });
  return parseSample(payload);
}

export async function getCalendar(options = {}) {
  const env = options.env ?? process.env;
  const url = `${baseUrlFromEnv(env)}${CALENDAR_PATH}`;
  const payload = await paidGetJson(url, { ...options, env });
  return parseCalendar(payload);
}

export async function getMacro(options = {}) {
  const env = options.env ?? process.env;
  const url = `${baseUrlFromEnv(env)}${MACRO_PATH}`;
  const payload = await paidGetJson(url, { ...options, env });
  return parseMacro(payload);
}
