import { loreCode, pageCode } from './journal.js';
import { cellParts, ladderCells } from './ladder.js';
import { noArt, readArt } from './theme-art.js';

function invalid(path, why) {
  throw new Error(`內容表無法載入：${path}：${why}`);
}

function object(value, path) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid(path, '需要物件');
}

function fields(value, path, names) {
  object(value, path);
  for (const k of Object.keys(value)) if (!names.includes(k)) invalid(`${path}.${k}`, '未知欄位');
  for (const k of names) if (!Object.hasOwn(value, k)) invalid(`${path}.${k}`, '缺欄位');
}

function list(value, path) {
  if (!Array.isArray(value) || !value.length) invalid(path, '需要非空清單');
  return value;
}

function num(value, path, { positive = false, min = -Infinity, max = Infinity, integer = false } = {}) {
  if (typeof value !== 'number' || !Number.isFinite(value)) invalid(path, '需要數字');
  if (integer && !Number.isSafeInteger(value)) invalid(path, '需要整數');
  if (positive && value <= 0) invalid(path, '需要正數');
  if (value < min || value > max) invalid(path, `需要介於 ${min} 與 ${max}`);
  return value;
}

function code(value, path) {
  if (typeof value !== 'string' || !/^[a-z][a-zA-Z0-9]*$/.test(value)) invalid(path, '代號格式錯誤');
  return value;
}

const ROLES = ['atk', 'grd', 'sup'];
const SKILL_FIELDS = {
  hit: ['power'], multi: ['power', 'hits'], aoe: ['power'], dot: ['power', 'tick', 'ticks'],
  taunt: ['dur'], stance: ['mult', 'dur'], counter: ['ratio', 'dur'], cover: ['dur'],
  heal: ['power'], mend: ['power'], haste: ['mult', 'dur'], weaken: ['mult', 'dur'],
};
export const TRAIT_TIERS = Object.freeze(['plain', 'notable', 'superb']);
const TRAIT_FIELDS = {
  hp: ['hp'], atk: ['atk'], spd: ['spd'], taken: ['taken'], lowAtk: ['lowAtk', 'threshold'],
  regen: ['regen'], skill: ['skill'], cdMinus: ['cdMinus'], inherit: ['skill'],
};

function freeze(value) {
  if (value && typeof value === 'object') {
    for (const entry of Object.values(value)) freeze(entry);
    Object.freeze(value);
  }
  return value;
}

