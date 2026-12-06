import './style.css';
import { drawRoutes, drawSky } from './map.js';
import { resolveRoute } from './game.js';
import { createWallet } from './wallet.js';
import { createTestnetServer } from './stellar.js';
import { createTestnetRoundClient } from './round-client.js';
import { readDeploymentConfig } from './deployment-config.js';
import { renderPlayerRound, showExpiredRound, showNoOpenRound } from './player-ui.js';
import { prepareNextRound, showSponsorRecovery } from './sponsor-ui.js';

const board = document.querySelector('.board');
const map = board.querySelector('.map');
const panel = board.querySelector('.panel');
const walletCard = document.querySelector('#varial');
const metrics = document.querySelector('.metrics');
const sideColumn = document.createElement('aside');
sideColumn.className = 'side-column';
sideColumn.append(walletCard, panel);
board.insertBefore(sideColumn, map);
panel.querySelector('#deadline').before(metrics);

const form = document.querySelector('#game');
const options = document.querySelector('#options');
const status = document.querySelector('#status');
const deadline = document.querySelector('#deadline');
const routeHint = document.querySelector('#route-hint');
const trails = document.querySelector('#trails');
const confirm = form.querySelector('[type=submit]');
const connect = document.querySelector('.wallet-connect');
const walletStatus = document.querySelector('#varial [role=status]');
const sponsorButton = document.querySelector('#prepare-round');
const sponsorStatus = document.querySelector('#sponsor-status');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const resultDialog = document.querySelector('#result-dialog');
const resultTitle = document.querySelector('#result-title');
const resultSummary = document.querySelector('#result-summary');
const resultKicker = document.querySelector('#result-kicker');
const resultHash = document.querySelector('#result-hash');
const resultPrimary = document.querySelector('#result-primary');
const routeTitle = document.querySelector('#route-title');
routeTitle.tabIndex = -1;
let dialogReturnFocus = null;
resultDialog.addEventListener('close', () => {
  const target = dialogReturnFocus;
  dialogReturnFocus = null;
  (target?.isConnected && !target.disabled ? target : routeTitle).focus({ preventScroll: true });
});
const config = window.__CIMA_TEST_DOUBLES__?.config ?? readDeploymentConfig();
const injected = window.__CIMA_TEST_DOUBLES__;
let wallet = injected?.wallet ?? createWallet();
let client = injected?.client ?? null;
let account = null;
let round = null;
let routes = [];
let selected = -1;
let busy = false;
let sponsorExpiryTimer = null;
const sponsorButtonLabel = 'Preparar la próxima ronda';
const sponsorOpenRoundHint = 'Podés seguir jugando esta ronda o esperar a que termine.';
const roundStatus = value => Array.isArray(value) ? value[0] : typeof value === 'string' ? value : Object.keys(value ?? {})[0];

async function refreshSponsorRoundState() {
  if (sponsorExpiryTimer !== null) clearTimeout(sponsorExpiryTimer);
  sponsorExpiryTimer = null;
  try {
    const open = await client.findOpenRound(account);
    const active = open && ['Open', 'Lost'].includes(roundStatus(open.status)) && Number(open.deadline) > Math.floor(Date.now() / 1000);
    if (active) {
      sponsorButton.textContent = `Ronda abierta · ID ${open.id}`;
      sponsorButton.disabled = true;
      if (!sponsorStatus.textContent.includes(sponsorOpenRoundHint)) {
        if (sponsorStatus.textContent) sponsorStatus.append(document.createTextNode(` ${sponsorOpenRoundHint}`));
        else sponsorStatus.textContent = sponsorOpenRoundHint;
      }
      sponsorExpiryTimer = setTimeout(refreshSponsorRoundState, Math.max(0, Number(open.deadline) * 1000 - Date.now() + 50));
    } else {
      sponsorButton.textContent = sponsorButtonLabel;
      sponsorButton.disabled = false;
      for (const node of sponsorStatus.childNodes) {
        if (node.nodeType === Node.TEXT_NODE) node.textContent = node.textContent.replace(sponsorOpenRoundHint, '').trim();
      }
    }
  } catch (error) {
    sponsorButton.textContent = sponsorButtonLabel;
    sponsorButton.disabled = false;
    sponsorStatus.textContent = `No se pudo consultar la ronda abierta: ${error instanceof Error ? error.message : String(error)}`;
  }
}

