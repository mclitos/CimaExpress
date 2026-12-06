export const LIMITS = Object.freeze({ moves: 7, energy: 8 });
export const ROUTES = Object.freeze([
  Object.freeze({ id: 'A', name: 'Cresta Norte', color: '--sun', cost: Object.freeze([1, 2, 1, 2, 1, 1]), points: [[354, 365], [241, 321], [165, 275], [213, 209], [262, 169], [312, 113], [370, 62]] }),
  Object.freeze({ id: 'B', name: 'Pared Rocosa', color: '--lime', cost: Object.freeze([2, 3, 2, 2]), points: [[354, 365], [316, 293], [355, 216], [329, 150], [370, 62]] }),
  Object.freeze({ id: 'C', name: 'Vuelta del Valle', color: '--sky', cost: Object.freeze([1, 0, 1, 0, 1, 1, 0, 1]), points: [[354, 365], [423, 350], [502, 345], [569, 310], [559, 274], [496, 239], [467, 194], [437, 132], [370, 62]] }),
]);

export function resolveRoute(route) {
  let energy = 0;
  let reason = null;
  let stop = route.cost.length;
  for (const [index, step] of route.cost.entries()) {
    energy += step;
    if (index === LIMITS.moves || energy > LIMITS.energy) {
      reason = index === LIMITS.moves ? 'moves' : 'energy';
      stop = index;
      break;
    }
  }
  return {
    outcome: reason ? 'loss' : 'win',
    reason,
    stop,
    moves: route.cost.length,
    energy: route.cost.reduce((total, step) => total + step, 0),
  };
}

export function createAttemptStore(storage) {
  let memory = null;
  try {
    storage ??= globalThis.localStorage;
  } catch {
    storage = null;
  }
  let persistent = Boolean(storage);
  const key = 'cimaexpress:round';
  const legacyKey = 'cimaexpress:round-01';
  const save = (value) => {
    memory = value;
    if (!persistent) return;
    try {
      storage.setItem(key, JSON.stringify(value));
    } catch {
      persistent = false;
    }
  };
  return {
    get persistent() { return persistent; },
    read() {
      if (!persistent) return memory;
      try {
        const value = storage.getItem(key) ?? storage.getItem(legacyKey);
        memory = value ? JSON.parse(value) : null;
      } catch {
        persistent = false;
      }
      return memory;
    },
    getRound(draw) {
      const saved = this.read();
      if (saved?.roundId) return saved;
      if (saved?.routeId) return { ...saved, roundId: '01' };
      const roundId = draw().id;
      const round = { ...(saved ?? {}), roundId };
      save(round);
      return round;
    },
    complete(attempt) {
      save({ ...(memory?.roundId ? { roundId: memory.roundId } : {}), ...attempt });
    },
    reset() {
      memory = null;
      if (!persistent) return;
      try {
        storage.removeItem(key);
        storage.removeItem(legacyKey);
      } catch {
        persistent = false;
      }
    },
  };
}
