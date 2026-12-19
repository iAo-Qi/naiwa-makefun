# Research notes — MagicBlock Ephemeral Rollups (sources & versions)

These notes record **where** the API facts came from and **which versions** were
researched. They were assembled from the official MagicBlock documentation at
`docs.magicblock.gg`. No API was invented from memory; every macro/function below
was taken from an official snippet. Where the docs disagree or pin versions, the
pin is copied verbatim.

## Official sources fetched

| Topic | Source URL |
| --- | --- |
| Quickstart (canonical, EN) | https://docs.magicblock.gg/pages/ephemeral-rollups-ers/how-to-guide/quickstart |
| Quickstart (JP mirror, identical code snippets) | https://docs.magicblock.gg/jp/pages/ephemeral-rollups-ers/how-to-guide/quickstart |
| Integration quickstart (lifecycle + delegate_account + MagicIntentBundleBuilder) | https://docs.magicblock.gg/pages/get-started/how-integrate-your-program/quickstart |
| ER tests / client connection setup | https://docs.magicblock.gg/pages/ephemeral-rollups-ers/how-to-guide/rust-tests |
| Ephemeral SPL quickstart (version pins, toolchain matrix) | https://docs.magicblock.gg/pages/ephemeral-spl-token/quickstart |
| Rust client examples / endpoints | https://docs.magicblock.gg/pages/get-started/how-integrate-your-program/rust |
| Why MagicBlock (10ms / gasless claims) | https://docs.magicblock.gg/pages/get-started/introduction/why-magicblock |

The docs link to a "counter example" (Anchor implementation + React
implementation) as the reference app. The quickstart snippets are the canonical
source reproduced here.

## Toolchain versions (from official docs version matrix)

| Software | Version pinned by docs | Notes |
| --- | --- | --- |
| Solana CLI | 3.1.9 | — |
| Rust | 1.89.0 | — |
| Anchor CLI | 1.0.2 | — |
| Node | 24.10.0 | local env has v24.22.1 (compatible) |

## SDK versions (important — do not mix)

- **Rust on-chain crate:** `ephemeral-rollups-sdk`
  - Install: `cargo add ephemeral-rollups-sdk@0.18 --features anchor`
  - Docs verbatim: *"Use `0.18.x` with the public ERs, which run validator 1.1.1.
    A plain `cargo add` without a version installs `0.20.x`, the validator 2.0
    line (currently only `devnet-us`), which needs `anchor-lang` 1.2.2 or later."*
  - We pin `0.18` to match the public devnet ERs (validator 1.1.1).
  - **Verified by compiling:** the SDK's `anchor` feature maps to
    `anchor-modern` → `anchor-lang-current` (anchor-lang 1.x), so the program
    pins `anchor-lang = { version = "1.0.3", features = ["init-if-needed"] }`
    (Cargo resolves to 1.2.2). Using `0.30.1` caused a `zeroize` conflict;
    using `0.32.3` caused solana 2.x/3.x `ProgramError` type mismatches.
    See `TOOLCHAIN.md`.
- **TypeScript (web3.js):** `@magicblock-labs/ephemeral-rollups-sdk@0.18.0`
  - Docs verbatim: pin `0.18.x` (npm dist-tag `legacy`) for public ERs.
    `0.20.x` reads only validator 2.0 commit logs and fails on 1.1.1 ERs.
- **TypeScript (@solana/kit alternative):** `@magicblock-labs/ephemeral-rollups-kit@0.18`
  - We use the web3.js SDK in this entry, not the kit.

## Rust API facts (verbatim from official snippets)

Imports:
```rust
use ephemeral_rollups_sdk::anchor::{delegate, ephemeral}; // commit also exported
use ephemeral_rollups_sdk::cpi::DelegateConfig;
use ephemeral_rollups_sdk::ephem::MagicIntentBundleBuilder;
```

