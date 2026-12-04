import { expect, test } from 'bun:test';
import { nearbyCells, routeStops, stopName } from '../mods/herdr-delve/route-progress.js';
import { cellTitle } from '../mods/herdr-delve/scene-results.js';

const cells = ['a', 'b', 'c', 'd', 'e'];
test('階梯以本局而非下一局為中心，分開判斷前線、既有解鎖與目前格', () => {
  const state = { cell: 'a', run: { cell: 'c' }, cleared: ['a'], unlocked: ['a', 'b', 'c'] };
  expect(nearbyCells(cells, state)).toEqual([
    { cell: 'a', cleared: true, frontier: false, current: false, locked: false },
    { cell: 'b', cleared: false, frontier: true, current: false, locked: false },
    { cell: 'c', cleared: false, frontier: false, current: true, locked: false },
    { cell: 'd', cleared: false, frontier: false, current: false, locked: true },
  ]);
});

test('階梯兩端不補額外格：起點是前線，全部通關的終點仍是前線', () => {
  const first = nearbyCells(cells, { cell: 'a', cleared: [], unlocked: ['a'] });
  expect(first.map(c => c.cell)).toEqual(['a', 'b']);
  expect(first[0]).toMatchObject({ current: true, frontier: true, cleared: false, locked: false });
  const last = nearbyCells(cells, { cell: 'e', cleared: cells, unlocked: cells });
  expect(last.map(c => c.cell)).toEqual(['c', 'd', 'e']);
  expect(last[2]).toMatchObject({ current: true, frontier: true, cleared: true, locked: false });
});

const areas = { z1a1: { gatekeeper: 'alpha' }, z2a1: { gatekeeper: 'gamma' }, z1a2: { gatekeeper: 'beta' } };
const run = { cell: 'z1:normal', areas: ['z1a2', 'z1a1'], areaIndex: 1 };
test('待發只預覽選定生態區；出發後依本局路線和內容表的守門者，不受下一局選區影響', () => {
  const state = { cell: 'z2:normal' };
  expect(routeStops(state, areas)).toEqual([
    { kind: 'camp', status: 'current' }, { kind: 'area', code: 'z2a1', status: 'ahead' }, { kind: 'gate', code: 'gamma', status: 'ahead' },
  ]);
  expect(routeStops({ ...state, run }, areas)).toEqual([
    { kind: 'camp', status: 'visited' }, { kind: 'area', code: 'z1a2', status: 'visited' }, { kind: 'gate', code: 'beta', status: 'visited' },
    { kind: 'area', code: 'z1a1', status: 'current' }, { kind: 'gate', code: 'alpha', status: 'ahead' },
  ]);
});

test('在區域尾步未開打仍在區域，開打標守門者，回營補給保留已走路段', () => {
  const markers = extra => routeStops({ run: { ...run, step: 15, ...extra } }, areas).map(s => s.status);
  expect(markers({ cur: null })).toEqual(['visited', 'visited', 'visited', 'current', 'ahead']);
  expect(markers({ cur: { units: [{ side: 'enemy', gatekeeper: true }] } })).toEqual(['visited', 'visited', 'visited', 'visited', 'current']);
  expect(markers({ supply: 2 })).toEqual(['current', 'visited', 'visited', 'visited', 'ahead']);
});

test('窄版可用主題短名；沒有短名保留全名，缺字回原代號而非 short 鍵', () => {
  const text = key => ({ alpha: '第一位守門者', 'short:alpha': '守門者甲', beta: '守門者乙', z1: '主城' })[key] || key;
  expect(stopName('alpha', text, true)).toBe('守門者甲');
  expect(stopName('alpha', text, false)).toBe('第一位守門者');
  expect(stopName('beta', text, true)).toBe('守門者乙');
  expect(stopName('gamma', text, true)).toBe('gamma');
  const game = { content: { text } };
  expect(cellTitle(game, 'z1:affix2', true)).toBe('詞綴層 2');
  expect(cellTitle(game, 'z1:affix2')).toBe('主城・詞綴層 2');
});
