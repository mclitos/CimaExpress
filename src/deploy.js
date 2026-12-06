import { Address, Asset, Operation, TransactionBuilder, hash, nativeToScVal, rpc } from '@stellar/stellar-sdk';
import { createWallet } from './wallet.js';
import { NATIVE_XLM_SAC } from './testnet-config.js';
import { TESTNET_PASSPHRASE, TESTNET_RPC_URL } from './wallet.js';

const PRIZE = 50_000_000n;
const ENTRY = 5_000_000n;
const WASM_URL = '/cimaexpress-contract.wasm';
const EXPECTED_WASM_SHA256 = '332dcae793ef4cc2f9851ade0c11fd524bba7c6b4ef25c41fb8c18e27aa871b5';

const button = document.querySelector('#deploy');
const status = document.querySelector('#status');
const result = document.querySelector('#result');
const configBox = document.querySelector('#config');

const say = message => { status.textContent = message; };
const hex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');

async function digestHex(bytes) {
  const value = await crypto.subtle.digest('SHA-256', bytes);
  return hex(new Uint8Array(value));
}

async function confirmHash(server, hashHex, label) {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const result = await server.getTransaction(hashHex);
    if (result.status === 'SUCCESS') return result;
    if (result.status === 'FAILED') throw new Error(`${label}: Testnet rechazó la transacción ${hashHex}.`);
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  throw new Error(`${label}: la transacción ${hashHex} sigue pendiente. Consultala en Stellar Expert antes de reintentar.`);
}

async function signAndSend(server, wallet, address, unsigned, label) {
  const prepared = await server.prepareTransaction(unsigned);
  const expected = hex(prepared.hash());
  const signedXdr = await wallet.sign(prepared.toXDR(), address);
  const signed = TransactionBuilder.fromXDR(signedXdr, TESTNET_PASSPHRASE);
  if (hex(signed.hash()) !== expected || !signed.signatures.length) {
    throw new Error(`${label}: Varial no devolvió una firma válida para la transacción preparada.`);
  }
  say(`${label}: enviando a Testnet…`);
  const submission = await server.sendTransaction(signed);
  if (submission.status === 'ERROR') throw new Error(`${label}: Testnet rechazó el envío.`);
  if (submission.hash && submission.status !== 'PENDING') return confirmHash(server, submission.hash, label);
  return confirmHash(server, expected, label);
}

button.addEventListener('click', async () => {
  button.disabled = true;
  try {
    say('Leyendo el Wasm verificado…');
    const response = await fetch(WASM_URL, { cache: 'no-store' });
    if (!response.ok) throw new Error('No se pudo leer el Wasm del contrato.');
    const wasm = new Uint8Array(await response.arrayBuffer());
    const sha = await digestHex(wasm);
    if (sha !== EXPECTED_WASM_SHA256) throw new Error(`El Wasm no coincide con el verificado (${sha}).`);

    say('Conectando Varial en Stellar Testnet…');
    const wallet = createWallet();
    const { address } = await wallet.connect();

    const server = new rpc.Server(TESTNET_RPC_URL, { timeout: 30_000 });
    const account = await server.getAccount(address).catch(() => {
      throw new Error('Activá tu cuenta con XLM de prueba antes de desplegar.');
    });
    const fee = '1000000';

    say('Preparando la instalación del Wasm. Firmá la primera transacción en Varial…');
    const install = new TransactionBuilder(account, { fee, networkPassphrase: TESTNET_PASSPHRASE })
      .addOperation(Operation.uploadContractWasm({ wasm }))
      .setTimeout(300)
      .build();
    await signAndSend(server, wallet, address, install, 'Instalación del Wasm');

    const wasmHash = hash(wasm);
    const fresh = await server.getAccount(address);
    say('Preparando la creación del contrato. Firmá la segunda transacción en Varial…');
    const create = new TransactionBuilder(fresh, { fee, networkPassphrase: TESTNET_PASSPHRASE })
      .addOperation(Operation.createCustomContract({
        address: new Address(address),
        wasmHash,
        constructorArgs: [
          new Address(address).toScVal(),
          new Address(NATIVE_XLM_SAC).toScVal(),
          nativeToScVal(PRIZE, { type: 'i128' }),
          nativeToScVal(ENTRY, { type: 'i128' }),
        ],
      }))
      .setTimeout(300)
      .build();
    const confirmation = await signAndSend(server, wallet, address, create, 'Creación del contrato');

    const contractId = Address.fromScVal(confirmation.returnValue).toString();
    const config = {
      contractId,
      sponsor: address,
      assetId: NATIVE_XLM_SAC,
      prize: Number(PRIZE),
      entryStake: Number(ENTRY),
      verified: true,
      networkPassphrase: TESTNET_PASSPHRASE,
      rpcUrl: TESTNET_RPC_URL,
    };
    result.hidden = false;
    configBox.textContent = JSON.stringify(config, null, 2);
    say(`Contrato desplegado: ${contractId}. Copiá el bloque de configuración para guardarlo en el proyecto.`);
    try {
      localStorage.setItem('cimaexpress:deployment', JSON.stringify(config));
    } catch { /* Storage is optional; the visible block is the source of truth. */ }
  } catch (error) {
    say(`No se completó el despliegue: ${error?.message ?? error}`);
  } finally {
    button.disabled = false;
  }
});
