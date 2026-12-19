// Payment layer: credentials, budget guard, error classification and bounded retry.
// Never logs or persists the private key.
import { createPaidFetch, atomicToUsd, networksFromEnv } from './x402-adapter.js';

export const DEFAULT_MAX_PRICE_USD = 0.10;
// Facilitator settlement can take >20s (observed live 2026-12-19: payment
// settled on-chain after the client had already aborted at 20s).
const DEFAULT_TIMEOUT_MS = 90_000;
const DEFAULT_NETWORK_RETRIES = 1;
// Paid requests are never auto-retried by default: a network error may occur
// after the payment has settled, and a blind retry would pay twice.
const DEFAULT_PAID_RETRIES = 0;

export class PayError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = this.constructor.name;
    Object.assign(this, details);
  }
}

export class MissingPrivateKeyError extends PayError {}
export class BudgetExceededError extends PayError {}
export class NetworkError extends PayError {}
export class PaymentError extends PayError {}
export class HttpError extends PayError {}

export const PRIVATE_KEY_HELP = [
  'This command calls a paid x402 endpoint and needs a signing key.',
  'Set EVM_PRIVATE_KEY in your environment (never in a file):',
  '  export EVM_PRIVATE_KEY=0xYOUR_64_HEX_CHARACTER_KEY',
  'Preferred rail: Polygon mainnet (eip155:137), native USDC',
  '  0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359 plus a little POL for gas.',
  'Fallback rail: Base mainnet (eip155:8453), USDC',
  '  0x833589fCD6eDb6E08f4c7C32D4f71b54bda02913 plus a little ETH for gas.',
  'Set X402_NETWORK=polygon|base|auto (default auto, Polygon preferred).',
  'No key? Run the free path instead: node src/cli.js sample',
].join('\n');

export function getPrivateKey(env = process.env) {
  const key = env?.EVM_PRIVATE_KEY;
  if (typeof key !== 'string' || key.trim() === '') return null;
  return key.trim();
}

export function getMaxPriceUsd(env = process.env) {
  const raw = env?.MAX_PRICE_USD;
  if (raw === undefined || raw === '') return DEFAULT_MAX_PRICE_USD;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) {
    throw new PayError('MAX_PRICE_USD must be a non-negative number.');
  }
  return value;
}

function classifyError(error, observed) {
  const message = error instanceof Error ? error.message : String(error);
  if (/filtered out by policies/i.test(message)) {
    const price = observed?.priceUsd ?? observed?.advertisedPriceUsd;
    return new BudgetExceededError(
      `Payment rejected: requested price${price !== undefined ? ` $${price}` : ''} exceeds the configured budget cap.`,
      { priceUsd: price, cause: error }
    );
  }
  if (error instanceof TypeError || error?.name === 'AbortError' || error?.code === 'ECONNRESET') {
    return new NetworkError(`Network error while calling paid endpoint: ${message}`, { cause: error });
  }
  return new PaymentError(`x402 payment failed: ${message}`, { cause: error });
}

async function fetchJsonOnce(url, { init, paidFetch, timeoutMs }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await paidFetch(url, {
      ...init,
      signal: controller.signal,
      headers: { accept: 'application/json', ...(init?.headers ?? {}) },
    });
    const text = await response.text();
    let body;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = text;
    }
    if (!response.ok) {
      throw new HttpError(`Paid endpoint returned HTTP ${response.status}`, {
        status: response.status,
        body,
      });
    }
    return body;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * GET a paid JSON resource. Handles: missing key, budget cap, 402 pay/retry,
 * network retry (bounded), non-200 classification.
 */
export async function paidGetJson(url, options = {}) {
  const {
    env = process.env,
    fetchImpl = globalThis.fetch,
    maxPriceUsd = getMaxPriceUsd(env),
    timeoutMs = DEFAULT_TIMEOUT_MS,
    retries = DEFAULT_PAID_RETRIES,
  } = options;

  const privateKey = getPrivateKey(env);
  if (!privateKey) {
    throw new MissingPrivateKeyError(PRIVATE_KEY_HELP);
  }

  const paidFetch = createPaidFetch({ privateKey, maxPriceUsd, fetchImpl, networks: networksFromEnv(env) });
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await fetchJsonOnce(url, { init: options.init, paidFetch, timeoutMs });
    } catch (error) {
      if (error instanceof HttpError) throw error;
      const classified = error instanceof PayError ? error : classifyError(error, paidFetch.observed);
      if (classified instanceof BudgetExceededError || classified instanceof PaymentError) {
        throw classified;
      }
      lastError = classified; // NetworkError is retryable
    }
  }
  throw lastError ?? new NetworkError('Paid request failed.');
}

/** Free JSON GET — no key, no payment, but still classified + bounded retry. */
export async function freeGetJson(url, options = {}) {
  const {
    fetchImpl = globalThis.fetch,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    retries = DEFAULT_NETWORK_RETRIES,
  } = options;
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(url, {
        ...options.init,
        signal: controller.signal,
        headers: { accept: 'application/json', ...(options.init?.headers ?? {}) },
      });
      const text = await response.text();
      let body;
      try {
        body = text ? JSON.parse(text) : null;
      } catch {
        body = text;
      }
      if (!response.ok) {
        throw new HttpError(`Free endpoint returned HTTP ${response.status}`, { status: response.status, body });
      }
      return body;
    } catch (error) {
      if (error instanceof HttpError) throw error;
      lastError = new NetworkError(`Network error while calling ${url}: ${error?.message ?? error}`, { cause: error });
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError ?? new NetworkError('Free request failed.');
}

export { atomicToUsd };
