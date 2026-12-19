import {
  MAGIC_CONTEXT_ID,
  MAGIC_PROGRAM_ID,
} from '@magicblock-labs/ephemeral-rollups-sdk';
import { PublicKey, type Transaction } from '@solana/web3.js';
import {
  ER_VALIDATOR,
  PRICE_SCALE,
  SIDE_LONG,
  SIDE_SHORT,
  toScaledPrice,
} from './config.js';
import {
  arenaAccount,
  arenaPda,
  baseProvider,
  erConnection,
  erProvider,
  keypair,
  playerPda,
  program,
} from './program.js';

/** Sign and send on the base layer with an explicit blockhash. */
async function sendOnBase(tx: Transaction): Promise<string> {
  const { blockhash, lastValidBlockHeight } =
    await baseProvider.connection.getLatestBlockhash('confirmed');
  tx.feePayer = baseProvider.wallet.publicKey;
  tx.recentBlockhash = blockhash;
  const signed = await baseProvider.wallet.signTransaction(tx);
  const signature = await baseProvider.connection.sendRawTransaction(signed.serialize());
  await baseProvider.connection.confirmTransaction(
    { signature, blockhash, lastValidBlockHeight },
    'confirmed',
  );
  return signature;
}

/** Sign and send on the ER. Gasless + low latency is the whole point. */
async function sendOnEr(tx: Transaction): Promise<string> {
  const { blockhash, lastValidBlockHeight } =
    await erConnection.getLatestBlockhash('confirmed');
  tx.feePayer = erProvider.wallet.publicKey;
  tx.recentBlockhash = blockhash;
  const signed = await erProvider.wallet.signTransaction(tx);
  const signature = await erConnection.sendRawTransaction(signed.serialize(), {
    skipPreflight: true,
  });
  await erConnection.confirmTransaction(
    { signature, blockhash, lastValidBlockHeight },
    'confirmed',
  );
  return signature;
}

export async function initializeRound(
  roundId: number,
  startPriceUsd: number,
  durationSec = 60,
) {
  const [arena] = arenaPda(roundId);
  const now = Math.floor(Date.now() / 1000);
  const tx = await program.methods
    .initialize_round(
      BigInt(roundId),
      toScaledPrice(startPriceUsd) as bigint,
      BigInt(now),
      BigInt(now + durationSec),
    )
    .accounts({ arena, authority: keypair.publicKey })
    .transaction();
  const signature = await sendOnBase(tx);
  console.log(`initialize_round round=${roundId} arena=${arena.toBase58()} sig=${signature}`);
}

export async function delegateArena(roundId: number) {
  const [arena] = arenaPda(roundId);
  const tx = await program.methods
    .delegate_arena(BigInt(roundId))
    .accounts({ payer: keypair.publicKey, arena })
    // Pin the specific devnet ER validator, as the docs require.
    .remainingAccounts([
      { pubkey: ER_VALIDATOR, isSigner: false, isWritable: false },
    ])
    .transaction();
  const signature = await sendOnBase(tx);
  console.log(`delegate_arena round=${roundId} sig=${signature}`);
}

export async function tap(roundId: number, side: 0 | 1, count = 1) {
  if (side !== SIDE_SHORT && side !== SIDE_LONG) {
    throw new Error('side must be 0 (short) or 1 (long)');
  }
  const [arena] = arenaPda(roundId);
  const [player] = playerPda(arena, keypair.publicKey);
  const started = Date.now();
  for (let i = 0; i < count; i++) {
    const tx = await program.methods
      .tap(side)
      .accounts({ arena, player, owner: keypair.publicKey })
      .transaction();
    const signature = await sendOnEr(tx);
    if (i === 0 || i === count - 1) {
      console.log(`tap#${i + 1}/${count} sig=${signature}`);
    }
  }
  const elapsed = Date.now() - started;
  console.log(
    `taps=${count} total_ms=${elapsed} avg_ms=${(elapsed / count).toFixed(1)}`,
  );
}

export async function settle(roundId: number, endPriceUsd: number) {
  const [arena] = arenaPda(roundId);
  // Read the real start price from the (delegated) account so the printed
  // result is honest. Duplicate settlement is rejected on-chain.
  const before = await arenaAccount.arena.fetch(arena);
  const startPrice = Number(before.startPrice) / PRICE_SCALE;
  const tx = await program.methods
    .settle(toScaledPrice(endPriceUsd) as bigint)
    .accounts({ arena, authority: keypair.publicKey })
    .transaction();
  const signature = await sendOnEr(tx);
  const result =
    endPriceUsd > startPrice ? 'LONG' : endPriceUsd < startPrice ? 'SHORT' : 'PUSH';
  console.log(
    `settle round=${roundId} end_price=${endPriceUsd} sig=${signature} (${result})`,
  );
}

export async function commitAndUndelegate(roundId: number) {
  const [arena] = arenaPda(roundId);
  const tx = await program.methods
    .commit_and_undelegate()
    .accounts({
      payer: keypair.publicKey,
      arena,
      magicContext: new PublicKey(MAGIC_CONTEXT_ID as unknown as Uint8Array),
      magicProgram: new PublicKey(MAGIC_PROGRAM_ID as unknown as Uint8Array),
    })
    .transaction();
  const signature = await sendOnEr(tx);
  console.log(`commit_and_undelegate round=${roundId} sig=${signature}`);
}

export async function status(roundId: number) {
  const [arena] = arenaPda(roundId);
  const account = await arenaAccount.arena.fetch(arena);
  console.log({
    round_id: Number(account.roundId),
    start_price: Number(account.startPrice) / PRICE_SCALE,
    end_price: Number(account.endPrice) / PRICE_SCALE,
    settled: account.settled,
    winner: account.winner,
    total_long_taps: Number(account.totalLongTaps),
    total_short_taps: Number(account.totalShortTaps),
  });
}
