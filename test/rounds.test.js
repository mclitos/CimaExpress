import test from 'node:test';
import assert from 'node:assert/strict';
import { ROUTE_CATALOG, ROUNDS, drawRound, getRoundRoutes } from '../src/rounds.js';
import { resolveRoute } from '../src/game.js';

const expected = [
  ['G1','P1','P2'],['P1','G2','P2'],['P1','P2','G3'],['P1','G1','P3'],['P1','P3','G2'],
  ['G3','P1','P3'],['P1','P4','G1'],['G2','P1','P4'],['P1','G3','P4'],['G1','P1','P5'],
  ['P1','G2','P5'],['P1','P5','G3'],['P2','G1','P3'],['P2','P3','G2'],['G3','P2','P3'],
  ['P2','P4','G1'],['G2','P2','P4'],['P2','G3','P4'],['G1','P2','P5'],['P2','G2','P5'],
  ['P2','P5','G3'],['P3','G1','P4'],['P3','P4','G2'],['G3','P3','P4'],['P3','P5','G1'],
  ['G2','P3','P5'],['P3','G3','P5'],['G1','P4','P5'],['P4','G2','P5'],['P4','P5','G3'],
];

test('catálogo contiene exactamente las 30 combinaciones documentadas en orden', () => {
  assert.deepEqual(ROUNDS.map(({ routes }) => routes), expected);
  assert.deepEqual(ROUNDS.map(({ id }) => id), expected.map((_, index) => String(index + 1).padStart(2, '0')));
});

test('las 30 combinaciones tienen exactamente una solución y cada slot gana 10 veces', () => {
  const winsBySlot = [0, 0, 0];
  for (const round of ROUNDS) {
    const routes = getRoundRoutes(round.id);
    const wins = routes.map((route) => resolveRoute(route).outcome === 'win');
    assert.equal(wins.filter(Boolean).length, 1, round.id);
    winsBySlot[wins.indexOf(true)]++;
  }
  assert.deepEqual(winsBySlot, [10, 10, 10]);
});

test('rutas asignan identidad y costos canónicos conservando los slots A, B y C', () => {
  assert.deepEqual(getRoundRoutes('01').map(({ id, catalogId, name, cost }) => ({ id, catalogId, name, cost })), [
    { id: 'A', catalogId: 'G1', name: 'Cresta Norte', cost: [1,2,1,2,1,1] },
    { id: 'B', catalogId: 'P1', name: 'Pared Rocosa', cost: [2,3,2,2] },
    { id: 'C', catalogId: 'P2', name: 'Vuelta del Valle', cost: [1,0,1,0,1,1,0,1] },
  ]);
  assert.deepEqual(ROUTE_CATALOG.map(({ id, name, cost }) => ({ id, name, cost })), [
    { id: 'G1', name: 'Cresta Norte', cost: [1,2,1,2,1,1] },
    { id: 'G2', name: 'Sendero del Bosque', cost: [1,0,1,1,1,1,1] },
    { id: 'G3', name: 'Paso de la Laguna', cost: [1,1,2,1,1,1,1] },
    { id: 'P1', name: 'Pared Rocosa', cost: [2,3,2,2] },
    { id: 'P2', name: 'Vuelta del Valle', cost: [1,0,1,0,1,1,0,1] },
    { id: 'P3', name: 'Filo del Viento', cost: [2,2,2,1,2,1] },
    { id: 'P4', name: 'Quebrada Larga', cost: [1,0,1,1,0,1,1,1,1] },
    { id: 'P5', name: 'Atajo del Mirador', cost: [1,2,1,1,1,2,1] },
  ]);
});

test('sorteo cubre límites, permanece acotado y rechaza valores aleatorios fuera de rango', () => {
  assert.equal(drawRound(() => 0).id, '01');
  assert.equal(drawRound(() => 0.999999).id, '30');
  assert.equal(drawRound(() => 0.5).id, '16');
  assert.throws(() => drawRound(() => 1), RangeError);
  assert.throws(() => drawRound(() => -0.1), RangeError);
});
