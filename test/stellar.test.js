import test from 'node:test';
import assert from 'node:assert/strict';
import { Account, Asset, Keypair, Memo, Networks, Operation, TransactionBuilder } from '@stellar/stellar-sdk';
import { TESTNET_CONFIG, createTestnetSigner, verifySignedXdr, createTestnetServer } from '../src/stellar.js';
import { TESTNET_PASSPHRASE } from '../src/wallet.js';

function transaction(memo = 'cima', networkPassphrase = TESTNET_PASSPHRASE) {
  const source = Keypair.random();
  const recipient = Keypair.random();
  const tx = new TransactionBuilder(new Account(source.publicKey(), '1'), {
    fee: '100', networkPassphrase,
  }).addOperation(Operation.payment({ destination: recipient.publicKey(), asset: Asset.native(), amount: '1' }))
    .addMemo(Memo.text(memo)).setTimeout(60).build();
  return { tx, source };
}

test('pins a Soroban RPC server and XDR verification to the Testnet passphrase', () => {
  assert.deepEqual(TESTNET_CONFIG, {
    networkPassphrase: Networks.TESTNET,
    rpcUrl: 'https://soroban-testnet.stellar.org',
  });
  const server = createTestnetServer();
  assert.equal(server.serverURL.toString(), `${TESTNET_CONFIG.rpcUrl}/`);
});

test('accepts a signed XDR only when its canonical transaction hash matches the prepared XDR', () => {
  const { tx, source } = transaction();
  tx.sign(source);
  const result = verifySignedXdr(tx.toXDR(), tx.toXDR());
  assert.match(result.hash, /^[a-f0-9]{64}$/);
  assert.equal(result.hash, Buffer.from(tx.hash()).toString('hex'));
  assert.equal(result.signed, true);
  assert.equal(result.transaction.signatures.length, 1);
});

test('adapts explicit wallet signing to a verified Stellar transaction object', async () => {
  const { tx, source } = transaction();
  tx.sign(source);
  let requested = null;
  const sign = createTestnetSigner({ async sign(xdr, address) { requested = { xdr, address }; return tx.toXDR(); } });
  const signed = await sign({ xdr: tx.toXDR() }, source.publicKey());
  assert.deepEqual(requested, { xdr: tx.toXDR(), address: source.publicKey() });
  assert.equal(signed.hash, Buffer.from(tx.hash()).toString('hex'));
  assert.equal(signed.signed, true);
});

test('rejects matching transaction contents signed for Mainnet', () => {
  const { tx, source } = transaction('cima', Networks.PUBLIC);
  const unsignedXdr = tx.toXDR();
  tx.sign(source);
  assert.throws(() => verifySignedXdr(unsignedXdr, tx.toXDR()), /firma válida/);
});

test('rejects matching transaction contents signed by an unrelated key', () => {
  const { tx } = transaction();
  const unsignedXdr = tx.toXDR();
  tx.sign(Keypair.random());
  assert.throws(() => verifySignedXdr(unsignedXdr, tx.toXDR()), /firma válida/);
});

test('does not request a wallet signature for a different transaction source', async () => {
  const { tx } = transaction();
  let requests = 0;
  const sign = createTestnetSigner({ async sign() { requests++; return tx.toXDR(); } });
  await assert.rejects(sign({ xdr: tx.toXDR() }, Keypair.random().publicKey()), /cuenta.*transacción/);
  assert.equal(requests, 0);
});

test('rejects wrong network, malformed XDR, unsigned and altered transactions', () => {
  const { tx, source } = transaction();
  assert.throws(() => verifySignedXdr('not-xdr', 'not-xdr'), /transacción Testnet/);
  assert.throws(() => verifySignedXdr(tx.toXDR(), tx.toXDR(), 'Public Global Stellar Network ; September 2015'), /Solo se acepta Stellar Testnet/);
  assert.throws(() => verifySignedXdr(tx.toXDR(), tx.toXDR()), /transacción Testnet/);
  tx.sign(source);
  const altered = transaction();
  altered.tx.sign(altered.source);
  assert.throws(() => verifySignedXdr(tx.toXDR(), altered.tx.toXDR()), /transacción Testnet/);
});
