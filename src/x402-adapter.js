// The ONLY module that imports @x402/* and viem. Volatile upstream APIs are
// contained here; the rest of the app depends on these stable local functions.
import { x402Client, wrapFetchWithPayment } from '@x402/fetch';
import { registerExactEvmScheme } from '@x402/evm/exact/client';
import { privateKeyToAccount } from 'viem/accounts';
import {
  encodePaymentRequiredHeader,
  decodePaymentRequiredHeader,
} from '@x402/core/http';

export const POLYGON_NETWORK = 'eip155:137';
export const POLYGON_USDC = '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359'; // native USDC on Polygon
export const BASE_NETWORK = 'eip155:8453';
export const BASE_USDC = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
// Polygon first: it is the preferred payment rail; Base is the fallback.
export const SUPPORTED_NETWORKS = [POLYGON_NETWORK, BASE_NETWORK];
export const USDC_BY_NETWORK = { [POLYGON_NETWORK]: POLYGON_USDC, [BASE_NETWORK]: BASE_USDC };
export const USDC_DECIMALS = 6;

/** Resolve X402_NETWORK=polygon|base|auto (default auto = Polygon preferred). */
export function networksFromEnv(env = process.env) {
  const v = String(env?.X402_NETWORK ?? 'auto').trim().toLowerCase();
  if (v === 'polygon') return [POLYGON_NETWORK];
  if (v === 'base') return [BASE_NETWORK];
  if (v === 'auto' || v === '') return [...SUPPORTED_NETWORKS];
  throw new Error('X402_NETWORK must be polygon, base, or auto.');
}

export { encodePaymentRequiredHeader, decodePaymentRequiredHeader };

export function normalizePrivateKey(value) {
  const key = String(value).trim();
  if (!/^0x[0-9a-fA-F]{64}$/.test(key)) {
    throw new Error('EVM_PRIVATE_KEY must be 0x followed by 64 hex characters.');
  }
  return key;
}

export function accountFromPrivateKey(value) {
  return privateKeyToAccount(normalizePrivateKey(value));
}

/** Convert an atomic USDC amount (Polygon or Base native USDC) to USD. Unknown assets -> null. */
export function atomicToUsd(amount, asset) {
  const known = Object.values(USDC_BY_NETWORK).some(
    (a) => typeof asset === 'string' && asset.toLowerCase() === a.toLowerCase()
  );
  if (!known) return null;
  const atomic = Number(amount);
  if (!Number.isFinite(atomic) || atomic < 0) return null;
  return atomic / 10 ** USDC_DECIMALS;
}

/**
 * PaymentPolicy factory: keep only requirements whose advertised price is
 * within `maxPriceUsd`. The observed price is captured so callers can report
 * the exact price that was rejected.
 */
export function budgetPolicy(maxPriceUsd, observed = {}, preferredNetworks = SUPPORTED_NETWORKS) {
  const cap = Number(maxPriceUsd);
  return (_x402Version, requirements) => {
    observed.requirements = requirements;
    const rank = (req) => {
      const i = preferredNetworks.indexOf(req.network);
      return i === -1 ? preferredNetworks.length : i;
    };
    return [...(requirements ?? [])].sort((a, b) => rank(a) - rank(b)).filter((req) => {
      const priceUsd = atomicToUsd(req.amount, req.asset);
      if (priceUsd !== null) observed.advertisedPriceUsd = priceUsd;
      if (priceUsd === null) return false; // cannot verify -> fail toward under-spending
      if (priceUsd > cap) return false;
      observed.priceUsd = priceUsd;
      return true;
    });
  };
}

/**
 * Build a fetch function that transparently handles the x402 402 -> pay -> retry
 * loop. `fetchImpl` is injectable for tests.
 */
export function createPaidFetch({ privateKey, maxPriceUsd = 0.1, fetchImpl = globalThis.fetch, networks = SUPPORTED_NETWORKS } = {}) {
  const account = accountFromPrivateKey(privateKey);
  const client = new x402Client();
  registerExactEvmScheme(client, { signer: account, networks });

  const observed = {};
  client.registerPolicy(budgetPolicy(maxPriceUsd, observed, networks));
  observed.networks = networks;

  const paidFetch = wrapFetchWithPayment(fetchImpl, client);
  paidFetch.observed = observed;
  return paidFetch;
}
