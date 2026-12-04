import { hintRecordText } from '../mods/herdr-delve/hint-message.js';
import { recordText, sceneMoments } from '../mods/herdr-delve/scene-results.js';
import { journalRecordText } from '../mods/herdr-delve/journal-reading.js';
import { routeHints, statusMarkers, statusNarrative } from '../mods/herdr-delve/status-message.js';
import { createRules, modifierMultiplier, newState } from '../mods/herdr-delve/rules.js';
import { loadContent } from '../mods/herdr-delve/content.js';
import table from '../mods/herdr-delve/table.json';
import theme from '../mods/herdr-delve/theme.json';
import { difficultyFor, ladderCells, reconcileLadderState, unlocksAfterClear } from '../mods/herdr-delve/ladder.js';
import { campControls, campPageCommand, campRejectionTarget, campSectionAfter, campView, pendingInterventionText, talentNodeLines } from '../mods/herdr-delve/camp-view.js';
import { hasBuyableTalent } from '../mods/herdr-delve/camp-options.js';

function load(patch) {
  const copy = structuredClone(table);
  if (patch) patch(copy);
  return loadContent(copy, theme);
}

const shipped = load();
const searchOnly = load(t => { for (const mix of t.composition) { mix.encounters = 0; mix.searches = 14; } });

function start(content, { seed = 42, specs = ['z1s01', 'z1s03', 'z1s03'], trait = null, talents } = {}) {
  const rules = createRules(content);
  let state = newState(seed, content.table);
  state.storage = specs.map((sp, i) => ({ id: i + 1, sp, trait, skills: content.table.species[sp].skills.slice(0, 2) }));
  state.carry = state.storage.map(ind => ind.id);
  state.talents.team = Math.max(0, state.carry.length - 1);
  Object.assign(state.talents, talents);
  state.nextId = state.storage.length + 1;
  state = rules.advance(state, 'depart').state;
  return { rules, state };
}

function ticks(rules, state, count) {
  const events = [];
  for (let i = 0; i < count; i++) {
    const next = rules.advance(state, 'beat');
    state = next.state;
    events.push(...next.events);
  }
  return { state, events };
}

function until(rules, state, done, limit = 500) {
  const events = [];
  for (let i = 0; i < limit && !done(events); i++) {
    const next = rules.advance(state, 'beat');
    state = next.state;
    events.push(...next.events);
  }
  return { state, events };
}

function battle({ skills, role = 'atk', enemies = 1, guardDraw = 0.65, specs, patch, after }) {
  const content = load(t => {
    for (const mix of t.composition) { mix.encounters = 14; mix.searches = 0; }
    t.stat.hp = 1000;
    t.stat.atk = 10;
    t.stat.growth = 0;
    t.combat.spread = 0;
    t.combat.guardDraw = guardDraw;
    t.roleStat.atk = { hp: 1, atk: 1, spd: 1 };
    t.roleStat.grd = { hp: 1, atk: 1, spd: 1 };
    t.roleStat.sup = { hp: 1, atk: 1, spd: 1 };
    for (const rarity of Object.keys(t.rarity)) t.rarity[rarity].stat = 1;
    t.species.z1s01.type = 0;
    t.species.z1s02.type = 0;
    t.species.z1s03.type = 0;
    t.species.z1s01.role = role;
    t.species.z1s01.skills = skills;
    t.species.z1s02.role = 'atk';
    t.species.z1s02.skills = ['heavy', 'combo', 'sweep'];
    t.species.z1s03.role = 'grd';
    t.species.z1s03.skills = ['stance', 'cover', 'counter'];
    t.areas[0] = { code: 'z1a1', steps: 2, level: 1, stat: 1, species: ['z1s02'], gatekeeper: 'z1g1', size: [[enemies, 1]] };
    t.capture.shinyDenominator = Number.MAX_SAFE_INTEGER;
    t.capture.traitTierChance.normal = [1, 0, 0];
    if (patch) patch(t);
  });
  const started = start(content, specs ? { specs } : undefined);
  started.state.dex = Object.fromEntries(Object.keys(content.table.species).map(sp => [sp, { caught: true, shinySeen: false }]));
  if (after) after(started.state);
  return started;
}

function traitBattle(trait, hp = 1000, patch) {
  return battle({ skills: ['heavy', 'combo', 'sweep'], patch, after(state) {
    Object.assign(state.run.team[0], { trait, skills: ['heavy'], hp });
  } });
}

test.each([[500, 23.8], [501, 17]])('#96 接縫 A：半血以下攻擊 ×1.4，血量 %i 時傷害 %f', (hp, damage) => {
  const { rules, state } = traitBattle('desperate', hp);
  const { events } = rules.advance(state, 'beat');
  expect(events.find(e => e.effect === 'hit').value).toBeCloseTo(damage, 10);
});

test('#96 接縫 A：礫皮只將自己的受擊傷害乘 0.85', () => {
  const { rules, state } = traitBattle('grit');
  const opened = rules.advance(state, 'beat').state;
  const fight = opened.run.cur, enemy = fight.units.find(u => u.side === 'enemy');
  fight.caught = true;
  fight.units[0].taunt = 10;
  enemy.next = 0;
  enemy.atk = 10; // 固定入射威力，不讓難度層攻擊倍率進入減傷的基準。
  enemy.skills = [];
  const hit = rules.advance(opened, 'beat').events.find(e => e.effect === 'hit');
  expect([hit.side, hit.target, hit.value]).toEqual(['enemy', 'z1s01', 8.5]);
});

test('#96 接縫 A：踏曉速度乘 1.2，首次出手也提前', () => {
  const { rules, state } = traitBattle('first');
  const ally = rules.advance(state, 'beat').state.run.cur.units[0];
  expect(ally.spd).toBe(120);
  expect(ally.next).toBeCloseTo(2 * 100 / 120, 10);
});

test.each([[500, 540], [990, 1000]])('#96 接縫 A：脈泉每次出手回 4%% 最大血，%i → %i', (hp, expected) => {
  const { rules, state } = traitBattle('regen', hp);
  expect(rules.advance(state, 'beat').state.run.cur.units[0].hp).toBe(expected);
});

test('#96 接縫 A：凝芒只增強技能 35%，改內容表即改傷害', () => {
  for (const [patch, expected] of [[null, 22.95], [t => { t.traits.superb.empower.skill = 2; }, 34]]) {
    const { rules, state } = traitBattle('empower', 1000, patch);
    const first = rules.advance(state, 'beat');
    expect(first.events.find(e => e.effect === 'hit').value).toBeCloseTo(expected, 10);
    first.state.run.cur.units[0].next = 0;
    const basic = rules.advance(first.state, 'beat').events.find(e => e.effect === 'hit');
    expect([basic.code, basic.value]).toEqual(['attack', 10]);
  }
});

test.each([[3, 2], [1, 1]])('#96 接縫 A：迴響短律的冷卻 %i → %i，至少為一', (cd, expected) => {
  const { rules, state } = traitBattle('flow', 1000, t => { t.skills.heavy.cd = cd; });
  expect(rules.advance(state, 'beat').state.run.cur.units[0].cd.heavy).toBe(expected);
});

test('#96 內容表缺階、缺效果欄位與錯誤型別均指出路徑', () => {
  expect(() => load(t => { delete t.traits.notable; })).toThrow('table.traits.notable：缺欄位');
  expect(() => load(t => { delete t.traits.superb.keepAffix.skill; })).toThrow('table.traits.superb.keepAffix.skill：缺欄位');
  expect(() => load(t => { t.traits.notable.grit.taken = '0.85'; })).toThrow('table.traits.notable.grit.taken：需要數字');
});

test('#96 接縫 A：三階固定種子捕到各自的全部特質，可重播', () => {
  const pools = [
    ['tough', 'strong', 'quick'], ['grit', 'first', 'desperate', 'regen'], ['empower', 'flow', 'keepAffix'],
  ];
  expect(Object.values(table.traits).map(Object.keys)).toEqual(pools);
  for (const [i, expected] of pools.entries()) {
    const draw = () => [12, 0, 7, 18].map(seed => captureBeat({
      targetSp: 'z1s01', known: false, hp: 0.01, maxHp: 1, traitTier: i + 1, seed,
    }).state.run.caught[0].trait);
    const codes = draw();
    expect([...new Set(codes)]).toEqual(expected);
    expect(draw()).toEqual(codes);
  }
});

test.each([false, true])('#96 接縫 A：銘痕技能乘 1.15，只承接捕捉時的一個詞綴；有詞綴=%s', withAffix => {
  const content = load(t => { t.combat.spread = 0; });
  const { rules, state } = captureScenario({ content, targetSp: 'z1s01', teamSize: 1,
    seed: 9, traitTier: 3, hp: 0.01, maxHp: 1 });
  state.run.cur.units[1].affixes = withAffix ? ['strong', 'berserk'] : [];
  const caught = rules.advance(state, 'beat').state;
  const individual = caught.run.caught[0];
  expect(individual.trait).toBe('keepAffix');
  function strike(s) {
    const fight = s.run.cur, actor = fight.units.find(u => u.side === 'ally' && u.trait === 'keepAffix');
    expect(actor.affixes).toEqual(withAffix ? ['berserk'] : []);
    for (const u of fight.units) {
      u.next = 10;
      if (u.side === 'enemy') Object.assign(u, { hp: 1000, type: 0, role: 'atk' });
    }
    Object.assign(actor, { next: 0, skills: ['heavy'], cd: {} });
    const hit = rules.advance(s, 'beat').events.find(e => e.effect === 'hit');
    expect(hit.value).toBeCloseTo(withAffix ? 28.9731 : 25.415, 10);
  }
  strike(caught);
  const camp = rules.advance(caught, 'retreat').state;
  camp.carry = [individual.id];
  const next = rules.advance(camp, 'depart').state;
  next.run.plan[0] = 'fight';
  strike(rules.advance(next, 'beat').state);
});

function searchAtArea(content, areaIndex) {
  const { rules, state } = stateAtCell('z1:nightmare', 42, content);
  state.run.areaIndex = areaIndex;
  state.run.area = state.run.areas[areaIndex];
  state.run.plan[0] = 'search';
  state.rng = 42; // 各區從同一個搜索擲值起算，不含出發時洗牌。
  return ticks(rules, state, content.table.search.actions.length);
}

test.each([[0, 16], [1, 28], [2, 40], [3, 53]])(
  '#95 接縫 A：搜索貨幣按本局區域序 %i 給付 %i', (areaIndex, expected) => {
    // 種子 42 的抖動為 1.080883…；8 × (1/1.8/2.6/3.4) × 抖動 × 惡夢 1.8，最後才取整。
    const { state, events } = searchAtArea(shipped, areaIndex);
    expect(events.find(event => event.kind === 'search').amount).toBe(expected);
    expect(state.run.gains).toBe(expected);
  });

test('#95 接縫 A：搜索貨幣讀取內容表的區域序增幅', () => {
  const content = load(t => { t.search.areaStep = 0.25; });
  expect(searchAtArea(content, 2).state.run.gains).toBe(23);
});

test('#95 內容表缺少搜索區域序增幅或型別錯誤時指出對應欄位', () => {
  expect(() => load(t => { delete t.search.areaStep; })).toThrow('table.search.areaStep：缺欄位');
  expect(() => load(t => { t.search.areaStep = '0.8'; })).toThrow('table.search.areaStep：需要數字');
});

test('搜索中途不進帳，完成一步才有一筆收穫', () => {
  const { rules, state: camp } = { rules: createRules(searchOnly), state: newState(42, searchOnly.table) };
  expect(rules.advance(camp, 'beat')).toEqual({ state: camp, events: [] });
  let state = rules.advance(camp, 'depart').state;
  const startState = state;
  for (const code of table.search.actions.slice(0, -1)) {
    const next = rules.advance(state, 'beat');
    expect(next.events).toEqual([{ type: 'action', code }]);
    expect(next.state.run.gains).toBe(0);
    state = next.state;
  }
  const last = rules.advance(state, 'beat');
  expect(last.events.map(e => e.type)).toEqual(['action', 'record']);
  expect(last.events[1]).toMatchObject({ step: 1, amount: last.state.run.gains, kind: 'search' });
  expect(last.state.run.step).toBe(2);
  expect(startState.run.action).toBe(0);
});

test('走完第一區十四個搜索步與守門者後進入第二區', () => {
  const rules = createRules(searchOnly);
  let state = rules.advance(newState(11, searchOnly.table), 'depart').state;
  const { state: after, events } = ticks(rules, state, 14 * table.search.actions.length);
  const records = events.filter(e => e.kind === 'search');
  expect(records.map(e => e.step)).toEqual(Array.from({ length: 14 }, (_, i) => i + 1));
  state.run.step = 15;
  state = rules.advance(state, 'beat').state;
  for (const unit of state.run.cur.units) if (unit.side === 'enemy') unit.alive = false;
  const crossed = rules.advance(state, 'beat').state;
  expect(crossed.run.area).toBe('z1a2');
  expect(crossed.run.step).toBe(1);
  expect(after.run.gains).toBe(records.reduce((n, e) => n + e.amount, 0));
  expect(rules.advance(after, 'beat').events.filter(e => e.kind === 'search')).toHaveLength(0);
});

test('上場上限三隻；步末活著的夥伴回復 30%，倒下的不回復', () => {
  const { rules, state } = start(searchOnly, { specs: ['z1s01', 'z1s02', 'z1s03', 'z1s01'] });
  expect(state.run.team).toHaveLength(3);
  const member = state.run.team[0];
  member.hp = member.maxHp * 0.2;
  state.run.team[1].hp = 0;
  state.run.team[1].alive = false;
  const after = ticks(rules, state, table.search.actions.length).state;
  expect(after.run.team[0].hp).toBeCloseTo(member.maxHp * 0.5, 5);
  expect(after.run.team[1].hp).toBe(0);
  expect(after.run.team[1].alive).toBe(false);
});
test('第一次啟動配發 z1s01 並在帶出名單上', () => {
  const state = newState(1, shipped.table);
  expect(state.storage).toHaveLength(1);
  expect(state.storage[0]).toMatchObject({ id: 1, sp: 'z1s01' });
  expect(state.carry).toEqual([1]);
  expect(shipped.table.traits.plain[state.storage[0].trait]).toBeDefined();
});


