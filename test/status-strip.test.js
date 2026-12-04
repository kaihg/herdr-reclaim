import { expect, test } from 'bun:test';
import { statusStrip } from '../mods/herdr-delve/status-strip.js';
import { statusMarkers } from '../mods/herdr-delve/status-message.js';
import theme from '../mods/herdr-delve/theme.json';

const content = { text: key => theme[key] ?? key };
const run = () => ({ areas: ['甲', '乙', '丙', '丁'], area: '乙' });

test('#120 區域格依本局路線填滿；縮窄先省略進度，抵達最後一區全滿', () => {
  const game = { state: { run: run() }, content };
  const wide = statusStrip(game, 365);
  expect([wide.filled, wide.segments]).toEqual([2, 4]);
  const narrow = statusStrip(game, 305);
  expect(narrow.sentence).toBe(wide.sentence);
  expect(narrow.segments).toBe(0);
  game.state.run.area = '丁';
  expect(statusStrip(game, 365).filled).toBe(4);
});

test('#120 長遭遇句先拿回進度空間，再短句保住敵名；等待與兩個標記互不取代', () => {
  const enemy = '守在荒廢城牆邊的古老石像';
  const area = '岩壁下面已經荒廢的迴廊深處';
  const game = { state: { run: { areas: [area, '乙', '丙', '丁'], area,
    cur: { kind: 'fight', units: [{ side: 'enemy', sp: enemy }] } }, stuck: { on: true }, farm: { on: true } }, content };
  const full = `${enemy}從${area}逼近`;
  const justFits = statusStrip(game, full.length * 14);
  expect(justFits.segments).toBe(0);
  expect(justFits.sentence).toBe(full);
  const short = statusStrip(game, 14 * (enemy.length + 1));
  expect(short.sentence).toBe(`遇${enemy}`);
  game.resting = true;
  expect(statusStrip(game, full.length * 14)).toMatchObject({ mode: 'rest', sentence: full, segments: 0 });
  expect(statusStrip(game, 14 * (enemy.length + 1)).sentence).toBe(`遇${enemy}`);
  game.pendingIntervention = 'reserveRetreat';
  expect(statusStrip(game, 180).sentence).toBe('⏳ 正在預約撤退…');
  expect(statusMarkers(game)).toBe('⚑ 卡關 ↻ 重刷');
});

test('#120 模式只隨隊伍切換；營地待出發與受阻都不顯示局中進度', () => {
  const game = { state: { run: run() }, content };
  expect(statusStrip(game, 365).mode).toBe('march');
  game.resting = true;
  const resting = statusStrip(game, 365);
  expect(resting.mode).toBe('rest');
  expect(resting.sentence).toBe('隊伍在乙歇息');
  game.state.run.cur = { kind: 'fight', units: [{ side: 'enemy', sp: '屠夫', gatekeeper: true }] };
  expect(statusStrip(game, 365)).toMatchObject({ mode: 'rest', sentence: '守門者屠夫擋住去路' });
  game.state.run = null;
  game.pendingIntervention = 'depart';
  const camp = statusStrip(game, 365);
  expect([camp.mode, camp.segments, camp.sentence]).toEqual(['camp', 0, '準備出發，等工作開始']);
  game.readOnly = true;
  expect(statusStrip(game, 365)).toEqual({ mode: null, segments: 0, filled: 0, sentence: theme.statusBlocked });
});
