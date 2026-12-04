import { ladderCells } from './ladder.js';
import { modifierMultiplier } from './rules.js';
import { cellTitle } from './scene-results.js';

export function campPreparation(game) {
  const { state, rules, content } = game;
  return {
    destination: cellTitle(game, state.cell),
    party: rules.departureParty(state).map(ind => content.text(ind.sp)).join('、'),
    canDepart: !game.readOnly && !state.run && !game.pendingIntervention,
  };
}

export function individualDetails(game, individual, view) {
  if (view.detailId !== individual.id) return null;
  const { sp, trait, skills } = individual;
  return `評分 ${Math.round(game.rules.score(sp, trait, skills))}　技能：${skills.map(code => game.content.text(`skill:${code}`)).join('、')}`;
}

export function campView(state, table, areas, layer) {
  const modifiers = state.modifiers || [];
  const carryLimit = Math.min(modifiers.includes('soloCarry') ? 1 : table.capture.maxCarry,
    1 + Math.max(0, state.talents?.team ?? state.talents?.carry ?? 0));
  const storageCapacity = table.capture.maxStorage + table.talents.storage.slice(0, state.talents?.storage || 0)
    .reduce((sum, node) => sum + node.capacity, 0);
  const cells = ladderCells(table, areas);
  const current = cells.findIndex(cell => cell === (state.run?.cell || state.cell));
  const frontier = cells.find(cell => !state.cleared.includes(cell)) || cells[cells.length - 1];
  const layers = table.difficulty.fixed.map(entry => entry.code);
  for (let i = 1; i <= table.difficulty.affixPool.length; i++) layers.push(`affix${i}`);
  const modifierSummary = modifiers.length ? modifiers.join('、') : '未選';
  const modifierRate = modifierMultiplier(modifiers, table);
  return {
    carrySummary: `${state.carry.length}/${carryLimit}`,
    storageSummary: `${state.storage.length}/${storageCapacity}`,
    cells,
    modifierSummary,
    modifierMultiplier: modifierRate.value,
    modifierMultiplierText: modifierRate.text,
    frontier,
    nextCell: cells[Math.max(0, current + 1)] || frontier,
    sameAsRun: !state.run || state.cell === state.run.cell,
    layers: layers.map(code => {
      const members = cells.filter(cell => cell.endsWith(`:${code}`));
      const cleared = members.filter(cell => state.cleared.includes(cell)).length;
      return {
        code, cleared, total: members.length,
        allUnlocked: members.every(cell => state.unlocked.includes(cell)),
        allCleared: members.length > 0 && cleared === members.length,
        selected: state.cell.endsWith(`:${code}`),
      };
    }),
    rows: cells.filter(cell => cell.endsWith(`:${layer}`)).map(cell => {
      const index = cells.indexOf(cell);
      return {
        cell,
        zone: cell.slice(0, cell.lastIndexOf(':')),
        cleared: state.cleared.includes(cell),
        unlocked: state.unlocked.includes(cell),
        frontier: cell === frontier,
        required: cells[index - 1] || cells[0],
        inRun: state.run?.cell === cell,
        nextRun: state.cell === cell,
      };
    }),
  };
}

export function campRejectionTarget(state, section, rejection, modifiersUnlocked = true) {
  if (typeof rejection?.what !== 'string') return null;
  if (section === 'carry') {
    if (rejection.what === 'setCarry:') {
      const lastId = state.carry[state.carry.length - 1];
      return state.storage.some(individual => individual.id === lastId) ? lastId : null;
    }
    const match = /^setCarry:([\d,]+)$/.exec(rejection.what);
    if (!match) return null;
    const additions = match[1].split(',').map(Number).filter(id => !state.carry.includes(id));
    if (additions.length !== 1) return null;
    return state.storage.some(individual => individual.id === additions[0]) ? additions[0] : null;
  }
  if (section === 'storage') {
    const match = /^release:(\d+)$/.exec(rejection.what);
    if (!match) return null;
    const id = Number(match[1]);
    return state.carry.includes(id) && state.storage.some(individual => individual.id === id) ? id : null;
  }
  if (section === 'mods') {
    const match = /^setMods:(.*)$/.exec(rejection.what);
    if (match) {
      if (!modifiersUnlocked) return 'header';
      const added = match[1].split(',').filter(code => code && !state.modifiers?.includes(code));
      if (added.length === 1) return added[0];
    }
  }
  return null;
}