test('克制環只分弱點×1.4、抗性×0.7，其餘普通', () => {
  expect(shipped.table.combat.typeWeak).toBe(1.4);
  expect(shipped.table.combat.typeResist).toBe(0.7);
  const rules = createRules(shipped);
  expect(rules.typeMult(0, 1)).toBe(1.4);
  expect(rules.typeMult(0, 2)).toBe(1.4);
  expect(rules.typeMult(0, 0)).toBe(1);
  expect(rules.typeMult(0, 3)).toBe(1);
  expect(rules.typeMult(0, 4)).toBe(0.7);
  expect(rules.typeMult(0, 5)).toBe(0.7);
});
test('技能傷害依出手者與目標的物種型別查環，技能本身不帶型別', () => {
  const value = type => {
    const game = battle({ skills: ['heavy', 'combo', 'sweep'], patch: t => { t.species.z1s02.type = type; } });
    return game.rules.advance(game.state, 'beat').events.find(e => e.effect === 'hit' && e.code === 'heavy').value;
  };
  const normal = value(3);
  expect(value(1)).toBeCloseTo(normal * 1.4, 5);
  expect(value(2)).toBeCloseTo(normal * 1.4, 5);
  expect(value(4)).toBeCloseTo(normal * 0.7, 5);
  expect(value(5)).toBeCloseTo(normal * 0.7, 5);
});


test('守護被動：敵方單體攻擊會轉向守護，守護受傷×0.65', () => {
  const { rules, state } = battle({ skills: ['heavy', 'combo', 'sweep'], specs: ['z1s01', 'z1s01', 'z1s03'], patch: t => { t.stat.hp = 100000; t.stat.atk = 1; t.species.z1s02.skills = ['heavy', 'combo', 'haste']; } });
  const { events } = ticks(rules, state, 800);
  const hits = events.filter(e => e.effect === 'hit' && e.side === 'enemy');
  expect(hits.length).toBeGreaterThan(100);
  const onGuard = hits.filter(e => e.target === 'z1s03');
  expect(onGuard.length / hits.length).toBeGreaterThan(0.6);
  expect(onGuard.length / hits.length).toBeLessThan(0.9);
  const normal = hits.filter(e => e.target === 'z1s01' && e.code === 'heavy');
  const guarded = hits.filter(e => e.target === 'z1s03' && e.code === 'heavy');
  const ratio = guarded.reduce((n, e) => n + e.value, 0) / guarded.length
    / (normal.reduce((n, e) => n + e.value, 0) / normal.length);
  expect(ratio).toBeCloseTo(0.65, 1);
});

test('技能：重擊與連擊照內容表倍率，冷卻期間不再使用', () => {
  const heavy = battle({ skills: ['heavy', 'combo', 'sweep'] });
  const first = heavy.rules.advance(heavy.state, 'beat');
  const hit = first.events.find(e => e.effect === 'hit' && e.code === 'heavy');
  expect(hit.value).toBeCloseTo(17, 5);

  const combo = battle({ skills: ['combo', 'heavy', 'sweep'] });
  const comboFirst = combo.rules.advance(combo.state, 'beat');
  const hits = comboFirst.events.filter(e => e.effect === 'hit' && e.code === 'combo');
  expect(hits).toHaveLength(2);
  for (const event of hits) expect(event.value).toBeCloseTo(7.5, 5);

  const many = ticks(heavy.rules, heavy.state, 12).events;
  const actorActions = many.filter(e => e.side === 'ally' && e.actor === 'z1s01').map(e => e.code);
  expect(actorActions[0]).toBe('heavy');
  expect(actorActions[1]).not.toBe('heavy');
});

test('技能：橫掃命中全部敵人', () => {
  const { rules, state } = battle({ skills: ['sweep', 'heavy', 'combo'], enemies: 2 });
  const { events } = rules.advance(state, 'beat');
  const hits = events.filter(e => e.effect === 'hit' && e.code === 'sweep');
  expect(hits).toHaveLength(2);
  expect(new Set(hits.map(e => e.target))).toEqual(new Set(['z1s02']));
  for (const event of hits) expect(event.value).toBeCloseTo(7, 5);
});

test('技能：持續傷立即傷害並在之後三拍跳傷', () => {
  const { rules, state } = battle({ skills: ['dot', 'heavy', 'combo'] });
  const { events } = ticks(rules, state, 20);
  const hit = events.find(e => e.effect === 'hit' && e.code === 'dot');
  expect(hit.value).toBeCloseTo(6, 5);
  const ticksDone = events.filter(e => e.effect === 'dot' && e.actor === 'z1s02');
  expect(ticksDone.length).toBeGreaterThanOrEqual(3);
  for (const event of ticksDone.slice(0, 3)) expect(event.value).toBeCloseTo(3.5, 5);
});

test('技能：挑釁讓敵方單體攻擊轉向', () => {
  const { rules, state } = battle({ skills: ['taunt', 'stance', 'cover'], role: 'grd' });
  const first = rules.advance(state, 'beat');
  expect(first.events.some(e => e.effect === 'taunt')).toBe(true);
  const later = ticks(rules, first.state, 8).events;
  const enemyHits = later.filter(e => e.effect === 'hit' && e.side === 'enemy');
  expect(enemyHits.length).toBeGreaterThan(0);
  expect(enemyHits[0].target).toBe('z1s01');
});

test('技能：架勢讓受傷減半', () => {
  const { rules, state } = battle({ skills: ['stance', 'cover', 'counter'], role: 'grd', guardDraw: 1,
    patch: t => { t.species.z1s03.role = 'sup'; t.species.z1s03.skills = ['heal', 'mend', 'haste']; },
    after: s => { s.run.team[0].hp = s.run.team[0].maxHp * 0.5; } });
  const first = rules.advance(state, 'beat');
  expect(first.events.some(e => e.effect === 'stance')).toBe(true);
  const later = ticks(rules, first.state, 8).events;
  const enemyHit = later.find(e => e.effect === 'hit' && e.side === 'enemy' && e.target === 'z1s01');
  expect(enemyHit.value).toBeCloseTo(10 * 1.7 * 0.65 * 0.5 * 0.68, 5);
});

test('技能：反擊反彈 70%', () => {
  const { rules, state } = battle({ skills: ['counter', 'stance', 'cover'], role: 'grd', guardDraw: 1,
    patch: t => { t.species.z1s03.role = 'sup'; t.species.z1s03.skills = ['heal', 'mend', 'haste']; } });
  const first = rules.advance(state, 'beat');
  expect(first.events.some(e => e.effect === 'counter' && e.code === 'counter')).toBe(true);
  const later = ticks(rules, first.state, 8).events;
  const hit = later.find(e => e.effect === 'hit' && e.side === 'enemy' && e.target === 'z1s01');
  const back = later.find(e => e.effect === 'counter' && e.side === 'ally');
  expect(back.value).toBeCloseTo(hit.value * 0.7, 5);
});

test('技能：掩護把打在夥伴身上的攻擊轉給自己', () => {
  const { rules, state } = battle({ skills: ['cover', 'counter', 'stance'], role: 'grd', guardDraw: 0,
    patch: t => { t.species.z1s03.role = 'sup'; t.species.z1s03.skills = ['heal', 'mend', 'haste']; t.skills.cover.dur = 30; },
    after: s => { s.run.team[2].hp = s.run.team[2].maxHp * 0.3; } });
  const first = rules.advance(state, 'beat');
  expect(first.events.some(e => e.effect === 'cover')).toBe(true);
  const later = ticks(rules, first.state, 40).events;
  const covered = later.find(e => e.effect === 'hit' && e.covered === true);
  expect(covered.target).toBe('z1s01');
});

test('技能：治療回復攻擊×1.6', () => {
  const { rules, state } = battle({ skills: ['heal', 'mend', 'haste'], role: 'sup',
    after: s => { s.run.team[1].hp = s.run.team[1].maxHp * 0.4; } });
  const { events } = rules.advance(state, 'beat');
  const heal = events.find(e => e.effect === 'heal');
  expect(heal.value).toBeCloseTo(16, 5);
});

test('技能：群體回復回復攻擊×0.75', () => {
  const { rules, state } = battle({ skills: ['mend', 'heal', 'haste'], role: 'sup',
    after: s => { s.run.team[1].hp = s.run.team[1].maxHp * 0.5; s.run.team[2].hp = s.run.team[2].maxHp * 0.5; } });
  const { events } = rules.advance(state, 'beat');
  const mends = events.filter(e => e.effect === 'mend');
  expect(mends.length).toBe(2);
  for (const event of mends) expect(event.value).toBeCloseTo(7.5, 5);
});

test('技能：加速讓出手次數增加', () => {
  const fast = battle({ skills: ['haste', 'heal', 'mend'], role: 'sup',
    patch: t => { t.species.z1s03.role = 'sup'; t.species.z1s03.skills = ['heal', 'mend', 'weaken']; } });
  const slow = battle({ skills: ['haste', 'heal', 'mend'], role: 'sup',
    patch: t => { t.skills.haste.mult = 1; t.species.z1s03.role = 'sup'; t.species.z1s03.skills = ['heal', 'mend', 'weaken']; } });
  const count = (rules, state) => ticks(rules, state, 40).events.filter(e => e.side === 'ally').length;
  expect(count(fast.rules, fast.state)).toBeGreaterThan(count(slow.rules, slow.state));
});

test('技能：削弱讓敵方攻擊×0.65', () => {
  const weak = battle({ skills: ['weaken', 'heal', 'mend'], role: 'sup',
    patch: t => { t.species.z1s03.role = 'sup'; t.species.z1s03.skills = ['heal', 'mend', 'haste']; } });
  const control = battle({ skills: ['weaken', 'heal', 'mend'], role: 'sup',
    patch: t => { t.skills.weaken.mult = 1; t.species.z1s03.role = 'sup'; t.species.z1s03.skills = ['heal', 'mend', 'haste']; } });
  const firstHit = (rules, state) => ticks(rules, state, 8).events.find(e => e.effect === 'hit' && e.side === 'enemy');
  const a = firstHit(weak.rules, weak.state), b = firstHit(control.rules, control.state);
  expect(a.value / b.value).toBeCloseTo(0.65, 5);
});

test('擊倒得 11×等級經驗，升級需求 25×L^1.6，隊員以隊伍等級計算能力值', () => {
  const content = load(t => {
    t.stat.hp = 1;
    t.stat.atk = 100;
    t.stat.growth = 0.12;
    t.combat.spread = 0;
    for (const mix of t.composition) { mix.encounters = 14; mix.searches = 0; }
    t.species.z1s01.skills = ['sweep', 'heavy', 'combo'];
    t.areas[0] = { code: 'z1a1', steps: 2, level: 1, stat: 1, species: ['z1s02'], gatekeeper: 'z1g1', size: [[3, 1]] };
  });
  const { rules, state } = start(content);
  const { state: after } = until(rules, state, events => events.some(e => e.type === 'record'));
  expect(after.run.level).toBe(2);
  expect(after.run.xp).toBe(3 * 11 - 25);
  expect(after.run.team[0].maxHp).toBeCloseTo(rules.stats(2, 'z1s01', null).hp, 5);
  expect(after.run.team[1].maxHp).toBeCloseTo(rules.stats(2, 'z1s03', null).hp, 5);
});

test('一場遭遇打贏寫一行紀錄，記下區域、怪物與動作數', () => {
  const content = load(t => {
    t.stat.hp = 1; t.stat.atk = 100; t.combat.spread = 0;
    for (const mix of t.composition) { mix.encounters = 14; mix.searches = 0; }
    t.areas[0] = { code: 'z1a1', steps: 2, level: 1, stat: 1, species: ['z1s02'], gatekeeper: 'z1g1', size: [[2, 1]] };
  });
  const { rules, state } = start(content);
  const { events } = until(rules, state, values => values.some(e => e.type === 'record'));
  const record = events.find(e => e.type === 'record');
  expect(record).toMatchObject({ kind: 'win', step: 1, area: 'z1a1', foes: [{ sp: 'z1s02', count: 2 }] });
  expect(record.actions).toBeGreaterThan(0);
});

test('能力值、定位倍率、稀有度與區域倍率全部來自內容表', () => {
  const baseline = battle({ skills: ['heavy', 'combo', 'sweep'] });
  const baseHit = baseline.rules.advance(baseline.state, 'beat').events.find(e => e.code === 'heavy');
  const doubled = battle({ skills: ['heavy', 'combo', 'sweep'], patch: t => { t.stat.atk = 20; } });
  const doubleHit = doubled.rules.advance(doubled.state, 'beat').events.find(e => e.code === 'heavy');
  expect(doubleHit.value).toBeCloseTo(baseHit.value * 2, 5);
  const area = battle({ skills: ['heavy', 'combo', 'sweep'], patch: t => { t.areas[0].stat = 2; } });
  const areaHit = area.rules.advance(area.state, 'beat').events.find(e => e.code === 'heavy');
  expect(areaHit.value).toBeCloseTo(baseHit.value * 2, 5);
});
test('四區各 15 步、組成洗牌；守門者在區域最後一步帶兩隨從', () => {
  const { rules, state } = start(shipped);
  expect(shipped.table.areas.map(area => [area.steps, area.level])).toEqual([[15, 1], [15, 4], [15, 7], [15, 10]]);
  expect(shipped.table.composition.map(({ encounters, searches }) => [encounters, searches])).toEqual([[10, 4], [7, 7], [4, 10]]);
  const fights = state.run.plan.filter(kind => kind === 'fight').length;
  expect([10, 7, 4]).toContain(fights);
  state.run.step = 15;
  const entered = rules.advance(state, 'beat').state.run.cur;
  expect(entered.gatekeeper).toBe('z1g1');
  expect(entered.units).toHaveLength(6);
  expect(entered.units[3]).toMatchObject({ sp: 'z1g1', level: 4, skills: ['heavy', 'combo', 'dot'] });
  expect(entered.units[4].level).toBe(3);
});

