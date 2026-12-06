import './style.css';
import { resolveRoute, createAttemptStore } from './game.js';
import { drawRound, getRoundRoutes } from './rounds.js';
import { animateClimb, drawRoutes, drawSky } from './map.js';

const form = document.querySelector('#game');
const options = document.querySelector('#options');
const trails = document.querySelector('#trails');
const confirm = form.querySelector('[type=submit]');
const reset = form.querySelector('.reset');
const status = document.querySelector('#status');
const runner = document.querySelector('#runner');
const flag = document.querySelector('#flag');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const dialog = document.querySelector('#result-dialog');
const resultTitle = document.querySelector('#result-title');
const resultSummary = document.querySelector('#result-summary');
const resultRoute = document.querySelector('#result-route');
const resultAction = document.querySelector('#result-action');
const store = createAttemptStore();
const inputs = [];
let savedRound = store.getRound(drawRound);
let routes = getRoundRoutes(savedRound.roundId);
let selected = -1;
let phase = 'ready';
let audioContext;

function renderRound() {
  routes = getRoundRoutes(savedRound.roundId);
  for (const [index, route] of routes.entries()) {
    let label = options.children[index];
    if (!label) {
      label = document.createElement('label');
      label.innerHTML = '<input type="radio" name="route"><span aria-hidden="true" class="route-id"></span><span><strong class="route-name"></strong><span class="cost"></span></span>';
      const input = label.querySelector('input');
      inputs.push(input);
      input.addEventListener('change', () => {
        if (phase !== 'ready') return;
        selected = inputs.indexOf(input);
        drawRoutes(trails, routes, selected);
        confirm.disabled = false;
      });
      options.append(label);
    }
    label.className = `option ${route.id.toLowerCase()}`;
    const input = label.querySelector('input');
    input.value = route.id;
    input.checked = false;
    label.querySelector('.route-id').textContent = route.id;
    label.querySelector('.route-name').textContent = route.name;
    label.querySelector('.cost').textContent = route.cost.join(' · ');
  }
  for (const selector of ['#mast-round', '#map-round', '#panel-round', '#dialog-round']) {
    document.querySelector(selector).textContent = savedRound.roundId;
  }
  drawRoutes(trails, routes);
}
renderRound();

function say(lines) {
  status.replaceChildren(...lines.map(([className, text]) => {
    const paragraph = document.createElement('p');
    paragraph.className = className;
    paragraph.textContent = text;
    return paragraph;
  }));
}

function showResult(route, result) {
  const { reason, moves, energy } = result;
  dialog.dataset.outcome = reason ? 'loss' : 'win';
  resultRoute.textContent = route.name;
  resultTitle.textContent = reason ? 'Perdiste' : '¡Ganaste!';
  resultSummary.textContent = reason === 'energy'
    ? 'Superaste el límite de energía. No se movieron fondos.'
    : reason === 'moves'
      ? 'Superaste el límite de movimientos. No se movieron fondos.'
      : 'Resultado de la demo: 10 USDC simulados. No se movieron fondos.';
  resultAction.textContent = reason ? 'Intentar de nuevo' : 'Volver al mapa';
  dialog.showModal();
  if (!store.persistent) say([
    ['outcome', reason ? 'No pudiste completar la ruta.' : '¡Llegaste a la cima!'],
    ['totals', `${moves} movimientos · ${energy} de energía`],
    ['', reason ? 'No se movieron fondos.' : 'Premio simulado de 10 USDC. No se movieron fondos.'],
    ['storage-note', 'El almacenamiento local no está disponible; el intento solo se conserva en esta pestaña.'],
  ]);
  if (!reason) playSuccessTone();
}

function enableAudio() {
  try {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return;
    audioContext ??= new Audio();
    if (audioContext.state === 'suspended') audioContext.resume().catch(() => {});
  } catch { /* Audio is optional. */ }
}

function playSuccessTone() {
  if (audioContext?.state !== 'running') return;
  const start = audioContext.currentTime;
  for (const [index, frequency] of [523.25, 659.25, 783.99].entries()) {
    const at = start + index * 0.095;
    const note = audioContext.createOscillator();
    const volume = audioContext.createGain();
    note.type = 'sine';
    note.frequency.value = frequency;
    volume.gain.setValueAtTime(0, at);
    volume.gain.linearRampToValueAtTime(0.085, at + 0.022);
    volume.gain.linearRampToValueAtTime(0, at + 0.19);
    note.connect(volume);
    volume.connect(audioContext.destination);
    note.onended = () => { note.disconnect(); volume.disconnect(); };
    note.start(at);
    note.stop(at + 0.195);
  }
}

