import { createTestnetDeployment, NATIVE_XLM_SAC } from './testnet-config.js';

const env = import.meta.env ?? {};

export function readDeploymentConfig(source = env) {
  if (source.VITE_CIMA_TESTNET_VERIFIED !== 'true') return null;
  return createTestnetDeployment({
    verified: true,
    contractId: source.VITE_CIMA_CONTRACT_ID,
    sponsor: source.VITE_CIMA_SPONSOR,
    prize: source.VITE_CIMA_PRIZE_STROOPS,
    entryStake: source.VITE_CIMA_ENTRY_STROOPS,
    assetId: NATIVE_XLM_SAC,
  });
}
