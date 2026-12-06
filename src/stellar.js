import { Keypair, Transaction, TransactionBuilder, rpc } from '@stellar/stellar-sdk';
import { TESTNET_PASSPHRASE, TESTNET_RPC_URL } from './wallet.js';

export const TESTNET_CONFIG = Object.freeze({
  networkPassphrase: TESTNET_PASSPHRASE,
  rpcUrl: TESTNET_RPC_URL,
});

export function createTestnetServer() {
  return new rpc.Server(TESTNET_CONFIG.rpcUrl, { timeout: 15_000 });
}

export function createTestnetSigner(wallet) {
  return async (prepared, address) => {
    if (!prepared?.xdr || typeof address !== 'string') throw new Error('Falta la transacción o la cuenta para firmar.');
    const transaction = TransactionBuilder.fromXDR(prepared.xdr, TESTNET_PASSPHRASE);
    if (!(transaction instanceof Transaction) || transaction.source !== address) {
      throw new Error('La cuenta de Varial no coincide con la cuenta de la transacción preparada.');
    }
    const signedXdr = await wallet.sign(prepared.xdr, address);
    return verifySignedXdr(prepared.xdr, signedXdr);
  };
}

const hashHex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');

export function verifySignedXdr(unsignedXdr, signedXdr, networkPassphrase = TESTNET_PASSPHRASE) {
  if (networkPassphrase !== TESTNET_PASSPHRASE) throw new Error('Solo se acepta Stellar Testnet.');
  try {
    const unsignedTx = TransactionBuilder.fromXDR(unsignedXdr, TESTNET_PASSPHRASE);
    const signedTx = TransactionBuilder.fromXDR(signedXdr, TESTNET_PASSPHRASE);
    if (!(unsignedTx instanceof Transaction) || !(signedTx instanceof Transaction) || !signedTx.signatures.length) {
      throw new Error();
    }
    const payload = unsignedTx.hash();
    const hash = hashHex(payload);
    if (hashHex(signedTx.hash()) !== hash) throw new Error();
    const source = Keypair.fromPublicKey(unsignedTx.source);
    const hint = source.signatureHint();
    if (!signedTx.signatures.some(signature => signature.hint.value.length === hint.length &&
      hint.every((byte, index) => byte === signature.hint.value[index]) && source.verify(payload, signature.signature))) {
      throw new Error();
    }
    return { hash, transaction: signedTx, signed: true };
  } catch {
    throw new Error('Varial no devolvió la transacción Testnet preparada con una firma válida.');
  }
}