- `#[ephemeral]` goes on the `#[program]` module. It injects the undelegation
  callback instruction (discriminator `[196, 28, 41, 206, 48, 37, 51, 167]`)
  that reverting ownership on the base layer requires.
- `#[delegate]` goes on an `Accounts` struct containing the PDA to delegate,
  then `ctx.accounts.delegate_pda(&payer, &[SEED], DelegateConfig { validator, ..Default::default() })`.
  Passing `validator: ctx.remaining_accounts.first().map(|a| a.key())` pins a
  specific ER validator.
- Commit / undelegate use `MagicIntentBundleBuilder::new(payer, magic_context, magic_program)`
  then `.commit(&[account])` or `.commit_and_undelegate(&[account])` then
  `.build_and_invoke()`.
- Before a CPI commit in the same instruction, serialize the Anchor account with
  `account.exit(&crate::ID)?;`.
- The accounts context used by commit/undelegate has fields: `payer`, `counter`
  (the delegated state), `magic_context`, `magic_program` (both `AccountInfo`).

## Endpoints & program IDs (verbatim from official docs)

Public RPC endpoints (free for development):
- Solana Devnet base: `https://api.devnet.solana.com` (ws `wss://api.devnet.solana.com`)
- ER Devnet Asia: `https://devnet-as.magicblock.app` (ws `wss://devnet-as.magicblock.app`)
- ER Devnet EU: `https://devnet-eu.magicblock.app`
- ER Devnet US (validator 2.0): `https://devnet-us.magicblock.app`
- ER Devnet TEE: `https://devnet-tee.magicblock.app/`
- Generic ER Devnet: `https://devnet.magicblock.app`
- Magic Router Devnet: `https://devnet-router.magicblock.app` (ws `wss://devnet-router.magicblock.app`)

Delegation Program ID: `DELeGGvXpWV2fqJUhqcF5ZSYMS4JTLjteaAMARRSaeSh`

Devnet ER validator pubkeys (pin one in the delegate instruction):
- Asia: `MAS1Dt9qreoRMQ14YQuhg8UTZMMzDdKhmkZMECCzk57`
- EU: `MEUGGrYPxKk17hCr7wpT6s8dtNokZj5U2L57vjYMS8e`
- US: `MUS3hc9TCw4cGC12vHNoYcCGzJG1txjgQLZWVoeNHNd`
- TEE: `MTEWGuqxUpYZGFJQcp8tLN7x5v9BSeoFHYWQQ3n3xzo`

## Client flow (verbatim pattern from official quickstart)

1. Two `AnchorProvider`s: base (`https://api.devnet.solana.com`) and ER
   (`https://devnet-as.magicblock.app/`).
2. Initialize on base: `program.methods.initialize().accounts(...)`.
3. Delegate on base: `program.methods.delegate().accounts({ payer, pda }).remainingAccounts([{ pubkey: ER_VALIDATOR, isSigner: false, isWritable: false }])`.
4. Tap/increment on ER: build tx, set `feePayer` + `recentBlockhash` from the
   ER connection, sign with the ER provider wallet, `sendAndConfirm` on the ER
   provider.
5. Undelegate on ER: `program.methods.undelegate().accounts({ payer: erWallet.publicKey })`
   with feePayer/recentBlockhash from ER; the `#[ephemeral]` callback commits
   state back to base on finalization. (Our program names this instruction
   `commit_and_undelegate` and uses `MagicIntentBundleBuilder` directly.)

## Honest caveats recorded during research

- The Rust program is written to the official API and **passes `cargo check`
  and `cargo build`** (Rust was installed time-boxed). It was **not deployed**
  because Anchor/Solana CLI are absent. See `TOOLCHAIN.md`.
- Price is NOT read on-chain in this MVP; `settle(end_price)` takes the price
  from a client/oracle. The demo uses a public REST API with a labelled
  simulated fallback. Integrating a real on-chain oracle (e.g. Pyth Push) is
  left as a documented limitation.