test('回城卷補給六拍後回滿血並重打同一步；無卷死亡折算 70% 並自動重出發', () => {
  const { rules, state } = start(searchOnly);
  const run = state.run;
  run.step = 15;
  run.gains = 10;
  const fallen = () => ({ kind: 'fight', t: 0, units: run.team.map((member, i) => ({
    side: 'ally', sp: member.sp, member: i, alive: false, hp: 0, maxHp: member.maxHp,
  })) });
  run.cur = fallen();
  const wipe = rules.advance(state, 'beat');
  expect(wipe.state.run).toMatchObject({ area: 'z1a1', step: 15, scrolls: 0, supply: 6, cur: null });
  const refill = ticks(rules, wipe.state, 6).state;
  expect(refill.run).toMatchObject({ area: 'z1a1', step: 15, supply: 0, cur: null });
  expect(refill.run.team.every(member => member.alive && member.hp === member.maxHp)).toBe(true);
  const retry = rules.advance(refill, 'beat').state;
  expect(retry.run).toMatchObject({ area: 'z1a1', step: 15, cur: { kind: 'fight', gatekeeper: 'z1g1' } });
  expect(retry.run.cur.units.filter(unit => unit.side === 'enemy').every(unit => unit.hp === unit.maxHp)).toBe(true);
  retry.run.cur = fallen();
  const death = rules.advance(retry, 'beat');
  expect(death.state.currency).toBe(7);
  expect(death.events.find(event => event.kind === 'end')).toMatchObject({ outcome: 'death', settled: 7 });
  expect(death.state.run).toMatchObject({ area: 'z1a1', step: 1, scrolls: table.baseScrolls });
});

test('普通遭遇超過 150 動作離開且無收穫；守門者超時照全隊倒下處理', () => {
  const { rules, state } = start(searchOnly);
  const live = (side, sp, member = null) => ({ side, sp, member, alive: true, hp: 100, maxHp: 100,
    next: 1e12, skills: [], type: 0, role: 'atk', atk: 0, spd: 100, taken: 1, weak: 0, lowAtk: 1,
    stance: 0, counter: 0, skill: 1, cd: {}, taunt: 0, dotLeft: 0, regen: 0 });
  const foe = live('enemy', 'z1s02');
  state.run.cur = { kind: 'fight', t: 150, units: [live('ally', state.run.team[0].sp, 0), foe],
    haste: { ally: 0, enemy: 0 }, hasteMult: 1, weakMult: 1, gatekeeper: null };
  const flee = rules.advance(state, 'beat');
  expect(flee.events.find(event => event.kind === 'flee')).toBeDefined();
  expect(flee.state.run).toMatchObject({ step: 2, gains: 0 });
  state.run.cur = { kind: 'fight', t: 150, units: [live('ally', state.run.team[0].sp, 0), foe],
    haste: { ally: 0, enemy: 0 }, hasteMult: 1, weakMult: 1, gatekeeper: 'z1g1' };
  const gateWipe = rules.advance(state, 'beat');
  expect(gateWipe.events.some(event => event.kind === 'supply')).toBe(true);
  expect(gateWipe.state.run).toMatchObject({ step: 1, scrolls: 0, supply: 6 });
});
test('打倒第四區守門者通關，全額結算並依最新配置自動重新出發', () => {
  const { rules, state } = start(searchOnly);
  state.run.areaIndex = 3;
  state.run.area = 'z1a4';
  state.run.step = 15;
  state.run.gains = 20;
  state.run.cur = null;
  const entered = rules.advance(state, 'beat').state;
  for (const unit of entered.run.cur.units) if (unit.side === 'enemy') unit.alive = false;
  const cleared = rules.advance(entered, 'beat');
  expect(cleared.events.find(event => event.kind === 'end')).toMatchObject({ outcome: 'clear', settled: 20 });
  expect(cleared.state.currency).toBe(20);
  expect(cleared.state.run).toMatchObject({ area: 'z1a1', areaIndex: 0, step: 1, scrolls: table.baseScrolls });
});


test('規則引擎不依賴 structuredClone（herdr QuickJS 沒有）', () => {
  const original = globalThis.structuredClone;
  globalThis.structuredClone = undefined;
  try {
    const { rules, state } = start(searchOnly);
    expect(state.run.step).toBe(1);
    const next = rules.advance(state, 'beat');
    expect(next.state.run.action).toBe(1);
  } finally {
    globalThis.structuredClone = original;
  }
});

test('撤退以全額結算並停在營地', () => {
  const state = newState(42, shipped.table);
  state.currency = 5;
  state.run = { gains: 7, area: 'z1a1', step: 2 };
  const { state: settled, events } = createRules(shipped).advance(state, 'retreat');
  expect(settled.currency).toBe(12);
  expect(settled.run).toBeNull();
  expect(state.currency).toBe(5);
  expect(state.run.gains).toBe(7);
  expect(events).toEqual([{ type: 'record', kind: 'end', outcome: 'retreat', area: 'z1a1', step: 2,
    settled: 7, settledMaterials: { A: 0, B: 0, C: 0, D: 0, R: 0 }, rate: 1 }]);
});

test('預約撤退可在守門者步前取消；未取消則在出現前只全額結算一次', () => {
  const rules = createRules(shipped);
  const state = newState(42, shipped.table);
  state.currency = 3;
  state.run = { gains: 11, area: 'z1a1', step: shipped.areas.z1a1.steps };
  const reserved = rules.advance(state, 'reserveRetreat').state;
  const cancelled = rules.advance(reserved, 'cancelRetreat').state;
  expect(cancelled.run.pendingRetreat).toBe(false);
  const scheduled = rules.advance(state, 'reserveRetreat').state;
  const ended = rules.advance(scheduled, 'beat');
  expect(ended.state.run).toBeNull();
  expect(ended.state.currency).toBe(14);
  expect(ended.events.filter(event => event.kind === 'end')).toHaveLength(1);
  expect(ended.events.find(event => event.kind === 'end').outcome).toBe('retreat');
  expect(rules.advance(ended.state, 'cancelRetreat').state).toBe(ended.state);
});
test('帶出的夥伴出發時預設鎖定，局中鎖定可切換', () => {
  const { rules, state } = start(shipped, { specs: ['z1s01'] });
  expect(state.run.team[0].locked).toBe(true);
  const unlocked = rules.advance(state, 'lock:1');
  expect(unlocked.state.run.team[0].locked).toBe(false);
  const locked = rules.advance(unlocked.state, 'lock:1');
  expect(locked.state.run.team[0].locked).toBe(true);
});
test('非守門者捕捉依剩餘血量入隊，局末撤退時入庫', () => {
  const { rules, state } = start(shipped, { specs: ['z1s01'] });
  state.run.team[0].locked = false;
  state.captureRng = 0;
  state.run.cur = { kind: 'fight', t: 0, units: [
    { side: 'ally', sp: 'z1s01', level: 1, trait: null, skills: [], member: 0, alive: true, hp: 45, maxHp: 45, next: 1000 },
    { side: 'enemy', sp: 'z1s02', level: 1, trait: null, skills: [], member: null, alive: true, hp: 0.01, maxHp: 1, next: 0, traitTier: 1, shiny: false, gatekeeper: false },
  ], haste: { ally: 0, enemy: 0 }, hasteMult: 1, weakMult: 1, caught: false, captures: [] };
  const caught = rules.advance(state, 'beat');
  expect(caught.events.map(event => event.code)).toContain('captureSuccess');
  expect(caught.state.run.team).toHaveLength(2);
  expect(caught.state.run.team[1].hp / caught.state.run.team[1].maxHp).toBeGreaterThanOrEqual(shipped.table.capture.healthFloor);
  expect(caught.state.run.caught).toHaveLength(1);
  const ended = rules.advance(caught.state, 'retreat');
  expect(ended.state.storage.some(ind => ind.sp === 'z1s02')).toBe(true);
  expect(ended.events.find(event => event.kind === 'end').catches).toBe(1);
});
test('失敗嘗試只顯示即時動作，不入紀錄、不消耗捕捉名額', () => {
  const { rules, state } = start(shipped, { specs: ['z1s01'] });
  state.run.team[0].locked = false;
  state.captureRng = 0;
  state.run.cur = { kind: 'fight', t: 0, units: [
    { side: 'ally', sp: 'z1s01', level: 1, trait: null, skills: [], member: 0, alive: true, hp: 45, maxHp: 45, next: 1000 },
    { side: 'enemy', sp: 'z1s02', level: 1, trait: null, skills: [], member: null, alive: true, hp: 1, maxHp: 1, next: 0, traitTier: 1, shiny: false, gatekeeper: false },
  ], haste: { ally: 0, enemy: 0 }, hasteMult: 1, weakMult: 1, caught: false, captures: [] };
  const result = rules.advance(state, 'beat');
  expect(result.events.some(event => event.code === 'captureAttempt')).toBe(true);
  expect(result.events.some(event => event.code === 'captureSuccess')).toBe(false);
  expect(result.events.some(event => event.type === 'record')).toBe(false);
  expect(result.state.run.caught).toHaveLength(0);
  expect(result.state.run.cur.caught).toBe(false);
});

test('倉庫滿時局末不覆寫既有個體並記錄未入庫數', () => {
  const { rules, state } = start(shipped, { specs: ['z1s01'] });
  const original = state.storage[0];
  while (state.storage.length < shipped.table.capture.maxStorage) {
    state.storage.push({ ...original, id: state.storage.length + 1 });
  }
  const existing = JSON.stringify(state.storage);
  state.run.caught = [
    { id: state.nextId++, sp: 'z1s02', trait: 'strong', skills: ['heavy'] },
    { id: state.nextId++, sp: 'z1s03', trait: 'tough', skills: ['heal'] },
  ];
  const ended = rules.advance(state, 'retreat');
  expect(ended.state.storage).toHaveLength(shipped.table.capture.maxStorage);
  expect(JSON.stringify(ended.state.storage)).toBe(existing);
  expect(ended.events.find(event => event.kind === 'storageFull')).toMatchObject({ count: 2 });
});
test('全隊鎖定時仍捕捉並延至局末入庫', () => {
  const { rules, state } = start(shipped, { specs: ['z1s01', 'z1s01', 'z1s01'] });
  state.captureRng = 0;
  state.run.cur = { kind: 'fight', t: 0, units: [
    ...state.run.team.map((member, i) => ({ side: 'ally', sp: member.sp, level: 1, trait: member.trait, skills: [], member: i, alive: i > 0, hp: i > 0 ? 45 : 0, maxHp: 45, next: 1000 })),
    { side: 'enemy', sp: 'z1s02', level: 1, trait: null, skills: [], member: null, alive: true, hp: 0.01, maxHp: 1, next: 0, traitTier: 1, shiny: false, gatekeeper: false },
  ], haste: { ally: 0, enemy: 0 }, hasteMult: 1, weakMult: 1, caught: false, captures: [] };
  const caught = rules.advance(state, 'beat');
  expect(caught.state.run.caught).toHaveLength(1);
  expect(caught.state.run.team).toHaveLength(3);
  expect(caught.state.run.cur.captures[0].joined).toBe(false);
  const ended = rules.advance(caught.state, 'retreat');
  expect(ended.state.storage.some(ind => ind.sp === 'z1s02')).toBe(true);
});

test.each(['death', 'clear'])('死亡與通關也會把本局捕獲入庫：%s', outcome => {
  const { rules, state } = start(shipped, { specs: ['z1s01'] });
  state.run.caught = [{ id: state.nextId++, sp: 'z1s02', trait: 'strong', shiny: false, skills: ['heavy'] }];
  if (outcome === 'death') {
    state.run.scrolls = 0;
    state.run.cur = { kind: 'fight', t: 0, units: [
      { side: 'ally', sp: 'z1s01', member: 0, alive: false, hp: 0, maxHp: 45, next: Infinity },
      { side: 'enemy', sp: 'z1s02', alive: false, hp: 0, maxHp: 1, next: Infinity },
    ], haste: { ally: 0, enemy: 0 }, hasteMult: 1, weakMult: 1, caught: false, captures: [] };
  } else {
    state.run.area = 'z1a4';
    state.run.areaIndex = 3;
    state.run.step = 15;
    state.run.cur = { kind: 'fight', t: 0, gatekeeper: 'z1g4', units: [
      { side: 'ally', sp: 'z1s01', member: 0, alive: true, hp: 45, maxHp: 45, next: Number.MAX_SAFE_INTEGER, skills: [], cd: {}, spd: 100, atk: 10, role: 'atk', type: 0 },
      { side: 'enemy', sp: 'z1g4', alive: false, hp: 0, maxHp: 1, next: Number.MAX_SAFE_INTEGER },
    ], haste: { ally: 0, enemy: 0 }, hasteMult: 1, weakMult: 1, caught: false, captures: [] };
  }
  const ended = rules.advance(state, 'beat');
  expect(ended.events.find(event => event.kind === 'end').outcome).toBe(outcome);
  expect(ended.events.find(event => event.kind === 'end').catches).toBe(1);
  expect(ended.state.storage.some(ind => ind.sp === 'z1s02')).toBe(true);
});

