import { StrKey } from '@stellar/stellar-sdk';
import { TESTNET_PASSPHRASE, TESTNET_RPC_URL } from './wallet.js';

const MAX_I128 = (1n << 127n) - 1n;
export const NATIVE_XLM_SAC = 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC';

export function createTestnetDeployment(input) {
  if (!input || input.verified !== true) throw new Error('Se requiere una configuración de despliegue Testnet verificada explícitamente.');
  if (input.networkPassphrase !== undefined && input.networkPassphrase !== TESTNET_PASSPHRASE) throw new Error('Solo se acepta Stellar Testnet.');
  if (input.rpcUrl !== undefined && input.rpcUrl !== TESTNET_RPC_URL) throw new Error('Solo se acepta el RPC oficial de Stellar Testnet.');
  if (!StrKey.isValidContract(input.contractId) || !StrKey.isValidEd25519PublicKey(input.sponsor) || input.assetId !== NATIVE_XLM_SAC) {
    throw new Error('El contrato y sponsor deben ser válidos y el activo debe ser el SAC nativo XLM verificado.');
  }
  if (typeof input.prize !== 'string' || !/^[1-9][0-9]*$/.test(input.prize) || BigInt(input.prize) > MAX_I128) {
    throw new Error('El premio debe ser un entero positivo en unidades base del activo, dentro del rango i128.');
  }
  if (typeof input.entryStake !== 'string' || !/^[1-9][0-9]*$/.test(input.entryStake) || BigInt(input.entryStake) > MAX_I128) {
    throw new Error('La entrada debe ser un entero positivo en unidades base del activo, dentro del rango i128.');
  }
  return Object.freeze({
    contractId: input.contractId,
    sponsor: input.sponsor,
    assetId: input.assetId,
    prize: input.prize,
    entryStake: input.entryStake,
    networkPassphrase: TESTNET_PASSPHRASE,
    rpcUrl: TESTNET_RPC_URL,
    verified: true,
  });
}
