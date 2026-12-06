import './style.css';
import { formatXlm, LEDGER_WINDOW, loadTransparency } from './transparency.js';

const byId = id => document.getElementById(id);
const amountLabel = stroops => `${formatXlm(stroops)} XLM · ${stroops} stroops`;

function renderMovements(movements) {
  const list = byId('movement-list');
  list.replaceChildren();
  if (!movements.length) {
    byId('transparency-empty').hidden = false;
    return;
  }
  byId('transparency-empty').hidden = true;
  for (const movement of movements) {
    const item = document.createElement('li');
    item.className = 'movement-row';
    const details = document.createElement('div');
    const title = document.createElement('h3');
    title.textContent = movement.kind;
    const amount = document.createElement('p');
    amount.textContent = movement.amount === null ? 'El evento no incluye un importe monetario.' : amountLabel(movement.amount);
    const metadata = document.createElement('p');
    metadata.className = 'movement-meta';
    metadata.textContent = `Ledger ${movement.ledger}${movement.roundId === null ? '' : ` · Ronda ${movement.roundId}`}`;
    const link = document.createElement('a');
    link.href = movement.href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = 'Ver transacción en Stellar Expert';
    details.append(title, amount, metadata, link);
    item.append(details);
    list.append(item);
  }
}

export function renderTransparency(data) {
  byId('contract-id').textContent = data.contractId;
  byId('network-name').textContent = data.network;
  byId('native-balance').textContent = amountLabel(data.nativeBalance);
  byId('available-balance').textContent = amountLabel(data.available);
  byId('reserved-balance').textContent = amountLabel(data.reserved);
  byId('pending-balance').textContent = amountLabel(data.pending);
  byId('ledger-window').textContent = `Eventos de los últimos ${LEDGER_WINDOW.toLocaleString('es-CR')} ledgers (desde ${data.startLedger} hasta ${data.latestLedger}); no es el historial completo del contrato.`;
  renderMovements(data.movements ?? []);
  byId('transparency-content').hidden = false;
  byId('transparency-error').hidden = true;
  byId('transparency-empty').hidden = data.movements?.length > 0;
}

export async function startTransparency({ config, injected = globalThis.__CIMA_TRANSPARENCY_DOUBLES__ } = {}) {
  const status = byId('transparency-status');
  const refresh = byId('refresh-transparency');
  const update = async () => {
    refresh.disabled = true;
    status.textContent = 'Consultando Stellar Testnet…';
    byId('transparency-error').hidden = true;
    try {
      const data = await loadTransparency({ config: config ?? injected?.config, injected });
      renderTransparency(data);
      status.textContent = 'Datos leídos de Stellar Testnet.';
    } catch (error) {
      byId('transparency-content').hidden = true;
      byId('transparency-empty').hidden = true;
      byId('transparency-error').hidden = false;
      byId('transparency-error').textContent = error instanceof Error ? error.message : String(error);
      status.textContent = 'No se pudieron cargar los datos.';
    } finally {
      refresh.disabled = false;
    }
  };
  refresh.addEventListener('click', update);
  await update();
}

if (typeof document !== 'undefined' && byId('refresh-transparency')) startTransparency();
