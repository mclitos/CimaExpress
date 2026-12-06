import { getRoundRoutes } from './rounds.js';
import { drawRoutes } from './map.js';

export function renderPlayerRound({ round, options, trails, status, deadline, onSelect }) {
  const catalogId = String(round.catalog_id ?? round.catalogId);
  const routes = getRoundRoutes(catalogId);
  options.replaceChildren();
  options.disabled = false;
  for (const [position, route] of routes.entries()) {
    const label = document.createElement('label');
    label.className = `option ${String.fromCharCode(97 + position)}`;
    label.innerHTML = '<input type="radio" name="route"><span aria-hidden="true" class="route-id"></span><span><strong class="route-name"></strong><span class="cost"></span></span>';
    const input = label.querySelector('input');
    input.value = String(position);
    label.querySelector('.route-id').textContent = String.fromCharCode(65 + position);
    label.querySelector('.route-name').textContent = route.name;
    label.querySelector('.cost').textContent = route.cost.join(' · ');
    input.addEventListener('change', () => onSelect(position, routes));
    options.append(label);
  }
  const roundId = String(round.id);
  document.querySelector('#route-hint').textContent = `Elegí una ruta para la ronda ${roundId}.`;
  for (const selector of ['#mast-round', '#map-round', '#panel-round']) document.querySelector(selector).textContent = roundId;
  const ends = new Date(Number(round.deadline) * 1000);
  deadline.textContent = `Vence: ${ends.toLocaleString('es-CR')}`;
  drawRoutes(trails, routes);
  status.textContent = '';
  return routes;
}

export function showNoOpenRound(status) {
  status.textContent = 'Pedile al sponsor que prepare una ronda.';
}

export function showExpiredRound({ status, options, confirm }) {
  document.querySelector('#route-hint').textContent = 'Esta ronda venció.';
  options.replaceChildren();
  options.disabled = true;
  confirm.disabled = true;
  status.textContent = 'La ronda venció.';
}
