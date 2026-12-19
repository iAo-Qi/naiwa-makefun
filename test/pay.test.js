import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  encodePaymentRequiredHeader,
  BASE_USDC,
  POLYGON_USDC,
  POLYGON_NETWORK,
  BASE_NETWORK,
  networksFromEnv,
  atomicToUsd,
  budgetPolicy,
} from '../src/x402-adapter.js';
import {
  paidGetJson,
  getPrivateKey,
  MissingPrivateKeyError,
  BudgetExceededError,
  NetworkError,
  HttpError,
} from '../src/pay.js';

const TEST_KEY = `0x${'11'.repeat(32)}`;
const PAY_TO = '0x617dA9383fbA67e86137BC4924b8b7E400fB7C9e';
const URL = 'https://www.blockchainiq.co/api/x402/v1/calendar';

function requirement(amount) {
  return {
    x402Version: 2,
    resource: { url: URL, description: 'economic calendar' },
    accepts: [{
      scheme: 'exact',
      network: 'eip155:8453',
      asset: BASE_USDC,
      amount,
      payTo: PAY_TO,
      maxTimeoutSeconds: 60,
      extra: { name: 'USD Coin', version: '2' },
    }],
  };
}

/** Mock fetch: first call 402, second call (with PAYMENT-SIGNATURE) 200. */
function mockPayFetch({ amount = '30000', body, settleHeader } = {}) {
  const calls = [];
  const fetchImpl = async (request) => {
    calls.push(request);
    const paid = request.headers?.has('PAYMENT-SIGNATURE') || false;
    if (!paid) {
      const headers = { 'PAYMENT-REQUIRED': encodePaymentRequiredHeader(requirement(amount)) };
      if (settleHeader) headers['PAYMENT-RESPONSE'] = settleHeader;
      return new Response('', { status: 402, headers });
    }
    return new Response(JSON.stringify(body ?? { count: 1, data: [{ id: 'x' }] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  return { fetchImpl, calls };
}

test('402 flow: first 402 -> signed retry -> 200, body parsed', async () => {
  const { fetchImpl, calls } = mockPayFetch({ body: { count: 2, data: [{ id: 'a' }, { id: 'b' }] } });
  const result = await paidGetJson(URL, {
    env: { EVM_PRIVATE_KEY: TEST_KEY },
    fetchImpl,
  });
  assert.equal(result.count, 2);
  assert.equal(calls.length, 2, 'exactly two HTTP calls');
  assert.ok(!calls[0].headers.has('PAYMENT-SIGNATURE'));
  assert.ok(calls[1].headers.has('PAYMENT-SIGNATURE'), 'retry carries payment header');
});

test('budget cap: over-limit price is rejected before payment', async () => {
  const { fetchImpl, calls } = mockPayFetch({ amount: '30000' }); // $0.03
  await assert.rejects(
    paidGetJson(URL, {
      env: { EVM_PRIVATE_KEY: TEST_KEY },
      fetchImpl,
      maxPriceUsd: 0.01,
    }),
    (error) => {
      assert.ok(error instanceof BudgetExceededError);
      assert.equal(error.priceUsd, 0.03);
      return true;
    }
  );
  // The wrapped fetch still made the first 402 probe, but never a paid retry.
  assert.equal(calls.length, 1);
});

test('no private key: clear error, no HTTP call', async () => {
  let called = false;
  const fetchImpl = async () => { called = true; };
  await assert.rejects(
    paidGetJson(URL, { env: {}, fetchImpl }),
    (error) => {
      assert.ok(error instanceof MissingPrivateKeyError);
      assert.match(error.message, /EVM_PRIVATE_KEY/);
      return true;
    }
  );
  assert.equal(called, false);
});

test('network error: classified and retried up to the bound', async () => {
  let attempts = 0;
  const fetchImpl = async () => {
    attempts += 1;
    throw new TypeError('fetch failed');
  };
  await assert.rejects(
    paidGetJson(URL, {
      env: { EVM_PRIVATE_KEY: TEST_KEY },
      fetchImpl,
      retries: 1,
    }),
    NetworkError
  );
  assert.equal(attempts, 2, 'initial attempt + 1 retry');
});

test('non-200: classified as HttpError, no retry', async () => {
  let attempts = 0;
  const fetchImpl = async () => {
    attempts += 1;
    return new Response('{"error":"bad"}', { status: 500, headers: { 'content-type': 'application/json' } });
  };
  await assert.rejects(
    paidGetJson(URL, {
      env: { EVM_PRIVATE_KEY: TEST_KEY },
      fetchImpl,
    }),
    (error) => {
      assert.ok(error instanceof HttpError);
      assert.equal(error.status, 500);
      return true;
    }
  );
  assert.equal(attempts, 1);
});

test('atomicToUsd and budgetPolicy use USDC 6-decimal math', () => {
  assert.equal(atomicToUsd('30000', BASE_USDC), 0.03);
  assert.equal(atomicToUsd('50000', BASE_USDC.toUpperCase()), 0.05);
  assert.equal(atomicToUsd('100', '0xunknown'), null);
  const observed = {};
  const policy = budgetPolicy(0.04, observed);
  const reqs = [
    { amount: '30000', asset: BASE_USDC },
    { amount: '50000', asset: BASE_USDC },
  ];
  assert.deepEqual(policy(2, reqs), [reqs[0]]);
  assert.equal(observed.priceUsd, 0.03);
});

test('getPrivateKey trims whitespace from env', () => {
  assert.equal(getPrivateKey({ EVM_PRIVATE_KEY: `  ${TEST_KEY}  ` }), TEST_KEY);
  assert.equal(getPrivateKey({ EVM_PRIVATE_KEY: '   ' }), null);
});

test('polygon rail: native USDC priced, preferred over Base, env selectable', () => {
  assert.equal(atomicToUsd('30000', POLYGON_USDC), 0.03);
  assert.deepEqual(networksFromEnv({}), [POLYGON_NETWORK, BASE_NETWORK]);
  assert.deepEqual(networksFromEnv({ X402_NETWORK: 'polygon' }), [POLYGON_NETWORK]);
  assert.deepEqual(networksFromEnv({ X402_NETWORK: 'base' }), [BASE_NETWORK]);
  assert.throws(() => networksFromEnv({ X402_NETWORK: 'solana' }));
  const policy = budgetPolicy(0.10, {});
  const reqs = [
    { network: BASE_NETWORK, asset: BASE_USDC, amount: '30000' },
    { network: POLYGON_NETWORK, asset: POLYGON_USDC, amount: '30000' },
  ];
  const kept = policy(2, reqs);
  assert.equal(kept[0].network, POLYGON_NETWORK);
});

test('402 flow on Polygon rail: signed retry -> 200', async () => {
  const req = requirement('30000');
  req.accepts[0].network = POLYGON_NETWORK;
  req.accepts[0].asset = POLYGON_USDC;
  let calls = 0;
  const fetchImpl = async (request) => {
    calls += 1;
    if (!request.headers?.has('PAYMENT-SIGNATURE')) {
      return new Response('', { status: 402, headers: { 'PAYMENT-REQUIRED': encodePaymentRequiredHeader(req) } });
    }
    return new Response(JSON.stringify({ count: 1, data: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const result = await paidGetJson(URL, { env: { EVM_PRIVATE_KEY: TEST_KEY, X402_NETWORK: 'polygon' }, fetchImpl });
  assert.equal(result.count, 1);
  assert.equal(calls, 2);
});
