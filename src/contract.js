import {
  Address, BASE_FEE, Contract, Operation, TransactionBuilder, nativeToScVal, scValToNative, rpc,
} from '@stellar/stellar-sdk';
import { TESTNET_PASSPHRASE, TESTNET_RPC_URL } from './wallet.js';
import { NATIVE_XLM_SAC } from './testnet-config.js';

function requireNetwork(config) {
  if (config?.verified !== true || config.assetId !== NATIVE_XLM_SAC || config.networkPassphrase !== TESTNET_PASSPHRASE || config.rpcUrl !== TESTNET_RPC_URL) {
    throw new Error('El cliente requiere una configuración de despliegue Testnet verificada.');
  }
}

const address = value => Address.fromString(value).toScVal();
const u32 = value => nativeToScVal(value, { type: 'u32' });
const u64 = value => nativeToScVal(BigInt(value), { type: 'u64' });
const i128 = value => nativeToScVal(BigInt(value), { type: 'i128' });
const hashHex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');

export function createSorobanServer(config) {
  requireNetwork(config);
  return new rpc.Server(TESTNET_RPC_URL, { timeout: 15_000 });
}

export function createSorobanContract({ config, server }) {
  requireNetwork(config);
  if (!server) throw new Error('Falta el servidor RPC de Testnet.');
  const game = new Contract(config.contractId);
  const asset = new Contract(config.assetId);

  function operation(method, args) {
    switch (method) {
      case 'approve':
        return asset.call('approve', address(args[0]), address(config.contractId), i128(args[1]), u32(args[2]));
      case 'fund':
        return game.call('fund', address(args[0]), i128(args[1]));
      case 'open_round':
        return game.call('open_round', address(args[0]), u32(args[1]), address(args[2]), u64(args[3]));
      case 'submit':
        return game.call('submit', u32(args[0]), address(args[1]), u32(args[2]));
      case 'balance':
        return game.call('balance');
      case 'round_result':
        return game.call('round_result', u32(args[0]));
      default:
        throw new Error('Método Soroban no permitido.');
    }
  }

  async function transaction(method, args, source) {
    const account = await server.getAccount(source);
    return new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: TESTNET_PASSPHRASE })
      .addOperation(operation(method, args)).setTimeout(60).build();
  }

  return {
    async build(method, args, source) {
      if (typeof source !== 'string') throw new Error('Falta la cuenta de origen para preparar la operación.');
      const safeArgs = method === 'approve' ? [...args, (await server.getLatestLedger()).sequence + 10_000] : args;
      if (method === 'approve' && (!Number.isSafeInteger(safeArgs[2]) || safeArgs[2] > 0xffffffff)) throw new Error('No se pudo fijar una expiración válida para allowance.');
      const tx = await transaction(method, safeArgs, source);
      return { xdr: tx.toXDR(), hash: hashHex(tx.hash()), method };
    },
    async simulate(tx) {
      const parsed = TransactionBuilder.fromXDR(tx.xdr, TESTNET_PASSPHRASE);
      const result = await server.simulateTransaction(parsed);
      return result?.error || !result?.result ? { ok: false, error: result?.error ?? 'RPC no devolvió resultado de simulación.' } : { ok: true, result };
    },
    async read(method, args, source) {
      if (method !== 'balance' && method !== 'round_result') throw new Error('Lectura Soroban no permitida.');
      const tx = await transaction(method, args, source);
      const result = await server.simulateTransaction(tx);
      if (result?.error || !result?.result?.retval) throw new Error('No se pudo leer el estado confirmado del contrato Testnet.');
      return normalizeRead(scValToNative(result.result.retval));
    },
    async assemble(tx, simulation) {
      const parsed = TransactionBuilder.fromXDR(tx.xdr, TESTNET_PASSPHRASE);
      const assembled = rpc.assembleTransaction(parsed, simulation.result).build();
      return { xdr: assembled.toXDR(), hash: hashHex(assembled.hash()), method: tx.method };
    },
  };
}

function normalizeRead(value) {
  if (value === undefined || value === null) return null;
  if (typeof value === 'bigint') return value;
  if (Array.isArray(value)) return value.map(normalizeRead);
  if (value instanceof Map) return Object.fromEntries([...value].map(([key, entry]) => [String(key), normalizeRead(entry)]));
  if (typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, normalizeRead(entry)]));
  return value;
}
