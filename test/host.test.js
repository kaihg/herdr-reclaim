import { expect, test } from 'bun:test';
import { Expedition } from '../mod/herdr-delve/host.js';
import table from '../mod/herdr-delve/table.json';
import theme from '../mod/herdr-delve/theme.json';

const home = '/tmp/fake-home';
const save = `${home}/data/herdr-delve/save.json`;
const root = { address: 't1', status: 'working' };
const searchOnly = structuredClone(table);
for (const mix of searchOnly.composition) { mix.encounters = 0; mix.searches = 14; }

function sandbox(base = searchOnly) {
  const files = new Map(Object.entries({ table: base, theme }).map(([k, v]) => [`${home}/mods/herdr-delve/${k}.json`, JSON.stringify(v)]));
  const world = { time: 100, agents: [root], terminals: [], machines: [{ name: null, layout: 'ready' }], panes: [], writes: [] };
  const api = { appHome: () => home, now: () => world.time, seed: () => 42, prepareDirectory: async () => {},
    agents: () => world.agents, terminals: () => world.terminals, machines: () => world.machines, panes: () => world.panes,
    readTextFile: async p => files.get(p) ?? null,
    writeTextFile: async (p, text, expected) => {
      if ((files.get(p) ?? null) !== expected) throw new Error('stale snapshot');
      files.set(p, text); world.writes.push(p);
    },
  };
  async function open() {
    const host = new Expedition(api);
    await host.open((ms, tick) => { world.interval = ms; world.tick = tick; });
    return host;
  }
  return { files, world, open, tick: async (dt = world.interval) => { world.time += dt; await world.tick(); } };
}

test('介入、步末、關閉才存；當機從最後一步邊界重開，正常關閉保留步中', async () => {
  const s = sandbox(), h = await s.open();
  expect(h.state.run).toBeNull();
  await s.tick();
  expect(s.files.has(save)).toBe(false);
  await h.depart();
  expect(JSON.parse(s.files.get(save)).state.run.step).toBe(1);
  for (let i = 0; i < table.search.actions.length - 1; i++) await s.tick();
  expect(s.world.writes).toEqual([save]);
  await s.tick();
  const checkpoint = JSON.parse(s.files.get(save));
  expect(checkpoint.records.map(record => record.kind)).toEqual(['composition', 'search']);
  await s.tick();
  expect(h.state.run.action).toBe(1);
  const afterCrash = await s.open();
  expect(afterCrash.state.run).toEqual(checkpoint.state.run);
  await s.tick();
  await afterCrash.close();
  const reopened = await s.open();
  expect(reopened.state.run.action).toBe(1);
  expect(reopened.records).toEqual(checkpoint.records);
});

test('一個與八個工作終端同速；間隔 4 秒保留一拍，超過只重設基準', async () => {
  const s = sandbox(), h = await s.open();
  expect(s.world.interval).toBe(2000);
  await h.depart(); await s.tick();
  s.world.agents = Array.from({ length: 8 }, (_, i) => ({ address: `t${i}`, status: 'working' }));
  await s.tick(4000); expect(h.state.run.action).toBe(2);
  await s.tick(4001); await s.tick(60000); expect(h.state.run.action).toBe(2);
  await s.tick(); expect(h.state.run.action).toBe(3);
});

test('工作一停即凍結，畫面稍後歇息；恢復只做一個動作', async () => {
  const s = sandbox(), h = await s.open(); await h.depart(); await s.tick();
  const position = h.state;
  s.world.agents = [];
  await s.tick(); await s.tick(); expect(h.resting).toBe(false);
  await s.tick(); await s.tick(); expect(h.resting).toBe(true);
  expect(h.state).toBe(position);
  s.world.agents = [root]; await s.tick();
  expect(h.resting).toBe(false); expect(h.state.run.action).toBe(2);
});

