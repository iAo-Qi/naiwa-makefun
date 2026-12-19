# Toolchain installation attempt (time-boxed)

Goal: verify the Anchor program and TypeScript client without a long, open-ended
toolchain install. Environment started with **no Rust / Anchor / Solana CLI**.

## Result: partial success

| Step | Limit | Result |
| --- | --- | --- |
| Rust `1.89.0` via rustup (`--profile minimal`) | 90 s | **Success** (exit 0) |
| `anchor-lang` + `ephemeral-rollups-sdk` resolve | 240 s | **Success** after fixing version pins |
| `cargo check` | 240 s | **Success** (14 benign macro-cfg warnings) |
| `cargo build` | 240 s | **Success** (dev profile, ~61 s) |
| `npm install` in `client/` | 150 s | **Success** (99 packages) |
| `npx tsc --noEmit` | 120 s | **Success** after adding a typed IDL account accessor |
| Anchor CLI / Solana CLI install | — | **Not attempted** (long source build; out of scope) |
| `anchor build` / `anchor deploy` / devnet run | — | **Not done** (no CLI, no funded devnet keypair) |

## Real issues found and fixed during compilation

1. **Wrong anchor version.** Initial `anchor-lang = "0.30.1"` conflicted with
   `ephemeral-rollups-sdk 0.18.0` (`zeroize` version conflict via
   `solana-program 1.17.3` vs `solana-address 2.10`). The SDK's `anchor` feature
   maps to `anchor-modern` → `anchor-lang-current` (anchor-lang 1.x). Fixed by
   pinning `anchor-lang = { version = "1.0.3", features = ["init-if-needed"] }`
   (Cargo resolves to 1.2.2).
2. **`init_if_needed` feature** must be enabled explicitly on `anchor-lang`.
3. **`delegate_arena` seeds.** The `#[delegate]` context holds a raw
   `AccountInfo`, so `round_id` cannot be read from it. Added `round_id: u64`
   as an instruction argument (IDL and client updated).
4. **Client IDL typing.** The hand-written IDL is cast to generic `Idl`, so
   `program.account.arena` is untyped. Added a small typed `arenaAccount`
   accessor in `client/src/program.ts`.

## What this does NOT prove

- `cargo build` produced a host `cdylib`, **not** an SBF/BPF `.so`. Deploying
  needs `anchor build` with the Solana SBF toolchain.
- No on-chain program logic was executed; no devnet transactions were sent.
- The hand-written IDL still omits the delegation accounts injected by
  `#[delegate]`; regenerate it with `anchor build` before live use.

No mainnet interaction, no real funds, and no private key was printed or stored.
