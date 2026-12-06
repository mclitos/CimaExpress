import { TESTNET_PASSPHRASE, TESTNET_RPC_URL } from './wallet.js';

export class PendingTransaction extends Error {
  constructor(hash) {
    super('La transacción sigue pendiente o su envío fue ambiguo. Consultá el mismo hash antes de volver a intentar.');
    this.name = 'PendingTransaction';
    this.hash = hash;
  }
}

export function createTestnetTransactions({ config, build, simulate, sign, submit, getTransaction }) {
  if (config?.networkPassphrase !== TESTNET_PASSPHRASE || config.rpcUrl !== TESTNET_RPC_URL) {
    throw new Error('La configuración de transacciones debe ser Stellar Testnet.');
  }
  let pending = null;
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
    return tx;
  }

  async function resolvePending() {
    if (!pending) throw new Error('No hay una transacción pendiente para confirmar.');
    let result;
    try {
      result = await getTransaction(pending.hash);
    } catch {
      throw new PendingTransaction(pending.hash);
    }
    if (result?.status === 'SUCCESS') {
      const confirmed = { status: 'confirmed', hash: pending.hash, result };
      pending = null;
      return confirmed;
    }
    if (result?.status === 'FAILED') {
      const hash = pending.hash;
      pending = null;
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
        // Record identity before sending: a timeout is ambiguous, never a reason to resend.
        pending = { hash: tx.hash };
        let response;
        try {
          response = await submit(signed);
        } catch {
          throw new PendingTransaction(pending.hash);
        }
        if (response?.status === 'ERROR') {
          pending = null;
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