function captureScenario({
  content = shipped, targetSp = 'z1s02', teamSize = 3, downCount = 0,
  known = true, traitTier = 1, shiny = false, stronger = false,
  hp = 1, maxHp = 1, seed = 0, talent = 0, targets,
} = {}) {
  const { rules, state } = start(content, { specs: Array(teamSize).fill(targetSp), talents: { catch: talent } });
  const species = content.table.species[targetSp];
  for (const [i, member] of state.run.team.entries()) {
    member.locked = true;
    member.alive = i >= downCount;
    member.hp = member.alive ? 1000 : 0;
    member.maxHp = 1000;
    member.skills = stronger ? [] : content.table.species[member.sp].skills.slice();
  }
  const enemies = targets || [{ sp: targetSp, hp, maxHp, traitTier, shiny, next: 0 }];
  state.dex = known
    ? Object.fromEntries(enemies.map(enemy => [enemy.sp, { caught: true, shinySeen: false }]))
    : {};
  state.captureRng = seed;
  const makeUnit = (side, sp, member, unitHp, unitMaxHp, next, extra = {}) => {
    const entry = content.table.species[sp];
    return {
      side, sp, member, level: 1, trait: null, skills: [], role: entry.role, type: entry.type,
      hp: unitHp, maxHp: unitMaxHp, atk: 1, spd: 100, alive: unitHp > 0, next,
      cd: {}, taken: 1, skill: 1, cdMinus: 0, lowAtk: 1, regen: 0,
      taunt: 0, stance: 0, stanceMult: 1, counter: 0, counterRatio: 0,
      cover: 0, coverBy: null, coverUntil: 0, weak: 0, dot: 0, dotLeft: 0, dotCode: '',
      gatekeeper: false, traitTier: 1, shiny: false, ...extra,
    };
  };
  const allies = state.run.team.map((member, i) => makeUnit(
    'ally', member.sp, i, member.hp, member.maxHp, 1000, { alive: member.alive },
  ));
  const foes = enemies.map(enemy => makeUnit(
    'enemy', enemy.sp, null, enemy.hp, enemy.maxHp, enemy.next ?? 0,
    { traitTier: enemy.traitTier ?? 1, shiny: enemy.shiny === true },
  ));
  state.run.cur = {
    kind: 'fight', t: 0, units: [...allies, ...foes],
    haste: { ally: 0, enemy: 0 }, hasteMult: 1, weakMult: 1, caught: false, captures: [],
  };
  return { rules, state };
}

function captureBeat(options) {
  const { rules, state } = captureScenario(options);
  return rules.advance(state, 'beat');
}

test.each([
  ['隊伍有空位', { teamSize: 2 }, true],
  ['隊伍已滿且無人倒下', {}, false],
  ['有夥伴倒下', { downCount: 1 }, true],
  ['隊伍已滿且夥伴都存活', {}, false],
  ['物種尚未捕過', { known: false }, true],
  ['物種已捕過', { known: true }, false],
  ['特質達出眾階級', { traitTier: 2 }, true],
  ['特質普通且非異色', { traitTier: 1, shiny: false }, false],
  ['目標為異色', { shiny: true }, true],
  ['物種評分高於同定位最弱者', { stronger: true }, true],
  ['物種評分不高於同定位最弱者', { stronger: false }, false],
])('捕捉資格：%s → %s', (_name, options, eligible) => {
  const result = captureBeat(options);
  expect(result.events.some(event => event.code === 'captureAttempt')).toBe(eligible);
});

test('只嘗試剩餘血量最低的合格非守門者', () => {
  const { rules, state } = captureScenario({
    targets: [
      { sp: 'z1s02', hp: 0.4, maxHp: 1, traitTier: 2, next: 0 },
      { sp: 'z1s03', hp: 0.2, maxHp: 1, traitTier: 2, next: 50 },
    ],
  });
  const result = rules.advance(state, 'beat');
  expect(result.events.find(event => event.code === 'captureAttempt').target).toBe('z1s03');
});

test('捕捉率依稀有度、失血與天賦倍率計算', () => {
  const fullCommon = captureBeat({ targetSp: 'z1s01', traitTier: 2, hp: 1, maxHp: 1, seed: 0 });
  const halfCommon = captureBeat({ targetSp: 'z1s01', traitTier: 2, hp: 0.5, maxHp: 1, seed: 0 });
  const halfUncommon = captureBeat({ targetSp: 'z1s03', traitTier: 2, hp: 0.5, maxHp: 1, seed: 0 });
  const halfRare = captureBeat({ targetSp: 'z1s09', traitTier: 2, hp: 0.5, maxHp: 1, seed: 0 });
  expect(fullCommon.events.some(event => event.code === 'captureSuccess')).toBe(false);
  expect(halfCommon.events.some(event => event.code === 'captureSuccess')).toBe(true);
  expect(halfUncommon.events.some(event => event.code === 'captureSuccess')).toBe(false);
  expect(halfRare.events.some(event => event.code === 'captureSuccess')).toBe(false);

  const withoutTalent = captureBeat({ targetSp: 'z1s01', traitTier: 2, hp: 1, maxHp: 1, seed: 65 });
  const withTalent = captureBeat({ targetSp: 'z1s01', traitTier: 2, hp: 1, maxHp: 1, talent: 1, seed: 65 });
  expect(withoutTalent.events.some(event => event.code === 'captureSuccess')).toBe(false);
  expect(withTalent.events.some(event => event.code === 'captureSuccess')).toBe(true);
});

test('捕捉率上限為 95%', () => {
  const amplified = load(content => { content.capture.talentBonus = [1]; });
  const result = captureBeat({
    content: amplified, targetSp: 'z1s01', traitTier: 2, hp: 0.001, maxHp: 1, talent: 1, seed: 36,
  });
  expect(result.events.some(event => event.code === 'captureAttempt')).toBe(true);
  expect(result.events.some(event => event.code === 'captureSuccess')).toBe(false);
});

test('一場遭遇最多成功捕捉一隻', () => {
  const { rules, state } = captureScenario({
    targets: [
      { sp: 'z1s02', hp: 0.01, maxHp: 1, traitTier: 2, next: 0 },
      { sp: 'z1s03', hp: 0.02, maxHp: 1, traitTier: 2, next: 50 },
    ],
    seed: 0,
  });
  const first = rules.advance(state, 'beat');
  expect(first.events.some(event => event.code === 'captureSuccess')).toBe(true);
  const second = rules.advance(first.state, 'beat');
  expect(second.events.some(event => event.code === 'captureAttempt')).toBe(false);
  expect(second.state.run.caught).toHaveLength(1);
  expect(second.state.run.cur.captures).toHaveLength(1);
});

test.each([
  ['normal', 0, 1], ['normal', 4, 2], ['normal', 43, 3],
  ['nightmare', 0, 1], ['nightmare', 4, 2], ['nightmare', 36, 3],
  ['hell', 0, 1], ['hell', 2, 2], ['hell', 4, 3],
])('難度 %s 依固定種子抽定特質階級 %i', (difficulty, seed, tier) => {
  const { rules, state } = start(shipped, { specs: ['z1s01'] });
  state.run.difficulty = difficulty;
  state.run.plan[0] = 'fight';
  state.captureRng = seed;
  const result = rules.advance(state, 'beat');
  expect(result.state.run.cur.units.find(unit => unit.side === 'enemy').traitTier).toBe(tier);
});

test('異色率使用 1/2000；遭遇文案只揭露階級與異色', () => {
  const { rules, state } = start(shipped, { specs: ['z1s01'] });
  state.run.plan[0] = 'fight';
  state.captureRng = 0;
  const shiny = rules.advance(state, 'beat').state.run.cur.units.find(unit => unit.side === 'enemy');
  const { state: plainState } = start(shipped, { specs: ['z1s01'] });
  plainState.run.plan[0] = 'fight';
  plainState.captureRng = 1;
  const plain = rules.advance(plainState, 'beat').state.run.cur.units.find(unit => unit.side === 'enemy');
  expect(shipped.table.capture.shinyNumerator).toBe(1);
  expect(shipped.table.capture.shinyDenominator).toBe(2000);
  expect(shiny.shiny).toBe(true);
  expect(plain.shiny).toBe(false);
  expect(theme.captureSuccess).toBe('捕捉成功：{target}{shiny}');
  expect(theme.captureSuccess).not.toMatch(/\{trait\}|\{skills?\}/);
});

test('捕捉結果保留 1–2 個技能與三階特質', () => {
  const one = captureBeat({ targetSp: 'z1s02', traitTier: 3, hp: 0.01, maxHp: 1, seed: 0 });
  const two = captureBeat({ targetSp: 'z1s02', traitTier: 3, hp: 0.01, maxHp: 1, seed: 7 });
  const capturedOne = one.state.run.caught[0];
  const capturedTwo = two.state.run.caught[0];
  expect(capturedOne.skills).toHaveLength(1);
  expect(capturedTwo.skills).toHaveLength(2);
  expect(capturedOne.skills.every(skill => shipped.table.species.z1s02.skills.includes(skill))).toBe(true);
  expect(capturedTwo.skills.every(skill => shipped.table.species.z1s02.skills.includes(skill))).toBe(true);
  expect(capturedOne.traitTier).toBe(3);
  expect(capturedTwo.traitTier).toBe(3);
});

test('成功捕捉標記併入同一步勝利紀錄', () => {
  const { rules, state } = captureScenario({
    known: false, traitTier: 2, shiny: true, hp: 0.01, maxHp: 1, seed: 0,
  });
  const captured = rules.advance(state, 'beat');
  expect(captured.events.some(event => event.code === 'captureSuccess')).toBe(true);
  const fight = captured.state.run.cur;
  const enemy = fight.units.find(unit => unit.side === 'enemy');
  enemy.next = 1000;
  for (const unit of fight.units) {
    if (unit.side === 'ally') { unit.next = 1000; unit.atk = 1; }
  }
  const ally = fight.units.find(unit => unit.side === 'ally');
  ally.next = 0;
  ally.atk = 1000;
  const result = rules.advance(captured.state, 'beat');
  const record = result.events.find(event => event.kind === 'win');
  expect(record.step).toBe(1);
  expect(record.captures).toHaveLength(1);
  expect(record.captures[0]).toMatchObject({
    sp: 'z1s02', isNew: true, shiny: true, joined: false, allLocked: true,
  });
  expect(theme.encounterWin).toContain('{foes}');
});
function stateAtCell(cell, seed = 83, content = shipped) {
  const rules = createRules(content);
  const state = newState(seed, content.table);
  state.cell = cell;
  state.unlocked = [cell];
  return { rules, state: rules.advance(state, 'depart').state };
}

test('難度層套用普通、惡夢、地獄怪物血量與攻擊倍率', () => {
  const spawn = difficulty => {
    const { rules, state } = stateAtCell(`z1:${difficulty}`);
    state.run.plan[0] = 'fight';
    const result = rules.advance(state, 'beat').state;
    return result.run.cur.units.find(unit => unit.side === 'enemy');
  };
  const normal = spawn('normal'), nightmare = spawn('nightmare'), hell = spawn('hell');
  expect(nightmare.maxHp / normal.maxHp).toBeCloseTo(0.88 / 0.68, 12);
  expect(hell.maxHp / normal.maxHp).toBeCloseTo(1.05 / 0.68, 12);
  expect(nightmare.atk / normal.atk).toBeCloseTo(0.84 / 0.68, 12);
  expect(hell.atk / normal.atk).toBeCloseTo(0.96 / 0.68, 12);
});
test('詞綴層每層提高 2% 卓越特質機率', () => {
  expect(difficultyFor(shipped.table, 'affix1').trait[2]).toBeCloseTo(0.11, 12);
  expect(difficultyFor(shipped.table, 'affix6').trait[2]).toBeCloseTo(0.21, 12);
});


test('第六詞綴層守門者只有 5 個詞綴且不含免疫', () => {
  const { rules, state } = stateAtCell('z1:affix6');
  state.run.area = 'z1a1';
  state.run.areaIndex = 0;
  state.run.step = shipped.areas.z1a1.steps;
  state.run.cur = null;
  const result = rules.advance(state, 'beat');
  const boss = result.state.run.cur.units.find(unit => unit.gatekeeper);
  const minions = result.state.run.cur.units.filter(unit => unit.side === 'enemy' && !unit.gatekeeper);
  expect(boss.affixes).toHaveLength(5);
  expect(new Set(boss.affixes).size).toBe(5);
  expect(boss.affixes).not.toContain('immune');
  expect(minions.every(unit => unit.affixes.length === 6 && new Set(unit.affixes).size === 6)).toBe(true);
});

test('難度貨幣倍率依普通、惡夢、地獄與詞綴層遞增', () => {
  const content = load(t => {
    t.search.base = 100;
    t.search.minFactor = 1;
    t.search.maxFactor = 1;
  });
  const search = difficulty => {
    const { rules, state } = stateAtCell(`z1:${difficulty}`, 45, content);
    state.run.plan[0] = 'search';
    let current = state, records = [];
    for (let i = 0; i < content.table.search.actions.length; i++) {
      const next = rules.advance(current, 'beat');
      current = next.state;
      records.push(...next.events);
    }
    return records.find(event => event.kind === 'search').amount;
  };
  const normal = search('normal');
  expect(search('nightmare')).toBe(Math.round(normal * 1.8));
  expect(search('hell')).toBe(Math.round(normal * 2.8));
  expect(search('affix1')).toBe(Math.round(normal * 2.8 * 1.3));
  expect(search('affix6')).toBe(Math.round(normal * 2.8 * 1.3 ** 6));
});

test('新增生態區插入每個難度層，前一格已通關即解鎖新格', () => {
  const areas = { ...shipped.areas };
  for (let i = 1; i <= 4; i++) areas[`z2a${i}`] = { code: `z2a${i}` };
  const cells = ladderCells(shipped.table, areas);
  expect(cells.slice(0, 3)).toEqual(['z1:normal', 'z2:normal', 'z1:nightmare']);
  expect(unlocksAfterClear(shipped.table, areas, ['z1:normal'])).toContain('z2:normal');
});

