# Candle Clash

**60-second Long/Short arena** built for Solana Blitz v11 (MagicBlock — *Play the
Market: Entertainment Finance*). Players pick a side, tap furiously to add
exposure during a live round, and score points when the round closes on the
real SOL/USD price. Points only — **no wagering, no real money**.

> Status: **MVP / reference implementation.** The static demo is playable now;
> the on-chain program **passes `cargo check`, `cargo build` and `cargo-build-sbf`**
> (286 KB SBF `.so`, program id `4wDocBKF7jxUbvJjPMu6YUodEYF9wKG8FxnRaEhjy6YG`)
> and the client type-checks, but devnet deployment was **attempted repeatedly on
> 2026-12-19 and timed out in buffer writes** (devnet RPC congestion), so it has
> **not yet run on devnet** (see
> [Limitations](#limitations) and `TOOLCHAIN.md`).

## Gameplay

1. A round opens with a starting SOL/USD price and runs for 60 seconds.
2. You choose **LONG** (price goes up) or **SHORT** (price goes down). Your side
   is locked for the round.
3. You **tap** to add weight to your side. Each tap is a low-latency, zero-fee
   transaction on the MagicBlock Ephemeral Rollup (ER) — this is the core
   "entertainment finance" mechanic.
4. When the timer ends, the round settles against the closing price:
   - close **above** open → **LONG wins**
   - close **below** open → **SHORT wins**
   - equal → **PUSH** (nobody scores)
5. Points = `taps × 10` for players on the winning side; `0` otherwise. A
   leaderboard ranks players by points, then taps, then name.
6. A round can only be settled **once** — both on-chain (`settled` guard) and in
   the shared pure logic (`settleRound` returns `null` on a second call).

## Architecture

```
                         ┌──────────────────────────────────────────┐
                         │  Browser demo (demo/index.html, no build)│
                         │  price: CoinGecko REST → SIMULATED fallback│
                         │  game logic mirrors shared/game-logic.js  │
                         └────────────────────┬─────────────────────┘
                                              │ (same rules, not wired to chain)
   Solana devnet (base)                       │        MagicBlock Ephemeral Rollup
 ┌──────────────────────────┐                 │      ┌──────────────────────────┐
 │ Candle Clash program     │                 │      │  ER session (10ms, 0 fee)│
 │  Arena PDA (round state) │◀── delegate ────┼──────│  tap(side)  × thousands  │
 │  Player PDA (per player) │                 │      │  settle(end_price)       │
 │  initialize_round        │                 │      └────────────┬─────────────┘
 │  delegate_arena          │                 │                   │
 │  commit_and_undelegate   │◀──── commit_and_undelegate CPI ─────┘
 └──────────────────────────┘
        ▲ TypeScript client (client/) drives: init → delegate → tap* → settle → commit
```

**On-chain accounts**
- `Arena` PDA — seeds `[b"arena", round_id_le]`; holds prices, window, taps,
  winner and the `settled` flag.
- `Player` PDA — seeds `[b"player", arena, owner]`; holds side, taps, points.

**Instruction flow (official MagicBlock pattern, see `NOTES.md`)**
`initialize_round` (base) → `delegate_arena` (base, with a pinned ER validator)
→ `tap` / `settle` (ER, gasless) → `commit_and_undelegate` (ER → base). The
`#[ephemeral]` macro injects the base-layer undelegation callback; delegation
uses `#[delegate]` + `delegate_pda`; commit uses `MagicIntentBundleBuilder`.

## Run the demo

No install, no build. Open `demo/index.html` in a browser:

```sh
# from the repo root
xdg-open demo/index.html      # Linux
# or just double-click the file / use File > Open in your browser
```

You can also serve it locally (not required):

```sh
cd demo && python3 -m http.server 8000   # then visit http://localhost:8000
```

The demo fetches SOL/USD from CoinGecko's public endpoint every 2.5s. If that
fails it switches to a clearly labelled **SIMULATED** price walk. It does not
submit transactions; the "ER sim" latency is illustrative.

## Run the tests

```sh
npm test        # 13 tests: scoring, win/loss, leaderboard order, anti-double-settle
```

Requires Node 18+ (developed on v24). No dependencies needed for the tests.

## Run against devnet (requires toolchain + funded devnet keypair)

The Rust program and TypeScript client are included but **not built here**.
With Rust / Anchor / Solana CLI installed (versions in `NOTES.md`):

```sh
# 1. build & deploy the program
anchor build
solana airdrop 2 --url https://api.devnet.solana.com   # devnet only
anchor deploy

# 2. point the client at the deployed program: update PROGRAM_ID in
#    client/src/config.ts and the address in client/idl/candle_clash.json
#    with the real `anchor keys list` output, then regenerate the IDL:
cp target/idl/candle_clash.json client/idl/candle_clash.json

# 3. install client deps
cd client && npm install

# 4. export a DEVNET keypair path (never commit the file)
export SOLANA_KEYPAIR_PATH=/absolute/path/to/devnet-keypair.json

# 5. drive the lifecycle
npm run init -- 1 150 60          # initialize_round(roundId=1, $150, 60s)
npm run delegate -- 1             # delegate Arena to the devnet ER
npm run tap -- 1 1 20             # 20 LONG taps on the ER (side 0 = SHORT)
npm run settle -- 1 153           # settle at $153
npm run commit -- 1               # commit + undelegate back to base
npm run status -- 1
```

`SOLANA_KEYPAIR_PATH` is the **only** accepted key source. The client never
hardcodes, prints, or writes a private key. No mainnet commands are included.

## AI generation disclosure

This entry was produced with the assistance of an AI coding agent. The
MagicBlock API usage (macros, CPI builders, version pins, endpoints, validator
IDs) was taken from the official `docs.magicblock.gg` documentation during the
build — see `NOTES.md` for the exact sources. The on-chain program compiles
locally but has **not** been verified on devnet, and the hand-written client IDL
is a stand-in that must be replaced by `anchor build` output before real use.

## Limitations

- **No Anchor/Solana CLI — no deploy.** Rust was installed time-boxed and the
  program passes `cargo check` + `cargo build`, but only to a host `cdylib`,
  not an SBF `.so`. It was never deployed or executed on devnet. See
  `TOOLCHAIN.md` for the full attempt and the version issues that were fixed.
- **Hand-written IDL.** `client/idl/candle_clash.json` mirrors the source in
  this repo but omits the delegation-program accounts that `#[delegate]`
  injects; the `delegate_arena` instruction in particular needs the canonical
  IDL from `anchor build`. Regenerate it before live use.
- **Price is not an on-chain oracle.** `settle(end_price)` trusts the caller.
  This MVP uses a public REST API in the demo (with a labelled simulated
  fallback). A production game should use an oracle (e.g. Pyth Push) and a
  commit-reveal scheme so no actor can pick the close.
- **Points are off-chain in the demo.** Player points are computed by the
  shared pure logic; the on-chain `Player.points` field is reserved but not
  populated by `settle` (which touches only the `Arena`). Wiring per-player
  scoring on-chain would need one instruction per player or a Magic Action.
- **Single global arena per round id.** No matchmaking or anti-sybil; bots in
  the demo are cosmetic.
- **Demo latency is simulated.** Real ER latency should be measured with the
  client scripts against devnet.

## License

MIT — see `LICENSE`.
