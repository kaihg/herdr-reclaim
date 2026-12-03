import { TRAIT_TIERS } from './content.js';
import { cellParts, difficultyFor, ladderCells, unlocksAfterClear } from './ladder.js';
import { clearPages, journalZones, observe, summarize, unlockPage, zoneComplete } from './journal.js';
export function modifierMultiplier(modifiers, table) {
  const value = modifiers.reduce((rate, code) => rate * table.modifiers.entries[code].multiplier, 1);
  const rounded = Math.round((value + Number.EPSILON * Math.abs(value)) * 100) / 100;
  return { value, text: String(rounded) };
}

const TYPE_COUNT = 6;


// Herdr's QuickJS runtime has no deep-clone global; the state is JSON save data.
// Summaries are append-only; share the immutable history until a run actually ends.
const clone = ({ summaries, ...value }) => ({ ...JSON.parse(JSON.stringify(value)), summaries: summaries || [] });
export function newState(seed, table) {
  const sp = table.starter.species;
  const firstZone = /^([a-z]\d+)a\d+$/.exec(table.startArea)?.[1] || 'z1';
  const firstCell = `${firstZone}:${table.difficulty.fixed[0].code}`;
  return {
    currency: 0,
    rules: 3,
    rng: seed >>> 0,
    captureRng: ((seed >>> 0) ^ 0x9E3779B9) >>> 0,
    nextId: 2,
    storage: [{ id: 1, sp, trait: table.starter.trait, shiny: false, skills: table.species[sp].skills.slice(0, 2) }],
    carry: [1],
    dex: {},
    pages: [], summaries: [],
    mats: { A: 0, B: 0, C: 0, D: 0, R: 0 },
    talents: { team: 0, supply: 0, catch: 0, storage: 0, power: 0 },
    modifiersUnlocked: false,
    modifiers: [],
    cleared: [],
    cell: firstCell,
    unlocked: [firstCell],
    stuck: { cell: firstCell, deepest: null, count: 0, on: false },
    farm: { count: 0, on: false },
    hintUnseen: false,
    run: null,
  };
}



