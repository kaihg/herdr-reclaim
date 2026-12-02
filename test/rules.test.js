import { expect, test } from 'bun:test';
import { createRules, newState } from '../mod/herdr-delve/rules.js';
import { loadContent } from '../mod/herdr-delve/content.js';
import table from '../mod/herdr-delve/table.json';
import theme from '../mod/herdr-delve/theme.json';

function load(patch) {
  const copy = structuredClone(table);
  if (patch) patch(copy);
  return loadContent(copy, theme);
}

const shipped = load();
const searchOnly = load(t => { for (const mix of t.composition) { mix.encounters = 0; mix.searches = 14; } });

function start(content, { seed = 42, specs = ['z1s01', 'z1s03', 'z1s03'], trait = null } = {}) {
  const rules = createRules(content);
  let state = newState(seed, content.table);
  state.storage = specs.map((sp, i) => ({ id: i + 1, sp, trait, skills: content.table.species[sp].skills.slice(0, 2) }));
  state.carry = state.storage.map(ind => ind.id);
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
  expect(shipped.table.traits[state.storage[0].trait]).toBeDefined();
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
  expect(enemyHit.value).toBeCloseTo(10 * 1.7 * 0.65 * 0.5, 5);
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
  expect(events).toEqual([{ type: 'record', kind: 'end', outcome: 'retreat', area: 'z1a1', step: 2, settled: 7, rate: 1 }]);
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
