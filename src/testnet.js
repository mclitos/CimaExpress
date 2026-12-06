import { TESTNET_PASSPHRASE, TESTNET_RPC_URL } from './wallet.js';

export class PendingTransaction extends Error {
  constructor(hash, cause) {
    super(`${cause instanceof Error ? `${cause.message}. ` : ''}Transacción ${hash}: sigue pendiente o su envío fue ambiguo. Consultá el mismo hash antes de volver a intentar.`);
    this.name = 'PendingTransaction';
    this.hash = hash;
  }
}

const PENDING_PREFIX = 'cimaexpress:testnet:pending:';
const LEGACY_PENDING_KEY = 'cimaexpress:testnet:pending';
const pendingKey = contractId => `${PENDING_PREFIX}${contractId}`;

function readPending(storage, key) {
  if (!storage) return null;
  const raw = storage.getItem(key);
  if (raw === null || raw === '') return null;
  try {
    const value = JSON.parse(raw);
    if (typeof value?.hash !== 'string' || !value.hash || !Number.isFinite(value.expiresAt)) throw new Error();
    return { hash: value.hash, expiresAt: value.expiresAt, contractId: value.contractId ?? null, method: value.method ?? null };
  } catch {
    throw new Error('No se pudo verificar la transacción Testnet pendiente guardada; no se permitirá otro envío.');
  }
}

function findStalePending(storage, currentKey) {
  if (!storage) return null;
  const keys = [LEGACY_PENDING_KEY];
  if (typeof storage.length === 'number' && typeof storage.key === 'function') {
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key?.startsWith(PENDING_PREFIX)) keys.push(key);
    }
  }
  for (const key of keys) {
    if (key === currentKey) continue;
    const value = readPending(storage, key);
    if (value) return { ...value, stale: true, storageKey: key };
  }
  return null;
}

function writePending(storage, value, key) {
  if (!storage) return;
  if (value === null) {
    if (typeof storage.removeItem === 'function') storage.removeItem(key);
    else storage.setItem(key, '');
  } else storage.setItem(key, JSON.stringify(value));
}

export function createTestnetTransactions({ config, build, simulate, sign, submit, getTransaction, storage, now = Date.now, pollDelay = ms => new Promise(resolve => setTimeout(resolve, ms)), pollAttempts = 20 }) {
  if (config?.networkPassphrase !== TESTNET_PASSPHRASE || config.rpcUrl !== TESTNET_RPC_URL) {
    throw new Error('La configuración de transacciones debe ser Stellar Testnet.');
  }
  const key = pendingKey(config.contractId ?? 'unconfigured');
  let pending = readPending(storage, key);
  let stalePending = findStalePending(storage, key);
  let busy = false;
  let lastPendingStatus = null;

  function clearPending() {
    pending = null;
    lastPendingStatus = null;
    writePending(storage, null, key);
  }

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
    if (!result?.ok) throw new Error(`La simulación de Testnet no fue exitosa: ${result?.error ?? 'sin detalle del contrato'}. No se solicitó firma.`);
    return result.transaction ?? tx;
  }

  async function queryPending() {
    if (!pending && stalePending) throw new Error('Este intento anterior pertenece a otro contrato o no se puede vincular a una acción; no se confirmará como parte de la operación actual.');
    if (!pending) throw new Error('No hay una transacción pendiente para confirmar.');
    if (pending.contractId !== config.contractId || !pending.method) {
      throw new Error('Este intento anterior pertenece a otro contrato o no se puede vincular a una acción; no se confirmará como parte de la operación actual.');
    }
    const hash = pending.hash;
    let result;
    try {
      result = await getTransaction(hash);
    } catch (error) {
      lastPendingStatus = 'UNKNOWN';
      throw new PendingTransaction(hash, error);
    }
    if (result?.hash && result.hash !== hash) {
      lastPendingStatus = 'UNKNOWN';
      throw new PendingTransaction(hash);
    }
    lastPendingStatus = result?.status ?? 'UNKNOWN';
    if (lastPendingStatus === 'SUCCESS') {
      clearPending();
      return { status: 'confirmed', hash, result };
    }
    if (lastPendingStatus === 'FAILED') {
      clearPending();
      return { status: 'rejected', hash, result };
    }
    if (lastPendingStatus === 'NOT_FOUND') return { status: 'not_found', hash };
    return { status: 'unknown', hash };
  }

  async function resolvePending() {
    const result = await queryPending();
    if (result.status === 'confirmed') return result;
    if (result.status === 'rejected') throw new Error(`Testnet rechazó la transacción ${result.hash}.`);
    throw new PendingTransaction(result.hash);
  }

  async function pollSubmitted() {
    for (let attempt = 0; attempt < pollAttempts; attempt += 1) {
      if (attempt > 0) await pollDelay(250);
      const result = await queryPending();
      if (result.status === 'confirmed') return result;
      if (result.status === 'rejected') throw new Error(`Testnet rechazó la transacción ${result.hash}.`);
      if (result.status !== 'not_found' && result.status !== 'unknown') return result;
    }
    throw new PendingTransaction(pending.hash);
  }

  return {
    async simulate(action, account) {
      return prepare(action, account);
    },
    async send(action, account) {
      return exclusive(async () => {
        if (pending) {
          if (pending.contractId !== config.contractId || pending.method !== (action.method ?? action.type)) {
            throw new Error(`El intento ${pending.hash} corresponde a ${pending.contractId ?? 'un contrato desconocido'} / ${pending.method ?? 'acción desconocida'}; olvidalo o consultalo antes de continuar.`);
          }
          throw new PendingTransaction(pending.hash);
        }
        const tx = await prepare(action, account);
        const signed = await sign(tx, account);
        if (!signed || signed.hash !== tx.hash || !signed.signed) {
          throw new Error('Varial no devolvió la transacción preparada con una firma válida.');
        }
        // Persist identity before sending: a timeout or reload is never a reason to resend.
        pending = { hash: tx.hash, expiresAt: Number.isFinite(tx.expiresAt) ? tx.expiresAt : now() + 60_000, contractId: config.contractId ?? null, method: action.method ?? action.type };
        writePending(storage, pending, key);
        let response;
        try {
          response = await submit(signed);
        } catch (error) {
          throw new PendingTransaction(pending.hash, error);
        }
        if (response?.status === 'ERROR') {
          const hash = pending.hash;
          clearPending();
          const cause = response?.error?.message ?? response?.error;
          throw new Error(`${cause ? `${cause}. ` : 'Testnet rechazó el envío. '}Transacción ${hash}.`);
        }
        return pollSubmitted();
      });
    },
    confirm() {
      return exclusive(resolvePending);
    },
    pending() {
      const value = pending ?? stalePending;
      if (!value) return null;
      const { storageKey, ...publicValue } = value;
      return { ...publicValue };
    },
    forgetStalePending() {
      if (!stalePending) throw new Error('No hay un intento anterior para olvidar.');
      const forgotten = stalePending;
      writePending(storage, null, forgotten.storageKey);
      stalePending = null;
      return { status: 'forgotten', hash: forgotten.hash };
    },
    checkPending() {
      return exclusive(queryPending);
    },
    discardStalePending() {
      return exclusive(async () => {
        if (!pending || lastPendingStatus !== 'NOT_FOUND' || now() <= pending.expiresAt) {
          throw new Error('Solo se puede descartar un intento vencido después de confirmar NOT_FOUND en Testnet.');
        }
        const hash = pending.hash;
        clearPending();
        return { status: 'discarded', hash };
      });
    },
  };
}