// One beat is one action; a step ends only on a record. Combat is fully derived
// from the content table: stats, roles, rarity, area multipliers and skills.
export function createRules({ table, areas }) {
  const areaList = Object.values(areas);
  const zones = journalZones(areas);
  const traitsByTier = TRAIT_TIERS.map(tier => Object.keys(table.traits[tier]));
  // Older high-tier captures stored plain codes. Resolve effects by code, not tier.
  const effects = Object.assign(Object.create(null), ...TRAIT_TIERS.map(tier => table.traits[tier]));
  const affixes = new Map(table.difficulty.affixPool.map(fx => [fx.code, fx]));
  function checkCollection(state, events) {
    const [zone] = cellParts(state.run.cell);
    if (zoneComplete(zones[zone], state.dex, table.gatekeepers)) unlockPage(state, events, 'dex', zone);
  }
  function areaOf(code) { return areas[code]; }
  function frontierIndex(state) {
    const cells = ladderCells(table, areas);
    const index = cells.findIndex(cell => !(state.cleared || []).includes(cell));
    return index < 0 ? cells.length - 1 : index;
  }

  function startHintRun(state, cell, events) {
    const cells = ladderCells(table, areas);
    const selected = cells.indexOf(cell);
    const eligible = selected >= 0 && selected < frontierIndex(state) && state.cleared.includes(cell);
    const farm = state.farm || { count: 0, on: false };
    if (!eligible) {
      state.farm = { count: 0, on: false };
      return;
    }
    const count = farm.count + 1;
    const on = farm.on || count >= table.hints.farmRuns;
    state.farm = { count, on };
    if (!farm.on && on) {
      state.hintUnseen = true;
      events.push({ type: 'record', kind: 'hint', hint: 'farm', count, cell });
    }
  }

  function clearStuck(state) {
    const cell = state.run?.cell || state.stuck?.cell || state.cell;
    state.stuck = { cell, deepest: null, count: 0, on: false };
  }

  function noteDeath(state, run, events) {
    if (state.stuck?.cell !== run.cell) {
      state.stuck = { cell: run.cell, deepest: null, count: 0, on: false };
    }
    const stuck = state.stuck;
    const progress = { area: run.areaIndex, step: run.step };
    const deeper = !stuck.deepest || progress.area > stuck.deepest.area
      || (progress.area === stuck.deepest.area && progress.step > stuck.deepest.step);
    if (deeper) {
      stuck.deepest = progress;
      stuck.count = 1;
      stuck.on = false;
    } else stuck.count++;
    if (!stuck.on && stuck.count >= table.hints.stuckRuns) {
      stuck.on = true;
      state.hintUnseen = true;
      events.push({ type: 'record', kind: 'hint', hint: 'stuck', count: stuck.count,
        cell: run.cell, area: run.area });
    }
  }

  function hintSeen(state) {
    if (!state.hintUnseen) return { state, events: [] };
    const next = clone(state);
    next.hintUnseen = false;
    return { state: next, events: [{ type: 'hintSeen' }] };
  }
  function areasFor(cell) {
    const [zone] = cellParts(cell);
    return areaList.filter(area => area.code.startsWith(`${zone}a`));
  }
  function mixArea(state, areaIndex, selected = areaList) {
    const area = selected[areaIndex];
    const mix = table.composition[Math.floor(rand(state) * table.composition.length)];
    const plan = [];
    for (let i = 0; i < mix.encounters; i++) plan.push('fight');
    for (let i = 0; i < mix.searches; i++) plan.push('search');
    shuffle(state, plan);
    return { area, plan, mix: mix.code };
  }

  function rand(state) {
    let t = (state.rng = (state.rng + 0x6D2B79F5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function randCapture(state) {
    if (!Number.isInteger(state.captureRng)) state.captureRng = ((state.rng >>> 0) ^ 0x9E3779B9) >>> 0;
    let t = (state.captureRng = (state.captureRng + 0x6D2B79F5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function pick(state, pairs) {
    let total = 0;
    for (const pair of pairs) total += pair[1];
    let r = rand(state) * total;
    for (const pair of pairs) { r -= pair[1]; if (r < 0) return pair[0]; }
    return pairs[pairs.length - 1][0];
  }

  function shuffle(state, values, random = rand) {
    for (let i = values.length - 1; i > 0; i--) {
      const j = Math.floor(random(state) * (i + 1));
      const t = values[i];
      values[i] = values[j];
      values[j] = t;
    }
    return values;
  }

  const runTalents = state => state?.run?.talents ?? state?.talents;

  function stats(level, sp, trait, gatekeeper = false, state = null, retained = null) {
    const entity = gatekeeper ? table.gatekeepers[sp] : table.species[sp];
    const role = table.roleStat[entity.role];
    const areaStat = areaList[entity.area].stat;
    const scale = 1 + table.stat.growth * (level - 1);
    const rarity = gatekeeper ? 1 : table.rarity[entity.rarity].stat;
    let hp = table.stat.hp * role.hp * rarity * areaStat * scale;
    let atk = table.stat.atk * role.atk * rarity * areaStat * scale;
    let spd = table.stat.spd * role.spd;
    if (gatekeeper) { hp *= table.gatekeeper.hp; atk *= table.gatekeeper.atk; }
    const fx = effects[trait], affix = retained && affixes.get(retained.code);
    hp *= (fx?.hp ?? 1) * (affix?.hp ?? 1);
    atk *= (fx?.atk ?? 1) * (affix?.atk ?? 1);
    spd *= (fx?.spd ?? 1) * (affix?.spd ?? 1);
    const purchased = Math.min(table.talents.power.length, Math.max(0, runTalents(state)?.power || 0));
    for (const node of table.talents.power.slice(0, purchased)) {
      if (node.effect === 'hp' || node.effect === 'all') hp *= 1 + node.bonus;
      if (node.effect === 'atk' || node.effect === 'all') atk *= 1 + node.bonus;
      if (node.effect === 'spd' || node.effect === 'all') spd *= 1 + node.bonus;
    }
    return { hp, atk, spd };
  }

  function typeMult(attacker, defender) {
    const gap = (defender - attacker + TYPE_COUNT) % TYPE_COUNT;
    if (gap === 1 || gap === 2) return table.combat.typeWeak;
    if (gap === 4 || gap === 5) return table.combat.typeResist;
    return 1;
  }

  function xpNeed(level) { return Math.round(table.xp.need * Math.pow(level, table.xp.power)); }

  function departureParty(state) {
    const limit = Math.min(carryLimit(state), teamLimit(state));
    const party = [];
    for (const ind of state.storage) {
      if (state.carry.includes(ind.id)) party.push(ind);
      if (party.length === limit) break;
    }
    return party;
  }

  function startRun(state, events = []) {
    const cell = state.cell || `${/^([a-z]\d+)a\d+$/.exec(table.startArea)?.[1] || 'z1'}:normal`;
    const [zone, difficulty] = cellParts(cell);
    const selectedAreas = areasFor(cell);
    if (!selectedAreas.length) return null;
    const modifiers = Array.isArray(state.modifiers) ? state.modifiers : [];
    const formation = { talents: { ...state.talents }, modifiers };
    const team = departureParty(state).map(ind => {
      const st = stats(1, ind.sp, ind.trait, false, formation, ind.affix);
      return { id: ind.id, sp: ind.sp, trait: ind.trait, affix: ind.affix ?? null,
        skills: ind.skills.slice(), hp: st.hp, maxHp: st.hp, alive: true, locked: true };
    });
    const { area, plan, mix } = mixArea(state, 0, selectedAreas);
    events.push({ type: 'record', kind: 'composition', area: area.code, composition: mix, runStart: true });
    const scrollTalents = table.talents.supply.slice(0, formation.talents.supply || 0).filter(node => node.effect === 'scroll').length;
    const modifierRate = modifierMultiplier(modifiers, table);
    startHintRun(state, `${zone}:${difficulty}`, events);
    return { cell: `${zone}:${difficulty}`, areas: selectedAreas.map(entry => entry.code), area: area.code, areaIndex: 0,
      step: 1, action: 0, gains: 0, materials: { A: 0, B: 0, C: 0, D: 0, R: 0 },
      complete: false, level: 1, xp: 0, team, plan, cur: null, talents: formation.talents,
      scrolls: modifiers.includes('noScroll') ? 0 : table.baseScrolls + scrollTalents,
      supply: 0, caught: [], difficulty, campChanged: false, modifiers: modifiers.slice(), modifierMultiplier: modifierRate.value };
  }
  function carryLimit(state, modifiers = state.modifiers || []) {
    return Math.min(modifiers.includes('soloCarry') ? 1 : table.capture.maxCarry,
      1 + Math.max(0, state.talents?.team ?? state.talents?.carry ?? 0));
  }
  function teamLimit(run) {
    return run.modifiers?.includes('fewerActive') ? table.combat.teamSize - 1 : table.combat.teamSize;
  }

  function modifierCommand(state, input) {
    const match = /^setMods:(.*)$/.exec(input);
    if (!match) return null;
    const modifiers = match[1] ? match[1].split(',') : [];
    const unique = [...new Set(modifiers)];
    if (!modifiersAvailable(state)) {
      return { state, events: [{ type: 'reject', what: input, why: '修飾尚未開放，請先通關難度階梯第一格' }] };
    }
    if (unique.length !== modifiers.length || unique.some(code => !table.modifiers.entries[code])) {
      return { state, events: [{ type: 'reject', what: input, why: '修飾選項無效' }] };
    }
    if (unique.length > table.modifiers.maxSelected) {
      return { state, events: [{ type: 'reject', what: input, why: '修飾最多 3 個，先拿掉一個' }] };
    }
    const groups = new Set();
    for (const code of unique) {
      const group = table.modifiers.entries[code].group;
      if (groups.has(group)) return { state, events: [{ type: 'reject', what: input, why: '無回城卷與補給減半互斥' }] };
      groups.add(group);
    }
    const next = clone(state);
    next.modifiersUnlocked = true;
    next.modifiers = unique;
    return { state: next, events: [{ type: 'action', code: 'setMods', modifiers: unique }] };
  }
  function modifiersAvailable(state) {
    return state.modifiersUnlocked === true || (state.cleared || []).includes(ladderCells(table, areas)[0]);
  }

  function speciesScore(sp, trait = null, skills = table.species[sp].skills) {
    const st = stats(1, sp, trait);
    return st.hp + st.atk + st.spd + skills.reduce((sum, skill) => sum + table.skills[skill].w, 0);
  }

  function batchReleaseIds(state) {
    const carried = new Set(state.carry);
    const best = new Map();
    for (const ind of state.storage) {
      if ((ind.traitTier || 1) <= 1) continue;
      const key = `${ind.sp}:${ind.trait}`;
      const score = speciesScore(ind.sp, ind.trait, ind.skills);
      const previous = best.get(key);
      if (!previous || score > previous.score || (score === previous.score && ind.id < previous.id)) {
        best.set(key, { id: ind.id, score });
      }
    }
    return state.storage.filter(ind => !ind.shiny && !ind.keep && !carried.has(ind.id)
      && ((ind.traitTier || 1) <= 1 || best.get(`${ind.sp}:${ind.trait}`)?.id !== ind.id)).map(ind => ind.id);
  }
  function talentCommand(state, input) {
    const match = /^buyTalent:(team|supply|catch|storage|power)$/.exec(input);
    if (!match) return null;
    const branch = match[1], rank = state.talents?.[branch] || 0;
    const node = table.talents[branch][rank];
    if (!node) return { state, events: [{ type: 'reject', what: input, why: '天賦已買滿' }] };
    const mats = state.mats || { A: 0, B: 0, C: 0, D: 0, R: 0 };
    if ((state.currency || 0) < node.currency) {
      return { state, events: [{ type: 'reject', what: input, why: `貨幣不足：還差 ${node.currency - (state.currency || 0)} 金` }] };
    }
    if (node.material && (mats[node.material] || 0) < node.amount) {
      return { state, events: [{ type: 'reject', what: input, why: `素材不足 ${node.material}：還差 ${node.amount - (mats[node.material] || 0)}` }] };
    }
    if (node.gems && (mats.R || 0) < node.gems) {
      return { state, events: [{ type: 'reject', what: input, why: `寶石不足：還差 ${node.gems - (mats.R || 0)}` }] };
    }
    const next = clone(state);
    // 舊存檔沒有局初快照；首次成功購買前保留這局原有的效果。
    if (next.run && !next.run.talents) next.run.talents = { ...next.talents };
    next.mats ||= { A: 0, B: 0, C: 0, D: 0, R: 0 };
    next.currency -= node.currency;
    if (node.material) next.mats[node.material] -= node.amount;
    if (node.gems) next.mats.R -= node.gems;
    next.talents[branch] = rank + 1;
    return { state: next, events: [{ type: 'action', code: 'buyTalent', branch, rank: rank + 1 }] };
  }


  function storageCommand(state, input) {
    const match = /^(keep|release):(\d+)$/.exec(input);
    if (match) {
      const id = Number(match[2]);
      const individual = state.storage.find(ind => ind.id === id);
      if (!individual) return { state, events: [] };
      if (match[1] === 'release') {
        if (state.carry.includes(id)) return { state, events: [{ type: 'reject', what: input, why: '在帶出名單上，不能放生' }] };
        const next = clone(state);
        next.storage = next.storage.filter(ind => ind.id !== id);
        return { state: next, events: [{ type: 'action', code: 'release', id }] };
      }
      const next = clone(state);
      const saved = next.storage.find(ind => ind.id === id);
      saved.keep = !saved.keep;
      return { state: next, events: [{ type: 'action', code: saved.keep ? 'keep' : 'unkeep', id }] };
    }
    if (input === 'releaseBatch') {
      const ids = new Set(batchReleaseIds(state));
      const next = clone(state);
      next.storage = next.storage.filter(ind => !ids.has(ind.id));
      return { state: next, events: ids.size ? [{ type: 'action', code: 'releaseBatch', count: ids.size }] : [] };
    }
    const carryMatch = /^setCarry:(.*)$/.exec(input);
    if (carryMatch) {
      const ids = carryMatch[1] ? carryMatch[1].split(',').map(value => Number(value)) : [];
      const existing = new Set(state.storage.map(ind => ind.id));
      const unique = [...new Set(ids)];
      if (!unique.length) return { state, events: [{ type: 'reject', what: input, why: '帶出名單至少要有一隻' }] };
      if (unique.length > carryLimit(state)) return { state, events: [{ type: 'reject', what: input, why: '帶出數已滿' }] };
      if (unique.some(id => !Number.isSafeInteger(id) || !existing.has(id))) return { state, events: [] };
      const next = clone(state);
      next.carry = unique;
      return { state: next, events: [{ type: 'action', code: 'setCarry', ids: unique }] };
    }
    return null;
  }

  function makeUnit(state, side, sp, level, trait, hp, skills, member, gatekeeper = false, difficulty = 'normal') {
    const retained = side === 'ally' ? state.run.team[member].affix : null;
    const st = stats(level, sp, trait, gatekeeper, side === 'ally' ? state : null, retained);
    const fx = effects[trait];
    const ratio = st.hp ? hp / st.hp : 1;
    const species = gatekeeper ? table.gatekeepers[sp] : table.species[sp];
    const layer = difficultyFor(table, difficulty) || difficultyFor(table, 'normal');
    const unit = {
      side, sp, level, trait, skills: skills.slice(), member,
      role: species.role, type: species.type,
      hp, maxHp: st.hp, atk: st.atk, spd: st.spd, alive: hp > 0,
      next: 100 / st.spd, cd: {}, taken: fx?.taken ?? 1, skill: fx?.skill ?? 1, cdMinus: fx?.cdMinus ?? 0,
      lowAtk: fx?.lowAtk ?? 1, threshold: fx?.threshold, regen: fx?.regen ?? 0,
      taunt: 0, stance: 0, stanceMult: 1, counter: 0, counterRatio: 0,
      cover: 0, coverBy: null, coverUntil: 0, weak: 0, dot: 0, dotLeft: 0, dotCode: '',
      gatekeeper, affixes: [],
    };
    if (side === 'enemy') {
      unit.maxHp *= layer.hp;
      unit.atk *= layer.atk;
      unit.hp = unit.maxHp * ratio;
      unit.spd = st.spd;
      const pool = gatekeeper
        ? table.difficulty.affixPool.filter(affix => !table.difficulty.guardianAffixExcludes.includes(affix.code))
        : table.difficulty.affixPool;
      const count = Math.min(layer.affixLevel, pool.length);
      unit.affixes = shuffle(state, pool.slice()).slice(0, count).map(affix => affix.code);
    } else if (retained) unit.affixes.push(retained.code);
    for (const code of unit.affixes) {
      const affix = affixes.get(code);
      if (!retained) {
        if (affix.hp) { unit.hp *= affix.hp; unit.maxHp *= affix.hp; }
        if (affix.atk) unit.atk *= affix.atk;
        if (affix.spd) { unit.spd *= affix.spd; unit.next = 100 / unit.spd; }
      }
      if (affix.immune) unit.immuneType = retained ? retained.immuneType : Math.floor(rand(state) * TYPE_COUNT);
      if (affix.leech) unit.leech = affix.leech;
      if (affix.thorns) unit.thorns = affix.thorns;
    }
    if (side === 'enemy' && !gatekeeper) {
      const chances = layer.trait.slice();
      const roll = randCapture(state);
      unit.traitTier = roll < chances[0] ? 1 : roll < chances[0] + chances[1] ? 2 : 3;
      unit.shiny = randCapture(state) < table.capture.shinyNumerator / table.capture.shinyDenominator;
      unit.difficulty = difficulty;
    }
    if (side === 'enemy') observe(state, unit, table.journal.familiarity);
    return unit;
  }

  function enterStep(state) {
    const run = state.run;
    const area = areaOf(run.area);
    if (run.step === area.steps) {
      const sp = area.gatekeeper, boss = table.gatekeepers[sp];
      const level = area.level + table.gatekeeperLevelBonus;
      const units = run.team.map((member, i) => makeUnit(state, 'ally', member.sp, run.level, member.trait,
        member.alive ? member.hp : 0, member.skills, i));
      const st = stats(level, sp, null, true);
      units.push(makeUnit(state, 'enemy', sp, level, null, st.hp, boss.skills, null, true, run.difficulty));
      const minionLevel = area.level + table.levelSpread;
      const pool = area.species.map(code => [code, table.rarity[table.species[code].rarity].weight]);
      for (let i = 0; i < table.gatekeeper.minions; i++) {
        const minion = pick(state, pool), minionStats = stats(minionLevel, minion, null);
        units.push(makeUnit(state, 'enemy', minion, minionLevel, null, minionStats.hp, table.species[minion].skills.slice(0, 2), null, false, run.difficulty));
      }
      return { kind: 'fight', t: 0, gatekeeper: sp, units, haste: { ally: 0, enemy: 0 }, hasteMult: 1, weakMult: 1, caught: false, captures: [] };
    }
    if (run.plan[run.step - 1] === 'search') return { kind: 'search', done: 0 };
    const units = run.team.map((member, i) => makeUnit(state, 'ally', member.sp, run.level, member.trait,
      member.alive ? member.hp : 0, member.skills, i));
    const size = pick(state, area.size);
    const pool = area.species.map(sp => [sp, table.rarity[table.species[sp].rarity].weight]);
    const level = area.level + Math.min(table.levelSpread, Math.floor((run.step - 1) / (area.steps - 1) * (table.levelSpread + 1)));
    for (let i = 0; i < size; i++) {
      const sp = pick(state, pool), st = stats(level, sp, null);
      units.push(makeUnit(state, 'enemy', sp, level, null, st.hp, table.species[sp].skills.slice(0, 2), null, false, run.difficulty || 'normal'));
    }
    return { kind: 'fight', t: 0, units, haste: { ally: 0, enemy: 0 }, hasteMult: 1, weakMult: 1, caught: false, captures: [] };
  }


  function searchBeat(state, events) {
    const run = state.run, cur = run.cur, search = table.search;
    const action = search.actions[cur.done];
    events.push({ type: 'action', code: action });
    if (cur.done + 1 < search.actions.length) {
      cur.done++;
      run.action = cur.done;
      return;
    }
    const amount = Math.round(search.base * (1 + search.areaStep * run.areaIndex)
      * (search.minFactor + rand(state) * (search.maxFactor - search.minFactor))
      * (difficultyFor(table, run.difficulty)?.currency || 1));
    run.gains += amount;
    const found = [];
    run.materials ||= { A: 0, B: 0, C: 0, D: 0, R: 0 };
    const materials = table.materials;
    const difficulty = /^affix/.test(run.difficulty) ? 'hell' : run.difficulty;
    const affixLevel = /^affix(\d+)$/.exec(run.difficulty);
    const gemChance = materials.gemChance[difficulty] + (affixLevel ? Number(affixLevel[1]) * materials.gemChance.affixStep : 0);
    if (rand(state) < gemChance) {
      run.materials[materials.rare]++;
      found.push(materials.rare);
    } else if (rand(state) < materials.searchChance) {
      const [zone] = cellParts(run.cell);
      const primary = materials.zonePrimary[zone] || [];
      const secondary = materials.ordinary.filter(code => !primary.includes(code));
      const pool = rand(state) < materials.primaryChance && primary.length ? primary : secondary;
      const material = pool[Math.floor(rand(state) * pool.length)];
      run.materials[material]++;
      found.push(material);
    }
    events.push({ type: 'record', kind: 'search', step: run.step, area: run.area, amount, materials: found });
    endStep(state, events);
  }

  function endStep(state, events) {
    const run = state.run, area = areaOf(run.area), selected = run.areas.map(areaOf);
    while (run.xp >= xpNeed(run.level)) {
      run.xp -= xpNeed(run.level);
      run.level++;
      events.push({ type: 'level', level: run.level });
      for (const member of run.team) {
        const st = stats(run.level, member.sp, member.trait, false, state, member.affix);
        if (member.alive) member.hp = Math.min(st.hp, (member.hp / member.maxHp) * st.hp);
        else member.hp = 0;
        member.maxHp = st.hp;
      }
    }
    for (const member of run.team) {
      if (member.alive) {
        const regenNodes = table.talents.supply.slice(0, runTalents(state)?.supply || 0).filter(node => node.effect === 'regen').length;
        const regen = Math.min(0.4, table.combat.regen + 0.05 * regenNodes);
        member.hp = Math.min(member.maxHp, member.hp + member.maxHp * regen);
      }
    }
    run.cur = null;
    if (run.step >= area.steps) {
      if (run.areaIndex + 1 >= selected.length) {
        finishRun(state, events, 'clear');
        return;
      }
      run.areaIndex++;
      const next = mixArea(state, run.areaIndex, selected);
      run.area = next.area.code;
      run.plan = next.plan;
      run.step = 1;
      events.push({ type: 'record', kind: 'composition', area: run.area, composition: next.mix });
    } else { run.step++; run.action = 0; }
  }

  function settlementRate(run, outcome) {
    const rate = (outcome === 'death' ? table.deathSettlement : 1) * (run.modifierMultiplier || 1);
    return Number(rate.toFixed(8));
  }

  function settleMaterials(state, run, outcome) {
    state.mats ||= { A: 0, B: 0, C: 0, D: 0, R: 0 };
    const rate = settlementRate(run, outcome);
    const settled = {};
    for (const code of [...table.materials.ordinary, table.materials.rare]) {
      settled[code] = Math.floor((run.materials?.[code] || 0) * rate);
      state.mats[code] = (state.mats[code] || 0) + settled[code];
    }
    return settled;
  }
  function finishRun(state, events, outcome) {
    const run = state.run;
    if (outcome === 'death') noteDeath(state, run, events);
    const rate = settlementRate(run, outcome);
    const settled = Math.floor(run.gains * rate);
    const settledMaterials = settleMaterials(state, run, outcome);
    const catches = settleCaptures(state, run);
    state.currency = (state.currency || 0) + settled;
    let unlockedCell = null;
    if (outcome === 'clear') {
      const firstClear = !state.cleared.includes(run.cell);
      if (firstClear) state.cleared.push(run.cell);
      if (firstClear) clearPages(state, events, run.cell, zones);
      const ladder = ladderCells(table, areas);
      if (firstClear && run.cell === ladder[0] && !state.modifiersUnlocked) {
        state.modifiersUnlocked = true;
        events.push({ type: 'record', kind: 'modifiersUnlocked' });
      }
      const previouslyUnlocked = state.unlocked || [];
      const unlocked = new Set([...previouslyUnlocked, ...unlocksAfterClear(table, areas, state.cleared)]);
      state.unlocked = [...unlocked];
      const next = ladder[ladder.indexOf(run.cell) + 1];
      if (firstClear && next) {
        if (!previouslyUnlocked.includes(next)) unlockedCell = next;
        if (!run.campChanged && state.cell === run.cell) state.cell = next;
      }
    }
    const record = { type: 'record', kind: 'end', outcome, cell: run.cell, unlocked: unlockedCell,
      area: run.area, step: run.step, settled, settledMaterials, rate };
    summarize(state, run, record, catches, outcome === 'death' && run.step === areaOf(run.area).steps ? areaOf(run.area).gatekeeper : null);
    if (run.caught?.length) Object.assign(record, { catches: catches.stored, storageMissed: catches.missed });
    events.push(record);
    if (catches.missed) events.push({ type: 'record', kind: 'storageFull', count: catches.missed });
    state.run = startRun(state, events);
    if (state.run) record.nextCell = state.run.cell;
  }

  function foesOf(fight, unit) { return fight.units.filter(x => x.alive && x.side !== unit.side); }
  function friendsOf(fight, unit) { return fight.units.filter(x => x.alive && x.side === unit.side); }
  function speedOf(fight, unit) {
    return unit.spd * (fight.haste[unit.side] > fight.t ? fight.hasteMult : 1);
  }
  function atkOf(fight, unit) {
    return unit.atk * (unit.weak > fight.t ? fight.weakMult : 1) * (unit.hp <= unit.maxHp * unit.threshold ? unit.lowAtk : 1);
  }

  function pickTarget(state, fight, unit) {
    const foes = foesOf(fight, unit);
    const taunter = foes.find(x => x.taunt > fight.t);
    if (taunter) return taunter;
    const guards = foes.filter(x => x.role === 'grd');
    if (guards.length && rand(state) < table.combat.guardDraw) return guards[Math.floor(rand(state) * guards.length)];
    if (unit.side === 'ally') {
      let best = foes[0], score = -Infinity;
      for (const x of foes) {
        const sc = typeMult(unit.type, x.type) * 1000 - x.hp / x.maxHp * 100;
        if (sc > score) { score = sc; best = x; }
      }
      return best;
    }
    return foes[Math.floor(rand(state) * foes.length)];
  }

  function down(state, fight, unit, events) {
    unit.alive = false;
    unit.hp = 0;
    if (unit.side === 'enemy') {
      if (unit.gatekeeper) {
        const entry = (state.dex ||= {})[unit.sp] ||= {};
        if (!entry.beaten) {
          entry.beaten = true;
          unlockPage(state, events, 'gate', unit.sp);
          checkCollection(state, events);
        }
      }
      const multiplier = fight.gatekeeper === unit.sp ? table.xp.gatekeeperMultiplier : 1;
      const xp = table.xp.perLevel * unit.level * multiplier;
      state.run.xp += xp;
      events.push({ type: 'kill', sp: unit.sp, level: unit.level, xp });
    }
  }

  function hit(state, events, fight, attacker, initial, power, isSkill, code) {
    let target = initial;
    if (!target || !target.alive) return;
    let covered = false;
    if (target.coverBy != null && target.coverUntil > fight.t) {
      const cover = fight.units[target.coverBy];
      if (cover?.alive) { target = cover; covered = true; }
    }
    let mult = typeMult(attacker.type, target.type);
    if (target.immuneType === attacker.type) mult = 0;
    let value = atkOf(fight, attacker) * power * mult
      * (1 - table.combat.spread / 2 + table.combat.spread * rand(state));
    if (isSkill) value *= attacker.skill;
    value *= target.taken;
    if (target.role === 'grd') value *= table.combat.guardTaken;
    if (target.stance > fight.t) value *= target.stanceMult;
    target.hp -= value;
    if (value > 0 && attacker.leech) attacker.hp = Math.min(attacker.maxHp, attacker.hp + value * attacker.leech);
    if (value > 0 && target.thorns && attacker.alive) {
      const reflected = value * target.thorns;
      attacker.hp -= reflected;
      events.push({ type: 'action', code: 'thorn', effect: 'reflect', actor: target.sp, target: attacker.sp, value: reflected });
      if (attacker.hp <= 0) down(state, fight, attacker, events);
    }
    events.push({ type: 'action', code, effect: 'hit', side: attacker.side, actor: attacker.sp,
      target: target.sp, targetSide: target.side, value, mult, covered });
    if (target.hp <= 0) down(state, fight, target, events);
    if (target.counter > fight.t) {
      const back = value * target.counterRatio;
      attacker.hp -= back;
      events.push({ type: 'action', code, effect: 'counter', side: target.side, actor: target.sp,
        target: attacker.sp, targetSide: attacker.side, value: back });
      if (attacker.hp <= 0 && attacker.alive) down(state, fight, attacker, events);
    }
  }

  function useSkill(state, events, fight, unit, name, skill) {
    const friends = friendsOf(fight, unit), foes = foesOf(fight, unit);
    const announce = (effect, extra = {}) => events.push({
      type: 'action', code: name, effect, side: unit.side, actor: unit.sp, ...extra,
    });
    switch (skill.kind) {
      case 'hit':
        hit(state, events, fight, unit, pickTarget(state, fight, unit), skill.power, true, name);
        return true;
      case 'multi':
        for (let i = 0; i < skill.hits; i++) {
          const targets = foesOf(fight, unit);
          if (!targets.length) break;
          hit(state, events, fight, unit, pickTarget(state, fight, unit), skill.power, true, name);
        }
        return true;
      case 'aoe':
        if (foes.length < 2) return false;
        for (const target of foes) if (target.alive) hit(state, events, fight, unit, target, skill.power, true, name);
        return true;
      case 'dot': {
        const target = pickTarget(state, fight, unit);
        if (!target || target.dotLeft > 0) return false;
        const amount = atkOf(fight, unit) * skill.tick * unit.skill * typeMult(unit.type, target.type);
        hit(state, events, fight, unit, target, skill.power, true, name);
        if (target.alive) { target.dot = amount; target.dotLeft = skill.ticks; target.dotCode = name; }
        return true;
      }
      case 'taunt':
        if (unit.taunt > fight.t || friends.length < 2) return false;
        unit.taunt = fight.t + skill.dur;
        announce('taunt');
        return true;
      case 'stance':
        if (unit.stance > fight.t || unit.hp > unit.maxHp * 0.8) return false;
        unit.stance = fight.t + skill.dur;
        unit.stanceMult = skill.mult;
        announce('stance');
        return true;
      case 'counter':
        if (unit.counter > fight.t) return false;
        unit.counter = fight.t + skill.dur;
        unit.counterRatio = skill.ratio;
        announce('counter');
        return true;
      case 'cover': {
        if (unit.cover > fight.t) return false;
        const wounded = friends.filter(x => x !== unit && x.hp < x.maxHp * 0.5);
        if (!wounded.length) return false;
        unit.cover = fight.t + skill.dur;
        wounded[0].coverBy = fight.units.indexOf(unit);
        wounded[0].coverUntil = fight.t + skill.dur;
        announce('cover', { target: wounded[0].sp });
        return true;
      }
      case 'heal': {
        let low = null;
        for (const x of friends) if (x.hp < x.maxHp * 0.6 && (!low || x.hp / x.maxHp < low.hp / low.maxHp)) low = x;
        if (!low) return false;
        const value = Math.min(low.maxHp - low.hp, atkOf(fight, unit) * skill.power * unit.skill);
        low.hp += value;
        announce('heal', { target: low.sp, value });
        return true;
      }
      case 'mend': {
        if (friends.filter(x => x.hp < x.maxHp * 0.8).length < 2) return false;
        const value = atkOf(fight, unit) * skill.power * unit.skill;
        for (const x of friends) {
          const heal = Math.min(x.maxHp - x.hp, value);
          if (heal <= 0) continue;
          x.hp += heal;
          announce('mend', { target: x.sp, value: heal });
        }
        return true;
      }
      case 'haste':
        if (fight.haste[unit.side] > fight.t) return false;
        fight.haste[unit.side] = fight.t + skill.dur;
        fight.hasteMult = skill.mult;
        announce('haste');
        return true;
      case 'weaken':
        if (!foes.some(x => x.weak <= fight.t)) return false;
        fight.weakMult = skill.mult;
        for (const x of foes) x.weak = fight.t + skill.dur;
        announce('weaken');
        return true;
      default:
        return false;
    }
  }

  function act(state, events, fight, unit) {
    if (unit.dotLeft > 0) {
      const value = unit.dot;
      unit.dotLeft--;
      unit.hp -= value;
      events.push({ type: 'action', code: unit.dotCode, effect: 'dot', side: unit.side, actor: unit.sp,
        target: unit.sp, targetSide: unit.side, value });
      if (unit.hp <= 0) { down(state, fight, unit, events); return; }
    }
    if (unit.regen) unit.hp = Math.min(unit.maxHp, unit.hp + unit.maxHp * unit.regen);
    unit.next += 100 / speedOf(fight, unit);
    for (const k of Object.keys(unit.cd)) if (unit.cd[k] > 0) unit.cd[k]--;
    for (const name of unit.skills) {
      if ((unit.cd[name] || 0) > 0) continue;
      const skill = table.skills[name];
      if (useSkill(state, events, fight, unit, name, skill)) {
        unit.cd[name] = unit.cdMinus ? Math.max(1, skill.cd - unit.cdMinus) : skill.cd;
        return;
      }
    }
    hit(state, events, fight, unit, pickTarget(state, fight, unit), 1, false, 'attack');
  }

  function captureTarget(state, fight) {
    if (fight.caught) return null;
    const run = state.run;
    if (run.modifiers?.includes('noCapture')) return null;
    const canTake = run.team.length < teamLimit(run) || run.team.some(member => !member.alive);
    const weakestByRole = new Map();
    for (const member of run.team) {
      const role = table.species[member.sp].role;
      const score = speciesScore(member.sp, member.trait, member.skills);
      if (!weakestByRole.has(role) || weakestByRole.get(role).score > score) weakestByRole.set(role, { score });
    }
    const eligible = fight.units.filter(unit => {
      if (unit.side !== 'enemy' || !unit.alive || unit.gatekeeper || unit.captureAttempted) return false;
      const species = table.species[unit.sp];
      const dex = state.dex?.[unit.sp];
      const known = dex?.caught;
      const stronger = (weakestByRole.get(species.role)?.score ?? Infinity) < speciesScore(unit.sp);
      return canTake || !known || unit.traitTier > 1 || unit.shiny || stronger
        || (runTalents(state)?.catch >= 2 && unit.traitTier === 1);
    });
    return eligible.sort((a, b) => a.hp - b.hp)[0] || null;
  }

  function captureUnit(state, fight, target, events) {
    const run = state.run;
    const traitTier = target.traitTier || 1;
    const shiny = target.shiny === true;
    target.captureAttempted = true;
    const rarity = table.rarity[table.species[target.sp].rarity];
    const lost = 1 - target.hp / target.maxHp;
    const catchNodes = table.talents.catch.slice(0, runTalents(state)?.catch || 0);
    const bonusCount = catchNodes.filter(node => node.effect === 'catch').length;
    const bonus = table.capture.talentBonus.slice(0, bonusCount).reduce((sum, value) => sum + value, 0);
    const chance = Math.min(table.capture.maxChance, rarity.capture * (table.capture.baseHealthFactor + table.capture.lostHealthFactor * lost) * (1 + bonus));
    events.push({ type: 'action', code: 'captureAttempt', target: target.sp });
    if (randCapture(state) >= chance) return false;

    const species = table.species[target.sp];
    const candidates = shuffle(state, species.skills.slice(), randCapture);
    const skills = candidates.slice(0, randCapture(state) < table.capture.oneSkillChance ? 1 : 2);
    const traits = traitsByTier[traitTier - 1];
    const trait = traits[Math.floor(randCapture(state) * traits.length)];
    let affix = null;
    if (effects[trait].kind === 'inherit' && target.affixes?.length) {
      const code = target.affixes[Math.floor(randCapture(state) * target.affixes.length)];
      affix = affixes.get(code).immune ? { code, immuneType: target.immuneType } : { code };
    }
    const individual = {
      id: state.nextId++, sp: target.sp, trait, traitTier, shiny,
      skills, affix, keep: false,
    };
    const memberStats = stats(run.level, target.sp, trait, false, state, affix);
    const healthRatio = Math.max(table.capture.healthFloor, target.hp / target.maxHp);
    const captured = { ...individual, hp: memberStats.hp * healthRatio, maxHp: memberStats.hp, alive: true, locked: false };
    if (!Array.isArray(run.caught)) run.caught = [];
    if (!Array.isArray(fight.captures)) fight.captures = [];
    run.caught.push(individual);
    if (!state.dex) state.dex = {};
    const dex = state.dex[target.sp] || (state.dex[target.sp] = { caught: false, shinySeen: false });
    const isNew = !dex.caught;
    dex.caught = true;
    dex.shinySeen = dex.shinySeen || shiny;
    if (isNew) {
      run.firstCaught = (run.firstCaught || 0) + 1;
      checkCollection(state, events);
    }

    let memberIndex = -1;
    if (run.team.length < teamLimit(run)) {
      memberIndex = run.team.length;
      run.team.push(captured);
    } else {
      memberIndex = run.team.findIndex(member => !member.alive && !member.locked);
      if (memberIndex < 0) {
        let weakest = Infinity;
        for (let i = 0; i < run.team.length; i++) {
          const member = run.team[i];
          if (member.locked || table.species[member.sp].role !== species.role) continue;
          const score = speciesScore(member.sp, member.trait, member.skills);
          if (score < weakest) { weakest = score; memberIndex = i; }
        }
      }
      if (memberIndex >= 0) run.team[memberIndex] = captured;
    }

    const joined = memberIndex >= 0;
    if (joined) {
      for (const unit of fight.units) {
        if (unit.side === 'ally' && unit.member === memberIndex) { unit.alive = false; unit.hp = 0; }
      }
      fight.units.push(makeUnit(state, 'ally', captured.sp, run.level, captured.trait, captured.hp, captured.skills, memberIndex));
    }
    fight.caught = true;
    fight.captures.push({ sp: target.sp, trait: individual.trait, traitTier, shiny, isNew, joined,
      allLocked: run.team.every(member => member.locked) });
    events.push({ type: 'action', code: 'captureSuccess', target: target.sp, trait: individual.trait, traitTier, shiny });
    return true;
  }

  function settleCaptures(state, run) {
    const captured = Array.isArray(run.caught) ? run.caught : [];
    const capacity = table.capture.maxStorage + table.talents.storage.slice(0, runTalents(state)?.storage || 0)
      .reduce((sum, node) => sum + node.capacity, 0);
    const room = Math.max(0, capacity - state.storage.length);
    const stored = Math.min(room, captured.length);
    state.storage.push(...captured.slice(0, stored));
    return { stored, missed: captured.length - stored };
  }


  function fightBeat(state, events) {
    const run = state.run, fight = run.cur;
    let actor = null, best = Infinity;
    for (const unit of fight.units) if (unit.alive && unit.next < best) { best = unit.next; actor = unit; }
    let attempted = false;
    if (actor?.side === 'enemy') {
      const target = captureTarget(state, fight);
      if (target) { captureUnit(state, fight, target, events); attempted = true; }
    }
    if (actor && !attempted) act(state, events, fight, actor);
    fight.t++;
    const allies = fight.units.some(u => u.side === 'ally' && u.alive);
    const enemies = fight.units.some(u => u.side === 'enemy' && u.alive);
    if (!allies) wipe(state, events);
    else if (!enemies) win(state, events);
    else if (fight.t > table.fightCap) {
      if (fight.gatekeeper) wipe(state, events);
      else {
        writeBack(run, fight);
        events.push({ type: 'record', kind: 'flee', step: run.step, area: run.area, actions: fight.t, captures: fight.captures });
        endStep(state, events);
      }
    }
  }

  function counts(units) {
    const out = [];
    const at = new Map();
    for (const unit of units) {
      if (at.has(unit.sp)) out[at.get(unit.sp)].count++;
      else { at.set(unit.sp, out.length); out.push({ sp: unit.sp, count: 1 }); }
    }
    return out;
  }

  function writeBack(run, fight) {
    for (const unit of fight.units) {
      if (unit.side !== 'ally' || unit.member == null) continue;
      const member = run.team[unit.member];
      member.hp = unit.alive ? unit.hp : 0;
      member.maxHp = unit.maxHp;
      member.alive = unit.alive;
    }
  }

  function win(state, events) {
    const run = state.run, fight = run.cur;
    writeBack(run, fight);
    const record = { type: 'record', kind: 'win', step: run.step, area: run.area, actions: fight.t,
      foes: counts(fight.units.filter(u => u.side === 'enemy')), captures: fight.captures };
    if (fight.gatekeeper) {
      record.gatekeeper = fight.gatekeeper;
      record.nextArea = run.areas[run.areaIndex + 1];
    }
    events.push(record);
    if (fight.gatekeeper) clearStuck(state);
    endStep(state, events);
  }

  function wipe(state, events) {
    const run = state.run, fight = run.cur;
    writeBack(run, fight);
    events.push({ type: 'record', kind: 'wipe', step: run.step, area: run.area, actions: fight.t,
      foes: counts(fight.units.filter(u => u.side === 'enemy')), captures: fight.captures });
    if (run.scrolls <= 0) {
      finishRun(state, events, 'death');
      return;
    }
    run.scrolls--;
    run.supply = table.scrollBeats;
    run.cur = null;
    events.push({ type: 'record', kind: 'supply', step: run.step, area: run.area });
  }

  function beat(state, events) {
    const run = state.run;
    if (run.supply > 0) {
      run.supply--;
      events.push({ type: 'action', code: 'supply' });
      if (!run.supply) for (const member of run.team) {
        member.alive = true;
        member.hp = member.maxHp * (run.modifiers?.includes('halfSupply') ? 0.5 : 1);
      }
      return;
    }
    if (!run.cur) run.cur = enterStep(state);
    if (run.cur.kind === 'search') searchBeat(state, events);
    else fightBeat(state, events);
  }

  function advance(state, input) {
    if (typeof input === 'string') {
      const modifier = modifierCommand(state, input);
      if (modifier) return modifier;
      const talent = talentCommand(state, input);
      if (talent) return talent;
      const operation = storageCommand(state, input);
      if (operation) return operation;
    }
    if (input === 'hintSeen') return hintSeen(state);
    const cellMatch = typeof input === 'string' ? /^setCell:(.+)$/.exec(input) : null;
    if (cellMatch) {
      const cell = cellMatch[1];
      const ladder = ladderCells(table, areas);
      if (state.run?.cell === cell) return { state, events: [{ type: 'reject', what: cell, why: '這一局的格子不能更改；改選其他已解鎖格子只影響下一局' }] };
      if (!(state.unlocked || []).includes(cell)) {
        const previous = ladder[ladder.indexOf(cell) - 1] || ladder[0];
        return { state, events: [{ type: 'reject', what: cell, why: `尚未解鎖，請先通關「${previous}」` }] };
      }
      const next = clone(state);
      next.cell = cell;
      if (next.cell !== state.cell) next.farm = { count: 0, on: false };
      if (next.run) next.run.campChanged = true;
      return { state: next, events: [{ type: 'action', code: 'setCell', cell }] };
    }
    if (input === 'depart') {
      if (state.run) return { state, events: [] };
      const next = clone(state);
      const events = [];
      if (next.stuck?.cell !== next.cell) next.stuck = { cell: next.cell, deepest: null, count: 0, on: false };
      next.run = startRun(next, events);
      return { state: next, events };
    }
    if (!state.run || state.run.complete) return { state, events: [] };
    const lock = typeof input === 'string' && /^lock:\d+$/.test(input) ? Number(input.slice(5)) : null;
    if (lock !== null) {
      if (!state.run.team.some(member => member.id === lock)) return { state, events: [] };
      const next = clone(state);
      const member = next.run.team.find(unit => unit.id === lock);
      member.locked = !member.locked;
      return { state: next, events: [{ type: 'action', code: member.locked ? 'lock' : 'unlock', target: member.sp }] };
    }
    if (input === 'reserveRetreat' || input === 'cancelRetreat') {
      if (input === 'reserveRetreat' && state.run.pendingRetreat) return { state, events: [] };
      if (input === 'cancelRetreat' && !state.run.pendingRetreat) return { state, events: [] };
      const next = clone(state);
      next.run.pendingRetreat = input === 'reserveRetreat';
      return { state: next, events: [] };
    }
    if (input !== 'beat' && input !== 'retreat') return { state, events: [] };
    const next = clone(state);
    const events = [];
    if (input === 'retreat' || (input === 'beat' && next.run.pendingRetreat &&
        next.run.step === areaOf(next.run.area).steps)) {
      const run = next.run;
      const settled = Math.floor(run.gains * (run.modifierMultiplier || 1));
      const settledMaterials = settleMaterials(next, run, 'retreat');
      const catches = settleCaptures(next, run);
      next.currency = (next.currency || 0) + settled;
      const record = { type: 'record', kind: 'end', outcome: 'retreat', area: run.area, step: run.step,
        settled, settledMaterials, rate: run.modifierMultiplier || 1 };
      summarize(next, run, record, catches, null);
      if (run.caught?.length) Object.assign(record, { catches: catches.stored, storageMissed: catches.missed });
      if (run.cur?.captures?.length) record.captures = run.cur.captures;
      events.push(record);
      if (catches.missed) events.push({ type: 'record', kind: 'storageFull', count: catches.missed });
      next.run = null;
    } else beat(next, events);
    return { state: next, events };
  }
  return { advance, stats, typeMult, xpNeed, departureParty, score: speciesScore,
    releaseBatchCount: state => batchReleaseIds(state).length };
}