function showFailure(error, target = status) {
  target.textContent = error instanceof Error ? error.message : String(error);
}

async function loadRound() {
  status.textContent = 'Buscando una ronda abierta…';
  routeHint.textContent = 'Consultando la ronda abierta…';
  const found = await client.findOpenRound(account);
  round = found;
  if (!round) {
    routeHint.textContent = 'Esperando que el sponsor prepare una ronda.';
    options.replaceChildren();
    options.disabled = true;
    confirm.disabled = true;
    deadline.textContent = '';
    showNoOpenRound(status);
    return;
  }
  if (Number(round.deadline) <= Math.floor(Date.now() / 1000)) {
    showExpiredRound({ status, options, confirm });
    return;
  }
  routes = renderPlayerRound({ round, options, trails, status, deadline, onSelect(position, allRoutes) {
    selected = position;
    routes = allRoutes;
    confirm.disabled = false;
    const labels = [...options.querySelectorAll('label')];
    labels.forEach((label, index) => label.classList.toggle('selected', index === position));
    drawRoutes(trails, allRoutes, position);
  } });
  selected = -1;
  confirm.disabled = true;
  if (['Lost', 'loss'].includes(roundStatus(round.status))) {
    const previous = routes.findIndex(route => String(route.catalogId) === String(round.selected_route ?? round.selectedRoute));
    if (previous >= 0) {
      selected = previous;
      options.querySelectorAll('input')[previous].checked = true;
      confirm.disabled = false;
      drawRoutes(trails, routes, previous);
    }
  }
}

function formatXlm(stroops) {
  return (Number(BigInt(stroops)) / 10_000_000).toLocaleString('es-CR', { maximumFractionDigits: 7 });
}

function clearPreviousResult() {
  const map = document.querySelector('.map');
  map.classList.remove('celebrate');
  const runner = document.querySelector('#runner');
  runner.classList.remove('visible');
  const flag = document.querySelector('#flag');
  flag.classList.remove('visible', 'planted');
  drawSky(0, false);
}

function animateLiveResult(route, stop, won) {
  const map = document.querySelector('.map');
  const runner = document.querySelector('#runner');
  const flag = document.querySelector('#flag');
  map.classList.remove('celebrate');
  flag.classList.remove('visible', 'planted');
  runner.classList.add('visible');
  const move = progress => {
    const distance = progress * stop;
    const index = Math.min(Math.floor(distance), stop);
    const fraction = index === stop ? 0 : distance - index;
    const [x, y] = route.points[index];
    const [nextX, nextY] = route.points[index + 1] ?? route.points[index];
    runner.setAttribute('cx', String(x + (nextX - x) * fraction));
    runner.setAttribute('cy', String(y + (nextY - y) * fraction));
    drawSky((progress * stop) / route.cost.length, won);
  };
  const finish = () => {
    move(1);
    if (won) {
      flag.classList.add('visible', 'planted');
      map.classList.add('celebrate');
    }
  };
  if (reducedMotion.matches || stop === 0) {
    finish();
    return Promise.resolve();
  }
  move(0);
  return new Promise(resolve => {
    let start;
    const duration = Math.min(1450, stop * 150);
    const tick = time => {
      start ??= time;
      const progress = reducedMotion.matches ? 1 : Math.min(1, (time - start) / duration);
      if (progress < 1) {
        move(progress);
        requestAnimationFrame(tick);
      } else {
        finish();
        resolve();
      }
    };
    requestAnimationFrame(tick);
  });
}

