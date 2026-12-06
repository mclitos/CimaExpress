import test from 'node:test';
import assert from 'node:assert/strict';
import { Keypair, StrKey } from '@stellar/stellar-sdk';
import { createTestnetDeployment, NATIVE_XLM_SAC } from '../src/testnet-config.js';

const sponsor = Keypair.random().publicKey();
const contractId = StrKey.encodeContract(Uint8Array.from({ length: 32 }, (_, index) => index + 1));
const assetId = NATIVE_XLM_SAC;
const valid = { contractId, sponsor, assetId, prize: '10000000', entryStake: '5000000', verified: true };

test('accepts only an explicit, verified Testnet deployment with canonical integer prize units', () => {
  const config = createTestnetDeployment(valid);
  assert.deepEqual(config, {
    contractId, sponsor, assetId, prize: '10000000', entryStake: '5000000',
    networkPassphrase: 'Test SDF Network ; September 2015',
    rpcUrl: 'https://soroban-testnet.stellar.org', verified: true,
  });
  for (const invalid of [
    {}, { ...valid, verified: false }, { ...valid, contractId: undefined },
    { ...valid, sponsor: contractId }, { ...valid, assetId: contractId },
    { ...valid, prize: '1.5' }, { ...valid, prize: '0' },
    { ...valid, entryStake: undefined }, { ...valid, entryStake: '0' }, { ...valid, entryStake: '1.5' },
    { ...valid, networkPassphrase: 'Public Global Stellar Network ; September 2015' },
  ]) assert.throws(() => createTestnetDeployment(invalid));
});