function displaySavedAttempt(attempt) {
  if (!attempt?.routeId) return;
  const routeIndex = routes.findIndex(({ id }) => id === attempt.routeId);
  if (routeIndex < 0) {
    store.reset();
    return;
  }
  const route = routes[routeIndex];
  const result = resolveRoute(route);
  if (result.outcome !== attempt.outcome) {
    store.reset();
    return;
  }
  phase = 'finished';
  options.disabled = true;
  inputs[routeIndex].checked = true;
  confirm.disabled = true;
  reset.hidden = false;
  drawRoutes(trails, routes, routeIndex);
  runner.classList.add('visible');
  runner.setAttribute('cx', route.points[result.stop][0]);
  runner.setAttribute('cy', route.points[result.stop][1]);
  flag.classList.toggle('visible', !result.reason);
  drawSky(result.stop / route.cost.length, !result.reason);
  say([
    ['outcome', result.reason === 'energy' ? 'No alcanzó la energía' : result.reason === 'moves' ? 'No alcanzaron los movimientos' : '¡Llegaste a la cima!'],
    ['totals', `${result.moves} movimientos · ${result.energy} de energía`],
    ['', result.reason ? 'No pudiste recorrer el tramo ' + (result.stop + 1) + '. No se movieron fondos.' : 'Premio simulado de 10 USDC. No se movieron fondos.'],
  ]);
  if (!store.persistent) say([
    ['outcome', result.reason ? 'No pudiste completar la ruta.' : '¡Llegaste a la cima!'],
    ['totals', `${result.moves} movimientos · ${result.energy} de energía`],
    ['', result.reason ? 'No se movieron fondos.' : 'Premio simulado de 10 USDC. No se movieron fondos.'],
    ['storage-note', 'El almacenamiento local no está disponible; el intento solo se conserva en esta pestaña.'],
  ]);
}

function resetDemo() {
  if (dialog.open) dialog.close();
  store.reset();
  form.reset();
  savedRound = store.getRound(drawRound);
  selected = -1;
  renderRound();
  options.disabled = false;
  confirm.disabled = true;
  reset.hidden = true;
  phase = 'ready';
  selected = -1;
  status.replaceChildren();
  runner.classList.remove('visible');
  flag.classList.remove('visible');
  drawSky(0, false);
  inputs[0].focus();
}

resultAction.addEventListener('click', () => {
  const retry = dialog.dataset.outcome === 'loss';
  dialog.close();
  if (retry) resetDemo();
});
reset.addEventListener('click', resetDemo);
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (phase !== 'ready' || selected < 0) return;
  phase = 'pending';
  options.disabled = true;
  confirm.disabled = true;
  enableAudio();
  say([['', 'Verificando jugada simulada…']]);
  const route = routes[selected];
  const result = resolveRoute(route);
  // Fix the local attempt at submission. The pending state and climb only present it.
  store.complete({ routeId: route.id, outcome: result.outcome });
  await new Promise((resolve) => setTimeout(resolve, 500));
  await animateClimb(route, result.stop, reducedMotion);
  flag.classList.toggle('visible', !result.reason);
  const title = result.reason === 'energy' ? 'No alcanzó la energía' : result.reason === 'moves' ? 'No alcanzaron los movimientos' : '¡Llegaste a la cima!';
  const message = result.reason ? `No pudiste recorrer el tramo ${result.stop + 1}. No se movieron fondos.` : 'Premio simulado de 10 USDC. No se movieron fondos.';
  say([['outcome', title], ['totals', `${result.moves} movimientos · ${result.energy} de energía`], ['', message]]);
  if (!store.persistent) say([
    ['outcome', result.reason ? 'No pudiste completar la ruta.' : '¡Llegaste a la cima!'],
    ['totals', `${result.moves} movimientos · ${result.energy} de energía`],
    ['', result.reason ? 'No se movieron fondos.' : 'Premio simulado de 10 USDC. No se movieron fondos.'],
    ['storage-note', 'El almacenamiento local no está disponible; el intento solo se conserva en esta pestaña.'],
  ]);
  phase = 'finished';
  reset.hidden = false;
  reset.focus();
  showResult(route, result);
});

displaySavedAttempt(store.read());
