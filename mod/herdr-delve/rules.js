export function newState(seed) {
  return { rules: 1, rng: seed >>> 0, run: null };
}

// An action is transient. Only a record closes a step and checkpoints its gain.
export function createRules({ table, areas }) {
  function advance(state, input) {
    const run = state.run;
    if (input === 'depart' && !run) {
      return { state: { ...state, run: { area: table.startArea, step: 1, action: 0, gains: 0, complete: false } }, events: [] };
    }
    if (input !== 'beat' || !run || run.complete) return { state, events: [] };

    const search = table.search;
    const action = { type: 'action', code: search.actions[run.action] };
    if (run.action + 1 < search.actions.length) {
      return { state: { ...state, run: { ...run, action: run.action + 1 } }, events: [action] };
    }
    const rng = (Math.imul(1664525, state.rng) + 1013904223) >>> 0;
    const amount = Math.round(search.base * (search.minFactor + rng / 0x100000000 * (search.maxFactor - search.minFactor)));
    const complete = run.step === areas[run.area].steps;
    const record = { type: 'record', step: run.step, amount };
    return { state: { ...state, rng, run: { ...run, action: 0, step: complete ? run.step : run.step + 1, gains: run.gains + amount, complete } }, events: [action, record] };
  }
  return { advance };
}
