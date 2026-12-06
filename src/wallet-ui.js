import { freighterApi } from '@stellar/varial-sdk';
import { createWallet } from './wallet.js';

function connectWithTimeout(wallet) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Varial no respondió. Instalá o desbloqueá la extensión y volvé a intentar.')), 8_000);
    wallet.connect().then(
      value => { clearTimeout(timer); resolve(value); },
      error => { clearTimeout(timer); reject(error); },
    );
  });
}

export function mountWalletUI(root, wallet = createWallet(freighterApi)) {
  const button = root.querySelector('button');
  const status = root.querySelector('[role="status"]');
  let connected = null;
  button.addEventListener('click', async () => {
    button.disabled = true;
    status.textContent = 'Verificando Varial y la red…';
    try {
      connected = await connectWithTimeout(wallet);
      status.textContent = `Conectada a Stellar Testnet: ${connected.address}. La demo sigue siendo local y simulada; no firma ni envía jugadas.`;
    } catch (error) {
      connected = null;
      const message = error instanceof Error ? error.message : '';
      status.textContent = /Varial|Testnet|cuenta|conect|Instalá|autorizó/i.test(message)
        ? message
        : 'No se pudo conectar con Varial. Verificá que esté instalada y desbloqueada en Stellar Testnet.';
    } finally {
      button.disabled = false;
    }
  });
  return { get connected() { return connected; } };
}
