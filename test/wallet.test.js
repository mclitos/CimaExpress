import test from 'node:test';
import assert from 'node:assert/strict';
import { TESTNET_PASSPHRASE, createWallet } from '../src/wallet.js';

test('uses the installed Varial SDK when no wallet double is supplied', async () => {
  await assert.rejects(createWallet().connect(), {
    message: 'Instalá o desbloqueá Varial para conectar la wallet.',
  });
});

const ADDRESS = `G${'A'.repeat(55)}`;
function walletDouble(overrides = {}) {
  const calls = [];
  const sdk = {
    async isConnected() { calls.push('isConnected'); return { isConnected: true }; },
    async requestAccess() { calls.push('requestAccess'); return { address: ADDRESS }; },
    async getNetworkDetails() { calls.push('getNetworkDetails'); return { networkPassphrase: TESTNET_PASSPHRASE }; },
    async getAddress() { calls.push('getAddress'); return { address: ADDRESS }; },
    async signTransaction(xdr, options) { calls.push(['signTransaction', xdr, options]); return { signedTxXdr: 'signed-xdr', signerAddress: ADDRESS }; },
    ...overrides,
  };
  return { wallet: createWallet(sdk, address => /^G[A-Z2-7]{55}$/.test(address)), calls };
}

test('connect checks installation, permission, address and exact Testnet before publishing identity', async () => {
  const { wallet, calls } = walletDouble();
  assert.deepEqual(await wallet.connect(), { address: ADDRESS, networkPassphrase: TESTNET_PASSPHRASE });
  assert.deepEqual(calls, ['isConnected', 'requestAccess', 'getNetworkDetails', 'getAddress']);
});

test('connect rejects missing extension, denied permission, invalid address, other and unknown networks', async () => {
  for (const [overrides, message] of [
    [{ isConnected: async () => ({ isConnected: false }) }, /Instalá o desbloqueá/],
    [{ requestAccess: async () => ({ error: 'denied' }) }, /No se autorizó/],
    [{ requestAccess: async () => ({ address: 'not-an-address' }) }, /No se autorizó/],
    [{ getNetworkDetails: async () => ({ networkPassphrase: 'Public Global Stellar Network ; September 2015' }) }, /Testnet/],
    [{ getNetworkDetails: async () => ({ error: 'unknown' }) }, /Testnet/],
  ]) {
    const { wallet } = walletDouble(overrides);
    await assert.rejects(wallet.connect(), message);
  }
});

test('connect rejects an account that changed while permission and network were checked', async () => {
  const { wallet } = walletDouble({ getAddress: async () => ({ address: `G${'B'.repeat(55)}` }) });
  await assert.rejects(wallet.connect(), /cambió durante la conexión/);
});

test('sign checks current identity and network and rejects mismatched signed output', async () => {
  const staleAddress = walletDouble({ getAddress: async () => ({ address: `G${'B'.repeat(55)}` }) });
  await assert.rejects(staleAddress.wallet.sign('unsigned', ADDRESS), /cuenta cambió/);
  assert.equal(staleAddress.calls.includes('signTransaction'), false);

  const staleNetwork = walletDouble({ getNetworkDetails: async () => ({ networkPassphrase: 'unknown' }) });
  await assert.rejects(staleNetwork.wallet.sign('unsigned', ADDRESS), /Testnet/);
  assert.equal(staleNetwork.calls.includes('signTransaction'), false);

  for (const result of [{ signedTxXdr: 'signed-xdr', signerAddress: `G${'B'.repeat(55)}` }, { error: 'cancelled' }, { signedTxXdr: '' }]) {
    const { wallet } = walletDouble({ signTransaction: async () => result });
    await assert.rejects(wallet.sign('unsigned', ADDRESS), /firma/);
  }
});

test('signs only by explicit request with connected identity and trusted passphrase', async () => {
  const { wallet, calls } = walletDouble();
  assert.equal(await wallet.sign('unsigned', ADDRESS), 'signed-xdr');
  assert.deepEqual(calls.at(-1), ['signTransaction', 'unsigned', { address: ADDRESS, networkPassphrase: TESTNET_PASSPHRASE }]);
});
