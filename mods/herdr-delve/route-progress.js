import { cellParts } from './ladder.js';

// Selection, clears and unlocks are independent: new content can insert a
// frontier below a previously unlocked cell without relocking that cell.
export function nearbyCells(cells, state) {
  const active = state.run?.cell || state.cell;
  const index = cells.indexOf(active);
  if (index < 0) return [];
  const cleared = state.cleared ?? [];
  const frontier = cells.find(cell => !cleared.includes(cell)) ?? cells[cells.length - 1];
  return cells.slice(Math.max(0, index - 2), index + 2).map(cell => ({
    cell, current: cell === active, frontier: cell === frontier,
    cleared: cleared.includes(cell), locked: !(state.unlocked ?? []).includes(cell),
  }));
}

export function routeStops(state, areas) {
  const { run } = state;
  const camp = !run || run.supply > 0;
  const stops = [{ kind: 'camp', status: camp ? 'current' : 'visited' }];
  const zone = cellParts(run?.cell || state.cell)[0];
  const order = run ? run.areas : Object.keys(areas).filter(code => code.startsWith(`${zone}a`));
  const fightingGate = run?.cur?.units?.some(unit => unit.side === 'enemy' && unit.gatekeeper);
  for (const [i, code] of order.entries()) {
    const passed = run && i < run.areaIndex;
    const here = run && i === run.areaIndex;
    stops.push({ kind: 'area', code, status: passed || (here && (camp || fightingGate)) ? 'visited' : here ? 'current' : 'ahead' });
    stops.push({ kind: 'gate', code: areas[code].gatekeeper, status: passed ? 'visited' : here && !camp && fightingGate ? 'current' : 'ahead' });
  }
  return stops;
}

export function stopName(code, text, narrow) {
  if (!code) return '營地';
  if (narrow) {
    const key = `short:${code}`, short = text(key);
    if (short !== key) return short;
  }
  return text(code);
}