function showConfirmedResult({ won, loss, hash }) {
  resultDialog.dataset.outcome = won ? 'win' : 'loss';
  resultKicker.textContent = won ? 'Resultado confirmado en Stellar Testnet' : 'Intento confirmado en Stellar Testnet';
  resultTitle.textContent = won ? '¡Ganaste!' : 'Perdiste';
  resultSummary.textContent = won
    ? `El premio de ${formatXlm(config.prize)} XLM se acreditó a tu wallet.`
    : `Perdiste este intento. ${loss.reason === 'energy' ? 'Superaste el límite de energía.' : loss.reason === 'moves' ? 'Superaste el límite de movimientos.' : 'No completaste la ruta.'}`;
  resultHash.textContent = hash ? `Transacción: ${hash}` : '';
  resultHash.hidden = !hash;
  resultPrimary.textContent = won ? 'Ver la ronda' : 'Cerrar';
  resultPrimary.onclick = () => resultDialog.close();
  dialogReturnFocus = won ? routeTitle : options.querySelectorAll('input')[selected];
  resultDialog.showModal();
  resultPrimary.focus();
}

async function sendAttempt() {
  if (busy || !round || selected < 0) return;
  busy = true;
  confirm.disabled = true;
  options.disabled = true;
  status.textContent = 'Confirmá una firma en Varial para enviar esta jugada…';
  clearPreviousResult();
  try {
    const result = await client.send({ type: 'submit', roundId: Number(round.id), invited: account, position: selected }, account);
    if (result?.status !== 'confirmed') throw new Error('La jugada todavía no está confirmada; no se mostrará un resultado.');
    const updated = await client.round(Number(round.id), account);
    if (!updated) throw new Error('No se pudo volver a leer el resultado confirmado de la ronda.');
    round = updated;
    const outcome = roundStatus(round.status);
    if (!['Won', 'won', 'Lost', 'loss'].includes(outcome)) throw new Error('El resultado confirmado de la ronda todavía no está disponible.');
    const won = ['Won', 'won'].includes(outcome);
    await refreshSponsorRoundState();
    const route = routes[selected];
    const loss = resolveRoute(route);
    status.textContent = '';
    await animateLiveResult(route, won ? route.cost.length : loss.stop, won);
    showConfirmedResult({ won, loss, hash: result.hash ?? result.result?.hash ?? '' });
    options.disabled = won;
  } catch (error) {
    options.disabled = false;
    showFailure(error);
  } finally {
    busy = false;
  }
}

form.addEventListener('submit', event => { event.preventDefault(); sendAttempt(); });
connect.addEventListener('click', async () => {
  connect.disabled = true;
  walletStatus.textContent = 'Verificando Varial y la red…';
  try {
    const connected = await wallet.connect();
    account = connected.address;
    if (!config) throw new Error('Falta VITE_CIMA_TESTNET_VERIFIED=true y la configuración de despliegue Testnet.');
    client ??= injected?.client ?? createTestnetRoundClient({ config, server: createTestnetServer(), wallet });
    walletStatus.textContent = `Conectada · ${account}`;
    connect.hidden = true;
    document.querySelector('#varial').classList.add('connected');
    if (account === config.sponsor) {
      sponsorButton.hidden = false;
      showSponsorRecovery({ client, status: sponsorStatus });
      await refreshSponsorRoundState();
    }
    await loadRound();
  } catch (error) {
    showFailure(error);
    walletStatus.textContent = error instanceof Error ? error.message : String(error);
  } finally {
    connect.disabled = false;
  }
});

sponsorButton.addEventListener('click', () => prepareNextRound({
  client, account, config, button: sponsorButton, status: sponsorStatus,
  onPrepared: async () => {
    await refreshSponsorRoundState();
    await loadRound();
  },
}));
