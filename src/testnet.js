import { TESTNET_PASSPHRASE, TESTNET_RPC_URL } from './wallet.js';

export class PendingTransaction extends Error {
  constructor(hash) {
    super('La transacción sigue pendiente o su envío fue ambiguo. Consultá el mismo hash antes de volver a intentar.');
    this.name = 'PendingTransaction';
    this.hash = hash;
  }
}

const PENDING_KEY = 'cimaexpress:testnet:pending';

function readPending(storage) {
  if (!storage) return null;
  const raw = storage.getItem(PENDING_KEY);
  if (raw === null || raw === '') return null;
  try {
    const value = JSON.parse(raw);
    if (typeof value?.hash !== 'string' || !value.hash || !Number.isFinite(value.expiresAt)) throw new Error();
    return { hash: value.hash, expiresAt: value.expiresAt };
  } catch {
    throw new Error('No se pudo verificar la transacción Testnet pendiente guardada; no se permitirá otro envío.');
  }
}

function writePending(storage, value) {
  if (!storage) return;
  if (value === null) {
    if (typeof storage.removeItem === 'function') storage.removeItem(PENDING_KEY);
    else storage.setItem(PENDING_KEY, '');
  } else storage.setItem(PENDING_KEY, JSON.stringify(value));
}

export function createTestnetTransactions({ config, build, simulate, sign, submit, getTransaction, storage, now = Date.now }) {
  if (config?.networkPassphrase !== TESTNET_PASSPHRASE || config.rpcUrl !== TESTNET_RPC_URL) {
    throw new Error('La configuración de transacciones debe ser Stellar Testnet.');
  }
  let pending = readPending(storage);
  let busy = false;

  async function exclusive(operation) {
    if (busy) throw new Error('Hay una operación de Testnet en curso.');
    busy = true;
    try {
      return await operation();
    } finally {
      busy = false;
    }
  }

  async function prepare(action, account) {
    const tx = await build(action, Object.freeze({ ...config, networkPassphrase: TESTNET_PASSPHRASE }), account);
    const result = await simulate(tx);
    if (!result?.ok) throw new Error('La simulación de Testnet no fue exitosa; no se solicitó firma.');
    return result.transaction ?? tx;
  }

  async function resolvePending() {
    if (!pending) throw new Error('No hay una transacción pendiente para confirmar.');
    let result;
    try {
      result = await getTransaction(pending.hash);
    } catch {
      throw new PendingTransaction(pending.hash);
    }
    if (result?.hash && result.hash !== pending.hash) throw new PendingTransaction(pending.hash);
    if (result?.status === 'SUCCESS') {
      const confirmed = { status: 'confirmed', hash: pending.hash, result };
      pending = null;
      writePending(storage, null);
      return confirmed;
    }
    if (result?.status === 'FAILED') {
      const hash = pending.hash;
      pending = null;
      writePending(storage, null);
      throw new Error(`Testnet rechazó la transacción ${hash}.`);
    }
    throw new PendingTransaction(pending.hash);
  }

  return {
    async simulate(action, account) {
      return prepare(action, account);
    },
    async send(action, account) {
      return exclusive(async () => {
        if (pending) throw new PendingTransaction(pending.hash);
        const tx = await prepare(action, account);
        const signed = await sign(tx, account);
        if (!signed || signed.hash !== tx.hash || !signed.signed) {
          throw new Error('Varial no devolvió la transacción preparada con una firma válida.');
        }
        // Persist identity before sending: a timeout or reload is never a reason to resend.
        pending = { hash: tx.hash, expiresAt: Number.isFinite(tx.expiresAt) ? tx.expiresAt : now() + 60_000 };
        writePending(storage, pending);
        let response;
        try {
          response = await submit(signed);
        } catch {
          throw new PendingTransaction(pending.hash);
        }
        if (response?.status === 'ERROR') {
          pending = null;
          writePending(storage, null);
          throw new Error('Testnet rechazó el envío. Actualizá el estado antes de reintentar.');
        }
        return resolvePending();
      });
    },
    confirm() {
      return exclusive(resolvePending);
    },
  };
}
