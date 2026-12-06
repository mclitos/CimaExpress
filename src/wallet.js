import { freighterApi } from '@stellar/varial-sdk';
import { StrKey } from '@stellar/stellar-sdk';

export const TESTNET_PASSPHRASE = 'Test SDF Network ; September 2015';
export const TESTNET_RPC_URL = 'https://soroban-testnet.stellar.org';

export function createWallet(sdk = freighterApi, isAddress = StrKey.isValidEd25519PublicKey) {
  async function checkNetwork() {
    const network = await sdk.getNetworkDetails();
    if (network.error || network.networkPassphrase !== TESTNET_PASSPHRASE) {
      throw new Error('Seleccioná Stellar Testnet en Varial y volvé a conectar.');
    }
  }

  return {
    async connect() {
      const connection = await sdk.isConnected();
      if (connection.error || !connection.isConnected) {
        throw new Error('Instalá o desbloqueá Varial para conectar la wallet.');
      }
      const access = await sdk.requestAccess();
      if (access.error || !isAddress(access.address)) {
        throw new Error('No se autorizó la conexión con Varial o la cuenta no es válida.');
      }
      await checkNetwork();
      const current = await sdk.getAddress();
      if (current.error || current.address !== access.address || !isAddress(current.address)) {
        throw new Error('La cuenta cambió durante la conexión. Volvé a conectar Varial.');
      }
      return { address: access.address, networkPassphrase: TESTNET_PASSPHRASE };
    },

    async sign(xdr, address) {
      const current = await sdk.getAddress();
      if (current.error || current.address !== address || !isAddress(current.address)) {
        throw new Error('La cuenta cambió o está bloqueada. Volvé a conectar.');
      }
      await checkNetwork();
      const signed = await sdk.signTransaction(xdr, { address, networkPassphrase: TESTNET_PASSPHRASE });
      if (signed.error || !signed.signedTxXdr || signed.signerAddress !== address) {
        throw new Error('Varial no completó la firma con la cuenta conectada.');
      }
      return signed.signedTxXdr;
    },
  };
}
