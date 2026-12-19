# Macro Event Radar

An AI-agent toolset built on the [Blockchain IQ x402 API](https://www.blockchainiq.co/api/x402/v1) and the Vercel AI SDK. It is **not** a pass-through proxy: every paid response is processed locally into something useful —

- `getEconomicCalendar` — fetches the paid 90-day calendar, filters by importance / category / region, computes days-until, builds 7- and 14-day high-importance watchlists, a reminder timetable, and RFC 5545 **ICS** text.
- `getMacroSnapshot` — fetches the paid macro snapshot, computes value-vs-priorValue change rate and direction, groups by category, and flags significant moves.
- `getFreeSample` — verifies the integration against the free endpoint (no key, no payment).
- `brief` — combines calendar + macro into a structured JSON briefing plus a human-readable summary. Works fully offline/keyless; an LLM summary is an optional enhancement.

Each tool is a Vercel AI SDK `tool()` with a zod `inputSchema`, and can also be called directly by the CLI with no model configured.

## Install

```bash
git clone -b blockchainiq-entry https://github.com/iAo-Qi/naiwa-makefun.git blockchainiq-entry
cd blockchainiq-entry
npm install
```

Requires Node.js >= 20.

## Configure the signing key (only for paid calls)

The free `sample` command needs **no** configuration. Paid commands (`calendar`, `macro`, `brief`) need a signing key, read only from the `EVM_PRIVATE_KEY` environment variable:

```bash
export EVM_PRIVATE_KEY=0xYOUR_64_HEX_CHARACTER_KEY
```

Two payment rails are supported; **Polygon is preferred**, Base is the fallback:

| Rail | Network | USDC (native) | Gas token |
|---|---|---|---|
| **Polygon (preferred)** | `eip155:137` | `0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359` | POL |
| Base (fallback) | `eip155:8453` | `0x833589fCD6eDb6E08f4c7C32D4f71b54bda02913` | ETH |

- By default (`X402_NETWORK=auto`) both rails are registered and, when the server offers both, the Polygon requirement is selected first. Force one rail with `X402_NETWORK=polygon` or `X402_NETWORK=base`.
- Fund the wallet on the rail you use: at least **0.10 USDC** for a few calls (calendar `$0.03`, macro `$0.05`, brief = both = `$0.08`), plus a little POL (Polygon) or ETH (Base) for gas. Note: use **native** USDC on Polygon (address above), not bridged USDC.e.
- Optional: `MAX_PRICE_USD` sets the per-payment budget cap (default `0.10`). A request priced above the cap is rejected before any payment is signed.
- Optional: `BLOCKCHAINIQ_BASE_URL` overrides the API base URL (useful for local testing).

Never put the key in a file, source code, or commit. `.env.example` contains placeholders only.

## Run the free sample

```bash
npm run sample
# or
node src/cli.js sample --format text
```

This calls `GET /api/x402/v1/sample` and prints the parsed Bitcoin network activity. No private key required.

## Run paid calls

```bash
npm run calendar -- --min-importance 2 --within-days 14 --list-days 7 --ics
npm run macro -- --threshold-pct 5
npm run brief -- --format text
```

`brief` combines calendar + macro. Without `AI_GATEWAY_API_KEY` or `OPENAI_API_KEY` it produces the complete structured brief locally and prints a note that the LLM summary is disabled. With either key set, it adds an `llm` field (or prints an LLM summary in `--format text`); if the LLM call fails, it degrades gracefully to the local summary.

All commands accept `--format json|text` (default `json`). Machine-readable JSON goes to stdout; human-readable summaries and notes go to stderr.

> **Note on latency:** the x402 facilitator can be slow to settle — the server advertises `maxTimeoutSeconds: 300`, and a paid call may take well over a minute to return even though payment settles on-chain sooner. The client waits up to 90s and never auto-retries a paid request (to avoid double payment). If a call times out, check the transaction on-chain before re-running.

Built with AI assistance (code generation and review); entry for the Blockchain IQ Happy Holidays Build Contest, Vercel AI SDK slot.

## Run tests

```bash
npm test
```

Tests use `node:test` and a mocked `fetch`. They cover the full 402 → pay → retry → 200 flow on both Polygon (preferred) and Base rails, rail selection via `X402_NETWORK`, budget-cap rejection, missing-key handling, network/non-200 classification, calendar filtering and ICS generation, macro anomaly detection, sample parsing via a fixture, and keyless brief generation.

## Architecture

```
src/
  cli.js            CLI entry: sample | calendar | macro | brief
  api.js            Endpoint clients; base URL from env; sample parser
  tools.js          Vercel AI SDK tool() wrappers (zod inputSchema)
  brief.js          Structured brief + human summary + optional LLM enhancement
  calendar.js       Pure local calendar processing + ICS generation
  macro.js          Pure local anomaly detection
  pay.js            Credential sourcing, budget guard, error classification, retry
  x402-adapter.js   ONLY module importing @x402/* and viem (isolates volatile APIs)
test/               node:test suites + fixtures
```

Flow: `cli.js` → `tools.js` → `api.js` → `pay.js` → `x402-adapter.js`. The adapter owns all x402/viem specifics; swapping the upstream packages only touches that file. Processing modules (`calendar.js`, `macro.js`) are pure and independently testable.

## Security

- The private key is read **only** from `EVM_PRIVATE_KEY` and is never printed, logged, or written to disk.
- A per-payment budget cap (`MAX_PRICE_USD`, default 0.10) rejects over-priced requests before signing.
- Missing-key, network, non-200, and payment errors are classified explicitly; no raw stack traces are shown for expected failures.
- The LLM enhancement is opt-in via an API key; no data is sent to any model unless you set one.
- `.gitignore` excludes `node_modules`, `.env`, and `*.key`.

Market data and analysis, not investment advice.

## License

MIT — see [LICENSE](LICENSE).
