import { Address, Contract, TransactionBuilder, scValToNative, rpc } from '@stellar/stellar-sdk';
import { readDeploymentConfig } from './deployment-config.js';
import { NATIVE_XLM_SAC } from './testnet-config.js';
import { TESTNET_PASSPHRASE, TESTNET_RPC_URL } from './wallet.js';

export const LEDGER_WINDOW = 3_000;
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

const EVENT_KINDS = new Map([
  ['fund', { kind: 'funding in', amount: event => event.data?.amount ?? event.data }],
  ['withdraw', { kind: 'withdrawal out', amount: event => event.data?.amount ?? event.data }],
  ['reserve', { kind: 'reserve', amount: event => event.data?.amount }],
  ['resolve', { kind: 'resolution', amount: () => null }],
  ['release', { kind: 'release', amount: event => event.data?.amount ?? event.data }],
  ['expire', { kind: 'expiration', amount: event => event.data?.amount ?? event.data }],
]);

export function mapMovements(events) {
  const rows = [];
  for (const event of events) {
    const mapping = event?.type === 'contract' && EVENT_KINDS.get(event.name);
    if (!mapping || !event?.txHash || !/^[0-9a-f]{64}$/i.test(event.txHash)) continue;
    const amount = mapping.amount(event);
    let stroops = null;
    if (amount !== null && amount !== undefined) {
      try { stroops = toBigInt(amount); } catch { continue; }
      if (stroops <= 0n) continue;
    }
    const roundId = event.roundId;
    rows.push({
      kind: mapping.kind, amount: stroops?.toString() ?? null,
      amountXlm: stroops === null ? null : formatXlm(stroops),
      roundId: Number.isSafeInteger(Number(roundId)) && roundId !== null ? Number(roundId) : null,
      ledger: Number(event.ledger) || 0, txHash: event.txHash, href: explorerTx(event.txHash),
      transactionIndex: Number(event.transactionIndex) || 0, operationIndex: Number(event.operationIndex) || 0,
    });
  }
  return rows.sort((a, b) => b.ledger - a.ledger || b.transactionIndex - a.transactionIndex || b.operationIndex - a.operationIndex || b.txHash.localeCompare(a.txHash));
}

export function decodeContractEvent(event, contractId) {
  const toNative = value => (value && typeof value === 'object' && typeof value.switch === 'function') ? scValToNative(value) : value;
  const topic = (event.topic ?? []).map(toNative);
  const asName = value => {
    if (value === null || value === undefined) return '';
    if (typeof value === 'string') return value;
    if (value instanceof Uint8Array || Array.isArray(value)) return new TextDecoder().decode(Uint8Array.from(value));
    if (typeof value === 'object' && 'value' in value) return asName(value.value);
    return String(value);
  };
  const name = asName(topic[0]);
  const data = mapValues(toNative(event.value));
  const args = Array.isArray(data) ? data : data && typeof data === 'object' ? Object.values(data) : [data];
  // The RPC client exposes the emitting contract either as a string or as a decoded address;
  // an unset value is safe to accept because every query is already filtered by contract id.
  const emittedBy = event.contractId ?? event.contract_id;
  const ownedAddress = emittedBy instanceof Uint8Array || Array.isArray(emittedBy) ? asName(emittedBy) : String(emittedBy ?? '');
  const owned = emittedBy === undefined || emittedBy === null || ownedAddress === contractId;
  if (owned) {
    const roundId = ['reserve', 'resolve', 'release', 'expire'].includes(name) ? Number(topic[1]) : null;
    let normalizedData = data;
    if (name === 'fund' || name === 'withdraw' || name === 'release' || name === 'expire') normalizedData = { amount: args[0] };
    if (name === 'reserve') normalizedData = { catalogId: args[0], amount: args[1] };
    if (name === 'resolve') normalizedData = { routeId: args[0], winning: args[1] === true };
    return { ...event, type: 'contract', name, roundId, data: normalizedData };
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
  const filters = [{ type: 'contract', contractIds: [contractId] }];
  const events = [];
  let cursor;
  do {
    const result = await server.getEvents(cursor ? { filters, cursor, limit: 1000 } : { filters, startLedger, endLedger: latestLedger, limit: 1000 });
    if (result.oldestLedger && startLedger < result.oldestLedger) throw new Error('El RPC no conserva todo el intervalo de eventos solicitado.');
    events.push(...(result.events ?? []).map(event => decodeContractEvent(event, contractId)));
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
    movements: mapMovements(events),
  };
}

export { formatXlm };