test('首次通關未改營地會自動前進；改過營地則下一局照選擇', () => {
  const clearFinal = changed => {
    const { rules, state } = stateAtCell('z1:normal');
    state.run.cell = 'z1:normal';
    state.run.areaIndex = 3;
    state.run.area = 'z1a4';
    state.run.step = shipped.areas.z1a4.steps;
    state.run.campChanged = changed;
    if (changed) {
      state.unlocked.push('z1:nightmare');
      state.cell = 'z1:nightmare';
    }
    state.run.cur = { kind: 'fight', t: 0, gatekeeper: 'z1g4', units: [
      { side: 'ally', sp: 'z1s01', alive: true, hp: 45, maxHp: 45, member: 0 },
    ] };
    return rules.advance(state, 'beat').state;
  };
  const advanced = clearFinal(false);
  expect(advanced.cleared).toContain('z1:normal');
  expect(advanced.unlocked).toContain('z1:nightmare');
  expect(advanced.run.cell).toBe('z1:nightmare');
  const held = clearFinal(true);
  expect(held.cell).toBe('z1:nightmare');
  expect(held.run.cell).toBe('z1:nightmare');
});

test('已通關與已解鎖分開保存；選擇未解鎖格時回報先決格', () => {
  const rules = createRules(shipped);
  const state = newState(83, shipped.table);
  state.cleared = ['z1:normal'];
  state.unlocked = ['z1:normal', 'z1:nightmare'];
  const rejected = rules.advance(state, 'setCell:z1:hell');
  expect(rejected.state).toEqual(state);
  expect(rejected.events[0]).toMatchObject({ type: 'reject', why: expect.stringContaining('z1:nightmare') });
  const chosen = rules.advance(state, 'setCell:z1:nightmare');
  expect(chosen.state.cleared).toEqual(['z1:normal']);
  expect(chosen.state.cell).toBe('z1:nightmare');
});

test('守門者可用詞綴由內容表排除免疫詞綴定義', () => {
  expect(shipped.table.difficulty.guardianAffixExcludes).toEqual(['immune']);
});

test('行進中不能改本局格子，但可指定已解鎖的下一局格子', () => {
  const { rules, state } = stateAtCell('z1:normal');
  state.unlocked.push('z1:nightmare');
  const sameRun = rules.advance(state, 'setCell:z1:normal');
  expect(sameRun.state).toBe(state);
  expect(sameRun.events[0]).toMatchObject({ type: 'reject', why: expect.stringContaining('不能更改') });
  const nextRun = rules.advance(state, 'setCell:z1:nightmare');
  expect(nextRun.state.run.cell).toBe('z1:normal');
  expect(nextRun.state.cell).toBe('z1:nightmare');
});

test('營地頁模型顯示難度通關數、前線、重刷與本局/下一局標記', () => {
  const state = newState(83, shipped.table);
  let model = campView(state, shipped.table, shipped.areas, 'normal');
  expect(model.layers[0]).toMatchObject({ code: 'normal', cleared: 0, total: 1, allUnlocked: true });
  expect(model.rows[0]).toMatchObject({ cell: 'z1:normal', frontier: true, unlocked: true, nextRun: true });
  state.run = { cell: 'z1:normal' };
  state.cleared.push('z1:normal');
  state.unlocked.push('z1:nightmare');
  state.cell = 'z1:nightmare';
  model = campView(state, shipped.table, shipped.areas, 'normal');
  expect(model.rows[0]).toMatchObject({ cleared: true, inRun: true, nextRun: false });
  expect(model.nextCell).toBe('z1:nightmare');
});

test('窄版營地先顯示目錄，選取內容後可返回目錄', () => {
  const page = campSectionAfter(null, 'select', 'next');
  expect(page).toBe('next');
  expect(campSectionAfter(page, 'back')).toBeNull();
});

test('新生態區依已通關前置格解鎖，且保留既有解鎖', () => {
  const areas = { ...shipped.areas };
  for (let i = 1; i <= 4; i++) areas[`z2a${i}`] = { code: `z2a${i}` };
  const state = {
    cleared: ['z1:normal'],
    unlocked: ['z1:normal', 'z1:affix6'],
    cell: 'z1:normal',
  };
  expect(reconcileLadderState(state, shipped.table, areas)).toBe(true);
  expect(state.unlocked).toContain('z1:affix6');
  expect(state.unlocked).toContain('z2:normal');
  expect(state.unlocked).not.toContain('z2:nightmare');
});

test('openCamp／closeCamp 命令和按鈕共用營地頁狀態切換', () => {
  const view = { campPage: false, campSection: 'storage' };
  expect(campPageCommand(view, 'openCamp')).toBe(true);
  expect(view).toMatchObject({ campPage: true, campSection: 'storage' });
  expect(campPageCommand(view, 'herdr-delve.closeCamp')).toBe(true);
  expect(view.campPage).toBe(false);
  expect(campPageCommand(view, 'reserveRetreat')).toBe(false);
});

test('窄版營地導覽命令可切入內容並返回目錄', () => {
  const view = { campPage: true, campSection: null };
  expect(campPageCommand(view, 'herdr-delve.selectCamp:next')).toBe(true);
  expect(view.campSection).toBe('next');
  expect(campPageCommand(view, 'herdr-delve.backCamp')).toBe(true);
  expect(view.campSection).toBeNull();
});

test('營地難度頁籤命令切換所選難度', () => {
  const view = { campPage: true, campSection: 'next', campLayer: 'normal' };
  expect(campPageCommand(view, 'herdr-delve.selectLayer:hell')).toBe(true);
  expect(view.campLayer).toBe('hell');
});

test('營地頁入口持續可用，且出發只在營地顯示', () => {
  expect(campControls({ run: null })).toEqual({ campPage: true, departure: true });
  expect(campControls({ run: { cell: 'z1:normal' } })).toEqual({ campPage: true, departure: false });
});
test('接縫 A：帶出名單不可清空且上限拒絕並說明原因', () => {
  const rules = createRules(shipped);
  const state = newState(84, shipped.table);
  state.storage.push({ id: 2, sp: 'z1s02', trait: 'tough', skills: ['heavy'] });
  const empty = rules.advance(state, 'setCarry:');
  expect(empty.state).toBe(state);
  expect(empty.events).toEqual([{ type: 'reject', what: 'setCarry:', why: '至少留一隻。先加入另一隻，再移出這隻。' }]);
  const full = rules.advance(state, 'setCarry:1,2');
  expect(full.state).toBe(state);
  expect(full.events).toEqual([{ type: 'reject', what: 'setCarry:1,2', why: '帶出數已滿' }]);
  expect(rules.advance(state, 'setCarry:1').state.carry).toEqual([1]);
});

test('營地帶出拒絕原因定位至最後一隻或超上限新增個體', () => {
  const state = newState(84, shipped.table);
  state.storage.push(
    { id: 2, sp: 'z1s02', trait: 'tough', skills: ['heavy'] },
    { id: 3, sp: 'z1s03', trait: 'quick', skills: ['heal'] },
  );
  const rejection = (what) => ({ what, why: '拒絕原因' });
  expect(campRejectionTarget(state, 'carry', rejection('setCarry:'))).toBe(1);
  expect(campRejectionTarget(state, 'carry', rejection('setCarry:1,2'))).toBe(2);
  expect(campRejectionTarget(state, 'carry', rejection('setCarry:1,2,3'))).toBeNull();
});

test('AC86 UI：未開放修飾拒絕原因定位在區塊標題下方', () => {
  const state = newState(871, shipped.table);
  const rejection = { what: 'setMods:noScroll', why: '修飾尚未開放' };
  expect(campRejectionTarget(state, 'mods', rejection, false)).toBe('header');
});

test('接縫 A：帶出個體不可放生，出發從隊伍一級起算且局末仍在倉庫', () => {
  const rules = createRules(shipped);
  const state = newState(84, shipped.table);
  state.storage[0].level = 9;
  state.storage.push({ id: 2, sp: 'z1s02', trait: 'tough', skills: ['heavy'] });
  const rejected = rules.advance(state, 'release:1');
  expect(rejected.state).toBe(state);
  expect(rejected.events[0]).toMatchObject({ type: 'reject', why: '這隻已選為下一局帶出，不能放生。' });
  const departed = rules.advance(state, 'depart').state;
  expect(departed.run.team).toHaveLength(1);
  expect(departed.run.level).toBe(1);
  expect(departed.run.team[0]).toMatchObject({ id: 1, locked: true });
  const settled = rules.advance(departed, 'retreat').state;
  expect(settled.run).toBeNull();
  expect(settled.storage.map(ind => ind.id)).toEqual([1, 2]);
});

test('接縫 A：單隻放生一次即生效且不能復原', () => {
  const rules = createRules(shipped);
  const state = newState(84, shipped.table);
  state.storage.push({ id: 2, sp: 'z1s02', trait: 'tough', skills: ['heavy'] });
  const released = rules.advance(state, 'release:2');
  expect(released.state.storage.map(ind => ind.id)).toEqual([1]);
  expect(rules.advance(released.state, 'release:2').state.storage.map(ind => ind.id)).toEqual([1]);
});

test('接縫 A：批次放生尋常特質與同物種同特質重複，只留最高評分且保護例外', () => {
  const rules = createRules(shipped);
  const state = newState(84, shipped.table);
  state.storage.push(
    { id: 2, sp: 'z1s02', trait: 'tough', traitTier: 1, skills: ['heavy'] },
    { id: 3, sp: 'z1s02', trait: 'strong', traitTier: 2, skills: ['taunt', 'stance'] },
    { id: 4, sp: 'z1s02', trait: 'strong', traitTier: 2, skills: ['heavy', 'combo'] },
    { id: 5, sp: 'z1s03', trait: 'quick', traitTier: 1, shiny: true, skills: ['heal'] },
    { id: 6, sp: 'z1s03', trait: 'quick', traitTier: 1, keep: true, skills: ['heal'] },
  );
  const result = rules.advance(state, 'releaseBatch');
  expect(result.state.storage.map(ind => ind.id)).toEqual([1, 4, 5, 6]);
  expect(result.events).toEqual([{ type: 'action', code: 'releaseBatch', count: 2 }]);
});

test('接縫 A：批次放生確認於四秒內第二次觸發才送出，逾時重新確認', async () => {
  const { requestBatchRelease } = await import('../mods/herdr-delve/camp-view.js');
  const view = {};
  expect(requestBatchRelease(view, 100)).toBe(true);
  expect(view.releaseBatchUntil).toBe(4100);
  expect(requestBatchRelease(view, 4099)).toBe(false);
  const expired = {};
  expect(requestBatchRelease(expired, 100)).toBe(true);
  expect(requestBatchRelease(expired, 4100)).toBe(true);
  expect(expired.releaseBatchUntil).toBe(8100);
});

test('接縫 A：營地目錄摘要顯示帶出與倉庫數量上限', () => {
  const state = newState(84, shipped.table);
  const model = campView(state, shipped.table, shipped.areas, 'normal');
  expect(model).toMatchObject({ carrySummary: '1/1', storageSummary: '1/40' });
});
test('接縫 A：nextCommand 的 campSection 字串可切換帶出與倉庫', () => {
  const view = { campPage: true, campSection: null };
  expect(campPageCommand(view, 'herdr-delve.campSection:carry')).toBe(true);
  expect(view.campSection).toBe('carry');
  expect(campPageCommand(view, 'herdr-delve.campSection:storage')).toBe(true);
  expect(view.campSection).toBe('storage');
});

test('AC1 接縫 A：搜索只產普通素材或寶石，固定種子符合各難度機率與區域主產', () => {
  const sample = (difficulty, seeds = 5000) => {
    const totals = { A: 0, B: 0, C: 0, D: 0, R: 0 };
    const rules = createRules(searchOnly);
    for (let seed = 1; seed <= seeds; seed++) {
      let state = rules.advance(newState(seed, searchOnly.table), 'depart').state;
      state.run.difficulty = difficulty;
      state.run.plan[0] = 'search';
      let record;
      for (let beat = 0; beat < table.search.actions.length; beat++) {
        const result = rules.advance(state, 'beat');
        state = result.state;
        record = result.events.find(event => event.kind === 'search') || record;
      }
      for (const material of record.materials) totals[material]++;
    }
    return totals;
  };
  const normal = sample('normal');
  const nightmare = sample('nightmare');
  const hell = sample('hell');
  const affix1 = sample('affix1');
  expect(normal.R).toBeGreaterThan(2);
  expect(normal.R).toBeLessThan(25);
  expect(nightmare.R).toBeGreaterThan(10);
  expect(nightmare.R).toBeLessThan(43);
  expect(hell.R).toBeGreaterThan(30);
  expect(hell.R).toBeLessThan(75);
  expect(affix1.R).toBeGreaterThan(43);
  expect(affix1.R).toBeLessThan(90);
  const ordinary = normal.A + normal.B + normal.C + normal.D;
  expect(ordinary).toBeGreaterThan(1250);
  expect(ordinary).toBeLessThan(1750);
  expect((normal.A + normal.B) / ordinary).toBeGreaterThan(0.79);
  expect((normal.A + normal.B) / ordinary).toBeLessThan(0.91);
});

test('AC1 接縫 A：遭遇步不產素材', () => {
  const rules = createRules(shipped);
  const state = rules.advance(newState(520, shipped.table), 'depart').state;
  state.run.cur = {
    kind: 'fight', t: 0, units: [{ side: 'ally', member: 0, alive: true, hp: 10, maxHp: 10 }],
    haste: { ally: 0, enemy: 0 }, hasteMult: 1, weakMult: 1,
  };
  const result = rules.advance(state, 'beat');
  expect(result.events.some(event => event.kind === 'win')).toBe(true);
  expect(result.state.run.materials).toEqual({ A: 0, B: 0, C: 0, D: 0, R: 0 });
});