export function campSectionAfter(section, action, selected = null) {
  if (action === 'select') return selected;
  if (action === 'back') return null;
  return section;
}
export function pendingInterventionText(input) {
  let label = input;
  if (/^lock:\d+$/.test(input)) label = '切換夥伴鎖定';
  else if (/^setCell:/.test(input)) label = '選擇下一局格子';
  else if (/^setMods:/.test(input)) label = '選擇修飾';
  else if (/^setCarry:/.test(input)) label = '調整帶出';
  else if (/^keep:\d+$/.test(input)) label = '標記留著';
  else if (/^release:\d+$/.test(input)) label = '放生個體';
  else if (input === 'releaseBatch') label = '批次放生';
  else if (/^buyTalent:/.test(input)) label = '購買天賦';
  else label = ({ depart: '出發', retreat: '撤退', reserveRetreat: '預約撤退', cancelRetreat: '取消預約撤退' })[input] || input;
  return `⏳ 正在${label}…`;
}

export function talentNodeLines(narrow, title, price) {
  return narrow ? [title, price] : [`${title}　${price}`];
}

export function campPageCommand(view, command) {
  if (typeof command !== 'string') return false;
  const action = command.startsWith('herdr-delve.') ? command.slice('herdr-delve.'.length) : command;
  if (action === 'campEnd' || action === 'campTop') {
    if (!view.campPage || view.campFooterIndex == null) return false;
    view.campScroll.scroll_to_item(action === 'campTop' ? 0 : view.campFooterIndex);
    return true;
  }
  if (action === 'openCamp') {
    view.campPage = true;
    return true;
  }
  if (action === 'closeCamp') {
    view.releaseBatchUntil = 0;
    view.campPage = false;
    return true;
  }
  if (action === 'backCamp') {
    view.releaseBatchUntil = 0;
    view.campSection = campSectionAfter(view.campSection, 'back');
    return true;
  }
  const sectionCommand = /^(?:selectCamp|campSection):(.+)$/.exec(action);
  if (sectionCommand) {
    const section = sectionCommand[1];
    if (!campSections.has(section)) return false;
    view.campPage = true;
    view.releaseBatchUntil = 0;
    view.campSection = campSectionAfter(view.campSection, 'select', section);
    if (section === 'next') {
      view.campLayer = null;
      view.fullLadder = false;
    }
    return true;
  }
  if (view.campPage && view.campSection === 'talents') {
    if (action === 'toggleTalentNodes') { view.talentNodes = !view.talentNodes; return true; }
    if (action === 'toggleTalentMaterials') { view.talentMaterials = !view.talentMaterials; return true; }
  }
  if (view.campPage && (view.campSection === 'storage' || view.campSection === 'carry')) {
    const details = /^toggleIndividual:(\d+)$/.exec(action);
    if (details) {
      const id = Number(details[1]);
      view.detailId = view.detailId === id ? null : id;
      return true;
    }
    if (action === 'cancelBatchRelease' && view.campSection === 'storage') {
      view.releaseBatchUntil = 0;
      return true;
    }
  }
  if (action === 'toggleCampLadder' && view.campPage && view.campSection === 'next') {
    view.fullLadder = !view.fullLadder;
    if (!view.fullLadder) view.campLayer = null;
    return true;
  }
  if (action.startsWith('selectLayer:')) {
    const layer = action.slice('selectLayer:'.length);
    if (!campLayers.has(layer)) return false;
    view.fullLadder = true;
    view.campLayer = layer;
    return true;
  }
  return false;
}

export function requestBatchRelease(view, now = Date.now()) {
  if (view.releaseBatchUntil > now) {
    view.releaseBatchUntil = 0;
    return false;
  }
  view.releaseBatchUntil = now + 4000;
  return true;
}

export function campControls(state) {
  return { campPage: true, departure: state.run === null };
}
const campSections = new Set(['next', 'mods', 'carry', 'talents', 'storage']);
const campLayers = new Set(['normal', 'nightmare', 'hell', 'affix1', 'affix2', 'affix3', 'affix4', 'affix5', 'affix6']);


