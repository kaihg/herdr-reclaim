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
const searchOnly = load(t => { t.areas[0].encounters = 0; });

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
    t.areas[0] = { code: 'z1a1', steps: 1, level: 1, stat: 1, encounters: 1, species: ['z1s02'], size: [[enemies, 1]] };
    if (patch) patch(t);
  });
  const started = start(content, specs ? { specs } : undefined);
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

test('走完有限區域，最後一步不會重複發錢', () => {
  const rules = createRules(searchOnly);
  let state = rules.advance(newState(11, searchOnly.table), 'depart').state;
  const records = [];
  for (let i = 0; i < searchOnly.table.areas[0].steps * searchOnly.table.search.actions.length; i++) {
    const next = rules.advance(state, 'beat');
    records.push(...next.events.filter(e => e.type === 'record'));
    state = next.state;
  }
  expect(records.map(e => e.step)).toEqual(Array.from({ length: 15 }, (_, i) => i + 1));
  expect(state.run.gains).toBe(records.reduce((n, e) => n + e.amount, 0));
  expect(rules.advance(state, 'beat')).toEqual({ state, events: [] });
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
  expect(ratio).toBeCloseTo(0.65, 5);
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
    patch: t => { t.species.z1s03.role = 'sup'; t.species.z1s03.skills = ['heal', 'mend', 'haste']; },
    after: s => { s.run.team[2].hp = s.run.team[2].maxHp * 0.3; } });
  const first = rules.advance(state, 'beat');
  expect(first.events.some(e => e.effect === 'cover')).toBe(true);
  const later = ticks(rules, first.state, 12).events;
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
    t.species.z1s01.skills = ['sweep', 'heavy', 'combo'];
    t.areas[0] = { code: 'z1a1', steps: 1, level: 1, stat: 1, encounters: 1, species: ['z1s02'], size: [[3, 1]] };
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
    t.areas[0] = { code: 'z1a1', steps: 1, level: 1, stat: 1, encounters: 1, species: ['z1s02'], size: [[2, 1]] };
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