test('AC2 接縫 A：素材只在局末結算，死亡七成、撤退與通關全額且不乘難度層倍率', () => {
  const rules = createRules(searchOnly);
  const makeRun = () => {
    const state = rules.advance(newState(521, searchOnly.table), 'depart').state;
    state.run.materials = { A: 10, B: 4, C: 0, D: 0, R: 2 };
    state.run.difficulty = 'nightmare';
    return state;
  };
  const retreat = rules.advance(makeRun(), 'retreat');
  expect(retreat.state.mats).toMatchObject({ A: 10, B: 4, R: 2 });
  expect(retreat.events.find(event => event.outcome === 'retreat').settledMaterials).toMatchObject({ A: 10, B: 4, R: 2 });

  const deathState = makeRun();
  deathState.run.scrolls = 0;
  deathState.run.cur = { kind: 'fight', t: 0, units: [] };
  const death = rules.advance(deathState, 'beat');
  expect(death.state.mats).toMatchObject({ A: 7, B: 2, R: 1 });
  expect(death.events.find(event => event.outcome === 'death').settledMaterials).toMatchObject({ A: 7, B: 2, R: 1 });

  const clearState = makeRun();
  clearState.run.areaIndex = clearState.run.areas.length - 1;
  clearState.run.area = clearState.run.areas.at(-1);
  clearState.run.step = Object.values(searchOnly.areas).at(-1).steps;
  clearState.run.plan[clearState.run.step - 1] = 'search';
  clearState.run.cur = { kind: 'search', done: searchOnly.table.search.actions.length - 1 };
  const clear = rules.advance(clearState, 'beat');
  const summary = clear.events.find(event => event.outcome === 'clear');
  expect(summary.settledMaterials.A).toBe(10);
  expect(clear.state.mats.A).toBeGreaterThanOrEqual(10);
});

test('AC3 接縫 A：五條天賦依序按規格價格購買且不退還', () => {
  const rules = createRules(shipped), state = newState(852, shipped.table);
  state.currency = 1100;
  const first = rules.advance(state, 'buyTalent:team');
  expect(first.state.talents.team).toBe(1);
  expect(first.state.currency).toBe(0);
  expect(rules.advance(first.state, 'buyTalent:team').events[0].why).toBe('還差 8,100 貨幣。');
  first.state.currency = 8100;
  first.state.mats.C = 9;
  first.state.mats.R = 2;
  const second = rules.advance(first.state, 'buyTalent:team');
  expect(second.state).toMatchObject({ currency: 0, mats: { C: 0, R: 0 }, talents: { team: 2 } });
  expect(rules.advance(second.state, 'buyTalent:team').events[0].why).toBe('天賦已買滿');
  expect(Object.fromEntries(Object.entries(shipped.table.talents).map(([branch, nodes]) =>
    [branch, nodes.map(node => node.currency)]))).toEqual({
    team: [1100, 8100], supply: [700, 2700, 7200, 14400], catch: [550, 2250, 6300, 12600],
    storage: [900, 3600, 8100, 13500], power: [1350, 3600, 7200, 11700, 18000, 25200, 36000],
  });
  expect(Object.fromEntries(Object.entries(shipped.table.talents).map(([branch, nodes]) =>
    [branch, nodes.map(node => [node.material || null, node.amount || 0, node.gems || 0])]))).toEqual({
    team: [[null, 0, 0], ['C', 9, 2]],
    supply: [[null, 0, 0], ['A', 6, 0], ['A', 12, 0], ['A', 15, 3]],
    catch: [[null, 0, 0], ['B', 6, 0], ['B', 12, 0], ['B', 15, 3]],
    storage: [[null, 0, 0], ['D', 6, 0], ['D', 12, 0], ['D', 15, 3]],
    power: [[null, 0, 0], ['A', 6, 0], ['B', 9, 0], ['C', 12, 0], ['D', 15, 0], ['A', 18, 0], ['B', 21, 5]],
  });
});

test('AC4 接縫 A：購買拒絕寫出貨幣、素材與寶石差額且不扣款', () => {
  const rules = createRules(shipped), base = newState(853, shipped.table);
  expect(rules.advance(base, 'buyTalent:team').events[0].why).toBe('還差 1,100 貨幣。');
  base.currency = 1100 + 8100;
  const purchased = rules.advance(base, 'buyTalent:team').state;
  expect(rules.advance(purchased, 'buyTalent:team').events[0].why).toBe(`還差 9 ${theme.C}。`);
  purchased.mats.C = 9;
  purchased.currency = 8100;
  expect(rules.advance(purchased, 'buyTalent:team').events[0].why).toBe('還差 2 寶石。');
  expect(purchased.currency).toBe(8100);
  expect(purchased.mats.C).toBe(9);
});

test('#94 接縫 A：局中買補給扣款與素材，現行局回復不變，下一局才增加', () => {
  const { rules, state } = start(searchOnly, { talents: { supply: 1 } });
  state.currency = 2700;
  state.mats.A = 6;
  const bought = rules.advance(state, 'buyTalent:supply').state;
  expect(bought).toMatchObject({ currency: 0, mats: { A: 0 }, talents: { supply: 2 } });
  const healAfterSearch = s => {
    const member = s.run.team[0];
    member.hp = member.maxHp * 0.5;
    s.run.cur = { kind: 'search', done: table.search.actions.length - 1 };
    return rules.advance(s, 'beat').state.run.team[0].hp / member.maxHp;
  };
  expect(healAfterSearch(bought)).toBeCloseTo(0.8);
  const camp = rules.advance(bought, 'retreat').state;
  expect(healAfterSearch(rules.advance(camp, 'depart').state)).toBeCloseTo(0.85);
});

test.each([
  [0, 1099, 0, 0, '還差 1 貨幣。'],
  [1, 8100, 8, 2, `還差 1 ${theme.C}。`],
  [1, 8100, 9, 1, '還差 1 寶石。'],
  [2, 8100, 9, 2, '天賦已買滿'],
])('#94 接縫 A：局中拒絕且不扣款（隊伍 %i、金 %i、素材 %i、寶石 %i）', (team, gold, mat, gems, why) => {
  const { rules, state } = start(shipped, { specs: ['z1s01'], talents: { team } });
  state.currency = gold;
  Object.assign(state.mats, { C: mat, R: gems });
  const result = rules.advance(state, 'buyTalent:team');
  expect(result.events).toEqual([{ type: 'reject', what: 'buyTalent:team', why }]);
  expect(result.state).toMatchObject({ currency: gold, mats: { C: mat, R: gems }, talents: { team } });
});

test('#94 接縫 A：死亡結算後第一個介入可購買，不回溯已開局；下次死亡同拍新局取得補給與戰力', () => {
  const { rules, state } = start(shipped);
  const hp = state.run.team[0].maxHp;
  state.run.gains = 3000;
  const first = dieAt(rules, state, 0, 2);
  expect(first.events.find(e => e.outcome === 'death').settled).toBe(2100);
  const supply = rules.advance(first.state, 'buyTalent:supply').state;
  const power = rules.advance(supply, 'buyTalent:power').state;
  expect(power.currency).toBe(50);
  expect(power.run.scrolls).toBe(table.baseScrolls);
  expect(power.run.team[0].maxHp).toBe(hp);
  const next = dieAt(rules, power, 0, 3);
  expect(next.events.some(e => e.outcome === 'death')).toBe(true);
  expect(next.state.run.scrolls).toBe(table.baseScrolls + 1);
  expect(next.state.run.team[0].maxHp).toBeCloseTo(hp * 1.08);
});

test('#94 接縫 A：局中購買捕捉率與看穿尋常都不改變這場遭遇', () => {
  for (const [talent, traitTier, event] of [[0, 2, 'captureSuccess'], [1, 1, 'captureAttempt']]) {
    const { rules, state } = captureScenario({ talent, traitTier, targetSp: 'z1s01', seed: 65 });
    const node = table.talents.catch[talent];
    state.currency = node.currency;
    state.mats.B = node.amount || 0;
    const bought = rules.advance(state, 'buyTalent:catch').state;
    expect(bought.talents.catch).toBe(talent + 1);
    expect(rules.advance(bought, 'beat').events.some(e => e.code === event)).toBe(false);
  }
});

test('#94 接縫 A：倉庫擴充不改本局結算，營地可立即配置下一局帶出名單', () => {
  const { rules, state } = start(shipped, { specs: ['z1s01'] });
  const capacity = table.capture.maxStorage;
  state.storage = Array.from({ length: capacity }, (_, i) => ({ ...state.storage[0], id: i + 1 }));
  state.run.caught = [{ ...state.storage[0], id: capacity + 1 }];
  state.currency = 2000;
  const storage = rules.advance(state, 'buyTalent:storage').state;
  const team = rules.advance(storage, 'buyTalent:team').state;
  const planned = rules.advance(team, 'setCarry:1,2').state;
  expect(planned.carry).toEqual([1, 2]);
  expect(planned.run.team).toHaveLength(1);
  const camp = rules.advance(planned, 'retreat');
  expect(camp.events.find(e => e.kind === 'storageFull').count).toBe(1);
  expect(camp.state.storage).toHaveLength(capacity);
  const next = rules.advance(camp.state, 'depart').state;
  expect(next.run.team.map(m => m.id)).toEqual([1, 2]);
  next.run.caught = state.run.caught;
  expect(rules.advance(next, 'retreat').state.storage.at(-1).id).toBe(capacity + 1);
});

test('AC5 接縫 A：天賦效果套用帶出、回城卷、回復、捕捉、倉庫與全隊能力值', () => {
  const rules = createRules(shipped), state = newState(854, shipped.table);
  state.talents.team = 2;
  state.talents.supply = 4;
  state.talents.catch = 4;
  state.talents.storage = 4;
  state.talents.power = 7;
  state.storage.push(
    { id: 2, sp: 'z1s02', trait: null, skills: ['taunt'] },
    { id: 3, sp: 'z1s03', trait: null, skills: ['heal'] },
  );
  state.carry = [1, 2, 3];
  const departed = rules.advance(state, 'depart').state;
  expect(departed.run.team).toHaveLength(3);
  expect(departed.run.scrolls).toBe(3);
  expect(campView(state, shipped.table, shipped.areas, 'normal').storageSummary).toBe('3/140');
  const base = rules.stats(1, 'z1s01', null);
  const boosted = rules.stats(1, 'z1s01', null, false, state);
  expect(boosted.hp / base.hp).toBeCloseTo(1.08 ** 2 * 1.06);
  expect(boosted.atk / base.atk).toBeCloseTo(1.08 ** 2 * 1.06);
  expect(boosted.spd / base.spd).toBeCloseTo(1.05 ** 2 * 1.06);
  const recovery = structuredClone(departed);
  recovery.run.plan[0] = 'search';
  recovery.run.cur = { kind: 'search', done: shipped.table.search.actions.length - 1 };
  recovery.run.team[0].hp = recovery.run.team[0].maxHp * 0.5;
  const recovered = rules.advance(recovery, 'beat').state.run.team[0];
  expect(recovered.hp / recovered.maxHp).toBeCloseTo(0.9);
  expect(captureBeat({ known: true, talent: 2, traitTier: 1, seed: 0 }).events.some(event => event.code === 'captureAttempt')).toBe(true);
  expect(captureBeat({ known: true, talent: 4, traitTier: 2, seed: 65 }).events.some(event => event.code === 'captureSuccess')).toBe(true);
});

test('#104 接縫 A：目錄只提示真正買得起的下一個天賦，買滿就不提示', () => {
  const view = { campPage: true, campSection: null };
  expect(campPageCommand(view, 'herdr-delve.campSection:talents')).toBe(true);
  const state = newState(855, shipped.table);
  for (const [branch, nodes] of Object.entries(shipped.table.talents)) state.talents[branch] = nodes.length;
  state.talents.team = 1;
  const node = shipped.table.talents.team[1];
  state.currency = node.currency;
  state.mats[node.material] = node.amount;
  expect(hasBuyableTalent(state, shipped)).toBe(false);
  state.mats.R = node.gems;
  expect(hasBuyableTalent(state, shipped)).toBe(true);
  const bought = createRules(shipped).advance(state, 'buyTalent:team');
  expect(bought.state.talents.team).toBe(2);
  expect(hasBuyableTalent(bought.state, shipped)).toBe(false);
});
test('AC6 UI：天賦購買的按鈕與待生效提示共用完整文案', () => {
  expect(pendingInterventionText('buyTalent:team')).toBe('⏳ 正在購買天賦…');
});

test('AC8 UI：窄版天賦節點將名稱與價格素材寶石分成上下兩行', () => {
  expect(talentNodeLines(true, '每步回復 +5%', '14400 金・藥草 15・寶石 3'))
    .toEqual(['每步回復 +5%', '14400 金・藥草 15・寶石 3']);
  expect(talentNodeLines(false, '每步回復 +5%', '14400 金・藥草 15・寶石 3'))
    .toEqual(['每步回復 +5%　14400 金・藥草 15・寶石 3']);
});

