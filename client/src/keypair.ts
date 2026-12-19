import { readFileSync } from 'node:fs';
import { Keypair } from '@solana/web3.js';

/**
 * The ONLY accepted key source. Never hardcode, never print, never write a key.
 * SOLANA_KEYPAIR_PATH must point to a standard Solana JSON secret-key array.
 */
export function loadKeypair(): Keypair {
  const path = process.env.SOLANA_KEYPAIR_PATH;
  if (!path) {
    throw new Error('SOLANA_KEYPAIR_PATH is not set (path to a devnet keypair JSON file)');
  }
  const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!Array.isArray(parsed) || parsed.length !== 64) {
    throw new Error('SOLANA_KEYPAIR_PATH file must contain a 64-byte secret-key array');
  }
  // Loaded from an env-provided path; the secret is never logged or persisted.
  return Keypair.fromSecretKey(Uint8Array.from(parsed as number[]));
}