const child = (address, parent, status = 'working', state = 'live') => ({ address, parent, status, state });
for (const [name, status, descendants, panes, count] of [
  ['blocked', 'blocked', [], [], 0], ['done', 'done', [], [], 0], ['idle', 'idle', [], [], 0], ['error', 'error', [], [], 0], ['無狀態', null, [], [], 0],
  ['隱藏孫代且位址重複', 'blocked', [child('t3', 't2'), child('t2', 't1', null), child('t3', 't2')], [], 1],
  ['無關或結束的終端', 'idle', [child('t3', 't4'), child('t2', 't1', 'working', 'exited')], [], 0],
  ['另有 pane 的終端', 'idle', [child('t2', 't1')], [{ terminal: 't2' }], 0],
]) test(`活動取樣：${name}`, async () => {
  const s = sandbox(), h = await s.open(); await h.depart();
  Object.assign(s.world, { agents: [{ ...root, status }], terminals: descendants, panes });
  await s.tick(); expect(h.state.run.action).toBe(count);
});

test('遠端斷線、未知都不計；連線中的遠端子孫可單獨帶動主角', async () => {
  const s = sandbox(), h = await s.open(); await h.depart();
  s.world.agents = [{ address: 'remote/t1', status: 'idle' }]; s.world.terminals = [child('remote/t2', 'remote/t1')];
  for (const layout of ['unavailable', 'loading', undefined, 'ready']) {
    s.world.machines = layout ? [{ name: 'remote', layout }] : [];
    await s.tick(); expect(h.state.run.action).toBe(layout === 'ready' ? 1 : 0);
  }
});

for (const [name, edit, path] of [
  ['未知欄位', t => t.areas[0].extra = 1, 'table.areas[0].extra'], ['缺欄位', t => delete t.search.base, 'table.search.base'],
  ['重複區域', t => t.areas.push(t.areas[0]), 'table.areas[4].code'], ['重複動作', t => t.actions.push(t.actions[0]), 'table.actions[4]'],
  ['懸空動作', t => t.search.actions[0] = 'other', 'table.search.actions[0]'], ['懸空區域', t => t.startArea = 'other', 'table.startArea'],
  ['未知戰鬥欄位', t => t.combat.extra = 1, 'table.combat.extra'], ['技能缺倍率', t => delete t.skills.heavy.power, 'table.skills.heavy.power'],
  ['物種懸空技能', t => t.species.z1s01.skills[0] = 'nope', 'table.species.z1s01.skills[0]'],
  ['隻數超過上限', t => t.areas[0].size[0][0] = 4, 'table.areas[0].size[0][0]'], ['懸空起始物種', t => t.starter.species = 'nope', 'table.starter.species'],
]) test(`壞內容表：${name}不啟動、不存檔`, async () => {
  const s = sandbox(), bad = structuredClone(table); edit(bad);
  s.files.set(`${home}/mods/herdr-delve/table.json`, JSON.stringify(bad));
  const h = await s.open(); expect(h.error).toContain(`內容表無法載入：${path}：`);
  expect(s.world.tick).toBeUndefined(); await h.close(); expect(s.world.writes).toEqual([]);
});

test('缺主題文字時沿用代號，不阻斷搜索', async () => {
  const s = sandbox(); s.files.set(`${home}/mods/herdr-delve/theme.json`, '{}');
  const h = await s.open(); await h.depart(); await s.tick();
  expect(h.content.text(h.state.run.area)).toBe(table.startArea);
  expect(h.content.text(h.action.code)).toBe(table.search.actions[0]);
});

test('遭遇在步末存檔；重開後保留勝場紀錄與目前動作', async () => {
  const combat = structuredClone(table);
  combat.stat.hp = 1;
  combat.stat.atk = 100;
  combat.combat.spread = 0;
  combat.areas[0] = { code: 'z1a1', steps: 2, level: 1, stat: 1, species: ['z1s02'], gatekeeper: 'z1g1', size: [[1, 1]] };
  const s = sandbox(combat), h = await s.open();
  await h.depart();
  for (let i = 0; i < 20 && !h.records.some(record => record.kind === 'win'); i++) await s.tick();
  expect(h.records.find(record => record.kind === 'win')).toBeDefined();
  expect(h.action).toMatchObject({ type: 'action', side: 'ally' });
  const saved = JSON.parse(s.files.get(save));
  expect(saved.records.find(record => record.kind === 'win')).toBeDefined();
  expect(saved.state.run.step).toBe(2);
  const reopened = await s.open();
  expect(reopened.records.find(record => record.kind === 'win')).toBeDefined();
  expect(reopened.action).toMatchObject({ type: 'action' });
});