test('AC86 接縫 A：倍率由內容表定義並按所選修飾相乘套用於貨幣與素材', () => {
  expect(shipped.table.modifiers.entries).toMatchObject({
    noScroll: { multiplier: 1.15 }, halfSupply: { multiplier: 1.1 },
    fewerActive: { multiplier: 2 }, noCapture: { multiplier: 1.5 }, soloCarry: { multiplier: 1.4 },
  });
  const rules = createRules(shipped);
  const state = newState(861, shipped.table);
  state.modifiersUnlocked = true;
  const selected = rules.advance(state, 'setMods:fewerActive,soloCarry');
  expect(selected.events).toMatchObject([{ type: 'action', code: 'setMods' }]);
  const departed = rules.advance(selected.state, 'depart').state;
  expect(departed.run.modifiers).toEqual(['fewerActive', 'soloCarry']);
  expect(departed.run.modifierMultiplier).toBeCloseTo(2.8);
  departed.run.gains = 101;
  departed.run.materials = { A: 2, B: 2, C: 2, D: 2, R: 2 };
  const ended = rules.advance(departed, 'retreat');
  expect(ended.state.currency).toBe(282);
  expect(ended.state.mats).toMatchObject({ A: 5, B: 5, C: 5, D: 5, R: 5 });
  const dead = rules.advance(selected.state, 'depart').state;
  dead.run.gains = 101;
  dead.run.materials = { A: 2, B: 2, C: 2, D: 2, R: 2 };
  dead.run.scrolls = 0;
  dead.run.team[0].alive = false;
  dead.run.team[0].hp = 0;
  dead.run.cur = {
    kind: 'fight', t: 0, haste: { ally: 0, enemy: 0 }, hasteMult: 1,
    units: [
      { side: 'ally', member: 0, alive: false, hp: 0, maxHp: 100 },
      { side: 'enemy', sp: 'z1s02', alive: false, gatekeeper: true, hp: 0, maxHp: 100 },
    ],
  };
  const death = rules.advance(dead, 'beat');
  expect(death.events.find(event => event.kind === 'end')).toMatchObject({ outcome: 'death', settled: 197 });
  expect(death.state.mats).toMatchObject({ A: 3, B: 3, C: 3, D: 3, R: 3 });
  const fractional = structuredClone(dead);
  fractional.run.gains = 1000;
  fractional.run.modifiers = ['noScroll'];
  fractional.run.modifierMultiplier = 1.15;
  fractional.run.materials = { A: 1000, B: 1000, C: 1000, D: 1000, R: 1000 };
  const rounded = rules.advance(fractional, 'beat');
  expect(rounded.events.find(event => event.kind === 'end')).toMatchObject({ outcome: 'death', settled: 805 });
  expect(rounded.state.mats).toMatchObject({ A: 805, B: 805, C: 805, D: 805, R: 805 });
});

test('AC86 UI：營地與本局修飾倍率顯示相同字串', () => {
  const modifiers = ['noScroll', 'noCapture', 'soloCarry'];
  const state = { ...newState(870, shipped.table), modifiersUnlocked: true, modifiers };
  const view = campView(state, shipped.table, shipped.areas, 'normal');
  const run = createRules(shipped).advance(state, 'depart').state.run;
  const campText = `×${view.modifierMultiplierText}`;
  const runText = `×${modifierMultiplier(run.modifiers, shipped.table).text}`;
  expect(campText).toBe('×2.42');
  expect(runText).toBe(campText);
});

test('AC86 接縫 A：修飾未開放、超過三個與同規則互斥均拒絕且不改配置', () => {
  const rules = createRules(shipped);
  const state = newState(862, shipped.table);
  expect(rules.advance(state, 'setMods:noScroll').events[0].why).toContain('通關難度階梯第一格');
  state.modifiersUnlocked = true;
  for (const [input, why] of [
    ['setMods:noScroll,halfSupply', '無回城卷與補給減半不能一起選。'],
    ['setMods:noScroll,fewerActive,noCapture,soloCarry', '修飾最多 3 個，先拿掉一個'],
  ]) {
    const result = rules.advance(state, input);
    expect(result.state).toEqual(state);
    expect(result.events[0]).toMatchObject({ type: 'reject', why });
  }
});

test('AC86 接縫 A：無回城卷、補給減半與不捕捉改變各自的局中規則', () => {
  const rules = createRules(shipped);
  const noScroll = { ...newState(863, shipped.table), modifiersUnlocked: true, modifiers: ['noScroll'] };
  expect(rules.advance(noScroll, 'depart').state.run.scrolls).toBe(0);
  const noCapture = { ...newState(864, shipped.table), modifiersUnlocked: true, modifiers: ['noCapture'] };
  const run = rules.advance(noCapture, 'depart').state;
  run.run.plan[0] = 'fight';
  run.run.cur = null;
  let state = run;
  const actions = [];
  for (let i = 0; i < 30 && state.run.step === 1; i++) {
    const result = rules.advance(state, 'beat');
    state = result.state;
    actions.push(...result.events.filter(event => event.type === 'action').map(event => event.code));
  }
  expect(actions).not.toContain('captureAttempt');
  const supplyRun = rules.advance(newState(865, shipped.table), 'depart').state.run;
  supplyRun.modifiers = ['halfSupply'];
  supplyRun.supply = 1;
  supplyRun.team = [{ id: 1, hp: 0, maxHp: 100, alive: false }];
  const supply = rules.advance({ ...newState(865, shipped.table), run: supplyRun }, 'beat').state;
  expect(supply.run.team[0]).toMatchObject({ alive: true, hp: 50 });
});

test('AC86 接縫 A：少一隻上場與只帶一隻限制開局隊伍人數', () => {
  const rules = createRules(shipped);
  const state = newState(866, shipped.table);
  state.modifiersUnlocked = true;
  state.storage.push(
    { id: 2, sp: 'z1s03', trait: null, skills: shipped.table.species.z1s03.skills.slice(0, 2) },
    { id: 3, sp: 'z1s03', trait: null, skills: shipped.table.species.z1s03.skills.slice(0, 2) },
  );
  state.carry = [1, 2, 3];
  state.talents.team = 2;
  const fewer = rules.advance(state, 'setMods:fewerActive').state;
  expect(rules.advance(fewer, 'depart').state.run.team).toHaveLength(2);
  const solo = rules.advance(state, 'setMods:soloCarry').state;
  expect(rules.advance(solo, 'depart').state.run.team).toHaveLength(1);
  expect(rules.advance(solo, 'setCarry:1,2').events[0]).toMatchObject({ type: 'reject', why: '帶出數已滿' });
});

test('AC86 接縫 A：首次通關階梯第一格開放修飾並只寫一行紀錄', () => {
  const content = load(t => {
    for (const area of t.areas) area.steps = 1;
    t.gatekeeper.hp = 0.001;
    t.gatekeeper.atk = 0.001;
    t.gatekeeper.minions = 0;
  });
  const rules = createRules(content);
  const started = rules.advance(newState(867, content.table), 'depart');
  const result = until(rules, started.state, events => events.some(event => event.kind === 'modifiersUnlocked'), 100);
  const unlocks = result.events.filter(event => event.kind === 'modifiersUnlocked');
  expect(result.state.modifiersUnlocked).toBe(true);
  expect(unlocks).toHaveLength(1);
  expect(result.state.cleared).toContain('z1:normal');
  expect(result.state.unlocked).toContain('z1:nightmare');
});

test('AC86 UI：營地摘要顯示倍率與只帶一隻的帶出上限', () => {
  const state = { ...newState(868, shipped.table), modifiersUnlocked: true, modifiers: ['noScroll', 'soloCarry'] };
  state.talents.team = 2;
  const view = campView(state, shipped.table, shipped.areas, 'normal');
  expect(view.carrySummary).toBe('1/1');
  expect(view.modifierMultiplier).toBeCloseTo(1.61);
  expect(view.modifierSummary).toBe('noScroll、soloCarry');
});
test('AC86 UI：修飾待生效提示使用統一文案，拒絕原因定位至新增修飾列', () => {
  expect(pendingInterventionText('setMods:noScroll')).toBe('⏳ 正在選擇修飾…');
  const state = { ...newState(869, shipped.table), modifiers: ['fewerActive', 'noCapture', 'soloCarry'] };
  const target = campRejectionTarget(state, 'mods', { what: 'setMods:noScroll,fewerActive,noCapture,soloCarry' });
  expect(target).toBe('noScroll');
});
const dieAt = (rules, state, areaIndex, step) => {
  const run = state.run;
  run.areaIndex = areaIndex;
  run.area = `z1a${areaIndex + 1}`;
  run.step = step;
  run.scrolls = 0;
  run.cur = { kind: 'fight', t: 0, units: run.team.map((member, i) => ({
    side: 'ally', sp: member.sp, member: i, alive: false, hp: 0, maxHp: member.maxHp,
  })) };
  return rules.advance(state, 'beat');
};

test('AC92 接縫 A：第五局卡關紀錄文字包含局數與守門者主題名', () => {
  const rules = createRules(shipped);
  let state = rules.advance(newState(880, shipped.table), 'depart').state;
  for (let i = 1; i < shipped.table.hints.stuckRuns; i++) {
    const result = dieAt(rules, state, 0, 4);
    state = result.state;
    expect(result.events.some(event => event.kind === 'hint' && event.hint === 'stuck')).toBe(false);
  }
  const fifth = dieAt(rules, state, 0, 4);
  expect(fifth.state.stuck).toMatchObject({ count: 5, on: true, deepest: { area: 0, step: 4 } });
  expect(fifth.state.hintUnseen).toBe(true);
  expect(fifth.events.filter(event => event.kind === 'hint')).toHaveLength(1);
  const hint = fifth.events.find(event => event.kind === 'hint' && event.hint === 'stuck');
  expect(hintRecordText(shipped, hint)).toBe('連續 5 局死在屠夫附近');
  const sixth = dieAt(rules, fifth.state, 0, 4);
  expect(sixth.events.filter(event => event.kind === 'hint')).toHaveLength(0);
});

test('AC92 接縫 A：更深區域或步序重新起算連續死亡', () => {
  const rules = createRules(shipped);
  let state = rules.advance(newState(881, shipped.table), 'depart').state;
  for (let i = 0; i < 4; i++) state = dieAt(rules, state, 0, 4).state;
  const deeper = dieAt(rules, state, 0, 5);
  expect(deeper.state.stuck).toMatchObject({ count: 1, on: false, deepest: { area: 0, step: 5 } });
  const deeperArea = dieAt(rules, deeper.state, 1, 1);
  expect(deeperArea.state.stuck).toMatchObject({ count: 1, deepest: { area: 1, step: 1 } });
});

test('AC93 接縫 A：撤退不改變卡關連續計數', () => {
  const rules = createRules(shipped);
  let state = rules.advance(newState(882, shipped.table), 'depart').state;
  for (let i = 0; i < 3; i++) state = dieAt(rules, state, 0, 4).state;
  const retreated = rules.advance(state, 'retreat').state;
  const resumed = rules.advance(retreated, 'depart').state;
  const death = dieAt(rules, resumed, 0, 4);
  expect(death.state.stuck).toMatchObject({ count: 4, on: false });
});

test('AC93 接縫 A：換格出發重置卡關，打倒擋路守門者結束卡關', () => {
  const rules = createRules(shipped);
  let state = rules.advance(newState(883, shipped.table), 'depart').state;
  for (let i = 0; i < 3; i++) state = dieAt(rules, state, 0, 4).state;
  state.unlocked.push('z1:nightmare');
  state = rules.advance(state, 'setCell:z1:nightmare').state;
  state = rules.advance(state, 'retreat').state;
  state = rules.advance(state, 'depart').state;
  expect(state.stuck).toMatchObject({ cell: 'z1:nightmare', count: 0, on: false });
  state.stuck = { cell: state.run.cell, deepest: { area: 0, step: 4 }, count: 5, on: true };
  state.run.cur = { kind: 'fight', t: 1, gatekeeper: 'z1g1', units: [
    { side: 'ally', sp: 'z1s01', member: 0, alive: true, hp: 1, maxHp: 1 },
    { side: 'enemy', sp: 'z1g1', gatekeeper: true, alive: false, hp: 0, maxHp: 1 },
  ] };
  const defeated = rules.advance(state, 'beat').state;
  expect(defeated.stuck).toMatchObject({ count: 0, on: false });
  let nextSegment = defeated;
  for (let i = 0; i < shipped.table.hints.stuckRuns; i++) {
    const death = dieAt(rules, nextSegment, 0, 4);
    nextSegment = death.state;
    expect(death.events.some(event => event.kind === 'hint' && event.hint === 'stuck'))
      .toBe(i === shipped.table.hints.stuckRuns - 1);
  }
  expect(nextSegment.stuck.on).toBe(true);
});

test('AC94 接縫 A：第十局重刷紀錄文字包含局數與格子主題名', () => {
  const rules = createRules(shipped);
  let state = newState(884, shipped.table);
  state.cleared = ['z1:normal'];
  state.unlocked = ['z1:normal', 'z1:nightmare'];
  for (let i = 1; i < shipped.table.hints.farmRuns; i++) {
    state = rules.advance(state, 'depart').state;
    expect(state.farm.count).toBe(i);
    expect(state.farm.on).toBe(false);
    state = rules.advance(state, 'retreat').state;
  }
  const tenth = rules.advance(state, 'depart');
  state = tenth.state;
  expect(state.farm).toMatchObject({ count: 10, on: true });
  expect(tenth.events.filter(event => event.kind === 'hint' && event.hint === 'farm')).toHaveLength(1);
  const hint = tenth.events.find(event => event.kind === 'hint' && event.hint === 'farm');
  expect(hintRecordText(shipped, hint)).toBe(`連續 10 局重刷 ${shipped.text('z1')}・普通`);
  expect(state.run.cell).toBe('z1:normal');
  expect(state.cell).toBe('z1:normal');
  state = rules.advance(state, 'retreat').state;
  const eleventh = rules.advance(state, 'depart');
  expect(eleventh.events.filter(event => event.kind === 'hint')).toHaveLength(0);
});

test('AC94 接縫 A：手動更改下一局格子重置重刷計數，前線出發不累計', () => {
  const rules = createRules(shipped);
  let state = newState(885, shipped.table);
  state.cleared = ['z1:normal'];
  state.unlocked = ['z1:normal', 'z1:nightmare'];
  state.farm = { count: 8, on: false };
  state = rules.advance(state, 'setCell:z1:nightmare').state;
  expect(state.farm).toEqual({ count: 0, on: false });
  state = rules.advance(state, 'setCell:z1:normal').state;
  state = rules.advance(state, 'depart').state;
  expect(state.farm).toMatchObject({ count: 1, on: false });
  state = rules.advance(state, 'setCell:z1:nightmare').state;
  state = rules.advance(state, 'depart').state;
  expect(state.farm).toEqual({ count: 0, on: false });
});

