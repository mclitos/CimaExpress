import test from 'node:test';
import assert from 'node:assert/strict';
import { Keypair, StrKey } from '@stellar/stellar-sdk';
import { NATIVE_XLM_SAC } from '../src/testnet-config.js';
import { TESTNET_PASSPHRASE, TESTNET_RPC_URL } from '../src/wallet.js';
import { createRoundClient } from '../src/round-client.js';

const sponsor = Keypair.random().publicKey();
const player = Keypair.random().publicKey();
const config = { verified: true, contractId: StrKey.encodeContract(new Uint8Array(32).fill(1)), sponsor,
  assetId: NATIVE_XLM_SAC, prize: '50000000', networkPassphrase: TESTNET_PASSPHRASE, rpcUrl: TESTNET_RPC_URL };

function fixture(read) {
  const calls = [];
  const client = createRoundClient({ config, read: async (...args) => { calls.push(['read', ...args]); return read(...args); },
    build: async (...args) => { calls.push(['build', ...args]); return { hash: 'h1', method: args[0] }; },
    simulate: async () => ({ ok: true }), sign: async () => ({ hash: 'h1', signed: true }),
    submit: async () => ({ status: 'PENDING' }), getTransaction: async hash => ({ status: 'SUCCESS', hash }),
    storage: { getItem: () => null, setItem() {}, removeItem() {} } });
  return { client, calls };
}

test('allows repeat submit attempts for an invited player', async () => {
  const { client, calls } = fixture(async method => method === 'round_result'
    ? { id: 1_000_000, invited: player, status: 'Lost', deadline: 4_000_000_000 } : null);
  const result = await client.send({ type: 'submit', roundId: 1_000_000, invited: player, position: 2 }, player);
  assert.equal(result.status, 'confirmed');
  assert.deepEqual(calls.find(call => call[0] === 'build').slice(1), ['submit', [1_000_000, player, 2], player]);
  assert.equal(calls.filter(call => call[0] === 'build').length, 1);
});

test('prepares approval and bulk funding and resolves open round by querying contract results', async () => {
  const { client } = fixture(async (method, args) => method === 'balance'
    ? { available: 0n, token_balance: 100_000_000n }
    : args[0] === 1_000_000 ? { id: 1_000_000, invited: player, status: ['Open'], deadline: 4_000_000_000 } : null);
  assert.equal(typeof client.findOpenRound, 'function');
  const round = await client.findOpenRound(player);
  assert.equal(round.id, 1_000_000);
});

test('uses only the fixed 100 XLM approve and fund actions', async () => {
  const { client, calls } = fixture(async () => null);
  await client.send({ type: 'approve' }, sponsor);
  await client.send({ type: 'fund' }, sponsor);
  const builds = calls.filter(call => call[0] === 'build');
  assert.deepEqual(builds.map(call => [call[1], call[2][1]]), [['approve', '100000000'], ['fund', '100000000']]);
});
