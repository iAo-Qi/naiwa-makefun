import { PublicKey } from '@solana/web3.js';

// Devnet endpoints, copied from the official MagicBlock docs (see NOTES.md).
export const BASE_RPC = process.env.PROVIDER_ENDPOINT || 'https://api.devnet.solana.com';
export const BASE_WS = process.env.PROVIDER_WS_ENDPOINT || 'wss://api.devnet.solana.com';
export const ER_RPC =
  process.env.EPHEMERAL_PROVIDER_ENDPOINT || 'https://devnet-as.magicblock.app/';
export const ER_WS =
  process.env.EPHEMERAL_WS_ENDPOINT || 'wss://devnet-as.magicblock.app/';

// Pin the Asia devnet validator (validator 1.1.1, matches SDK 0.18.x).
export const ER_VALIDATOR = new PublicKey(
  process.env.ER_VALIDATOR || 'MAS1Dt9qreoRMQ14YQuhg8UTZMMzDdKhmkZMECCzk57',
);

export const PROGRAM_ID = new PublicKey(
  '4wDocBKF7jxUbvJjPMu6YUodEYF9wKG8FxnRaEhjy6YG',
);

export const ARENA_SEED = Buffer.from('arena');
export const PLAYER_SEED = Buffer.from('player');
export const PRICE_SCALE = 1_000_000;

export const SIDE_SHORT = 0;
export const SIDE_LONG = 1;

export function toScaledPrice(usd: number): bigint {
  return BigInt(Math.round(usd * PRICE_SCALE));
}
