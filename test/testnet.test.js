import test from 'node:test';
import assert from 'node:assert/strict';
import { TESTNET_PASSPHRASE, TESTNET_RPC_URL } from '../src/wallet.js';
import { createTestnetTransactions, PendingTransaction } from '../src/testnet.js';

function harness(overrides = {}) {
  const calls = [];
  const dependencies = {
    config: { networkPassphrase: TESTNET_PASSPHRASE, rpcUrl: TESTNET_RPC_URL, contractId: 'contract-current' },
    async build() { return { xdr: 'unsigned', hash: 'tx-hash' }; },
    async simulate() { return { ok: true }; },
    async sign() { return { hash: 'tx-hash', signed: true }; },
    async submit() { return { status: 'PENDING', hash: 'tx-hash' }; },
    async getTransaction(hash) { return { status: 'SUCCESS', hash }; },
    ...overrides,
  };
  for (const name of ['build', 'simulate', 'sign', 'submit', 'getTransaction']) {
    const fn = dependencies[name];
    dependencies[name] = async (...args) => { calls.push([name, ...args]); return fn(...args); };
  }
  return { client: createTestnetTransactions(dependencies), calls };
}

test('builds and simulates under trusted Testnet configuration; signing happens only on explicit send', async () => {
  const { client, calls } = harness();
  const prepared = await client.simulate({ type: 'start', args: [] });
  assert.equal(prepared.hash, 'tx-hash');
  assert.deepEqual(calls.map(call => call[0]), ['build', 'simulate']);
  assert.equal(calls[0][2].networkPassphrase, TESTNET_PASSPHRASE);
  assert.deepEqual((await client.send({ type: 'start', args: [] }, async () => 'account')).status, 'confirmed');
  assert.deepEqual(calls.map(call => call[0]), ['build', 'simulate', 'build', 'simulate', 'sign', 'submit', 'getTransaction']);
});

test('rejects non-Testnet config and failed simulation before requesting a signature or submitting', async () => {
  assert.throws(() => harness({ config: { networkPassphrase: 'unknown', rpcUrl: TESTNET_RPC_URL } }), /Testnet/);
  let signs = 0;
  const failed = harness({ async simulate() { return { ok: false }; } });
  await assert.rejects(failed.client.send({ type: 'start' }, async () => { signs++; }), /simulación/);
  assert.equal(signs, 0);
  assert.equal(failed.calls.some(call => call[0] === 'submit'), false);
});

test('rejects signed output for a different transaction without submitting', async () => {
  const { client, calls } = harness({ async sign() { return { hash: 'different-hash' }; } });
  await assert.rejects(client.send({ type: 'advance' }, async () => 'account'), /transacción preparada/);
  assert.equal(calls.some(call => call[0] === 'submit'), false);
});

test('ambiguous submission preserves hash and requires confirmation before any retry', async () => {
  const { client, calls } = harness({ async submit() { throw new Error('network timeout'); }, async getTransaction() { return { status: 'NOT_FOUND' }; } });
  await assert.rejects(client.send({ type: 'start' }, async () => 'account'), error => {
    assert.ok(error instanceof PendingTransaction);
    assert.equal(error.hash, 'tx-hash');
    return true;
  });
  await assert.rejects(client.send({ type: 'start' }, async () => 'account'), error => error instanceof PendingTransaction && error.hash === 'tx-hash');
  assert.equal(calls.filter(call => call[0] === 'submit').length, 1);
  await assert.rejects(client.confirm(), error => error instanceof PendingTransaction && error.hash === 'tx-hash');
  assert.equal(calls.filter(call => call[0] === 'getTransaction').length, 1);
  assert.equal(calls.filter(call => call[0] === 'submit').length, 1);
});

test('serializes concurrent sends so an in-flight action cannot be submitted twice', async () => {
  let beginBuild;
  let releaseBuild;
  const started = new Promise(resolve => { beginBuild = resolve; });
  const blocked = new Promise(resolve => { releaseBuild = resolve; });
  const { client, calls } = harness({ async build() { beginBuild(); await blocked; return { xdr: 'unsigned', hash: 'tx-hash' }; } });
  const first = client.send({ type: 'start' }, async () => 'account');
  await started;
  const second = assert.rejects(client.send({ type: 'start' }, async () => 'account'), /operación.*curso/i);
  releaseBuild();
  const [firstResult, secondResult] = await Promise.allSettled([first, second]);
  assert.equal(firstResult.status, 'fulfilled');
  if (secondResult.status === 'rejected') throw secondResult.reason;
  assert.equal(calls.filter(call => call[0] === 'submit').length, 1);
  assert.equal(calls.filter(call => call[0] === 'sign').length, 1);
});

test('polls a PENDING submission until the same hash confirms', async () => {
  let reads = 0;
  const { client, calls } = harness({
    async getTransaction(hash) { reads++; return reads < 3 ? { status: 'NOT_FOUND', hash } : { status: 'SUCCESS', hash }; },
    pollDelay: async () => {},
  });
  const result = await client.send({ type: 'start' }, 'account');
  assert.equal(result.status, 'confirmed');
  assert.equal(reads, 3);
  assert.equal(calls.filter(call => call[0] === 'submit').length, 1);
});

