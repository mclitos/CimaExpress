import test from 'node:test';
import assert from 'node:assert/strict';
import { Keypair, StrKey } from '@stellar/stellar-sdk';
import { NATIVE_XLM_SAC } from '../src/testnet-config.js';
import { readDeploymentConfig } from '../src/deployment-config.js';

const sponsor = Keypair.random().publicKey();
const contractId = StrKey.encodeContract(new Uint8Array(32).fill(7));

test('loads only explicitly verified environment deployment and fixes native XLM asset', () => {
  assert.equal(readDeploymentConfig({}), null);
  const config = readDeploymentConfig({
    VITE_CIMA_TESTNET_VERIFIED: 'true',
    VITE_CIMA_CONTRACT_ID: contractId,
    VITE_CIMA_SPONSOR: sponsor,
    VITE_CIMA_PRIZE_STROOPS: '50000000',
    VITE_CIMA_ENTRY_STROOPS: '5000000',
  });
  assert.equal(config.assetId, NATIVE_XLM_SAC);
  assert.equal(config.prize, '50000000');
  assert.equal(config.entryStake, '5000000');
  assert.equal(readDeploymentConfig({
    VITE_CIMA_TESTNET_VERIFIED: 'true',
    VITE_CIMA_CONTRACT_ID: contractId,
    VITE_CIMA_SPONSOR: sponsor,
    VITE_CIMA_PRIZE_STROOPS: '50000000',
    VITE_CIMA_ENTRY_STROOPS: '5000000',
    VITE_CIMA_ASSET_ID: contractId,
  }).assetId, NATIVE_XLM_SAC);
  for (const entryStake of [undefined, '', '0', '1.5', '-1']) {
    assert.throws(() => readDeploymentConfig({
      VITE_CIMA_TESTNET_VERIFIED: 'true',
      VITE_CIMA_CONTRACT_ID: contractId,
      VITE_CIMA_SPONSOR: sponsor,
      VITE_CIMA_PRIZE_STROOPS: '50000000',
      VITE_CIMA_ENTRY_STROOPS: entryStake,
    }));
  }
});
