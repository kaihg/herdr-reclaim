export function difficultyFor(table, code) {
  const fixed = table.difficulty.fixed.find(layer => layer.code === code);
  if (fixed) return { ...fixed, trait: table.capture.traitTierChance[fixed.code], affixLevel: 0, affixBase: fixed.code };
  const level = Number(/^affix(\d+)$/.exec(code)?.[1] || 0);
  if (level < 1 || level > table.difficulty.affixPool.length) return null;
  const base = table.difficulty.fixed.find(layer => layer.code === table.difficulty.affixBase);
  const trait = table.capture.traitTierChance[base.code];
  const bonus = table.capture.traitTierChance.affixBonus * level;
  return {
    ...base,
    code,
    affixLevel: level,
    currency: base.currency * table.difficulty.currencyStep ** level,
    trait: [trait[0], trait[1] - Math.min(trait[1], bonus), trait[2] + bonus],
  };
}

export function ladderCells(table, areas) {
  const zones = [];
  for (const area of Object.values(areas)) {
    const zone = /^([a-z]\d+)a\d+$/.exec(area.code)?.[1];
    if (zone && !zones.includes(zone)) zones.push(zone);
  }
  const layers = table.difficulty.fixed.map(layer => layer.code);
  for (let i = 1; i <= table.difficulty.affixPool.length; i++) layers.push(`affix${i}`);
  return layers.flatMap(difficulty => zones.map(zone => `${zone}:${difficulty}`));
}

export function unlocksAfterClear(table, areas, cleared) {
  const cells = ladderCells(table, areas);
  const unlocked = new Set(cells.slice(0, 1));
  for (const cell of cleared) {
    const index = cells.indexOf(cell);
    if (index >= 0 && index + 1 < cells.length) unlocked.add(cells[index + 1]);
  }
  return [...unlocked];
}

export function cellParts(cell) {
  const split = cell.lastIndexOf(':');
  return split < 0 ? [cell, 'normal'] : [cell.slice(0, split), cell.slice(split + 1)];
}

export function reconcileLadderState(state, table, areas) {
  const zone = /^([a-z]\d+)a\d+$/.exec(table.startArea)?.[1] || 'z1';
  const first = `${zone}:${table.difficulty.fixed[0].code}`;
  const cleared = Array.isArray(state.cleared) ? state.cleared : [];
  const existing = Array.isArray(state.unlocked) ? state.unlocked : [];
  const unlocked = [...new Set([...existing, ...unlocksAfterClear(table, areas, cleared)])];
  const cell = state.cell || first;
  const changed = !Array.isArray(state.cleared) || !Array.isArray(state.unlocked) ||
    unlocked.length !== existing.length || !state.cell;
  if (changed) Object.assign(state, { cleared, unlocked, cell });
  return changed;
}
