import { ROUTES as ROUND_ONE_ROUTES } from './game.js';

const route = (id, name, cost, color) => Object.freeze({ id, name, cost: Object.freeze(cost), color });
export const ROUTE_CATALOG = Object.freeze([
  route('G1', 'Cresta Norte', [1,2,1,2,1,1], '--sun'),
  route('G2', 'Sendero del Bosque', [1,0,1,1,1,1,1], '--lime'),
  route('G3', 'Paso de la Laguna', [1,1,2,1,1,1,1], '--sky'),
  route('P1', 'Pared Rocosa', [2,3,2,2], '--sun'),
  route('P2', 'Vuelta del Valle', [1,0,1,0,1,1,0,1], '--lime'),
  route('P3', 'Filo del Viento', [2,2,2,1,2,1], '--sky'),
  route('P4', 'Quebrada Larga', [1,0,1,1,0,1,1,1,1], '--sun'),
  route('P5', 'Atajo del Mirador', [1,2,1,1,1,2,1], '--lime'),
]);

const combinations = [
  ['G1','P1','P2'],['P1','G2','P2'],['P1','P2','G3'],['P1','G1','P3'],['P1','P3','G2'],
  ['G3','P1','P3'],['P1','P4','G1'],['G2','P1','P4'],['P1','G3','P4'],['G1','P1','P5'],
  ['P1','G2','P5'],['P1','P5','G3'],['P2','G1','P3'],['P2','P3','G2'],['G3','P2','P3'],
  ['P2','P4','G1'],['G2','P2','P4'],['P2','G3','P4'],['G1','P2','P5'],['P2','G2','P5'],
  ['P2','P5','G3'],['P3','G1','P4'],['P3','P4','G2'],['G3','P3','P4'],['P3','P5','G1'],
  ['G2','P3','P5'],['P3','G3','P5'],['G1','P4','P5'],['P4','G2','P5'],['P4','P5','G3'],
];
export const ROUNDS = Object.freeze(combinations.map((routes, index) => Object.freeze({
  id: String(index + 1).padStart(2, '0'), routes: Object.freeze(routes),
})));

function pointsForSlot(slot, legs) {
  const start = [354, 365];
  const summit = [370, 62];
  const spread = [-138, 0, 138][slot];
  return Array.from({ length: legs + 1 }, (_, index) => {
    const progress = index / legs;
    if (index === 0) return start;
    if (index === legs) return summit;
    const curve = Math.sin(Math.PI * progress);
    const x = start[0] + (summit[0] - start[0]) * progress + spread * curve;
    const y = start[1] + (summit[1] - start[1]) * progress + (slot === 1 ? 0 : 18 * curve);
    return [Math.round(x), Math.round(y)];
  });
}

export function getRoundRoutes(roundId) {
  const round = ROUNDS.find(({ id }) => id === String(roundId).padStart(2, '0'));
  if (!round) throw new RangeError(`Ronda desconocida: ${roundId}`);
  return round.routes.map((catalogId, index) => {
    const definition = ROUTE_CATALOG.find(({ id }) => id === catalogId);
    const legacy = ROUND_ONE_ROUTES[index];
    const points = round.id === '01' && legacy.cost.length === definition.cost.length
      ? legacy.points
      : pointsForSlot(index, definition.cost.length);
    return Object.freeze({ ...definition, id: legacy.id, catalogId, points });
  });
}

export function drawRound(random = Math.random) {
  const value = random();
  if (!(value >= 0 && value < 1)) throw new RangeError('El valor aleatorio debe estar entre 0 y 1');
  return ROUNDS[Math.floor(value * ROUNDS.length)];
}
