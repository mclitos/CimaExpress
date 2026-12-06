import { Address, Contract, TransactionBuilder, nativeToScVal, scValToNative, rpc } from '@stellar/stellar-sdk';
import { readDeploymentConfig } from './deployment-config.js';
import { NATIVE_XLM_SAC } from './testnet-config.js';
import { TESTNET_PASSPHRASE, TESTNET_RPC_URL } from './wallet.js';

export const LEDGER_WINDOW = 5_000;
const XLM_SCALE = 10_000_000n;
const explorerTx = hash => `https://stellar.expert/explorer/testnet/tx/${hash}`;
const toBigInt = value => typeof value === 'bigint' ? value : BigInt(value);
const formatXlm = value => {
  const amount = toBigInt(value);
  const whole = new Intl.NumberFormat('es-CR').format(amount / XLM_SCALE);
  const fractional = (amount % XLM_SCALE).toString().padStart(7, '0').replace(/0+$/, '');
  return fractional ? `${whole},${fractional}` : whole;
};
const native = value => {
  if (value && typeof value === 'object' && typeof value.switch === 'function') return native(scValToNative(value));
  if (value instanceof Map) return Object.fromEntries([...value].map(([key, val]) => [String(key), native(val)]));
  if (Array.isArray(value)) return value.map(native);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, val]) => [key, native(val)]));
  return value;
};
const mapValues = native;

export function mapMovements(events, { contractId }) {
  const byTx = new Map();
  for (const event of events) {
    if (!event?.txHash || !/^[0-9a-f]{64}$/i.test(event.txHash)) continue;
    const bucket = byTx.get(event.txHash) ?? [];
    bucket.push(event);
    byTx.set(event.txHash, bucket);
  }
  const rows = [];
  const emitted = new Set();
  const add = (event, kind, amount, roundId = null) => {
    let stroops;
    try { stroops = toBigInt(amount); } catch { return; }
    if (stroops <= 0n || emitted.has(`${event.txHash}:${kind}`)) return;
    emitted.add(`${event.txHash}:${kind}`);
    rows.push({
      kind, amount: stroops.toString(), amountXlm: formatXlm(stroops),
      roundId: Number.isSafeInteger(Number(roundId)) && roundId !== null ? Number(roundId) : null,
      ledger: Number(event.ledger) || 0, txHash: event.txHash, href: explorerTx(event.txHash),
      transactionIndex: Number(event.transactionIndex) || 0, operationIndex: Number(event.operationIndex) || 0,
    });
  };
  for (const event of events) {
    const related = byTx.get(event.txHash) ?? [];
    if (event.type === 'contract' && event.name === 'fund') add(event, 'funding in', event.data?.amount ?? event.data);
    if (event.type === 'contract' && event.name === 'withdraw') add(event, 'withdrawal out', event.data?.amount ?? event.data);
    if (event.type !== 'sac' || event.name !== 'transfer') continue;
    const from = event.from;
    const to = event.to;
    if (to === contractId) {
      const action = related.find(item => item.type === 'contract' && item.name === 'resolve');
      if (action) add(event, 'entry in', event.amount, action.roundId);
    } else if (from === contractId) {
      const withdrawal = related.find(item => item.type === 'contract' && item.name === 'withdraw');
      const resolve = related.find(item => item.type === 'contract' && item.name === 'resolve' && item.data?.winning === true);
      if (withdrawal) add(event, 'withdrawal out', event.amount);
      else if (resolve) add(event, 'prize out', event.amount, resolve.roundId);
    }
  }
  return rows.sort((a, b) => b.ledger - a.ledger || b.transactionIndex - a.transactionIndex || b.operationIndex - a.operationIndex || b.txHash.localeCompare(a.txHash));
}

