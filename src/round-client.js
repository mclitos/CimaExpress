import { createTestnetTransactions } from './testnet.js';
import { createSorobanContract } from './contract.js';
import { createTestnetSigner } from './stellar.js';
import { NATIVE_XLM_SAC } from './testnet-config.js';
import { TESTNET_PASSPHRASE, TESTNET_RPC_URL } from './wallet.js';

const BULK_FUND_STROOPS = '100000000';
const asId = value => {
  if (!Number.isSafeInteger(value) || value <= 0 || value > 0xffffffff) throw new Error('El ID debe ser un entero u32 positivo.');
  return value;
};
// SDK 17 decodes Soroban unit enums as single-element arrays (e.g. ['Won']); older shapes use {Won: undefined}.
const statusName = value => {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && value.length === 1 && typeof value[0] === 'string') return value[0];
  if (value && typeof value === 'object' && Object.keys(value).length === 1) return Object.keys(value)[0];
  return String(value);
};
function checkConfig(config) {
  if (config?.verified !== true || !config.contractId || !config.sponsor || config.assetId !== NATIVE_XLM_SAC ||
      config.networkPassphrase !== TESTNET_PASSPHRASE || config.rpcUrl !== TESTNET_RPC_URL) {
    throw new Error('Falta una configuración explícita y verificada de despliegue Testnet.');
  }
}

export function createTestnetRoundClient({ config, server, wallet, storage = globalThis.localStorage, now }) {
  const contract = createSorobanContract({ config, server });
  return createRoundClient({
    config, read: contract.read, build: contract.build, simulate: contract.simulate, assemble: contract.assemble,
    sign: createTestnetSigner(wallet), submit: signed => server.sendTransaction(signed.transaction),
    getTransaction: hash => server.getTransaction(hash), storage, now,
  });
}

export function createRoundClient({ config, read, build, simulate, assemble, sign, submit, getTransaction, storage, now }) {
  checkConfig(config);
  if (![read, build, simulate, sign, submit, getTransaction].every(fn => typeof fn === 'function')) throw new Error('Faltan dependencias del cliente Soroban.');
  const transactions = createTestnetTransactions({
    config, build: async (action, _trusted, account) => {
      const prepared = await build(action.method, action.args, account);
      return prepared;
    },
    simulate: async tx => {
      const result = await simulate(tx);
      if (!result?.ok) return result;
      return { ...result, transaction: assemble ? await assemble(tx, result) : tx };
    }, sign, submit, getTransaction, storage, now,
  });

  function plan(action, account) {
    if (!action || typeof action !== 'object') throw new Error('Falta una acción de contrato permitida.');
    if (Object.hasOwn(action, 'amount')) throw new Error('La acción de contrato no está permitida.');
    if (action.type === 'approve' || action.type === 'fund') {
      if (account !== config.sponsor) throw new Error('La operación requiere la cuenta sponsor configurada.');
      if (action.type === 'approve') return { method: 'approve', args: [account, BULK_FUND_STROOPS] };
      return { method: 'fund', args: [account, BULK_FUND_STROOPS] };
    }
    if (action.type === 'openRound') {
      if (account !== config.sponsor) throw new Error('Abrir rondas requiere la cuenta sponsor configurada.');
      const catalogId = asId(action.catalogId);
      if (catalogId > 30) throw new Error('El catálogo admite rondas 1 a 30.');
      if (typeof action.invited !== 'string' || !Number.isSafeInteger(action.deadline) || action.deadline <= Math.floor((now ?? Date.now)() / 1000)) {
        throw new Error('La ronda requiere wallet invitada y deadline futuro.');
      }
      return { method: 'open_round', args: [account, catalogId, action.invited, action.deadline] };
    }
    if (action.type === 'submit') {
      const roundId = asId(action.roundId);
      const position = action.position;
      if (!Number.isInteger(position) || position < 0 || position > 2) throw new Error('La ruta debe ser una posición entre 0 y 2.');
      if (typeof action.invited !== 'string' || action.invited !== account) throw new Error('La wallet invitada debe coincidir con la cuenta conectada.');
      return { method: 'submit', args: [roundId, account, position] };
    }
    throw new Error('La acción de contrato no está permitida.');
  }

  async function authorize(action, account) {
    const planned = plan(action, account);
    if (action.type === 'submit') {
      const record = await read('round_result', [planned.args[0]], account);
      if (!record) throw new Error('No existe la ronda solicitada.');
      if (record.invited !== account || !['Open', 'Lost'].includes(statusName(record.status))) throw new Error('La ronda no está disponible para esta wallet.');
      if (Number(record.deadline) <= Math.floor((now ?? Date.now)() / 1000)) throw new Error('La ronda venció; no se puede enviar otra jugada.');
    }
    return transactions.send(planned, account);
  }

  async function findOpenRound(account, { firstId = 1_000_000, maxRounds = 10_000 } = {}) {
    let current = null;
    for (let id = firstId; id < firstId + maxRounds; id += 1) {
      const record = await read('round_result', [id], account);
      if (!record) break;
      if (record.invited === account && ['Open', 'Lost'].includes(statusName(record.status))) current = record;
    }
    return current;
  }

  return Object.freeze({
    balance: account => read('balance', [], account),
    round: async (id, account) => read('round_result', [asId(id)], account),
    findOpenRound,
    simulate: async (action, account) => transactions.simulate(plan(action, account), account),
    send: authorize,
    confirm: () => transactions.confirm(),
    pending: () => transactions.pending(),
    checkPending: () => transactions.checkPending(),
    discardStalePending: () => transactions.discardStalePending(),
    forgetStalePending: () => transactions.forgetStalePending(),
  });
}
