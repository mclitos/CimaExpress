import test from 'node:test';
import assert from 'node:assert/strict';
import { ROUTES, resolveRoute, createAttemptStore } from '../src/game.js';

const memoryStorage = () => {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
};

test('ronda 01 conserva sus tres rutas fijas y costos visibles', () => {
  assert.deepEqual(ROUTES.map(({ id, name, cost }) => ({ id, name, cost })), [
    { id: 'A', name: 'Cresta Norte', cost: [1, 2, 1, 2, 1, 1] },
    { id: 'B', name: 'Pared Rocosa', cost: [2, 3, 2, 2] },
    { id: 'C', name: 'Vuelta del Valle', cost: [1, 0, 1, 0, 1, 1, 0, 1] },
  ]);
});

test('resuelve victoria con el límite exacto y no revela totales antes del resultado', () => {
  assert.deepEqual(resolveRoute(ROUTES[0]), {
    outcome: 'win', reason: null, stop: 6, moves: 6, energy: 8,
  });
});

test('pierde en el primer tramo que excede energía o movimientos', () => {
  assert.deepEqual(resolveRoute(ROUTES[1]), {
    outcome: 'loss', reason: 'energy', stop: 3, moves: 4, energy: 9,
  });
  assert.deepEqual(resolveRoute(ROUTES[2]), {
    outcome: 'loss', reason: 'moves', stop: 7, moves: 8, energy: 5,
  });
});

test('guarda la jugada terminada para recargas y permite reinicio explícito', () => {
  const storage = memoryStorage();
  const store = createAttemptStore(storage);
  assert.equal(store.read(), null);
  store.complete({ routeId: 'A', outcome: 'win' });
  assert.deepEqual(createAttemptStore(storage).read(), { routeId: 'A', outcome: 'win' });
  store.reset();
  assert.equal(createAttemptStore(storage).read(), null);
});

test('persiste la ronda desde el sorteo y conserva ronda e intento al reconstruir el store', () => {
  const storage = memoryStorage();
  const first = createAttemptStore(storage);
  assert.equal(first.getRound(() => ({ id: '17' })).roundId, '17');
  assert.equal(createAttemptStore(storage).getRound(() => ({ id: '03' })).roundId, '17');
  first.complete({ routeId: 'B', outcome: 'loss' });
  assert.deepEqual(createAttemptStore(storage).getRound(() => ({ id: '03' })), {
    roundId: '17', routeId: 'B', outcome: 'loss',
  });
});

test('mantiene un intento legacy de ronda 01 y el reinicio permite un sorteo nuevo', () => {
  const storage = memoryStorage();
  storage.setItem('cimaexpress:round-01', JSON.stringify({ routeId: 'A', outcome: 'win' }));
  const store = createAttemptStore(storage);
  assert.deepEqual(store.getRound(() => ({ id: '20' })), { routeId: 'A', outcome: 'win', roundId: '01' });
  store.reset();
  assert.equal(store.getRound(() => ({ id: '20' })).roundId, '20');
});

test('sigue funcionando si el almacenamiento no está disponible', () => {
  const unavailable = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('blocked'); },
    removeItem() { throw new Error('blocked'); },
  };
  const store = createAttemptStore(unavailable);
  assert.equal(store.read(), null);
  store.complete({ routeId: 'B', outcome: 'loss' });
  assert.deepEqual(store.read(), { routeId: 'B', outcome: 'loss' });
  store.reset();
  assert.equal(store.read(), null);
});
