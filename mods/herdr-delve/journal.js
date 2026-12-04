import { cellParts } from './ladder.js';

export const loreCode = (code, part) => `lore:${code}:${part}`;
export const pageCode = (kind, code) => `page:${kind}:${code}`;

export function journalZones(areas) {
  const zones = {};
  for (const area of Object.values(areas)) {
    const zone = area.code.replace(/a\d+$/, '');
    const entries = zones[zone] ||= new Set();
    for (const species of area.species) entries.add(species);
    entries.add(area.gatekeeper);
  }
  return zones;
}

export function zoneComplete(entries, dex, gatekeepers) {
  for (const code of entries) if (!dex[code]?.[gatekeepers[code] ? 'beaten' : 'caught']) return false;
  return true;
}

export function observe(state, unit, thresholds) {
  const entry = (state.dex ||= {})[unit.sp] ||= {};
  // Older saves recorded catches but not sightings. A catch proves at least one sighting.
  entry.familiarity = (entry.familiarity ?? (entry.caught ? 1 : 0)) + 1;
  entry.seen = true;
  if (unit.shiny) entry.shinySeen = true;
  entry.lore = Math.max(entry.lore || 0, 1 + Number(entry.familiarity >= thresholds[0]) + Number(entry.familiarity >= thresholds[1]));
}

export function unlockPage(state, events, kind, code) {
  const page = pageCode(kind, code);
  const pages = state.pages ||= [];
  if (pages.includes(page)) return;
  pages.push(page);
  events.push({ type: 'record', kind: 'page', page });
}

export function summarize(state, run, record, catches, gatekeeper) {
  const summary = { cell: run.cell || state.cell, outcome: record.outcome, gatekeeper,
    currency: record.settled, materials: record.settledMaterials,
    materialCount: Object.values(record.settledMaterials).reduce((sum, n) => sum + n, 0),
    stored: catches.stored, missed: catches.missed, firstCaught: run.firstCaught || 0 };
  state.summaries = [...(state.summaries || []), summary];
}

export function clearPages(state, events, cell, zones) {
  const [zone, layer] = cellParts(cell);
  unlockPage(state, events, 'clear', zone);
  if (Object.keys(zones).every(code => state.cleared.includes(`${code}:${layer}`))) unlockPage(state, events, 'layer', layer);
}
