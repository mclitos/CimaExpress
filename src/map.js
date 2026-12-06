import { ROUTES } from './game.js';

const svg = (tag, attributes) => {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  return element;
};

export function drawRoutes(container, routes = ROUTES, selected = -1) {
  container.replaceChildren();
  for (const [index, route] of routes.entries()) {
    const group = svg('g', { class: `track${selected === index ? ' active' : selected >= 0 ? ' dim' : ''}`, stroke: `var(${route.color})` });
    group.append(svg('polyline', { class: 'trail', pathLength: 1, points: route.points.map((point) => point.join(',')).join(' ') }));
    for (const [x, y] of route.points.slice(1, -1)) group.append(svg('circle', { cx: x, cy: y, r: 3, fill: 'var(--ink)' }));
    const [x, y] = route.points[2];
    const badgeX = x + (index === 2 ? 17 : -17);
    group.append(svg('circle', { class: 'badge', cx: badgeX, cy: y - 13, r: 12 }));
    const label = svg('text', { x: badgeX, y: y - 9, 'text-anchor': 'middle', 'font-size': 12 });
    label.textContent = route.id;
    group.append(label);
    container.append(group);
  }
}

export function drawSky(progress, reachesSummit) {
  document.querySelector('#dawn').setAttribute('opacity', progress);
  document.querySelector('#stars').setAttribute('opacity', 0.7 * (1 - progress));
  document.querySelector('#moon').setAttribute('transform', `translate(${282 - 105 * progress} ${176 - 219 * progress})`);
  const sunrise = reachesSummit ? Math.max(0, (progress - 0.88) / 0.12) : 0;
  document.querySelector('#sun').setAttribute('opacity', 0.8 * sunrise);
  document.querySelector('#sun').setAttribute('transform', `translate(528 ${205 - 24 * sunrise})`);
}

export function animateClimb(route, stop, reducedMotion) {
  const runner = document.querySelector('#runner');
  const points = route.points.slice(0, stop + 1);
  const reachesSummit = stop === route.cost.length;
  runner.classList.add('visible');
  const move = (progress) => {
    const position = progress * stop;
    const index = Math.floor(position);
    const fraction = position - index;
    const [x, y] = points[index];
    const [nextX, nextY] = points[index + 1] || points[index];
    runner.setAttribute('cx', x + (nextX - x) * fraction);
    runner.setAttribute('cy', y + (nextY - y) * fraction);
    drawSky(position / route.cost.length, reachesSummit);
  };
  if (reducedMotion.matches || !stop) {
    move(1);
    return Promise.resolve();
  }
  move(0);
  return new Promise((resolve) => {
    let start;
    const tick = (time) => {
      start ??= time;
      const progress = reducedMotion.matches ? 1 : Math.min(1, (time - start) / (stop * 215));
      move(progress);
      if (progress < 1) requestAnimationFrame(tick);
      else resolve();
    };
    requestAnimationFrame(tick);
  });
}