test('AC95 接縫 A：看見提示清除未讀旗標而不清除仍成立的卡關狀態', () => {
  const rules = createRules(shipped);
  const state = newState(886, shipped.table);
  state.stuck = { cell: state.cell, deepest: { area: 0, step: 4 }, count: 5, on: true };
  state.hintUnseen = true;
  const seen = rules.advance(state, 'hintSeen');
  expect(seen.state.hintUnseen).toBe(false);
  expect(seen.state.stuck.on).toBe(true);
  expect(seen.events).toEqual([{ type: 'hintSeen' }]);
});
test('AC96 UI 純函式：卡關與重刷標記在營地、行進與歇息持續顯示', () => {
  const game = { state: { stuck: { on: true }, farm: { on: true }, run: null }, content: shipped };
  expect([statusNarrative(game), statusMarkers(game)]).toEqual([`${shipped.text('hero')}在營地，等你出發`, '⚑ 卡關 ↻ 重刷']);
  game.state.run = { cell: 'z1:normal', area: 'z1a1', step: 2, cur: null };
  expect([statusNarrative(game), statusMarkers(game)]).toEqual([`${shipped.text('hero')}提燈走進${shipped.text('z1a1')}`, '⚑ 卡關 ↻ 重刷']);
  game.resting = true;
  expect([statusNarrative(game), statusMarkers(game)]).toEqual([`隊伍在${shipped.text('z1a1')}歇息`, '⚑ 卡關 ↻ 重刷']);
  const hints = [...routeHints(game.state)];
  expect(hints.map(h => [shipped.text(h.mark), h.label])).toEqual([['⚑ 卡關', '調整帶出'], ['↻ 重刷', '查看前線']]);
  for (const [i, section] of ['carry', 'next'].entries()) {
    const scene = { campPage: false };
    expect(campPageCommand(scene, hints[i].command)).toBe(true);
    expect(scene).toMatchObject({ campPage: true, campSection: section });
  }
});
test('#100 接縫 A：同場連續出手維持敵名，從步間進入遭遇才換句', () => {
  const { rules, state } = battle({ skills: ['heavy', 'combo', 'sweep'] });
  const line = state => statusNarrative({ state, content: shipped });
  const first = rules.advance(state, 'beat').state;
  const next = rules.advance(first, 'beat').state;
  expect(line(first)).not.toBe(line(state));
  expect(line(first)).toStartWith(shipped.text('z1s02'));
  expect(next.run.cur.t).toBeGreaterThan(first.run.cur.t);
  expect(line(next)).toBe(line(first));
});
test('AC104 UI：出發、撤退、預約與營地改動都使用同一待生效句型', () => {
  for (const [input, label] of [
    ['depart', '出發'], ['retreat', '撤退'], ['reserveRetreat', '預約撤退'],
    ['cancelRetreat', '取消預約撤退'], ['setCell:z1:normal', '選擇下一局格子'],
    ['setMods:noScroll', '選擇修飾'], ['setCarry:1,2', '調整帶出'],
  ]) {
    expect(pendingInterventionText(input)).toBe(`⏳ 正在${label}…`);
  }
});
test('AC99 接縫 A：首次通關解鎖與捕捉都只留一般紀錄、不成立提示', () => {
  const content = load(t => {
    for (const area of t.areas) area.steps = 1;
    t.gatekeeper.hp = 0.001;
    t.gatekeeper.atk = 0.001;
    t.gatekeeper.minions = 0;
  });
  const rules = createRules(content);
  const cleared = until(rules, rules.advance(newState(899, content.table), 'depart').state,
    events => events.some(event => event.kind === 'end' && event.outcome === 'clear'), 100);
  expect(cleared.events.some(event => event.kind === 'modifiersUnlocked')).toBe(true);
  expect(cleared.events.some(event => event.kind === 'hint')).toBe(false);
  expect(cleared.state.hintUnseen).toBe(false);

  const caught = captureScenario({ known: false, traitTier: 2, shiny: true, hp: 0.01, maxHp: 1, seed: 0 });
  const result = caught.rules.advance(caught.state, 'beat');
  expect(result.events.some(event => event.code === 'captureSuccess')).toBe(true);
  expect(result.events.some(event => event.kind === 'hint')).toBe(false);
  expect(result.state.hintUnseen).toBe(false);
});

test('旅誌 AC1/7 接縫 A：首次捕捉即使未入庫仍計入；撤退、死亡、通關各留獨立摘要', () => {
  const { rules, state } = captureScenario({ known: false, shiny: true, hp: 0.01, seed: 0 });
  state.run.gains = 15;
  state.run.materials.A = 4;
  state.run.materials.R = 2;
  while (state.storage.length < table.capture.maxStorage) state.storage.push({ ...state.storage[0], id: state.nextId++ });
  const caught = rules.advance(state, 'beat').state;
  const retreat = rules.advance(caught, 'retreat').state;
  expect(retreat.summaries).toEqual([{ cell: 'z1:normal', outcome: 'retreat', gatekeeper: null, currency: 15,
    materials: { A: 4, B: 0, C: 0, D: 0, R: 2 }, materialCount: 6, stored: 0, missed: 1, firstCaught: 1 }]);
  const dead = dieAt(rules, rules.advance(retreat, 'depart').state, 0, 15).state;
  expect(dead.summaries[1]).toMatchObject({ outcome: 'death', gatekeeper: 'z1g1', firstCaught: 0 });
  const run = dead.run;
  run.areaIndex = 3; run.area = 'z1a4'; run.step = 15;
  run.cur = { kind: 'fight', t: 0, units: [{ side: 'ally', member: 0, alive: true, hp: 1, maxHp: 1 }] };
  const cleared = rules.advance(dead, 'beat').state;
  expect(cleared.summaries.map(s => s.outcome)).toEqual(['retreat', 'death', 'clear']);
  expect(cleared.summaries[0]).toEqual(retreat.summaries[0]);
  expect(retreat.summaries).toHaveLength(1);
});

test('旅誌 AC2/3 接縫 A：同種兩隻各計一次；異色未捕獲也記錄，纏鬥離開不重計，可調門檻逐段解開', () => {
  const content = load(t => {
    t.journal.familiarity = [2, 4];
    t.capture.shinyDenominator = 1;
    t.areas[0].species = ['z1s02'];
    t.areas[0].size = [[2, 1]];
  });
  const { rules, state } = start(content);
  state.run.plan.fill('fight');
  state.run.modifiers = ['noCapture'];
  const first = rules.advance(state, 'beat').state;
  expect(first.dex.z1s02).toMatchObject({ seen: true, shinySeen: true, familiarity: 2, lore: 2 });
  expect(first.dex.z1s02.caught).toBeFalsy();
  first.run.cur.t = table.fightCap;
  const fled = rules.advance(first, 'beat');
  expect(fled.events.some(e => e.kind === 'flee')).toBe(true);
  const escape = fled.events.find(e => e.kind === 'flee');
  expect(journalRecordText({ content }, escape)).toBe(`遭遇結果｜${recordText({ content }, escape)}`);
  expect(fled.state.dex.z1s02.familiarity).toBe(2);
  const next = rules.advance(fled.state, 'beat').state;
  expect(next.dex.z1s02).toMatchObject({ familiarity: 4, lore: 3 });
});

test('旅誌 AC2/3/4 接縫 A：守門者首見一段、首殺一頁；圖鑑完成與區、整層首次通關各記一次，不要求異色或全記載', () => {
  const content = load(t => {
    for (const area of t.areas) area.steps = 1;
    t.gatekeeper.hp = 0.001; t.gatekeeper.atk = 0.001; t.gatekeeper.minions = 0;
  });
  const { rules, state } = start(content);
  state.dex = Object.fromEntries(Object.keys(content.table.species).map(code => [code, { caught: true }]));
  const clear = until(rules, state, es => es.some(e => e.outcome === 'clear'), 100);
  expect(clear.state.dex.z1g1).toMatchObject({ seen: true, beaten: true, familiarity: 1, lore: 1 });
  const pages = ['page:gate:z1g1', 'page:gate:z1g2', 'page:gate:z1g3', 'page:gate:z1g4',
    'page:dex:z1', 'page:clear:z1', 'page:layer:normal'];
  expect(clear.state.pages).toEqual(pages);
  expect(clear.events.filter(e => e.kind === 'page').map(e => e.page)).toEqual(pages);
  const again = until(rules, clear.state, es => es.some(e => e.outcome === 'clear'), 100);
  expect(again.events.filter(e => e.kind === 'page').map(e => e.page)).toEqual(['page:layer:nightmare']);
  const incomplete = start(content);
  const noCatch = until(incomplete.rules, incomplete.state, es => es.some(e => e.outcome === 'clear'), 100);
  expect(noCatch.state.pages).not.toContain('page:dex:z1');
});

test('旅誌 AC6：記載與殘頁缺文顯示代號，同一代號可由主題包提供單行正文', () => {
  const keys = ['lore:z1s02:3', 'lore:z1g2:1', 'page:gate:z1g1', 'page:dex:z1', 'page:clear:z1', 'page:layer:affix6'];
  const missing = loadContent(structuredClone(table), {});
  const translated = loadContent(structuredClone(table), Object.fromEntries(keys.map(k => [k, `測試 ${k}`])));
  for (const key of keys) {
    expect(missing.text(key)).toBe(key);
    expect(translated.text(key)).toBe(`測試 ${key}`);
  }
});

test.each([
  ['入隊', 2, false, true, '加入隊伍'],
  ['全隊鎖定', 3, true, true, '隊伍都鎖定，局末入庫'],
  ['無同定位可替換', 3, false, false, '沒有可替換夥伴，局末入庫'],
])('#102 接縫 A：捕捉%s的去向、首次與異色跟著同一步進紀錄', (_name, teamSize, known, locked, destination) => {
  const enemy = { sp: 'z1s02', hp: 0.01, maxHp: 1, shiny: true };
  const { rules, state } = captureScenario({ teamSize, known, targets: [enemy, { ...enemy, sp: 'z1s03', next: 10 }] });
  if (!locked) Object.assign(state.run.team[0], { sp: 'z1s03', locked: false });
  const caught = rules.advance(state, 'beat');
  const game = { state: caught.state, records: [], content: shipped };
  const { live } = sceneMoments(game);
  expect(live).toContain(`捕捉成功：${theme.z1s02} ✨ 異色`);
  expect(live).toContain(destination);
  expect(live.includes('首次捕捉')).toBe(!known);
  expect(caught.events.filter(e => e.type === 'record')).toEqual([]);
  for (const unit of caught.state.run.cur.units) if (unit.side === 'enemy') unit.alive = false;
  const win = rules.advance(caught.state, 'beat');
  game.records = win.events.filter(e => e.type === 'record');
  expect(game.records.map(e => e.kind)).toEqual(['win']);
  game.state = rules.advance(win.state, 'beat').state;
  expect(recordText(game, sceneMoments(game).pinned)).toContain(live);
  expect(journalRecordText(game, game.records[0])).toBe(recordText(game, game.records[0]));
});

test.each(['首次', '已改營地', '已開放', '重刷'])('#102 接縫 A：通關%s只說實際解鎖與出發地', mode => {
  const { rules, state } = start(shipped);
  const run = state.run;
  Object.assign(run, { areaIndex: 3, area: run.areas[3], step: shipped.areas[run.areas[3]].steps, gains: 20 });
  if (mode === '已改營地') run.campChanged = true;
  if (mode === '已開放' || mode === '重刷') state.unlocked.push('z1:nightmare');
  if (mode === '重刷') state.cleared.push(run.cell);
  const entered = rules.advance(state, 'beat').state;
  for (const unit of entered.run.cur.units) if (unit.side === 'enemy') unit.alive = false;
  const clear = rules.advance(entered, 'beat');
  const game = { state: clear.state, records: clear.events.filter(e => e.type === 'record'), content: shipped };
  const { title, pinned } = sceneMoments(game);
  expect(title).toBe(`通關：打倒${theme.z1g4}`);
  const result = recordText(game, pinned);
  expect(result.startsWith(`${title}，結算貨幣 20`)).toBe(true);
  expect(result.includes(`已解鎖下一格：${theme.z1}・${theme.nightmare}`)).toBe(mode === '首次' || mode === '已改營地');
  expect(result).toContain(`下一局已出發：${theme.z1}・${mode === '已改營地' || mode === '重刷' ? theme.normal : theme.nightmare}`);
});

test('#102 接縫 A：守門者勝利接下一區；有卷重試、無卷顯示實際結算並重新出發', () => {
  const { rules, state } = start(shipped);
  state.run.step = shipped.areas[state.run.area].steps;
  const entered = rules.advance(state, 'beat').state;
  const advance = (side, scrolls) => {
    const before = structuredClone(entered);
    Object.assign(before.run, { scrolls, gains: 10 });
    before.run.materials.A = 4;
    for (const u of before.run.cur.units) if (u.side === side) u.alive = false;
    const result = rules.advance(before, 'beat');
    const game = { state: result.state, records: result.events.filter(e => e.type === 'record'), content: shipped };
    const moment = sceneMoments(game);
    for (const event of game.records) expect(journalRecordText(game, event)).toBe(recordText(game, event));
    return { title: moment.title, message: recordText(game, moment.pinned) };
  };
  expect(advance('enemy', 1).title).toBe(`打倒${theme.z1g1}，前往${theme.z1a2}`);
  const retry = advance('ally', 1);
  expect(retry.title).toBe('全隊倒下，已用回城卷補給');
  expect(retry.message).toContain(`補給後重試${theme.z1a1}第 ${state.run.step} 步`);
  expect(retry.message).not.toMatch(/拍|結算/);
  const death = advance('ally', 0);
  expect(death.title).toBe('全隊倒下，這一局已結束');
  expect(death.message).toContain(`結算貨幣 7（70%）；${theme.A} 2；下一局已出發：${theme.z1}・${theme.normal}`);
});