test('FAILED clears the persisted pending entry and includes its hash', async () => {
  const data = new Map();
  const storage = { getItem(key) { return data.get(key) ?? null; }, setItem(key, value) { data.set(key, value); }, removeItem(key) { data.delete(key); } };
  const { client } = harness({ storage, async getTransaction(hash) { return { status: 'FAILED', hash }; } });
  await assert.rejects(client.send({ type: 'start' }, 'account'), error => /tx-hash/.test(error.message) && /rechazó/.test(error.message));
  assert.equal(data.has('cimaexpress:testnet:pending:contract-current'), false);
});

test('discard requires NOT_FOUND and an expired stored attempt', async () => {
  const data = new Map([['cimaexpress:testnet:pending:contract-current', JSON.stringify({ hash: 'tx-hash', expiresAt: 1000, contractId: 'contract-current', method: 'start' })]]);
  const storage = { getItem(key) { return data.get(key) ?? null; }, setItem(key, value) { data.set(key, value); }, removeItem(key) { data.delete(key); } };
  const { client } = harness({ storage, now: () => 2000, async getTransaction(hash) { return { status: 'NOT_FOUND', hash }; } });
  assert.deepEqual(client.pending(), { hash: 'tx-hash', expiresAt: 1000, contractId: 'contract-current', method: 'start' });
  assert.deepEqual(await client.checkPending(), { status: 'not_found', hash: 'tx-hash' });
  assert.deepEqual(await client.discardStalePending(), { status: 'discarded', hash: 'tx-hash' });
  assert.equal(data.has('cimaexpress:testnet:pending:contract-current'), false);
});

test('a pending hash for another contract is exposed as stale and can be explicitly forgotten', async () => {
  const previousKey = 'cimaexpress:testnet:pending:contract-old';
  const data = new Map([[previousKey, JSON.stringify({ hash: 'old-hash', expiresAt: 9000, contractId: 'contract-old', method: 'approve' })]]);
  const storage = {
    get length() { return data.size; },
    key(index) { return [...data.keys()][index] ?? null; },
    getItem(key) { return data.get(key) ?? null; },
    setItem(key, value) { data.set(key, value); },
    removeItem(key) { data.delete(key); },
  };
  const { client, calls } = harness({ config: { networkPassphrase: TESTNET_PASSPHRASE, rpcUrl: TESTNET_RPC_URL, contractId: 'contract-current' }, storage });
  assert.deepEqual(client.pending(), { hash: 'old-hash', expiresAt: 9000, contractId: 'contract-old', method: 'approve', stale: true });
  await assert.rejects(client.checkPending(), /otro contrato|no se puede confirmar/i);
  assert.deepEqual(client.forgetStalePending(), { status: 'forgotten', hash: 'old-hash' });
  assert.equal(data.has(previousKey), false);
  assert.equal(calls.some(call => call[0] === 'getTransaction'), false);
});

test('broadcast transport error is preserved in the pending message', async () => {
  const { client } = harness({ async submit() { throw new Error('RPC broadcast: ledger is full'); } });
  await assert.rejects(client.send({ type: 'start' }, 'account'), error => /RPC broadcast: ledger is full/.test(error.message) && /tx-hash/.test(error.message));
});

test('confirmed and failed statuses resolve only for the original hash', async () => {
  const confirmed = harness({ async getTransaction(hash) { assert.equal(hash, 'tx-hash'); return { status: 'SUCCESS', hash }; } });
  assert.deepEqual(await confirmed.client.send({ type: 'start' }, async () => 'account'), { status: 'confirmed', hash: 'tx-hash', result: { status: 'SUCCESS', hash: 'tx-hash' } });
  const failed = harness({ async submit() { return { status: 'ERROR' }; } });
  await assert.rejects(failed.client.send({ type: 'start' }, async () => 'account'), /rechazó/);
  assert.equal(failed.calls.filter(call => call[0] === 'submit').length, 1);
});

test('persists pending transaction hash and expiry metadata across adapter reloads', async () => {
  const data = new Map();
  const storage = { getItem(key) { return data.get(key) ?? null; }, setItem(key, value) { data.set(key, value); } };
  const { client } = harness({ storage, now: () => 1000, async submit() { throw new Error('timeout'); } });
  await assert.rejects(client.send({ type: 'fund' }, 'account'), PendingTransaction);
  assert.deepEqual(JSON.parse(data.get('cimaexpress:testnet:pending:contract-current')), { hash: 'tx-hash', expiresAt: 61000, contractId: 'contract-current', method: 'fund' });
  const second = harness({ storage, now: () => 2000, async getTransaction(hash) { return { status: 'NOT_FOUND', hash }; } });
  await assert.rejects(second.client.send({ type: 'fund' }, 'account'), error => error instanceof PendingTransaction && error.hash === 'tx-hash');
  await assert.rejects(second.client.confirm(), error => error instanceof PendingTransaction && error.hash === 'tx-hash');
  assert.equal(second.calls.some(call => call[0] === 'submit'), false);
});