function eventToNative(event, contractId) {
  const topic = (event.topic ?? []).map(native);
  const name = topic[0]?.name ?? topic[0];
  const data = mapValues(native(event.value));
  const args = Array.isArray(data) ? data : data && typeof data === 'object' ? Object.values(data) : [data];
  if (event.contractId === contractId) {
    const roundId = ['reserve', 'resolve', 'release', 'expire'].includes(name) ? Number(topic[1]) : null;
    let normalizedData = data;
    if (name === 'fund' || name === 'withdraw') normalizedData = { amount: args[0] };
    if (name === 'resolve') normalizedData = { routeId: args[0], winning: args[1] === true };
    return { ...event, type: 'contract', name, roundId, data: normalizedData };
  }
  if (event.contractId === NATIVE_XLM_SAC && name === 'transfer') {
    return { ...event, type: 'sac', name, from: topic[1], to: topic[2], amount: data };
  }
  return { ...event, type: 'unknown', name };
}

async function readContract(server, contractId, method, args = [], sourceAddress) {
  const source = await server.getAccount(sourceAddress);
  const operation = new Contract(contractId).call(method, ...args);
  const transaction = new TransactionBuilder(source, { fee: '100', networkPassphrase: TESTNET_PASSPHRASE })
    .addOperation(operation).setTimeout(30).build();
  const result = await server.simulateTransaction(transaction);
  if (result?.error || !result?.result?.retval) throw new Error(`No se pudo leer ${method} desde Stellar Testnet.`);
  return native(scValToNative(result.result.retval));
}

async function getRecentEvents(server, contractId, latestLedger) {
  const startLedger = Math.max(1, latestLedger - LEDGER_WINDOW + 1);
  const transferTopic = nativeToScVal('transfer', { type: 'symbol' }).toXDR('base64');
  const filters = [
    { type: 'contract', contractIds: [contractId] },
    { type: 'contract', contractIds: [NATIVE_XLM_SAC], topics: [[transferTopic]] },
  ];
  const events = [];
  let cursor;
  do {
    const result = await server.getEvents(cursor ? { filters, cursor, limit: 1000 } : { filters, startLedger, endLedger: latestLedger, limit: 1000 });
    if (result.oldestLedger && startLedger < result.oldestLedger) throw new Error('El RPC no conserva todo el intervalo de eventos solicitado.');
    events.push(...(result.events ?? []).map(event => eventToNative(event, contractId)));
    cursor = (result.events?.length ?? 0) === 1000 ? result.cursor : null;
  } while (cursor);
  return events;
}

export async function loadTransparency({ config = readDeploymentConfig(), server = new rpc.Server(TESTNET_RPC_URL, { timeout: 15_000 }), injected } = {}) {
  if (!config || config.verified !== true || !config.contractId || !config.sponsor || config.assetId !== NATIVE_XLM_SAC || config.rpcUrl !== TESTNET_RPC_URL || config.networkPassphrase !== TESTNET_PASSPHRASE) {
    throw new Error('Falta una configuración verificada del contrato en Stellar Testnet.');
  }
  if (injected) return injected.load({ config, windowSize: LEDGER_WINDOW });
  const latest = await server.getLatestLedger();
  const actual = await readContract(server, config.assetId, 'balance', [Address.fromString(config.contractId).toScVal()], config.sponsor);
  const breakdown = await readContract(server, config.contractId, 'balance', [], config.sponsor);
  const events = await getRecentEvents(server, config.contractId, latest.sequence);
  return {
    contractId: config.contractId,
    network: 'Stellar Testnet',
    nativeBalance: toBigInt(actual).toString(),
    available: toBigInt(breakdown.available).toString(),
    reserved: toBigInt(breakdown.reserved).toString(),
    pending: toBigInt(breakdown.pending).toString(),
    latestLedger: latest.sequence,
    startLedger: Math.max(1, latest.sequence - LEDGER_WINDOW + 1),
    movements: mapMovements(events, { contractId: config.contractId }),
  };
}

export { formatXlm };
