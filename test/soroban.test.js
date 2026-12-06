import test from 'node:test';
import assert from 'node:assert/strict';
import { Account, Keypair, StrKey, TransactionBuilder } from '@stellar/stellar-sdk';
import { createTestnetDeployment, NATIVE_XLM_SAC } from '../src/testnet-config.js';
import { createRoundClient } from '../src/round-client.js';
import { createSorobanContract } from '../src/contract.js';

const sponsor = Keypair.random().publicKey();
const player = Keypair.random().publicKey();
const contractId = StrKey.encodeContract(Uint8Array.from({ length: 32 }, (_, index) => index + 1));
const assetId = NATIVE_XLM_SAC;
const config = createTestnetDeployment({ contractId, sponsor, assetId, prize: '1234567', entryStake: '5000000', verified: true });

function fixture(overrides = {}) {
  const calls = [];
  const dependencies = {
    config,
    async read(method, args) { calls.push(['read', method, args]); return method === 'balance' ? { available: 9n, reserved: 2n, pending: 1n, token_balance: 12n } : null; },
    async build(method, args, account) { calls.push(['build', method, args, account]); return { xdr: 'xdr', hash: 'h1', method }; },
    async simulate(tx) { calls.push(['simulate', tx.method]); return { ok: true }; },
    async sign(tx, account) { calls.push(['sign', tx.method, account]); return { hash: tx.hash, signed: true }; },
    async submit(tx) { calls.push(['submit', tx.hash]); return { status: 'PENDING' }; },
    async getTransaction(hash) { calls.push(['get', hash]); return { status: 'SUCCESS', hash, result: 'confirmed' }; },
    ...overrides,
  };
  return { client: createRoundClient(dependencies), calls };
}

test('builds a canonical contract operation and simulates through an injected offline RPC', async () => {
  const calls = [];
  const rpc = {
    async getAccount(address) { calls.push(['account', address]); return new Account(address, '1'); },
    async getLatestLedger() { return { sequence: 100 }; },
    async simulateTransaction(tx) { calls.push(['simulate', tx]); return { result: { retval: null } }; },
  };
  const soroban = createSorobanContract({ config, server: rpc });
  const prepared = await soroban.build('fund', [sponsor, '1234567'], sponsor);
  const parsed = TransactionBuilder.fromXDR(prepared.xdr, config.networkPassphrase);
  assert.match(prepared.hash, /^[a-f0-9]{64}$/);
  assert.equal(parsed.source, sponsor);
  assert.equal(calls[0][0], 'account');
  assert.equal(calls[0][1], sponsor);
  assert.deepEqual(await soroban.simulate(prepared), { ok: true, result: { result: { retval: null } } });
  const approval = await soroban.build('approve', [sponsor, '1234567'], sponsor);
  assert.equal(TransactionBuilder.fromXDR(approval.xdr, config.networkPassphrase).source, sponsor);
  assert.equal(calls.find(call => call[0] === 'account')[1], sponsor);
  await assert.rejects(soroban.build('withdraw_available', [sponsor, '1'], sponsor), /no permitido/i);
});

test('reads balance and result without signing; exposes exact integer balances', async () => {
  const { client, calls } = fixture();
  assert.deepEqual(await client.balance(), { available: 9n, reserved: 2n, pending: 1n, token_balance: 12n });
  assert.equal(await client.round(1000000), null);
  assert.equal(calls.some(call => call[0] === 'sign' || call[0] === 'submit'), false);
});

test('uses only fixed contract methods and canonical action arguments', async () => {
  const { client, calls } = fixture();
  const deadline = Math.floor(Date.now() / 1000) + 60;
  const opened = await client.send({ type: 'openRound', catalogId: 30, invited: player, deadline }, sponsor);
  assert.equal(opened.status, 'confirmed');
  const build = calls.find(call => call[0] === 'build');
  assert.equal(build[1], 'open_round');
  assert.deepEqual(build[2].map(value => String(value)), [sponsor, '30', player, String(deadline)]);
  await assert.rejects(client.send({ type: 'submit', roundId: 42, invited: player, position: 3 }, player), /posición/i);
  await assert.rejects(client.send({ type: 'invoke', method: 'withdraw_available', args: [] }, sponsor), /acción.*permitida/i);
  assert.equal(calls.filter(call => call[0] === 'submit').length, 1);
});

test('submits another invited player attempt after a loss', async () => {
  const { client, calls } = fixture({ async read(method) { return method === 'round_result' ? { id: 42, invited: player, status: ['Lost'], deadline: Math.floor(Date.now() / 1000) + 60 } : {}; } });
  assert.equal((await client.send({ type: 'submit', roundId: 42, invited: player, position: 0 }, player)).status, 'confirmed');
  assert.equal((await client.send({ type: 'submit', roundId: 42, invited: player, position: 1 }, player)).status, 'confirmed');
  assert.equal(calls.filter(call => call[0] === 'submit').length, 2);
});

test('binds sponsor/player authorization to explicit deployment and round identity', async () => {
  const { client, calls } = fixture({ async read(method) { return method === 'round_result' ? { id: 42, invited: player, status: 'Open', deadline: Math.floor(Date.now() / 1000) + 60 } : {}; } });
  await assert.rejects(client.send({ type: 'fund' }, player), /sponsor/i);
  await assert.rejects(client.send({ type: 'submit', roundId: 42, invited: player, position: 0 }, sponsor), /coincidir/i);
  assert.equal(calls.some(call => call[0] === 'sign'), false);
});