export function loadContent(table, theme, art = noArt) {
  fields(table, 'table', ['startArea', 'journal', 'hints', 'difficulty', 'composition', 'levelSpread', 'gatekeeperLevelBonus', 'gatekeeper', 'baseScrolls', 'scrollBeats', 'fightCap', 'deathSettlement', 'materials', 'modifiers', 'talents', 'areas', 'actions', 'search', 'combat', 'stat', 'roleStat', 'rarity', 'capture', 'traits', 'xp', 'skills', 'species', 'gatekeepers', 'starter']);
  fields(table.journal, 'table.journal', ['familiarity', 'recordLimit']);
  const thresholds = list(table.journal.familiarity, 'table.journal.familiarity');
  if (thresholds.length !== 2) invalid('table.journal.familiarity', '需要兩道門檻');
  num(thresholds[0], 'table.journal.familiarity[0]', { min: 2, integer: true });
  num(thresholds[1], 'table.journal.familiarity[1]', { min: thresholds[0] + 1, integer: true });
  num(table.journal.recordLimit, 'table.journal.recordLimit', { min: 1, integer: true });
  const codes = new Set(['attack', 'encounterWin', 'wipe', 'searchResult', 'runEnd', 'flee', 'supply', 'levelUp', 'lock', 'unlock', 'captureAttempt', 'captureSuccess', 'storageFull']);
  function register(value, path) {
    code(value, path);
    if (codes.has(value)) invalid(path, `代號重複 ${value}`);
    codes.add(value);
  }
  const difficulty = table.difficulty;
  fields(table.hints, 'table.hints', ['stuckRuns', 'farmRuns']);
  num(table.hints.stuckRuns, 'table.hints.stuckRuns', { min: 1, integer: true });
  num(table.hints.farmRuns, 'table.hints.farmRuns', { min: 1, integer: true });
  fields(difficulty, 'table.difficulty', ['fixed', 'affixBase', 'guardianAffixExcludes', 'currencyStep', 'affixPool']);
  if (!Array.isArray(difficulty.fixed) || difficulty.fixed.length !== 3) invalid('table.difficulty.fixed', '需要三個固定難度層');
  for (const [i, layer] of difficulty.fixed.entries()) {
    const path = `table.difficulty.fixed[${i}]`;
    fields(layer, path, ['code', 'hp', 'atk', 'currency']);
    register(layer.code, `${path}.code`);
    for (const key of ['hp', 'atk', 'currency']) num(layer[key], `${path}.${key}`, { positive: true });
  }
  if (!difficulty.fixed.some(layer => layer.code === difficulty.affixBase)) invalid('table.difficulty.affixBase', '找不到詞綴層基準');
  num(difficulty.currencyStep, 'table.difficulty.currencyStep', { positive: true });
  if (!Array.isArray(difficulty.affixPool) || difficulty.affixPool.length !== 6) invalid('table.difficulty.affixPool', '詞綴池需要六種');
  list(difficulty.affixPool, 'table.difficulty.affixPool').forEach((affix, i) => {
    const path = `table.difficulty.affixPool[${i}]`;
    object(affix, path);
    for (const key of Object.keys(affix)) if (!['code', 'hp', 'atk', 'spd', 'leech', 'thorns', 'immune'].includes(key)) invalid(`${path}.${key}`, '未知欄位');
    if (!Object.hasOwn(affix, 'code')) invalid(`${path}.code`, '缺欄位');
    register(affix.code, `${path}.code`);
    if (affix.immune !== true && !['hp', 'atk', 'spd', 'leech', 'thorns'].some(key => Object.hasOwn(affix, key))) invalid(path, '詞綴缺少效果');
    for (const key of ['hp', 'atk', 'spd']) if (Object.hasOwn(affix, key)) num(affix[key], `${path}.${key}`, { positive: true });
    for (const key of ['leech', 'thorns']) if (Object.hasOwn(affix, key)) num(affix[key], `${path}.${key}`, { min: 0, max: 1 });
  });
  if (difficulty.affixPool.filter(affix => affix.immune === true).length !== 1) invalid('table.difficulty.affixPool', '詞綴池需恰有一種免疫詞綴');
  const guardianExclusions = list(difficulty.guardianAffixExcludes, 'table.difficulty.guardianAffixExcludes');
  if (new Set(guardianExclusions).size !== guardianExclusions.length ||
      guardianExclusions.some(code => !difficulty.affixPool.some(affix => affix.code === code))) {
    invalid('table.difficulty.guardianAffixExcludes', '守門者排除詞綴必須不重複且存在於詞綴池');
  }
  const areaList = list(table.areas, 'table.areas');
  const areas = Object.create(null);
  areaList.forEach((area, i) => {
    const path = `table.areas[${i}]`;
    fields(area, path, ['code', 'steps', 'level', 'stat', 'species', 'gatekeeper', 'size']);
    register(area.code, `${path}.code`);
    const zone = /^([a-z]\d+)a\d+$/.exec(area.code)?.[1];
    if (!zone) invalid(`${path}.code`, '區域代號必須包含生態區與序號');
    codes.add(zone);
    num(area.steps, `${path}.steps`, { positive: true, integer: true, min: 1 });
    num(area.level, `${path}.level`, { positive: true, integer: true, min: 1 });
    num(area.stat, `${path}.stat`, { positive: true });
    list(area.species, `${path}.species`).forEach((sp, j) => {
      if (typeof sp !== 'string' || !sp) invalid(`${path}.species[${j}]`, '需要物種代號');
    });
    list(area.size, `${path}.size`).forEach((pair, j) => {
      const p = `${path}.size[${j}]`;
      if (!Array.isArray(pair) || pair.length !== 2) invalid(p, '需要 [隻數, 權重]');
      num(pair[0], `${p}[0]`, { positive: true, integer: true, min: 1 });
      num(pair[1], `${p}[1]`, { positive: true });
    });
    areas[area.code] = area;
  });
  if (typeof table.startArea !== 'string' || !areas[table.startArea]) invalid('table.startArea', '找不到區域代號');
  list(table.composition, 'table.composition').forEach((mix, i) => {
    const path = `table.composition[${i}]`;
    fields(mix, path, ['code', 'encounters', 'searches']);
    register(mix.code, `${path}.code`);
    num(mix.encounters, `${path}.encounters`, { integer: true, min: 0 });
    num(mix.searches, `${path}.searches`, { integer: true, min: 0 });
  });
  num(table.levelSpread, 'table.levelSpread', { integer: true, min: 0 });
  num(table.gatekeeperLevelBonus, 'table.gatekeeperLevelBonus', { integer: true, min: 0 });
  fields(table.gatekeeper, 'table.gatekeeper', ['hp', 'atk', 'minions']);
  num(table.gatekeeper.hp, 'table.gatekeeper.hp', { positive: true });
  num(table.gatekeeper.atk, 'table.gatekeeper.atk', { positive: true });
  num(table.baseScrolls, 'table.baseScrolls', { integer: true, min: 0 });
  num(table.deathSettlement, 'table.deathSettlement', { min: 0, max: 1 });
  for (const k of ['scrollBeats', 'fightCap']) num(table[k], `table.${k}`, { positive: true, integer: true, min: 1 });
  fields(table.modifiers, 'table.modifiers', ['maxSelected', 'entries']);
  num(table.modifiers.maxSelected, 'table.modifiers.maxSelected', { positive: true, integer: true });
  object(table.modifiers.entries, 'table.modifiers.entries');
  for (const [id, entry] of Object.entries(table.modifiers.entries)) {
    code(id, `table.modifiers.entries.${id}`);
    fields(entry, `table.modifiers.entries.${id}`, ['multiplier', 'group']);
    num(entry.multiplier, `table.modifiers.entries.${id}.multiplier`, { positive: true });
    if (typeof entry.group !== 'string' || !entry.group) invalid(`table.modifiers.entries.${id}.group`, '需要互斥群組');
  }
  const materials = table.materials;
  object(materials, 'table.materials');
  list(materials.ordinary, 'table.materials.ordinary').forEach((value, i) => {
    if (!['A', 'B', 'C', 'D'].includes(value)) invalid(`table.materials.ordinary[${i}]`, '未知素材代號');
    codes.add(value);
  });
  if (materials.rare !== 'R') invalid('table.materials.rare', '稀有素材代號必須是 R');
  codes.add(materials.rare);
  num(materials.searchChance, 'table.materials.searchChance', { min: 0, max: 1 });
  num(materials.primaryChance, 'table.materials.primaryChance', { min: 0, max: 1 });
  fields(materials.gemChance, 'table.materials.gemChance', ['normal', 'nightmare', 'hell', 'affixStep']);
  for (const key of ['normal', 'nightmare', 'hell', 'affixStep']) num(materials.gemChance[key], `table.materials.gemChance.${key}`, { min: 0, max: 1 });
  const zonePrimary = materials.zonePrimary;
  object(zonePrimary, 'table.materials.zonePrimary');
  for (const [zone, primary] of Object.entries(zonePrimary)) {
    list(primary, `table.materials.zonePrimary.${zone}`).forEach((value, i) => {
      if (!materials.ordinary.includes(value)) invalid(`table.materials.zonePrimary.${zone}[${i}]`, '未知素材代號');
    });
  }
  const talents = table.talents;
  object(talents, 'table.talents');
  fields(talents, 'table.talents', ['team', 'supply', 'catch', 'storage', 'power']);
  for (const branch of ['team', 'supply', 'catch', 'storage', 'power']) {
    list(talents[branch], `table.talents.${branch}`).forEach((node, i) => {
      const path = `table.talents.${branch}[${i}]`;
      object(node, path);
      num(node.currency, `${path}.currency`, { positive: true });
      if (node.material !== undefined) {
        if (!materials.ordinary.includes(node.material)) invalid(`${path}.material`, '未知素材代號');
        num(node.amount, `${path}.amount`, { positive: true, integer: true });
      }
      if (node.gems !== undefined) num(node.gems, `${path}.gems`, { positive: true, integer: true });
    });
  }
  list(table.actions, 'table.actions').forEach((value, i) => register(value, `table.actions[${i}]`));

  const comb = table.combat;
  fields(comb, 'table.combat', ['teamSize', 'regen', 'guardDraw', 'guardTaken', 'spread', 'typeWeak', 'typeResist']);
  num(comb.teamSize, 'table.combat.teamSize', { positive: true, integer: true, min: 1 });
  num(comb.regen, 'table.combat.regen', { min: 0, max: 1 });
  num(comb.guardDraw, 'table.combat.guardDraw', { min: 0, max: 1 });
  num(comb.guardTaken, 'table.combat.guardTaken', { positive: true });
  num(comb.spread, 'table.combat.spread', { min: 0, max: 1 });
  num(comb.typeWeak, 'table.combat.typeWeak', { positive: true });
  num(comb.typeResist, 'table.combat.typeResist', { positive: true });
  areaList.forEach((area, i) => {
    area.size.forEach((pair, j) => {
      if (pair[0] > comb.teamSize) invalid(`table.areas[${i}].size[${j}][0]`, '不可大於上場上限');
    });
  });

  fields(table.stat, 'table.stat', ['hp', 'atk', 'spd', 'growth']);
  for (const k of ['hp', 'atk', 'spd']) num(table.stat[k], `table.stat.${k}`, { positive: true });
  num(table.stat.growth, 'table.stat.growth', { min: 0 });

  fields(table.roleStat, 'table.roleStat', ROLES);
  for (const role of ROLES) {
    fields(table.roleStat[role], `table.roleStat.${role}`, ['hp', 'atk', 'spd']);
    for (const k of ['hp', 'atk', 'spd']) num(table.roleStat[role][k], `table.roleStat.${role}.${k}`, { positive: true });
  }

  const rarities = ['common', 'uncommon', 'rare'];
  fields(table.rarity, 'table.rarity', rarities);
  for (const rarity of rarities) {
    fields(table.rarity[rarity], `table.rarity.${rarity}`, ['weight', 'stat', 'capture']);
    num(table.rarity[rarity].weight, `table.rarity.${rarity}.weight`, { positive: true });
    num(table.rarity[rarity].stat, `table.rarity.${rarity}.stat`, { positive: true });
    num(table.rarity[rarity].capture, `table.rarity.${rarity}.capture`, { min: 0, max: 1 });
  }
  fields(table.capture, 'table.capture', ['maxStorage', 'maxCarry', 'shinyNumerator', 'shinyDenominator', 'baseHealthFactor', 'lostHealthFactor', 'maxChance', 'oneSkillChance', 'traitTierChance', 'talentBonus', 'healthFloor']);
  num(table.capture.maxStorage, 'table.capture.maxStorage', { positive: true, integer: true, min: 1 });
  num(table.capture.maxCarry, 'table.capture.maxCarry', { positive: true, integer: true, min: 1 });
  num(table.capture.shinyNumerator, 'table.capture.shinyNumerator', { positive: true, integer: true, min: 1 });
  num(table.capture.shinyDenominator, 'table.capture.shinyDenominator', { positive: true, integer: true, min: 1 });
  num(table.capture.baseHealthFactor, 'table.capture.baseHealthFactor', { min: 0, max: 1 });
  num(table.capture.lostHealthFactor, 'table.capture.lostHealthFactor', { min: 0, max: 1 });
  num(table.capture.maxChance, 'table.capture.maxChance', { min: 0, max: 1 });
  num(table.capture.oneSkillChance, 'table.capture.oneSkillChance', { min: 0, max: 1 });
  fields(table.capture.traitTierChance, 'table.capture.traitTierChance', ['normal', 'nightmare', 'hell', 'affixBonus']);
  for (const difficulty of ['normal', 'nightmare', 'hell']) {
    const chances = table.capture.traitTierChance[difficulty];
    if (!Array.isArray(chances) || chances.length !== 3) invalid(`table.capture.traitTierChance.${difficulty}`, '需要三階機率');
    let total = 0;
    for (const [i, chance] of chances.entries()) total += num(chance, `table.capture.traitTierChance.${difficulty}[${i}]`, { min: 0, max: 1 });
    if (total !== 1) invalid(`table.capture.traitTierChance.${difficulty}`, '機率總和必須為 1');
  }
  num(table.capture.traitTierChance.affixBonus, 'table.capture.traitTierChance.affixBonus', { min: 0, max: 1 });
  if (!Array.isArray(table.capture.talentBonus) || !table.capture.talentBonus.length) invalid('table.capture.talentBonus', '需要天賦加成清單');
  for (const [i, bonus] of table.capture.talentBonus.entries()) num(bonus, `table.capture.talentBonus[${i}]`, { min: 0, max: 1 });
  num(table.capture.healthFloor, 'table.capture.healthFloor', { min: 0, max: 1 });

  fields(table.traits, 'table.traits', TRAIT_TIERS);
  const traitCodes = new Set();
  for (const tier of TRAIT_TIERS) {
    const group = table.traits[tier], root = `table.traits.${tier}`;
    object(group, root);
    if (!Object.keys(group).length) invalid(root, '需要至少一個特質');
    for (const [name, fx] of Object.entries(group)) {
      const path = `${root}.${name}`;
      code(name, path);
      if (traitCodes.has(name)) invalid(path, '特質代號重複');
      traitCodes.add(name);
      object(fx, path);
      if (typeof fx.kind !== 'string' || !Object.hasOwn(TRAIT_FIELDS, fx.kind)) invalid(`${path}.kind`, '未知效果');
      const keys = TRAIT_FIELDS[fx.kind];
      fields(fx, path, ['kind', ...keys]);
      for (const key of keys) num(fx[key], `${path}.${key}`, {
        positive: true, integer: key === 'cdMinus', max: key === 'threshold' || key === 'regen' ? 1 : Infinity,
      });
    }
  }

  fields(table.xp, 'table.xp', ['perLevel', 'need', 'power', 'gatekeeperMultiplier']);
  num(table.xp.perLevel, 'table.xp.perLevel', { min: 0 });
  num(table.xp.need, 'table.xp.need', { positive: true });
  num(table.xp.power, 'table.xp.power', { positive: true });
  num(table.xp.gatekeeperMultiplier, 'table.xp.gatekeeperMultiplier', { positive: true });

  object(table.skills, 'table.skills');
  for (const [name, skill] of Object.entries(table.skills)) {
    const path = `table.skills.${name}`;
    register(name, path);
    object(skill, path);
    if (!Object.hasOwn(SKILL_FIELDS, skill.kind)) invalid(`${path}.kind`, '未知技能類型');
    fields(skill, path, ['role', 'kind', 'cd', 'w', ...SKILL_FIELDS[skill.kind]]);
    if (!ROLES.includes(skill.role)) invalid(`${path}.role`, '未知定位');
    num(skill.cd, `${path}.cd`, { integer: true, min: 0 });
    num(skill.w, `${path}.w`, { min: 0 });
    switch (skill.kind) {
      case 'hit': case 'aoe': case 'heal': case 'mend':
        num(skill.power, `${path}.power`, { min: 0 }); break;
      case 'multi':
        num(skill.power, `${path}.power`, { min: 0 });
        num(skill.hits, `${path}.hits`, { positive: true, integer: true, min: 1 }); break;
      case 'dot':
        num(skill.power, `${path}.power`, { min: 0 });
        num(skill.tick, `${path}.tick`, { min: 0 });
        num(skill.ticks, `${path}.ticks`, { positive: true, integer: true, min: 1 }); break;
      case 'stance': case 'haste': case 'weaken':
        num(skill.mult, `${path}.mult`, { positive: true });
        num(skill.dur, `${path}.dur`, { positive: true, integer: true, min: 1 }); break;
      case 'counter':
        num(skill.ratio, `${path}.ratio`, { min: 0, max: 1 });
        num(skill.dur, `${path}.dur`, { positive: true, integer: true, min: 1 }); break;
      default:
        num(skill.dur, `${path}.dur`, { positive: true, integer: true, min: 1 });
    }
  }

  object(table.species, 'table.species');
  for (const [name, species] of Object.entries(table.species)) {
    const path = `table.species.${name}`;
    register(name, path);
    for (let part = 1; part <= 3; part++) codes.add(loreCode(name, part));
    fields(species, path, ['type', 'role', 'rarity', 'area', 'skills']);
    num(species.type, `${path}.type`, { integer: true, min: 0, max: 5 });
    if (!ROLES.includes(species.role)) invalid(`${path}.role`, '未知定位');
    if (!rarities.includes(species.rarity)) invalid(`${path}.rarity`, '未知稀有度');
    num(species.area, `${path}.area`, { integer: true, min: 0, max: areaList.length - 1 });
    const skills = list(species.skills, `${path}.skills`);
    const seen = new Set();
    for (const [i, k] of skills.entries()) {
      if (!Object.hasOwn(table.skills, k)) invalid(`${path}.skills[${i}]`, '找不到技能代號');
      if (seen.has(k)) invalid(`${path}.skills[${i}]`, '技能重複');
      seen.add(k);
    }
    if (skills.length !== 3) invalid(`${path}.skills`, '需要三個候選');
    if (skills.filter(k => table.skills[k].role === species.role).length < 2) invalid(`${path}.skills`, '至少兩個技能要屬於自己的定位');
  }

  areaList.forEach((area, i) => {
    const path = `table.areas[${i}]`;
    for (const [j, sp] of area.species.entries()) {
      if (!Object.hasOwn(table.species, sp)) invalid(`${path}.species[${j}]`, '找不到物種代號');
      if (table.species[sp].area !== i) invalid(`${path}.species[${j}]`, '物種屬於別的區域');
    }
  });
  object(table.gatekeepers, 'table.gatekeepers');
  for (const [name, gatekeeper] of Object.entries(table.gatekeepers)) {
    const path = `table.gatekeepers.${name}`;
    register(name, path);
    fields(gatekeeper, path, ['type', 'role', 'area', 'skills']);
    num(gatekeeper.type, `${path}.type`, { integer: true, min: 0, max: 5 });
    if (!ROLES.includes(gatekeeper.role)) invalid(`${path}.role`, '未知定位');
    num(gatekeeper.area, `${path}.area`, { integer: true, min: 0, max: areaList.length - 1 });
    if (!Array.isArray(gatekeeper.skills) || gatekeeper.skills.length !== 3 || new Set(gatekeeper.skills).size !== 3) invalid(`${path}.skills`, '守門者需要三個不同技能');
    for (const [i, skill] of gatekeeper.skills.entries()) {
      if (!Object.hasOwn(table.skills, skill)) invalid(`${path}.skills[${i}]`, '找不到技能代號');
    }
  }
  if (Object.keys(table.gatekeepers).length !== areaList.length) invalid('table.gatekeepers', '每個區域需要一位守門者');
  for (let i = 0; i < areaList.length; i++) {
    const [gkCode, gatekeeper] = Object.entries(table.gatekeepers).find(([, entry]) => entry.area === i) ?? [];
    if (!gatekeeper) invalid(`table.gatekeepers[${i}]`, '找不到對應區域守門者');
    if (areaList[i].gatekeeper !== gkCode) invalid(`table.areas[${i}].gatekeeper`, '區域與守門者代號不符');
  }

  fields(table.starter, 'table.starter', ['species', 'trait']);
  if (!Object.hasOwn(table.species, table.starter.species)) invalid('table.starter.species', '找不到物種代號');
  if (!traitCodes.has(table.starter.trait)) invalid('table.starter.trait', '找不到特質代號');

  const s = table.search;
  fields(s, 'table.search', ['actions', 'base', 'areaStep', 'minFactor', 'maxFactor']);
  num(s.areaStep, 'table.search.areaStep', { min: 0 });
  list(s.actions, 'table.search.actions').forEach((value, i) => {
    if (!table.actions.includes(value)) invalid(`table.search.actions[${i}]`, '找不到動作代號');
  });
  for (const k of ['base', 'minFactor', 'maxFactor']) {
    if (!Number.isFinite(s[k]) || s[k] <= 0) invalid(`table.search.${k}`, '需要正數');
  }
  if (s.maxFactor < s.minFactor) invalid('table.search.maxFactor', '不可小於 minFactor');

  for (const area of areaList) codes.add(`short:${area.code}`);
  for (const gate of Object.keys(table.gatekeepers)) {
    codes.add(`short:${gate}`);
    for (let part = 1; part <= 3; part++) codes.add(loreCode(gate, part));
    codes.add(pageCode('gate', gate));
  }
  for (const cell of ladderCells(table, areas)) {
    const [zone, layer] = cellParts(cell);
    codes.add(pageCode('clear', zone));
    codes.add(pageCode('dex', zone));
    codes.add(pageCode('layer', layer));
  }
  for (const name of Object.keys(table.skills)) codes.add(`skill:${name}`);
  for (let type = 0; type < 6; type++) codes.add(`type:${type}`);
  for (const name of traitCodes) codes.add(name);
  for (const name of ['hero', 'captureVerb', 'idleAction', 'statusCamp', 'statusMarch', 'statusEnemy', 'statusRest',
    'statusReady', 'statusSearch', 'statusEnemyShort', 'statusGate', 'statusGateShort', 'statusSupply', 'statusBlocked',
    'stuckMark', 'farmMark', 'stuckRecord', 'farmRecord', 'pageRecord', 'returnRecord', 'clearRecord',
    'deathRecord', 'retreatRecord', 'unlockRecord', 'modsUnlocked', 'setCell', 'setMods', 'setCarry',
    'buyTalent', 'release', 'releaseBatch', 'keep', 'unkeep']) codes.add(name);
  object(theme, 'theme');
  for (const [key, value] of Object.entries(theme)) {
    if (key !== 'art' && !codes.has(key)) invalid(`theme.${key}`, '未知代號');
    if (typeof value !== 'string' || !value.trim() || /[\r\n]/.test(value)) invalid(`theme.${key}`, '需要單行文字');
  }
  freeze(table);
  Object.freeze(theme);
  return Object.freeze({ table, areas: Object.freeze(areas), art,
    text: value => value !== 'art' && Object.hasOwn(theme, value) ? theme[value] : value });
}

export async function readContent(api) {
  async function file(name) {
    const path = `${api.appHome()}/mods/herdr-delve/${name}.json`;
    try {
      const text = await api.readTextFile(path);
      if (text === null) throw new Error('找不到檔案');
      return JSON.parse(text);
    } catch (e) {
      invalid(name, String(e.message).split('\n')[0]);
    }
  }
  const theme = await file('theme');
  try {
    return loadContent(await file('table'), theme, await readArt(api, theme?.art));
  } catch (error) {
    // The table can be unusable while the theme still has a readable failure message.
    const message = theme?.statusBlocked;
    if (typeof message === 'string' && message.trim() && !/[\r\n]/.test(message)) error.playerMessage = message;
    throw error;
  }
}
