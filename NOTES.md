# Research Notes — Macro Event Radar

Research date: **2026-12-19**. Sources: npm registry (`npm view`), installed package type definitions in `node_modules/` (read directly), Coinbase CDP x402 docs (`docs.cdp.coinbase.com/x402/...`), and the Blockchain IQ catalog (`https://www.blockchainiq.co/api/x402/v1`).

Everything below was verified against the installed packages after `npm install`; where the upstream docs were ambiguous, the *installed source* was treated as authoritative and wrapped in an adapter (`src/x402-adapter.js`).

## x402 client packages

The ecosystem has two generations. This project uses the **v2 scoped packages**, because the Blockchain IQ catalog declares `x402Version: 2`.

| Package | Version (verified) | Role |
| --- | --- | --- |
| `@x402/fetch` | `2.34.0` | Exports `wrapFetchWithPayment`, `x402Client`, `x402HTTPClient` |
| `@x402/core` | `2.34.0` | Types, `PaymentPolicy`, header codecs (`@x402/core/http`) |
| `@x402/evm` | `2.34.0` | `registerExactEvmScheme` from `@x402/evm/exact/client` |
| `viem` | `2.58.14` | `privateKeyToAccount` from `viem/accounts` |

Legacy `x402-fetch` is still on npm at `1.2.0` (v1 protocol). Not used here.

### Verified usage (from installed `node_modules/@x402/fetch/dist/esm/index.d.mts`)

```js
import { wrapFetchWithPayment, x402Client } from '@x402/fetch';
import { registerExactEvmScheme } from '@x402/evm/exact/client';
import { privateKeyToAccount } from 'viem/accounts';

const account = privateKeyToAccount('0x...');          // viem account works directly as signer
const client = new x402Client();
registerExactEvmScheme(client, { signer: account, networks: ['eip155:8453'] });
client.registerPolicy(myBudgetPolicy);                  // (version, requirements[]) => requirements[]
const paidFetch = wrapFetchWithPayment(globalThis.fetch, client);
const res = await paidFetch('https://.../calendar');    // 402 -> sign -> retry -> 200, automatic
```

Notes verified in source:
- `wrapFetchWithPayment(fetch, client)` makes the initial request; on HTTP 402 it decodes the `PAYMENT-REQUIRED` header via `x402HTTPClient.getPaymentRequiredResponse`, creates a payment payload with the client, encodes it into the payment header, and retries (with one recovery retry on a repeated 402).
- The `PAYMENT-REQUIRED` header is `base64url(JSON.stringify(PaymentRequired))` (`encodePaymentRequiredHeader` / `decodePaymentRequiredHeader` in `@x402/core/http`).
- A `PaymentPolicy` is `(x402Version, PaymentRequirements[]) => PaymentRequirements[]`. Returning `[]` makes `createPaymentPayload` throw `All payment requirements were filtered out by policies...`, which is the hook used for the budget cap.
- v2 `PaymentRequirements` fields: `scheme`, `network`, `asset`, `amount` (atomic units, string), `payTo`, `maxTimeoutSeconds`, `extra`. `extra.name` and `extra.version` are required for the EIP-3009 EIP-712 domain.
- Base mainnet USDC: `0x833589fcd6edb6e08f4c7c32d4f71b54bda02913`, 6 decimals (confirmed both by the catalog and by the `@x402/core` `parsePrice("$0.10", "eip155:8453") => 100000` doc example).

Uncertain/volatile parts are isolated in `src/x402-adapter.js`; the rest of the app never imports `@x402/*` or `viem`.

## Vercel AI SDK

| Package | Version (verified) |
| --- | --- |
| `ai` | `7.1.15` |
| `@ai-sdk/gateway` | `4.0.176` (re-exported as `gateway` from `ai`) |
| `@ai-sdk/openai` | `4.0.141` |
| `zod` | `4.6.7` |

Verified runtime exports from `ai`: `tool`, `generateText`, `stepCountIs`, `gateway`.

```js
import { tool, generateText, stepCountIs } from 'ai';
import { z } from 'zod';

const t = tool({
  description: '...',
  inputSchema: z.object({ n: z.number() }),   // v5+ name; older `parameters` is not used
  execute: async ({ n }) => n * 2,
});
await t.execute({ n: 21 });                   // verified: 42

// Optional LLM enhancement only (never required):
const result = await generateText({
  model: gateway('openai/gpt-4o-mini'),       // or openai('gpt-4o-mini')
  prompt: '...',
  tools: { t },
  stopWhen: stepCountIs(5),
});
```

The tools are ordinary `tool()` objects; their `execute` functions are also called directly by the CLI with no model configured, so the whole pipeline works offline and keyless.

## Blockchain IQ API facts (from the catalog)

- Base URL: `https://www.blockchainiq.co`
- `GET /api/x402/v1/sample` — free. Response envelope: `{ source, disclaimer, terms, note, credit, data: { chain, dashboardSlug, title, asOf, transactions, activeAddresses, fees, refreshedAt } }`. Each metric is `{ value, unit, basis }`.
- `GET /api/x402/v1/calendar` — `$0.03`. `{ count, data: [{ id, date, time, category, region, title, detail, importance (1-3), firm, source, sourceUrl, updatedAt }] }`. `time` is US Eastern `HH:MM` or null; categories: Macro / Monetary / Treasury / Regulatory / Crypto.
- `GET /api/x402/v1/macro` — `$0.05`. `{ count, data: [{ seriesId, label, category, value, unit, asOf, priorValue, priorAsOf, position, refreshedAt }] }`.
- `GET /api/x402/v1/dashboards/{slug}/{panel}` — `$0.03` (per task scope; not implemented as a tool here).
- Payment network `eip155:8453`, asset USDC.

The catalog confirms the documented flow: call a paid resource, receive HTTP 402 with the amount in `PAYMENT-REQUIRED`, pay with an x402 client, retry.
