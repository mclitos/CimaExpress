#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ROUTE_CATALOG, ROUNDS } from '../../src/rounds.js';
import { resolveRoute } from '../../src/game.js';

const workspace = fileURLToPath(new URL('../../', import.meta.url));
const contract = fileURLToPath(new URL('../Cargo.toml', import.meta.url));
const result = spawnSync('cargo', [
  'run', '--quiet', '--locked', '--offline', '--manifest-path', contract,
  '--example', 'catalog_dump',
], { cwd: workspace, encoding: 'utf8' });
if (result.error) throw result.error;
if (result.status !== 0) {
  process.stderr.write(result.stderr);
  process.exit(result.status ?? 1);
}

const routeIds = new Map(ROUTE_CATALOG.map(({ id }, index) => [id, index + 1]));
const expected = [];
for (const [index, route] of ROUTE_CATALOG.entries()) {
  const id = index + 1;
  const winning = resolveRoute({ cost: route.cost }).outcome === 'win';
  expected.push(`ROUTE\t${id}\t${route.name}\t${route.cost.join(',')}\t${winning}`);
}
for (const [index, round] of ROUNDS.entries()) {
  assert.equal(round.id, String(index + 1).padStart(2, '0'), `frontend round ID at ${index + 1}`);
  const ids = round.routes.map((routeId) => {
    assert.ok(routeIds.has(routeId), `unknown frontend route ${routeId} in round ${round.id}`);
    return routeIds.get(routeId);
  });
  expected.push(`ROUND\t${index + 1}\t${ids.join(',')}`);
}

const actual = result.stdout.trimEnd().split('\n');
assert.equal(ROUTE_CATALOG.length, 8, 'frontend route count');
assert.equal(ROUNDS.length, 30, 'frontend round count');
assert.deepEqual(actual, expected, 'Rust public catalog must exactly match frontend catalog');

const winsBySlot = [0, 0, 0];
for (const round of ROUNDS) {
  const winners = round.routes
    .map((id) => resolveRoute(ROUTE_CATALOG.find((route) => route.id === id)).outcome === 'win');
  assert.equal(winners.filter(Boolean).length, 1, `one winning route in round ${round.id}`);
  winners.forEach((wins, slot) => { if (wins) winsBySlot[slot]++; });
}
assert.deepEqual(winsBySlot, [10, 10, 10], 'winning route count per position');
console.log('Catalog parity passed: 8 routes, 30 ordered rounds, 10 wins per position.');
