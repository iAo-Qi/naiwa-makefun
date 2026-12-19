import {
  commitAndUndelegate,
  delegateArena,
  initializeRound,
  settle,
  status,
  tap,
} from './commands.js';

const [command, ...args] = process.argv.slice(2);
const num = (v: string | undefined, fallback: number) =>
  v === undefined ? fallback : Number(v);

async function main() {
  switch (command) {
    case 'init':
      await initializeRound(num(args[0], 1), num(args[1], 150), num(args[2], 60));
      break;
    case 'delegate':
      await delegateArena(num(args[0], 1));
      break;
    case 'tap':
      await tap(num(args[0], 1), num(args[1], 1) as 0 | 1, num(args[2], 10));
      break;
    case 'settle':
      await settle(num(args[0], 1), num(args[1], 150));
      break;
    case 'commit':
      await commitAndUndelegate(num(args[0], 1));
      break;
    case 'status':
      await status(num(args[0], 1));
      break;
    default:
      console.log(
        'Usage: tsx src/index.ts <init|delegate|tap|settle|commit|status> [roundId] [arg...]\n' +
          '  init     <roundId> <startPriceUsd> [durationSec]\n' +
          '  delegate <roundId>\n' +
          '  tap      <roundId> <side:0=short|1=long> [count]\n' +
          '  settle   <roundId> <endPriceUsd>\n' +
          '  commit   <roundId>\n' +
          '  status   <roundId>\n' +
          '\nSet SOLANA_KEYPAIR_PATH (devnet keypair JSON) before running.',
      );
  }
}

main().catch((err) => {
  console.error('error:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
