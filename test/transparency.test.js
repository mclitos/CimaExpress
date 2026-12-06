import test from 'node:test';
import assert from 'node:assert/strict';
import { mapMovements } from '../src/transparency.js';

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

test('maps confirmed XLM transfers and contract events to ordered movements', () => {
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
    { kind: 'entry in', amount: '5000000', amountXlm: '0,5', roundId: 1_000_002 },
    { kind: 'prize out', amount: '50000000', amountXlm: '5', roundId: 1_000_001 },
    { kind: 'funding in', amount: '200000000', amountXlm: '20', roundId: null },
    { kind: 'withdrawal out', amount: '25000000', amountXlm: '2,5', roundId: null },
  ]);
  assert.equal(rows[0].href, `https://stellar.expert/explorer/testnet/tx/${hash}`);
  assert.deepEqual(rows.map(row => row.ledger), [110, 109, 108, 107]);
});

test('ignores unknown events and unrelated transfers', () => {
  const rows = mapMovements([
    contractEvent('f'.repeat(64), 'mystery', 12, {}, 100),
    transfer('g'.repeat(64), 'GOTHER', 'GRECIPIENT', 10, 99),
  ], { contractId: contract });
  assert.deepEqual(rows, []);
});
