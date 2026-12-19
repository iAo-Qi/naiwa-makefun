import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AnchorProvider, Program, type Idl } from '@coral-xyz/anchor';
import { Connection, PublicKey } from '@solana/web3.js';
import NodeWallet from '@coral-xyz/anchor/dist/cjs/nodewallet.js';
import {
  ARENA_SEED,
  BASE_RPC,
  BASE_WS,
  ER_RPC,
  ER_WS,
  PLAYER_SEED,
  PROGRAM_ID,
} from './config.js';
import { loadKeypair } from './keypair.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const idl = JSON.parse(
  readFileSync(path.join(__dirname, '..', 'idl', 'candle_clash.json'), 'utf8'),
) as Idl;

export const keypair = loadKeypair();

export const baseConnection = new Connection(BASE_RPC, {
  wsEndpoint: BASE_WS,
  commitment: 'confirmed',
});
export const erConnection = new Connection(ER_RPC, {
  wsEndpoint: ER_WS,
  commitment: 'confirmed',
});

export const baseProvider = new AnchorProvider(
  baseConnection,
  new NodeWallet(keypair),
  { commitment: 'confirmed' },
);
export const erProvider = new AnchorProvider(
  erConnection,
  new NodeWallet(keypair),
  { commitment: 'confirmed' },
);

export const program = new Program(idl, baseProvider);

/** Typed accessor for the hand-written IDL (anchor build would generate this). */
export interface ArenaAccount {
  roundId: bigint;
  authority: PublicKey;
  startPrice: bigint;
  endPrice: bigint;
  startTs: bigint;
  endTs: bigint;
  settled: boolean;
  totalLongTaps: bigint;
  totalShortTaps: bigint;
  winner: number;
  bump: number;
}
export const arenaAccount = program.account as unknown as {
  arena: { fetch: (address: PublicKey) => Promise<ArenaAccount> };
};

export function arenaPda(roundId: number | bigint): [PublicKey, number] {
  const id = BigInt(roundId);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64LE(id);
  return PublicKey.findProgramAddressSync([ARENA_SEED, buf], PROGRAM_ID);
}

export function playerPda(arena: PublicKey, owner: PublicKey): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [PLAYER_SEED, arena.toBuffer(), owner.toBuffer()],
    PROGRAM_ID,
  );
}
