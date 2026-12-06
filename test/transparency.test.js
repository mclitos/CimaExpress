import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeContractEvent, mapMovements } from '../src/transparency.js';

const contract = 'CCONTRACT';
const hash = 'a'.repeat(64);
const transfer = (txHash, from, to, amount, ledger, operationIndex = 0) => ({
  type: 'sac', name: 'transfer', txHash, ledger, transactionIndex: 0, operationIndex,
  from, to, amount: BigInt(amount),
});
const contractEvent = (txHash, name, roundId, data, ledger) => ({
  type: 'contract', name, txHash, ledger, transactionIndex: 0, operationIndex: 1,
  roundId, data,
});

test('maps every game contract event kind using only its emitted monetary value', () => {
  const events = [
    contractEvent('a'.repeat(64), 'fund', null, { amount: 20_000_000n }, 110),
    contractEvent('b'.repeat(64), 'withdraw', null, { amount: 3_000_000n }, 109),
    contractEvent('c'.repeat(64), 'reserve', 1_000_002, { catalogId: 7, amount: 50_000_000n }, 108),
    contractEvent('d'.repeat(64), 'resolve', 1_000_002, { routeId: 2, winning: true }, 107),
    contractEvent('e'.repeat(64), 'release', 1_000_003, { amount: 50_000_000n }, 106),
    contractEvent('f'.repeat(64), 'expire', 1_000_003, { amount: 50_000_000n }, 105),
  ];
  const rows = mapMovements(events, { contractId: contract });
  assert.deepEqual(rows.map(({ kind, amount, amountXlm, roundId }) => ({ kind, amount, amountXlm, roundId })), [
    { kind: 'funding in', amount: '20000000', amountXlm: '2', roundId: null },
    { kind: 'withdrawal out', amount: '3000000', amountXlm: '0,3', roundId: null },
    { kind: 'reserve', amount: '50000000', amountXlm: '5', roundId: 1_000_002 },
    { kind: 'resolution', amount: null, amountXlm: null, roundId: 1_000_002 },
    { kind: 'release', amount: '50000000', amountXlm: '5', roundId: 1_000_003 },
    { kind: 'expiration', amount: '50000000', amountXlm: '5', roundId: 1_000_003 },
  ]);
  assert.deepEqual(rows.map(row => row.ledger), [110, 109, 108, 107, 106, 105]);
  assert.equal(rows[0].href, `https://stellar.expert/explorer/testnet/tx/${'a'.repeat(64)}`);
});

test('decodes contract event values and round IDs from their topics', () => {
  const fixtures = [
    ['fund', ['fund', 'GSPONSOR'], 20_000_000n, null, { amount: 20_000_000n }],
    ['withdraw', ['withdraw', 'GSPONSOR'], 3_000_000n, null, { amount: 3_000_000n }],
    ['reserve', ['reserve', 1_000_002], [7, 50_000_000n], 1_000_002, { catalogId: 7, amount: 50_000_000n }],
    ['resolve', ['resolve', 1_000_002], [2, true], 1_000_002, { routeId: 2, winning: true }],
    ['release', ['release', 1_000_003], 50_000_000n, 1_000_003, { amount: 50_000_000n }],
    ['expire', ['expire', 1_000_003], 50_000_000n, 1_000_003, { amount: 50_000_000n }],
  ];
  for (const [name, topic, value, roundId, data] of fixtures) {
    assert.deepEqual(decodeContractEvent({ contractId: contract, topic, value }, contract), {
      contractId: contract, topic, value, type: 'contract', name, roundId, data,
    });
  }
});

test('uses contract events without depending on SAC transfers', () => {
  const events = [
    transfer(hash, 'GPLAYER', contract, 5_000_000, 110),
    contractEvent(hash, 'resolve', 1_000_002, { winning: true }, 110),
    transfer('b'.repeat(64), contract, 'GWINNER', 50_000_000, 109),
    contractEvent('b'.repeat(64), 'resolve', 1_000_001, { winning: true }, 109),
    contractEvent('c'.repeat(64), 'fund', null, { amount: 200_000_000 }, 108),
    contractEvent('d'.repeat(64), 'withdraw', null, { amount: 25_000_000 }, 107),
    transfer('e'.repeat(64), contract, 'GOTHER', 7_000_000, 106),
  ];
  const rows = mapMovements(events, { contractId: contract });
  assert.deepEqual(rows.map(({ kind, amount, amountXlm, roundId }) => ({ kind, amount, amountXlm, roundId })), [
    { kind: 'resolution', amount: null, amountXlm: null, roundId: 1_000_002 },
    { kind: 'resolution', amount: null, amountXlm: null, roundId: 1_000_001 },
    { kind: 'funding in', amount: '200000000', amountXlm: '20', roundId: null },
    { kind: 'withdrawal out', amount: '25000000', amountXlm: '2,5', roundId: null },
  ]);
  assert.equal(rows[0].href, `https://stellar.expert/explorer/testnet/tx/${hash}`);
  assert.deepEqual(rows.map(row => row.ledger), [110, 109, 108, 107]);
  assert.ok(rows.every(row => row.href === `https://stellar.expert/explorer/testnet/tx/${row.txHash}`));
});

test('ignores unknown events and unrelated transfers', () => {
  const rows = mapMovements([
    contractEvent('f'.repeat(64), 'mystery', 12, {}, 100),
    transfer('g'.repeat(64), 'GOTHER', 'GRECIPIENT', 10, 99),
  ], { contractId: contract });
  assert.deepEqual(rows, []);
});
