import { expect, test } from 'bun:test';
import { newState, createRules } from '../mods/herdr-delve/rules.js';
import { Expedition } from '../mods/herdr-delve/host.js';
import { loadContent } from '../mods/herdr-delve/content.js';
import table from '../mods/herdr-delve/table.json';
import theme from '../mods/herdr-delve/theme.json';
import { blockedNarrative, gameScene, restMarker, statusMarkers, statusNarrative } from '../mods/herdr-delve/status-message.js';
import { feedbackAt, modifierUnlockHint } from '../mods/herdr-delve/camp-feedback.js';
import { carryOption } from '../mods/herdr-delve/camp-options.js';
import { sceneDetailsButton, scenePageCommand } from '../mods/herdr-delve/scene-info.js';
import { recordText, sceneMoments } from '../mods/herdr-delve/scene-results.js';
import { campPageCommand, campPreparation, campView, individualDetails, requestBatchRelease } from '../mods/herdr-delve/camp-view.js';
import { materialNeeds } from '../mods/herdr-delve/talent-view.js';
import { journalCommand, summaryCounts } from '../mods/herdr-delve/journal-reading.js';

const home = '/tmp/fake-home';
const save = `${home}/data/herdr-delve/save.json`;
const backup = `${save}.bak`;
const recordsPath = `${home}/data/herdr-delve/records.jsonl`;
const readRecords = files => (files.get(recordsPath) || '').split('\n').filter(Boolean).map(line => JSON.parse(line));
const root = { address: 't1', status: 'working' };
const searchOnly = structuredClone(table);
for (const mix of searchOnly.composition) { mix.encounters = 0; mix.searches = 14; }

function sandbox(base = searchOnly) {
  const files = new Map(Object.entries({ table: base, theme }).map(([k, v]) => [`${home}/mods/herdr-delve/${k}.json`, JSON.stringify(v)]));
  const world = { time: 100, agents: [root], terminals: [], machines: [{ name: null, layout: 'ready' }], panes: [], writes: [], badges: [], readFailures: new Set() };
  const runtimes = new Map();
  const api = { appHome: () => home, now: () => world.time, seed: () => 42, prepareDirectory: async () => {},
    runtime: directory => {
      if (!runtimes.has(directory)) runtimes.set(directory, { owner: null, queue: [], pending: null, state: null,
        action: null, records: null, error: null, version: 0, heartbeat: 0 });
      return runtimes.get(directory);
    },
    agents: () => world.agents, terminals: () => world.terminals, machines: () => world.machines, panes: () => world.panes,
    readTextFile: async p => { if (world.readFailures.has(p)) throw new Error('native read limit'); return files.get(p) ?? null; },
    readdir: async () => [], // This in-memory home has no artwork.
    writeTextFile: async (p, text, expected) => {
      if ((files.get(p) ?? null) !== expected) throw new Error('stale snapshot');
      files.set(p, text); world.writes.push(p);
    },
    setBadge: value => world.badges.push(value),
  };
  async function open() {
    const host = new Expedition(api);
    await host.open((ms, tick) => { world.interval = ms; world.tick = tick; });
    const depart = host.depart.bind(host);
    host.depart = async () => {
      if (!depart()) return false;
      world.time += world.interval;
      await world.tick();
      return true;
    };
    return host;
  }
  return { files, world, api, open, restart: () => runtimes.clear(),
    tick: async (dt = world.interval) => { world.time += dt; await world.tick(); } };
}

test('#111 接縫 B：捕捉當拍與下一拍皆有動作；同場捕捉另列、狀態列與紀錄不隨攻擊改變', async () => {
  const s = sandbox(table), rules = createRules(loadContent(table, theme));
  const departed = rules.advance(newState(42, table), 'depart').state;
  departed.run.plan[0] = 'fight';
  const state = rules.advance(departed, 'beat').state;
  state.captureRng = 0;
  state.run.cur.units.find(u => u.side === 'enemy').hp = 1;
  s.files.set(save, JSON.stringify({ state }));
  const game = await s.open();
  await s.tick();
  expect(sceneMoments(game).action).toBe(`捕捉成功：${theme.z1s02}`);
  const live = sceneMoments(game).live, status = statusNarrative(game);
  expect(live).toContain('加入隊伍');
  await s.tick();
  expect(sceneMoments(game).action).toBe(`${theme.z1s02} 擺出架勢。`);
  expect(sceneMoments(game).live).toBe(live);
  expect(statusNarrative(game)).toBe(status);
  expect(readRecords(s.files)).toEqual([]);
  s.world.agents = [];
  for (let i = 0; i < 4; i++) await s.tick();
  expect(sceneMoments(game).action).toBe('');
  expect([gameScene(game), restMarker(game), statusNarrative(game)]).toEqual([status, '☾ 歇息', status]);
});

test('#103 接縫 B：待發名單與地點來自下局，工作開始才離營，歇息仍可撤退', async () => {
  const s = sandbox(), h = await s.open();
  s.world.agents = [];
  expect([gameScene(h), campPreparation(h).party]).toEqual([`前往${theme[table.startArea]}`, theme[table.starter.species]]);
  h.intervene('depart'); await s.tick();
  expect(gameScene(h)).toBe('準備出發，等工作開始');
  s.world.agents = [root]; await s.tick();
  const scene = gameScene(h);
  s.world.agents = []; for (let i = 0; i < 4; i++) await s.tick();
  expect([gameScene(h), restMarker(h)]).toEqual([scene, '☾ 歇息']);
  h.intervene('retreat'); await s.tick(); expect(h.state.run).toBeNull();
});

test('#104 接縫 B：瀏覽與收合不改下局、前線或存檔；出發只在待發可用', async () => {
  const s = sandbox(), state = newState(104, table);
  state.cleared = ['z1:normal', 'z1:nightmare'];
  state.unlocked.push('z1:nightmare', 'z1:hell');
  state.cell = 'z1:nightmare';
  s.files.set(save, JSON.stringify({ state }));
  const h = await s.open(), view = { campPage: true, campSection: null };
  const before = s.files.get(save);
  const command = cmd => campPageCommand(view, `herdr-delve.${cmd}`);
  const prep = () => campPreparation(h);
  expect(prep()).toEqual({ destination: `${theme.z1}・${theme.nightmare}`, party: theme[table.starter.species], canDepart: true });
  command('selectCamp:next');
  command('toggleCampLadder'); command('selectLayer:normal');
  const browsing = campView(h.state, table, h.content.areas, view.campLayer);
  expect(browsing.rows[0]).toMatchObject({ cell: 'z1:normal', cleared: true, nextRun: false });
  expect(browsing.frontier).toBe('z1:hell');
  expect(prep().destination).toBe(`${theme.z1}・${theme.nightmare}`);
  command('toggleCampLadder');
  expect(view).toMatchObject({ fullLadder: false, campLayer: null });
  expect(s.files.get(save)).toBe(before);
  h.intervene('depart'); expect(prep().canDepart).toBe(false);
  await s.tick();
  expect(h.state.run.cell).toBe('z1:nightmare');
  expect(prep().canDepart).toBe(false);
});

test('#105 接縫 B：同種同分只展開指定個體的已知技能；取消批次不送出放生', async () => {
  const s = sandbox(), state = newState(105, table);
  state.storage = ['heavy', 'sweep'].map((skill, i) => ({
    ...state.storage[0], sp: 'z1s04', id: i + 1, skills: [skill],
  }));
  s.files.set(save, JSON.stringify({ state }));
  const h = await s.open(), before = s.files.get(save);
  const view = { campPage: true, campSection: 'storage' };
  const command = name => campPageCommand(view, `herdr-delve.${name}`);
  const details = () => h.state.storage.map(ind => individualDetails(h, ind, view));
  const score = Math.round(h.rules.score('z1s04', state.storage[0].trait, ['heavy']));
  expect(details()).toEqual([null, null]);
  command('toggleIndividual:1');
  expect(details()).toEqual([`評分 ${score}　技能：${theme['skill:heavy']}`, null]);
  command('toggleIndividual:2');
  expect(details()).toEqual([null, `評分 ${score}　技能：${theme['skill:sweep']}`]);
  command('toggleIndividual:2');
  expect(details()).toEqual([null, null]);
  const press = time => {
    if (!requestBatchRelease(view, time)) h.intervene('releaseBatch');
  };
  press(100); command('cancelBatchRelease'); press(101);
  await s.tick();
  expect(s.files.get(save)).toBe(before);
  press(102); await s.tick();
  expect(h.state.storage.map(ind => ind.id)).toEqual([1]);
  expect(h.state.currency).toBe(state.currency);
});

test('#103 接縫 B：多人帶出移除、購買升階及放生後，回饋仍對應原列', async () => {
  const s = sandbox(), state = newState(103, table);
  state.storage.push({ ...state.storage[0], id: 2 }); state.carry.push(2);
  state.talents.team = 1; state.currency = table.talents.supply[0].currency;
  s.files.set(save, JSON.stringify({ state }));
  const h = await s.open(), at = (row, success) => feedbackAt(h, row, s.world.time, success);
  for (const [input, row, pending, success] of [
    ['setCell:z1:normal', 'setCell:z1:normal', '選擇下一局格子', '已選為下一局'],
    ['setCarry:2', 'setCarry:1', '調整帶出', '已移出帶出'],
    ['keep:1', 'keep:1', '標記留著', '已標記留著'],
    ['release:1', 'release:1', '放生個體', '已放生'],
    ['buyTalent:supply', 'buyTalent:supply:0', '購買天賦', '已學會'],
  ]) {
    expect(h.intervene(input)).toBe(true);
    expect(at(row, success)).toBe(`⏳ 正在${pending}…`);
    await s.tick(); expect(at(row, success)).toBe(`✓ ${success}`);
    expect(at('buyTalent:supply:1', success)).toBe('');
  }
  const before = JSON.stringify(h.state);
  h.intervene('release:2'); await s.tick();
  expect(at('release:2')).toBe('✕ 這隻已選為下一局帶出，不能放生。');
  expect(JSON.stringify(h.state)).toBe(before); await s.tick(4000);
  expect(at('release:2')).toBe('');
  expect(JSON.parse(s.files.get(save)).state).toEqual(JSON.parse(before));
});

test('#127 接縫 B：帶出已滿只回覆按下的候選個體，退去回饋後可移出再帶另一隻', async () => {
  const s = sandbox(), state = newState(127, table);
  state.storage.push({ ...state.storage[0], id: 2 }, { ...state.storage[0], id: 3 }, { ...state.storage[0], id: 4 });
  state.talents.team = 1;
  state.carry = [1, 2];
  s.files.set(save, JSON.stringify({ state }));
  const h = await s.open(), before = s.files.get(save);
  const option = id => carryOption(h.state.carry.includes(id), h.state.carry.length, 2);
  const at = id => feedbackAt(h, `setCarry:${id}`, s.world.time, '已加入帶出', option(id).reason);
  expect(option(4)).toMatchObject({ label: '加入帶出（已滿）', note: '' });
  expect(h.intervene('setCarry:1,2,4')).toBe(true);
  expect(at(4)).toBe('⏳ 正在調整帶出…');
  expect(at(3)).toBe('');
  await s.tick();
  expect(at(4)).toBe('✕ 帶出已滿，先移出一隻。');
  expect(at(3)).toBe('');
  expect(s.files.get(save)).toBe(before);
  await s.tick(); await s.tick();
  expect(at(4)).toBe('');
  h.intervene('setCarry:1'); await s.tick();
  expect(option(1).reason).toContain('至少留一隻');
  expect(option(3)).toEqual({ label: '加入帶出' });
  h.intervene('setCarry:1,3'); await s.tick();
  expect(at(3)).toBe('✓ 已加入帶出');
  expect(at(4)).toBe('');
  expect(JSON.parse(s.files.get(save)).state.carry).toEqual([1, 3]);
  await h.close();
});

test('#103 接縫 B：兩檔損毀、版本不相容與備份讀取失敗分別提供下一步，原檔未改', async () => {
  for (const scenario of ['corrupt', 'version', 'backup']) {
    const s = sandbox(), state = newState(103, table);
    if (scenario === 'version') state.rules++;
    const primary = scenario === 'corrupt' ? 'broken primary' : JSON.stringify({ state });
    s.files.set(save, primary); s.files.set(backup, 'broken backup');
    if (scenario === 'backup') s.world.readFailures.add(backup);
    const h = await s.open();
    expect(blockedNarrative(h)).toBe(scenario === 'corrupt' ? '無法讀取冒險存檔。這次沒有覆寫原檔。請先保留原檔與備份，再請協助檢查。' : scenario === 'version' ? '可以查看進度，目前不能繼續冒險。請使用支援此存檔的新版。' : '無法存取備份，目前不寫入進度。請保留兩份檔案並檢查讀取權限。');
    expect(statusNarrative(h)).toBe('冒險暫時無法開啟 ›');
    if (scenario !== 'corrupt') expect(gameScene(h)).toBe('存檔中的隊伍在營地。');
    expect(h.intervene('depart')).toBe(false); await h.close();
    expect(s.files.get(save)).toBe(primary); expect(s.files.get(backup)).toBe('broken backup');
  }
});

test('#101 接縫 B：按鈕與宿主命令交替展開、收合同一份細帳，不寫入存檔', async () => {
  const s = sandbox();
  const game = await s.open();
  await game.depart();
  const saved = s.files.get(save), writes = s.world.writes.length;
  const view = { part: 'game', game };
  const receive = command => scenePageCommand(view, command);
  const control = () => sceneDetailsButton(view, (command, label) => ({ label, click: () => receive(command) }));
  expect(control().label).toBe('路線與詳細資料 ›');
  control().click();
  expect(control().label).toBe('收合詳細資料');
  expect(receive('toggleDetails')).toBe(true);
  expect(control().label).toBe('路線與詳細資料 ›');
  receive('toggleDetails');
  expect(control().label).toBe('收合詳細資料');
  control().click();
  expect(control().label).toBe('路線與詳細資料 ›');
  for (const hidden of [{ part: 'status' }, { campPage: true }, { journal: { section: 'dex' } }]) {
    const other = { ...view, ...hidden };
    scenePageCommand(other, 'toggleDetails');
    expect(other.sceneDetails).toBe(false);
  }
  expect(game.pendingIntervention).toBeFalsy();
  expect(s.world.writes).toHaveLength(writes);
  expect(s.files.get(save)).toBe(saved);
});

test('#100 接縫 B：提示消除不蓋過營地或標記；待出發直到工作開始才換幕', async () => {
  const s = sandbox();
  const state = newState(42, table);
  state.hintUnseen = true;
  state.stuck = { ...state.stuck, on: true };
  s.files.set(save, JSON.stringify({ state }));
  s.world.agents = [];
  const game = await s.open();
  const camp = statusNarrative(game);
  expect(game.intervene('hintSeen')).toBe(true);
  expect(statusNarrative(game)).toBe(camp);
  await s.tick();
  expect(game.state.hintUnseen).toBe(false);
  expect(statusMarkers(game)).toBe('⚑ 卡關');
  expect(game.intervene('depart')).toBe(true);
  await s.tick();
  expect(statusNarrative(game)).toBe('準備出發，等工作開始');
  s.world.agents = [root];
  await s.tick();
  expect(statusNarrative(game)).toBe(`${theme.hero}提燈走進${theme[table.startArea]}`);
});

test('#100 接縫 B：內容表損壞仍用主題摘要；主題也缺字時保留代號', async () => {
  for (const [pack, expected] of [[{ statusBlocked: '翻不開這本書 ›' }, '翻不開這本書 ›'], [{}, 'statusBlocked']]) {
    const s = sandbox();
    s.files.set(`${home}/mods/herdr-delve/table.json`, '{');
    s.files.set(`${home}/mods/herdr-delve/theme.json`, JSON.stringify(pack));
    const game = await s.open();
    expect(game.error).toContain('table');
    expect(statusNarrative(game)).toBe(expected);
  }
});

test('#91 接縫 B：替換 mod 後讀到新版主題，仍從原本的局與紀錄接續', async () => {
  const s = sandbox();
  const first = await s.open();
  await first.depart();
  for (let i = 0; i < table.search.actions.length; i++) await s.tick();
  await first.close();
  const previous = JSON.parse(s.files.get(save)).state;
  const records = readRecords(s.files);
  expect(records.some(row => row.kind === 'search')).toBe(true);

  // 宿主卸載舊 copy，再從相同的 mods 路徑載入新版本；data 不動。
  s.restart();
  s.files.set(`${home}/mods/herdr-delve/theme.json`, JSON.stringify({
    ...theme, [previous.run.area]: '更新後的區域名',
  }));
  const updated = await s.open();
  expect(updated.content.text(updated.state.run.area)).toBe('更新後的區域名');
  expect(updated.state).toEqual(previous);
  expect(updated.records).toEqual(records);
  await s.tick();
  expect(updated.state.run.action).not.toBe(previous.run.action);
});

test.each([2, 3])('#96 接縫 B：讀取舊存檔的第 %i 階尋常特質，帶出仍用原倍率', async tier => {
  const s = sandbox(), old = newState(42, table);
  Object.assign(old.storage[0], { trait: 'tough', traitTier: tier });
  s.files.set(save, JSON.stringify({ state: old, action: null }));
  const host = await s.open();
  expect(host.state.storage[0]).toEqual(old.storage[0]);
  await host.depart();
  expect(host.state.run.team[0].maxHp).toBeCloseTo(50.4, 10);
});

test('介入、步末、關閉才存；當機從最後一步邊界重開，正常關閉保留步中', async () => {
  const s = sandbox(), h = await s.open();
  expect(h.state.run).toBeNull();
  await s.tick();
  expect(s.files.has(save)).toBe(false);
  await h.depart();
  expect(JSON.parse(s.files.get(save)).state.run.step).toBe(1);
  for (let i = 0; i < table.search.actions.length - 1; i++) await s.tick();
  expect(s.world.writes).toContain(recordsPath);
  await s.tick();
  expect(s.files.has(backup)).toBe(true);
  const checkpoint = JSON.parse(s.files.get(save));
  expect(readRecords(s.files).map(record => record.kind)).toEqual(['composition', 'search']);
  await s.tick();
  expect(h.state.run.action).toBe(1);
  s.restart();
  const afterCrash = await s.open();
  expect(afterCrash.state.run).toEqual(checkpoint.state.run);
  await s.tick();
  await afterCrash.close();
  s.restart();
  const reopened = await s.open();
  expect(reopened.records).toEqual(readRecords(s.files));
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

test('#124 接縫 B：最後一份工作停止滿五秒，兩份畫面各自重繪，不等待下一拍或推進器交接', async () => {
  const s = sandbox(), status = await s.open(), page = new Expedition(s.api);
  await page.open(() => {});
  await status.depart(); await s.tick(); await page.tick();
  const position = status.state.run;
  const views = [status, page].map((game, i) => {
    let pending;
    const draw = i ? () => [gameScene(game), restMarker(game)] : () => statusNarrative(game);
    const view = { text: draw(), paints: 0 };
    view.liveChange = () => game.observeRest((ms, change) => {
      pending = { at: s.world.time + ms, change };
      return { cancel: () => { pending = null; } };
    });
    view.flush = () => {
      if (pending && pending.at <= s.world.time) {
        const { change } = pending; pending = null;
        if (change()) { view.text = draw(); view.paints++; }
      }
    };
    return view;
  });
  const scene = views[1].text[0];
  const sample = () => views.forEach(v => v.liveChange());
  const flush = () => views.forEach(v => v.flush());
  s.world.agents = [{ ...root, status: 'done' }];
  sample();
  s.world.time += 4000; s.world.agents = [root]; sample();
  s.world.time += 1200; flush(); // 上次停止的期限不應把剛恢復的行進蓋掉。
  expect(views.map(v => v.paints)).toEqual([0, 0]);
  s.world.agents = [{ ...root, status: 'done' }]; sample();
  s.world.time += 2400; sample();
  s.world.time += 2599; flush();
  expect(views.map(v => v.paints)).toEqual([0, 0]);
  s.world.time++; flush();
  expect(views.map(v => v.paints)).toEqual([1, 1]);
  expect(views[0].text).toContain('歇息');
  expect(views[1].text).toEqual([scene, '☾ 歇息']);
  expect(status.state.run).toBe(position);
  expect(page.state.run).toBe(position);
});

test('#124 接縫 B：兩份畫面錯開取得同一停工回報時，以最後一份工作的回報時間重繪，復工後重新計時', async () => {
  const s = sandbox();
  async function view(narrative) {
    const v = { agents: [root], paints: 0 };
    const host = new Expedition({ ...s.api, agents: () => v.agents });
    let wake;
    const after = (ms, change) => {
      wake = { at: s.world.time + ms, change };
      return { cancel: () => { wake = null; } };
    };
    v.render = () => { host.observeRest(after); v.text = narrative(host); };
    await host.open((ms, tick) => { v.beat = async () => { if (await tick(after)) v.render(); }; });
    v.flush = () => {
      if (wake && wake.at <= s.world.time) {
        const { change } = wake; wake = null;
        if (change()) { v.paints++; v.render(); }
      }
    };
    v.host = host;
    return v;
  }
  const owner = await view(statusNarrative), follower = await view(game => [gameScene(game), restMarker(game)].join(' '));
  owner.host.depart(); s.world.time += 2000; await owner.beat(); await follower.beat();
  const displays = [owner, follower];
  const scene = gameScene(follower.host);
  for (let cycle = 1; cycle <= 2; cycle++) {
    for (const v of displays) { v.agents = [root, { ...root, address: 't2' }]; v.render(); }
    expect(displays.every(v => !v.text.includes('歇息'))).toBe(true);
    const stop = s.world.time + 1000;
    const idle = [{ ...root, status: 'done', since: stop - 500 }, { address: 't2', status: 'idle', since: stop }];
    // Owner 先在拍上收到回報；follower 稍後才有 render，或只有自己的拍。
    s.world.time = stop + 2200; owner.agents = idle; await owner.beat();
    s.world.time = stop + 3030; follower.agents = idle;
    if (cycle === 1) follower.render(); else await follower.beat();
    s.world.time = stop + 4999; displays.forEach(v => v.flush());
    expect(displays.map(v => v.paints)).toEqual([cycle - 1, cycle - 1]);
    s.world.time++; displays.forEach(v => v.flush());
    expect(displays.map(v => v.paints)).toEqual([cycle, cycle]);
    expect(owner.text).toContain('歇息');
    expect(follower.text).toBe(`${scene} ☾ 歇息`);
  }
});

test('#124 接縫 B：工作終端消失時，不借用其他終端舊的停止時間提前歇息', async () => {
  const s = sandbox();
  s.world.time = 100000;
  const h = await s.open();
  await h.depart();
  s.world.agents = [root, { address: 't2', status: 'working' }];
  await s.tick();
  s.world.agents = [{ ...root, status: 'idle', since: s.world.time - 10000 }];
  await s.tick();
  expect(restMarker(h)).toBe('');
  s.world.time += 4999; h.observeRest();
  expect(restMarker(h)).toBe('');
  s.world.time++; h.observeRest();
  expect(restMarker(h)).toBe('☾ 歇息');
});

test('#130 接縫 B：工作中新掛載顯示行進；最後停工的期限也適用於途中及歇息後掛載的畫面', async () => {
  const s = sandbox(), owner = await s.open();
  await owner.depart();
  async function mount() {
    const copy = new Expedition(s.api);
    await copy.open(() => {});
    copy.observeRest();
    return copy;
  }
  const moving = await mount();
  expect(moving.resting).toBe(false);
  const stop = s.world.time + 100;
  s.world.agents = [{ ...root, status: 'done', since: stop }];
  s.world.time = stop + 4000;
  // 新畫面是第一個讀到停工回報的 copy，不能再等完整五秒。
  const during = await mount();
  const views = [owner, moving, during];
  s.world.time = stop + 4999;
  for (const copy of views) { copy.observeRest(); expect(copy.resting).toBe(false); }
  s.world.time++;
  for (const copy of views) { copy.observeRest(); expect(copy.resting).toBe(true); }
  await owner.close();
  expect((await mount()).resting).toBe(true);
  s.world.agents = [root]; // 既有 copy 尚未再取樣，新畫面仍須優先採用當下的工作。
  expect((await mount()).resting).toBe(false);
});

test('#130 接縫 B：從未工作時冷啟動，不以無關 agent 的舊時間跳過五秒', async () => {
  const s = sandbox(), state = createRules(loadContent(table, theme)).advance(newState(42, table), 'depart').state;
  s.files.set(save, JSON.stringify({ state }));
  s.world.time = 100000;
  s.world.agents = [{ ...root, status: 'idle', since: 100 }];
  const copy = await s.open();
  copy.observeRest(); expect(copy.resting).toBe(false);
  s.world.time += 4999; copy.observeRest(); expect(copy.resting).toBe(false);
  s.world.time++; copy.observeRest(); expect(copy.resting).toBe(true);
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
  for (const mix of combat.composition) { mix.encounters = 1; mix.searches = 0; }
  const s = sandbox(combat), h = await s.open();
  await h.depart();
  for (let i = 0; i < 20 && !h.records.some(record => record.kind === 'win'); i++) await s.tick();
  expect(h.records.find(record => record.kind === 'win')).toBeDefined();
  expect(h.action).toMatchObject({ type: 'action', side: 'ally' });
  expect(readRecords(s.files).find(record => record.kind === 'win')).toBeDefined();
  const saved = JSON.parse(s.files.get(save));
  expect(saved.state.run.step).toBe(2);
  s.restart();
  const reopened = await s.open();
  expect(reopened.records.find(record => record.kind === 'win')).toBeDefined();
  expect(reopened.action).toMatchObject({ type: 'action' });
});
test('存檔與紀錄分檔；主檔損壞時由備份復原並記錄原因', async () => {
  const s = sandbox(), h = await s.open();
  await h.depart();
  for (let i = 0; i < 20 && !s.files.has(backup); i++) await s.tick();
  expect(s.files.has(backup)).toBe(true);
  expect(JSON.parse(s.files.get(save)).records).toBeUndefined();
  s.files.set(save, '{broken');
  s.restart();
  const recovered = await s.open();
  expect(recovered.error).toBeNull();
  expect(recovered.state.run).toEqual(JSON.parse(s.files.get(backup)).state.run);
  expect(recovered.records.at(-1).message).toContain(`主檔損壞，已改讀備份：${save}`);
  expect(readRecords(s.files).at(-1).kind).toBe('recovery');
});

test('主檔與備份都損壞時停下且不改寫任何檔案', async () => {
  const s = sandbox();
  s.files.set(save, '{invalid-primary');
  s.files.set(backup, '{invalid-backup');
  const before = [...s.files];
  const h = await s.open();
  expect(h.error).toContain(save);
  expect(h.error).toContain(backup);
  expect(s.world.tick).toBeUndefined();
  expect([...s.files]).toEqual(before);
  await h.depart();
  expect([...s.files]).toEqual(before);
});

test('寫入超過 512 KiB 會拒絕且保留原存檔', async () => {
  const s = sandbox(), h = await s.open();
  await h.depart();
  const previous = s.files.get(save);
  h.state.padding = 'x'.repeat(512 * 1024);
  await h.save();
  expect(h.error).toContain('超過 512 KiB');
  expect(s.files.get(save)).toBe(previous);
});

test('讀取超過 1 MiB 的存檔時停止且不覆寫', async () => {
  const s = sandbox(), oversized = 'x'.repeat(1024 * 1024 + 1);
  s.files.set(save, oversized);
  const h = await s.open();
  expect(h.error).toContain('1 MiB');
  expect(s.files.get(save)).toBe(oversized);
  expect(s.world.tick).toBeUndefined();
});

test('紀錄超過 512 KiB 時拒絕新增並停止推進', async () => {
  const s = sandbox();
  const existing = `${JSON.stringify({ type: 'record', kind: 'old' })}\n`.repeat(30000);
  s.files.set(recordsPath, existing);
  const h = await s.open();
  await h.depart();
  expect(h.error).toContain('紀錄超過 512 KiB');
  expect(s.files.get(recordsPath)).toBe(existing);
  expect(JSON.parse(s.files.get(save)).pendingRecords).toHaveLength(1);
});

test('規則改版保留永久資料、本局全額結算並停在營地', async () => {
  const s = sandbox();
  const old = { state: { rules: 1, currency: 12, storage: [{ id: 8 }], carry: [8], run: { gains: 34 } }, records: [], action: null };
  s.files.set(save, JSON.stringify(old));
  const h = await s.open();
  expect(h.state.rules).toBe(3);
  expect(h.state.currency).toBe(46);
  expect(h.state.storage).toEqual([{ id: 8 }]);
  expect(h.state.carry).toEqual([8]);
  expect(h.state.run).toBeNull();
  expect(readRecords(s.files).at(-1).message).toBe('規則已更新，本局以撤退結算');
});

test('較新版存檔只讀，介入不推進也不寫入', async () => {
  const s = sandbox();
  s.files.set(save, '{broken');
  s.files.set(backup, JSON.stringify({ state: { rules: 4, currency: 90, run: null }, action: null }));
  const h = await s.open();
  expect(h.readOnly).toBe(true);
  const before = [...s.files];
  await h.depart();
  expect(await h.tick()).toBe(false);
  await h.close();
  expect([...s.files]).toEqual(before);
});

test('不同 app home 使用各自的存檔', async () => {
  const s = sandbox(), h = await s.open();
  const source = `${home}/mods/herdr-delve/`;
  for (const [path, text] of s.files) if (path.startsWith(source)) {
    s.files.set(`/tmp/other-fake-home/mods/herdr-delve/${path.slice(source.length)}`, text);
  }
  const api = h.api;
  api.appHome = () => '/tmp/other-fake-home';
  const other = new Expedition(api);
  await other.open((ms, tick) => { s.world.interval = ms; s.world.tick = tick; });
  expect(other.error).toBeNull();
  expect(other.depart()).toBe(true);
  await s.tick();
  expect(s.files.has(`${home}/data/herdr-delve/save.json`)).toBe(false);
  expect(s.files.has('/tmp/other-fake-home/data/herdr-delve/save.json')).toBe(true);
});

test('待寫紀錄在兩種當機點恢復，且不重複附加', async () => {
  const s = sandbox(), h = await s.open();
  await h.depart();
  const saved = JSON.parse(s.files.get(save));
  const first = readRecords(s.files);
  saved.pendingRecords = first;
  s.files.set(save, JSON.stringify(saved));
  s.files.delete(recordsPath);

  s.restart();
  const beforeLog = await s.open();
  expect(readRecords(s.files)).toHaveLength(1);
  expect(JSON.parse(s.files.get(save)).pendingRecords).toBeUndefined();

  const pendingSave = JSON.parse(s.files.get(save));
  pendingSave.pendingRecords = readRecords(s.files);
  s.files.set(save, JSON.stringify(pendingSave));
  const logBefore = s.files.get(recordsPath);
  s.restart();
  const afterLog = await s.open();
  expect(s.files.get(recordsPath)).toBe(logBefore);
  expect(afterLog.records).toHaveLength(1);
  expect(JSON.parse(s.files.get(save)).pendingRecords).toBeUndefined();
});

test('關閉與進行中的存檔序列化；推進器交接等到 close 完成', async () => {
  const s = sandbox(), h = await s.open();
  await h.depart();
  const follower = new Expedition(s.api);
  await follower.open(() => {});
  const write = h.api.writeTextFile;
  let release;
  let first = true;
  const gate = new Promise(resolve => { release = resolve; });
  h.api.writeTextFile = async (...args) => {
    if (first) { first = false; await gate; }
    return write(...args);
  };
  h.state.currency = 100;
  const checkpoint = h.save();
  h.state.currency = 200;
  const closing = h.close();
  s.world.time += s.world.interval;
  expect(await follower.tick()).toBe(false);
  release();
  await Promise.all([checkpoint, closing]);
  expect(JSON.parse(s.files.get(save)).state.currency).toBe(200);
  expect(h.error).toBeNull();
});

test('原生讀取失敗時改讀可用備份', async () => {
  const s = sandbox(), primary = 'x'.repeat(1024 * 1024 + 10);
  const backupText = JSON.stringify({ state: { rules: 3, currency: 55, storage: [], carry: [], run: null }, action: null });
  s.files.set(save, primary);
  s.files.set(backup, backupText);
  s.world.readFailures.add(save);
  const h = await s.open();
  expect(h.state.currency).toBe(55);
  expect(h.readOnly).toBe(true);
  expect(h.readOnlyMessage).toContain(save);
  expect(h.error).toBeNull();
  expect(s.files.get(save)).toBe(primary);
  expect(s.files.get(backup)).toBe(backupText);
  expect(readRecords(s.files).at(-1).kind).toBe('recovery');
  expect(s.world.writes).toEqual([recordsPath]);
});

test('初始化未完成即 close 時不覆寫待復原的主檔與唯一有效備份', async () => {
  const s = sandbox();
  const primary = '{corrupt';
  const backupText = JSON.stringify({ state: { rules: 3, currency: 10, storage: [], carry: [], run: null }, action: null });
  s.files.set(save, primary);
  s.files.set(backup, backupText);
  let signalStarted, releaseRead;
  const started = new Promise(resolve => { signalStarted = resolve; });
  const held = new Promise(resolve => { releaseRead = resolve; });
  const read = s.api.readTextFile;
  s.api.readTextFile = async path => {
    if (path === recordsPath) { signalStarted(); await held; }
    return read(path);
  };
  const h = new Expedition(s.api);
  const opening = h.open((ms, tick) => { s.world.interval = ms; s.world.tick = tick; });
  await started;
  await h.close();
  releaseRead();
  await opening;
  expect(s.files.get(save)).toBe(primary);
  expect(s.files.get(backup)).toBe(backupText);
  expect(s.world.tick).toBeUndefined();
});

test('備份無法讀取時保護有效主檔並唯讀', async () => {
  const s = sandbox();
  const primary = JSON.stringify({ state: { rules: 3, currency: 21, storage: [], carry: [], run: null }, action: null });
  const backupText = 'unreadable';
  s.files.set(save, primary);
  s.files.set(backup, backupText);
  s.world.readFailures.add(backup);
  const h = await s.open();
  expect(h.state.currency).toBe(21);
  expect(h.readOnly).toBe(true);
  expect(h.readOnlyMessage).toContain(backup);
  await h.depart();
  await h.close();
  expect(s.files.get(save)).toBe(primary);
  expect(s.files.get(backup)).toBe(backupText);
  expect(s.world.writes).toEqual([]);
});

test('歇息時撤退仍由佇列受理；出發保留到下一次行進拍才套用', async () => {
  const s = sandbox(), h = await s.open();
  s.world.agents = [];
  expect(h.intervene('depart')).toBe(true);
  expect(h.state.run).toBeNull();
  await s.tick();
  expect(h.state.run).toBeNull();
  s.world.agents = [root];
  await s.tick();
  expect(h.state.run).not.toBeNull();
  s.world.agents = [];
  expect(h.intervene('retreat')).toBe(true);
  expect(h.intervene('retreat')).toBe(false);
  expect(h.pendingIntervention).toBe('retreat');
  await s.tick();
  expect(h.state.run).toBeNull();
  expect(h.state.currency).toBe(0);
  expect(h.pendingIntervention).toBeNull();
});

test('#110 接縫 B：另一頁按出發後，沒有工作時狀態列也會更新一次，不提前出發', async () => {
  const s = sandbox(), status = await s.open();
  const page = new Expedition(s.api);
  await page.open(() => {});
  s.world.agents = [];
  let displayed = statusNarrative(status);
  const repaint = async () => {
    s.world.time += s.world.interval;
    if (await status.tick()) displayed = statusNarrative(status);
  };
  expect(page.intervene('depart')).toBe(true);
  await repaint();
  expect(displayed).toBe('準備出發，等工作開始');
  s.world.time += s.world.interval;
  expect(await status.tick()).toBe(false);
  expect(status.state.run).toBeNull();
  s.world.agents = [root];
  await repaint();
  expect(status.state.run).not.toBeNull();
  expect(displayed).not.toBe('準備出發，等工作開始');
});

test('不同 copy 的介入進入共享佇列，只有推進器在下一拍套用', async () => {
  const s = sandbox(), leader = await s.open();
  await leader.depart();
  const follower = new Expedition(s.api);
  await follower.open(() => {});
  expect(follower.intervene('retreat')).toBe(true);
  expect(leader.state.run).not.toBeNull();
  s.world.time += s.world.interval;
  await leader.tick();
  expect(leader.state.run).toBeNull();
  expect(leader.state.currency).toBe(0);
  await follower.tick();
  expect(follower.state.run).toBeNull();
});
test('鎖定操作經共享介入佇列套用並存檔', async () => {
  const s = sandbox(), h = await s.open();
  await h.depart();
  expect(h.state.run.team[0].locked).toBe(true);
  expect(h.intervene('lock:1')).toBe(true);
  expect(h.pendingIntervention).toBe('lock:1');
  await s.tick();
  expect(h.state.run.team[0].locked).toBe(false);
  expect(h.pendingIntervention).toBeNull();
  expect(JSON.parse(s.files.get(save)).state.run.team[0].locked).toBe(false);
  const target = theme[table.starter.species];
  expect(sceneMoments(h).action).toBe(theme.unlock.replace('{target}', target));
  h.intervene('lock:1'); await s.tick();
  expect(sceneMoments(h).action).toBe(theme.lock.replace('{target}', target));
});
test('#129 接縫 B：局中營地回饋留在操作列，不覆蓋搜索動作或存檔', async () => {
  const s = sandbox(), state = newState(129, table);
  state.unlocked.push('z1:nightmare');
  state.cleared.push('z1:normal');
  state.currency = table.talents.supply[0].currency;
  state.storage.push({ ...state.storage[0], id: 2 }, { ...state.storage[0], id: 3 });
  s.files.set(save, JSON.stringify({ state }));
  const h = await s.open();
  await h.depart(); await s.tick();
  const search = sceneMoments(h).action, action = h.action;
  expect(search).toBe(theme.survey.replace('{hero}', theme.hero));
  for (const [input, row] of [
    ['setCell:z1:nightmare', 'setCell:z1:nightmare'],
    ['setMods:noScroll', 'setMods:noScroll'],
    ['setCarry:2', 'setCarry:2'],
    ['keep:1', 'keep:1'], ['keep:1', 'keep:1'],
    ['release:1', 'release:1'], ['releaseBatch', 'releaseBatch'],
    ['buyTalent:supply', 'buyTalent:supply:0'],
  ]) {
    expect(h.intervene(input)).toBe(true);
    expect(h.runtime.campReceipt).toMatchObject({ row, phase: 'pending' });
    await s.tick();
    expect(h.runtime.campReceipt).toMatchObject({ row, phase: 'success' });
    expect(sceneMoments(h).action).toBe(search);
    expect(JSON.parse(s.files.get(save)).action).toEqual(action);
  }
  h.intervene('release:2'); await s.tick();
  expect(feedbackAt(h, 'release:2', s.world.time)).toContain('不能放生');
  expect(sceneMoments(h).action).toBe(search);
  await s.tick();
  expect(h.action.code).toBe(table.search.actions[1]);
});

test('接縫 B：營地格子選擇排隊，套用後只修改下一局配置', async () => {
  const s = sandbox(), h = await s.open();
  h.state.unlocked.push('z1:nightmare');
  await h.depart();
  const currentCell = h.state.run.cell;
  expect(h.intervene('setCell:z1:nightmare')).toBe(true);
  expect(h.pendingIntervention).toBe('setCell:z1:nightmare');
  await s.tick();
  expect(h.state.run.cell).toBe(currentCell);
  expect(h.state.cell).toBe('z1:nightmare');
  expect(h.state.run.campChanged).toBe(true);
  expect(JSON.parse(s.files.get(save)).state.cell).toBe('z1:nightmare');
  expect(h.intervene('retreat')).toBe(true);
  await s.tick();
  expect(h.state.run).toBeNull();
  expect(await h.depart()).toBe(true);
  expect(h.state.run.cell).toBe('z1:nightmare');
  await h.close();
});

test('#131 接縫 B：預約撤退後才回看本局格子，拒絕仍留在原列且不退回規則長句', async () => {
  const s = sandbox(), h = await s.open();
  await h.depart();
  const run = h.state.run, row = `setCell:${run.cell}`;
  run.pendingRetreat = true;
  run.step = h.content.areas[run.area].steps;
  expect(h.intervene(row)).toBe(true);
  expect(statusNarrative(h)).toBe('⏳ 正在選擇下一局格子…');
  await s.tick();
  expect(feedbackAt(h, row, s.world.time)).toBe('✕ 這是本局的格子。');
  await s.tick(); // The next beat applies the booked retreat before the receipt expires.
  expect(h.state.run).toBeNull();
  const reopened = await s.open();
  expect(feedbackAt(reopened, row, s.world.time)).toBe('✕ 這是本局的格子。');
  expect(feedbackAt(reopened, 'setCell:z1:nightmare', s.world.time)).toBe('');
  await s.tick(4000);
  expect(feedbackAt(reopened, row, s.world.time)).toBe('');
  await reopened.close(); await h.close();
});

test('#131 接縫 B：未開放的修飾即時回覆具名條件；通關後同一命令可套用', async () => {
  const s = sandbox(), h = await s.open(), row = 'setMods:noScroll';
  const before = s.files.get(save);
  const hint = modifierUnlockHint(h.state, h);
  expect(hint).toBe(`通關「${theme.z1}・${theme.normal}」後開放`);
  expect(h.intervene(row)).toBe(true);
  expect(feedbackAt(h, row, s.world.time)).toBe(`✕ ${hint}`);
  expect(h.pendingIntervention).toBeNull();
  expect(s.files.get(save)).toBe(before);
  h.state.cleared.push(h.state.cell);
  expect(modifierUnlockHint(h.state, h)).toBe('');
  expect(feedbackAt(h, row, s.world.time)).toBe(`✕ ${hint}`);
  expect(h.intervene(row)).toBe(true); await s.tick();
  expect(h.state.modifiers).toEqual(['noScroll']);
  expect(feedbackAt(h, row, s.world.time, '已選擇無回城卷')).toBe('✓ 已選擇無回城卷');
  await h.close();
});

test('接縫 B：被拒的未解鎖格顯示原因並在四秒後清除', async () => {
  const s = sandbox(), h = await s.open();
  expect(h.intervene('setCell:z1:nightmare')).toBe(true);
  await s.tick();
  expect(h.state.cell).toBe('z1:normal');
  expect(h.rejection).toMatchObject({ what: 'z1:nightmare' });
  expect(h.rejection.why).toContain('z1:normal');
  await s.tick(4000);
  expect(h.rejection).toBeNull();
  await h.close();
});
test('到期 UI timer 可清除同一筆拒絕且不重複清除', async () => {
  const s = sandbox(), h = await s.open();
  expect(h.intervene('setCell:z1:nightmare')).toBe(true);
  await s.tick();
  const rejection = h.rejection;
  expect(rejection).toMatchObject({ what: 'z1:nightmare' });
  s.world.agents = [];
  s.world.time += 4000;
  expect(h.clearRejection(rejection)).toBe(true);
  expect(h.rejection).toBeNull();
  expect(h.clearRejection(rejection)).toBe(false);
  await h.close();
});
test('接縫 B：帶出、留著、單隻放生與批次放生透過 nextCommand 字串佇列存檔', async () => {
  const s = sandbox(), h = await s.open();
  h.state.storage.push(
    { id: 2, sp: 'z1s02', trait: 'strong', traitTier: 1, skills: ['heavy'] },
    { id: 3, sp: 'z1s03', trait: 'quick', traitTier: 1, skills: ['heal'] },
    { id: 4, sp: 'z1s03', trait: 'quick', traitTier: 1, shiny: true, skills: ['heal'] },
  );
  expect(h.intervene('setCarry:2')).toBe(true);
  await s.tick();
  expect(h.state.carry).toEqual([2]);
  expect(JSON.parse(s.files.get(save)).state.carry).toEqual([2]);
  expect(h.intervene('keep:1')).toBe(true);
  await s.tick();
  expect(h.state.storage.find(ind => ind.id === 1).keep).toBe(true);
  expect(h.intervene('setCarry:1')).toBe(true);
  await s.tick();
  expect(h.intervene('release:2')).toBe(true);
  await s.tick();
  expect(h.state.storage.some(ind => ind.id === 2)).toBe(false);
  expect(h.intervene('releaseBatch')).toBe(true);
  await s.tick();
  expect(h.state.storage.map(ind => ind.id)).toEqual([1, 4]);
  expect(JSON.parse(s.files.get(save)).state.storage.map(ind => ind.id)).toEqual([1, 4]);
  await h.close();
});
test('接縫 B：空帶出命令由宿主排隊，規則拒絕並保留原因', async () => {
  const s = sandbox(), h = await s.open();
  expect(h.intervene('setCarry:')).toBe(true);
  await s.tick();
  expect(h.state.carry).toEqual([1]);
  expect(h.rejection).toMatchObject({ what: 'setCarry:', why: '至少留一隻。先加入另一隻，再移出這隻。' });
  await h.close();
});

test('AC6 接縫 B：購買天賦透過 nextCommand 字串排隊、下一拍扣款並存檔', async () => {
  const s = sandbox(), h = await s.open();
  h.state.currency = 1100;
  expect(h.intervene('buyTalent:team')).toBe(true);
  expect(h.pendingIntervention).toBe('buyTalent:team');
  await s.tick();
  expect(h.state.talents.team).toBe(1);
  expect(h.state.currency).toBe(0);
  expect(JSON.parse(s.files.get(save)).state.talents.team).toBe(1);
  await h.close();
});

test('#94 接縫 B：局中購買排隊，下一拍存永久天賦與舊卷數，重開仍不提前生效', async () => {
  const s = sandbox(), h = await s.open();
  h.state.currency = 750;
  await h.depart();
  expect(h.intervene('buyTalent:supply')).toBe(true);
  expect(h.pendingIntervention).toBe('buyTalent:supply');
  expect(h.state.currency).toBe(750);
  await s.tick();
  expect(JSON.parse(s.files.get(save)).state).toMatchObject({
    currency: 50, talents: { supply: 1 }, run: { scrolls: table.baseScrolls },
  });
  await h.close();
  s.restart();
  const reopened = await s.open();
  expect(reopened.state.run.scrolls).toBe(table.baseScrolls);
  expect(reopened.intervene('buyTalent:supply')).toBe(true);
  await s.tick();
  expect(reopened.rejection).toMatchObject({ what: 'buyTalent:supply', why: '還差 2,650 貨幣。' });
  expect(reopened.state.currency).toBe(50);
  await reopened.close();
});

test('#109 接縫 B：跨局閱讀舊組成與殘頁僅顯示篇名，翻頁及展開數量不改寫檔案', async () => {
  const s = sandbox(), setup = await s.open();
  await setup.depart();
  await setup.close();
  s.restart();
  const rows = [
    { kind: 'composition', area: 'z1a1', composition: 'balanced' },
    { kind: 'page', page: 'page:gate:z1g1' },
    { kind: 'composition', area: 'z1a1', composition: 'even', runStart: true },
    { kind: 'page', page: 'page:missing' },
  ];
  const log = rows.map(row => JSON.stringify(row)).join('\n') + '\n';
  s.files.set(recordsPath, log);
  const before = s.files.get(save), h = await s.open(), view = { game: h };
  journalCommand(view, 'openRecords');
  expect(view.journal.period).toBe('current');
  expect(recordText(h, h.records[3])).toContain('page:missing');
  journalCommand(view, 'journalOffset:12');
  journalCommand(view, 'toggleRecordCount');
  expect(view.journal).toMatchObject({ offset: 12, showCount: true });
  journalCommand(view, 'recordRun:previous');
  expect(view.journal).toMatchObject({ period: 'previous', offset: 0, showCount: false });
  expect(recordText(h, h.records[0])).toBe(`${theme.z1a1}：${theme.even}`);
  expect(h.records[0].composition).toBe('balanced');
  expect(recordText(h, h.records[1])).toBe('解鎖殘頁：〈少一副碗筷〉');
  expect(h.content.text(h.records[1].page)).toEndWith('一個也沒有碰響。');
  journalCommand(view, 'closeJournal');
  expect(s.files.get(save)).toBe(before);
  expect(s.files.get(recordsPath)).toBe(log);
});

test('#108 接縫 B：未入庫不必展開，零值可查；切頁不寫入或洩漏前頁詳情', async () => {
  const s = sandbox(), game = await s.open(), view = { game };
  await game.depart();
  game.intervene('retreat'); await s.tick();
  const summary = game.state.summaries.at(-1);
  const before = s.files.get(save), writes = s.world.writes.length;
  journalCommand(view, 'openJournal');
  expect(summaryCounts(summary, false)).toEqual([]);
  journalCommand(view, 'journalDetail:0');
  expect(view.journal.detail).toBe('0');
  expect(summaryCounts(summary, true)).toEqual(['首次捕捉 0 種', '入庫 0 隻', '未入庫 0 隻']);
  expect(summaryCounts({ ...summary, missed: 2, firstCaught: 1 }, false)).toEqual(['首次捕捉 1 種', '未入庫 2 隻']);
  journalCommand(view, 'journalSection:dex');
  expect(view.journal.detail).toBeNull();
  journalCommand(view, 'journalDetail:z1s01');
  journalCommand(view, 'closeJournal');
  journalCommand(view, 'openJournal');
  expect(view.journal).toMatchObject({ section: 'dex', detail: 'z1s01' });
  journalCommand(view, 'journalDetail:z1s01');
  expect(view.journal.detail).toBeNull();
  expect(s.world.writes.length).toBe(writes);
  expect(s.files.get(save)).toBe(before);
});

test('#107 接縫 B：素材按目前節點分列，不拿未結算素材購買；展開不寫檔', async () => {
  const s = sandbox(), setup = await s.open();
  setup.state.currency = 2700;
  setup.state.mats.A = 4;
  setup.state.talents.supply = setup.state.talents.power = 1;
  await setup.depart();
  await setup.close();
  const fixture = JSON.parse(s.files.get(save));
  fixture.state.run.materials.A = 100;
  s.files.set(save, JSON.stringify(fixture));
  s.restart();
  s.world.agents = [];
  const h = await s.open();
  const before = s.files.get(save), view = {};
  for (const action of ['openCamp', 'selectCamp:talents', 'toggleTalentMaterials', 'toggleTalentNodes']) {
    expect(campPageCommand(view, `herdr-delve.${action}`)).toBe(true);
  }
  expect(view).toMatchObject({ talentMaterials: true, talentNodes: true });
  expect(materialNeeds(h.state, table, 'A')).toEqual([
    { branch: 'supply', amount: 6, missing: 2 }, { branch: 'power', amount: 6, missing: 2 },
  ]);
  expect(materialNeeds(h.state, table, 'R')).toEqual([]);
  campPageCommand(view, 'toggleTalentMaterials');
  campPageCommand(view, 'toggleTalentNodes');
  expect(view).toMatchObject({ talentMaterials: false, talentNodes: false });
  expect(h.intervene('buyTalent:supply')).toBe(true);
  await s.tick();
  expect(h.rejection.why).toBe(`還差 2 ${theme.A}。`);
  expect(h.state.currency).toBe(2700);
  expect(s.files.get(save)).toBe(before);
  await h.close();
});

test('#94 接縫 B：舊局無天賦快照可載入，沿用原回復；購買後仍以購買前數值完成這一步', async () => {
  const s = sandbox();
  const rules = createRules(loadContent(structuredClone(searchOnly), theme));
  const camp = newState(94, searchOnly);
  camp.currency = 2700;
  camp.mats.A = 6;
  camp.talents.supply = 1;
  const state = rules.advance(camp, 'depart').state;
  delete state.run.talents;
  state.run.team[0].hp = state.run.team[0].maxHp / 2;
  state.run.cur = { kind: 'search', done: table.search.actions.length - 1 };
  s.files.set(save, JSON.stringify({ state, action: null }));
  const h = await s.open();
  expect(h.state.run.scrolls).toBe(table.baseScrolls + 1);
  expect(h.intervene('buyTalent:supply')).toBe(true);
  await s.tick();
  expect(h.state.talents.supply).toBe(2);
  await s.tick(); // 介入占一拍；下一個行進拍才會完成搜索與回復。
  const member = h.state.run.team[0];
  expect(member.hp / member.maxHp).toBeCloseTo(0.8);
  await h.close();
});

test('AC7 接縫 B：天賦不足拒絕保留原因四秒後清除且存檔未扣款', async () => {
  const s = sandbox(), h = await s.open();
  expect(h.intervene('buyTalent:team')).toBe(true);
  await s.tick();
  expect(h.rejection).toMatchObject({ what: 'buyTalent:team', why: '還差 1,100 貨幣。' });
  expect(h.rejection.until).toBe(s.world.time + 4000);
  expect(h.state.talents.team).toBe(0);
  expect(JSON.parse(s.files.get(save)).state.currency).toBe(0);
  await s.tick(4000);
  expect(h.rejection).toBeNull();
  await h.close();
});

test('#106 接縫 B：局中選修飾只改下局；拒絕留在衝突項，移除後可改選', async () => {
  const s = sandbox(), h = await s.open();
  h.state.cleared.push(h.state.cell);
  await h.depart();
  s.world.agents = [];
  const at = code => feedbackAt(h, `setMods:${code}`, s.world.time, '已選擇');
  h.intervene('setMods:noScroll');
  expect(at('noScroll')).toBe('⏳ 正在選擇修飾…');
  await s.tick();
  expect(at('noScroll')).toBe('✓ 已選擇');
  expect(h.state.run.modifiers).toEqual([]);
  const before = s.files.get(save);
  h.intervene('setMods:noScroll,halfSupply');
  expect(at('halfSupply')).toMatch(/^✕ .*不能一起選；請先移除無回城卷。$/);
  expect(at('noScroll')).toBe('');
  await s.tick(); await s.tick(); // 依宿主的正常節拍等候四秒。
  expect(at('halfSupply')).toBe('');
  expect(s.files.get(save)).toBe(before);
  expect(h.intervene('setMods:')).toBe(true); await s.tick();
  expect(h.intervene('setMods:halfSupply')).toBe(true); await s.tick();
  expect(h.state.modifiers).toEqual(['halfSupply']);
  expect(h.state.run.modifiers).toEqual([]);
  await h.close();
});

test('AC86 接縫 B：假 herdr 介面以 nextCommand 字串佇列修飾並保留四秒拒絕原因', async () => {
  const s = sandbox(), h = await s.open();
  expect(h.intervene('setMods:noScroll')).toBe(true);
  await s.tick();
  expect(h.rejection).toMatchObject({ what: 'setMods:noScroll' });
  expect(h.rejection.why).toContain('修飾尚未開放');
  await s.tick(4000);
  expect(h.rejection).toBeNull();
  await s.tick(2000);
  h.state.modifiersUnlocked = true;
  expect(h.intervene('setMods:noScroll,halfSupply')).toBe(true);
  await s.tick();
  expect(h.state.modifiers).toEqual([]);
  expect(h.rejection.why).toBe('無回城卷與補給減半不能一起選。');
  await h.close();
});

test('AC86 接縫 B：未開放修飾拒絕立即可見並存續四秒', async () => {
  const s = sandbox(), h = await s.open();
  expect(h.intervene('setMods:noScroll')).toBe(true);
  expect(h.rejection).toMatchObject({ what: 'setMods:noScroll' });
  expect(h.pendingIntervention).toBeNull();
  expect(h.rejection.why).toContain('修飾尚未開放');
  expect(h.rejection.until).toBe(s.world.time + 4000);
  await s.tick(1000);
  expect(h.rejection).not.toBeNull();
  await s.tick(2999);
  expect(h.rejection).not.toBeNull();
  await s.tick(1);
  expect(h.rejection).toBeNull();
  await h.close();
});

test('AC86 接縫 B：修飾 nextCommand 字串在已解鎖時套用並寫入存檔', async () => {
  const s = sandbox(), h = await s.open();
  h.state.modifiersUnlocked = true;
  expect(h.intervene('setMods:noScroll,fewerActive')).toBe(true);
  await s.tick();
  expect(h.state.modifiers).toEqual(['noScroll', 'fewerActive']);
  expect(JSON.parse(s.files.get(save)).state.modifiers).toEqual(['noScroll', 'fewerActive']);
  await h.close();
});
test('AC3 接縫 B：三拍心跳逾時後唯一活著的 copy 接手', async () => {
  const s = sandbox();
  const previous = globalThis.__herdrDelveRuntimes;
  globalThis.__herdrDelveRuntimes = Object.create(null);
  try {
    s.api.runtime = undefined;
    const owner = new Expedition(s.api);
    await owner.open(() => {});
    const follower = new Expedition(s.api);
    await follower.open(() => {});
    expect(owner.runtime.owner).toBe(owner);
    expect(follower.runtime.owner).toBe(owner);
    s.world.time += 3 * 2000 + 1;
    expect(follower.claim(s.world.time)).toBe(true);
    expect(owner.runtime.owner).toBe(follower);
  } finally {
    if (previous === undefined) delete globalThis.__herdrDelveRuntimes;
    else globalThis.__herdrDelveRuntimes = previous;
  }
});

test('AC3 接縫 B：推進器 close 讓出後由另一份 copy 接手', async () => {
  const s = sandbox();
  const previous = globalThis.__herdrDelveRuntimes;
  globalThis.__herdrDelveRuntimes = Object.create(null);
  try {
    s.api.runtime = undefined;
    const owner = new Expedition(s.api);
    await owner.open(() => {});
    const follower = new Expedition(s.api);
    await follower.open(() => {});
    await owner.close();
    expect(follower.claim(s.world.time)).toBe(true);
    expect(owner.runtime.owner).toBe(follower);
  } finally {
    if (previous === undefined) delete globalThis.__herdrDelveRuntimes;
    else globalThis.__herdrDelveRuntimes = previous;
  }
});

test('AC4 接縫 B：兩份 copy 共用 globalThis，兩個計時器每拍只推進一次', async () => {
  const s = sandbox();
  const previous = globalThis.__herdrDelveRuntimes;
  globalThis.__herdrDelveRuntimes = Object.create(null);
  try {
    s.api.runtime = undefined;
    const first = new Expedition(s.api);
    await first.open(() => {});
    const second = new Expedition(s.api);
    await second.open(() => {});
    first.intervene('depart');
    s.world.time += 2000;
    await Promise.all([first.tick(), second.tick()]);
    expect(first.state.run).not.toBeNull();
    s.world.time += 2000;
    await Promise.all([first.tick(), second.tick()]);
    expect(first.state.run.action).toBe(1);
    expect(second.state.run.action).toBe(1);
  } finally {
    if (previous === undefined) delete globalThis.__herdrDelveRuntimes;
    else globalThis.__herdrDelveRuntimes = previous;
  }
});

test('AC5 接縫 B：follower 介入由唯一推進器消費一次並持久化', async () => {
  const s = sandbox();
  const previous = globalThis.__herdrDelveRuntimes;
  globalThis.__herdrDelveRuntimes = Object.create(null);
  try {
    s.api.runtime = undefined;
    const owner = new Expedition(s.api);
    await owner.open(() => {});
    const follower = new Expedition(s.api);
    await follower.open(() => {});
    expect(follower.intervene('depart')).toBe(true);
    s.world.time += 2000;
    await Promise.all([owner.tick(), follower.tick()]);
    expect(owner.state.run).not.toBeNull();
    expect(owner.pendingIntervention).toBeNull();
    expect(owner.runtime.queue).toEqual([]);
    expect(JSON.parse(s.files.get(save)).state.run).not.toBeNull();
  } finally {
    if (previous === undefined) delete globalThis.__herdrDelveRuntimes;
    else globalThis.__herdrDelveRuntimes = previous;
  }
});

test('AC6 接縫 B：內容 CAS 失敗不重試且推進器退位', async () => {
  const s = sandbox();
  const previous = globalThis.__herdrDelveRuntimes;
  globalThis.__herdrDelveRuntimes = Object.create(null);
  try {
    s.api.runtime = undefined;
    const owner = new Expedition(s.api);
    await owner.open(() => {});
    await owner.save();
    const before = s.world.writes.filter(path => path === save).length;
    const external = JSON.parse(s.files.get(save));
    external.state.beats = 55;
    s.files.set(save, JSON.stringify(external));
    owner.depart();
    s.world.time += 2000;
    await owner.tick();
    expect(owner.runtime.owner).toBeNull();
    expect(owner.error).toContain('stale snapshot');
    expect(owner.state.beats).toBe(55);
    expect(s.world.writes.filter(path => path === save)).toHaveLength(before);
  } finally {
    if (previous === undefined) delete globalThis.__herdrDelveRuntimes;
    else globalThis.__herdrDelveRuntimes = previous;
  }
});

test('AC4 接縫 B：reload 接回共享存檔，只重設計時基準、不追趕', async () => {
  const s = sandbox();
  const previous = globalThis.__herdrDelveRuntimes;
  globalThis.__herdrDelveRuntimes = Object.create(null);
  try {
    s.api.runtime = undefined;
    const beforeReload = new Expedition(s.api);
    await beforeReload.open(() => {});
    beforeReload.intervene('depart');
    s.world.time += 2000;
    await beforeReload.tick();
    await beforeReload.close();
    const savedPosition = JSON.parse(s.files.get(save)).state.run;
    s.world.time += 60000;
    const afterReload = new Expedition(s.api);
    await afterReload.open(() => {});
    expect(afterReload.state.run).toEqual(savedPosition);
    await afterReload.tick();
    expect(afterReload.state.run.action).toBe(savedPosition.action);
    s.world.time += 2000;
    await afterReload.tick();
    expect(afterReload.state.run.action).toBe(savedPosition.action + 1);
  } finally {
    if (previous === undefined) delete globalThis.__herdrDelveRuntimes;
    else globalThis.__herdrDelveRuntimes = previous;
  }
});
test('AC1 接縫 B：寫入失敗原因同步給 follower 且不阻止安全接手', async () => {
  const s = sandbox();
  const previous = globalThis.__herdrDelveRuntimes;
  globalThis.__herdrDelveRuntimes = Object.create(null);
  try {
    s.api.runtime = undefined;
    const owner = new Expedition(s.api);
    await owner.open(() => {});
    const follower = new Expedition(s.api);
    await follower.open(() => {});
    s.api.writeTextFile = async path => {
      if (path === save) throw new Error('Permission denied (os error 13)');
      throw new Error('unexpected write');
    };
    expect(owner.intervene('depart')).toBe(true);
    s.world.time += 2000;
    await owner.tick();
    expect(owner.runtime.owner).toBeNull();
    expect(owner.writeError).toContain('Permission denied');
    s.world.agents = [];
    expect(await follower.tick()).toBe(true);
    expect(follower.runtime.owner).toBe(follower);
    expect(follower.writeError).toBe(owner.writeError);
  } finally {
    if (previous === undefined) delete globalThis.__herdrDelveRuntimes;
    else globalThis.__herdrDelveRuntimes = previous;
  }
});
test('AC95 接縫 B：未讀提示重開重設一次徽章，看見提示只清除此 copy 的徽章', async () => {
  const s = sandbox();
  const state = newState(888, table);
  state.hintUnseen = true;
  s.files.set(save, JSON.stringify({ state, action: null }));
  const first = await s.open();
  expect(s.world.badges).toEqual(['!']);
  await s.tick();
  expect(s.world.badges).toEqual(['!']);
  first.state.hintUnseen = true;
  await first.save();
  await first.close();
  s.restart();
  const reopened = await s.open();
  expect(s.world.badges).toEqual(['!', '!']);
  await s.tick();
  expect(s.world.badges).toEqual(['!', '!']);
  expect(reopened.intervene('hintSeen')).toBe(true);
  await s.tick();
  expect(reopened.state.hintUnseen).toBe(false);
  expect(s.world.badges).toEqual(['!', '!', '']);
  await s.tick();
  expect(s.world.badges).toEqual(['!', '!', '']);
});

test('AC95 接縫 B：未曾點亮的徽章不呼叫清除', async () => {
  const s = sandbox();
  const host = await s.open();
  expect(s.world.badges).toEqual([]);
  expect(host.clearBadge()).toBe(false);
  expect(s.world.badges).toEqual([]);
});

test('AC95 接縫 B：外部覆寫後閒置不重新點亮', async () => {
  const s = sandbox();
  const state = newState(889, table);
  state.hintUnseen = true;
  s.files.set(save, JSON.stringify({ state, action: null }));
  const host = await s.open();
  s.api.setBadge('OTHER');
  await s.tick();
  expect(s.world.badges).toEqual(['!', 'OTHER']);
  await host.close();
});

test('AC98 接縫 B：沒有本 copy 點亮權時 hintSeen 不清除其他徽章', async () => {
  const s = sandbox();
  const state = newState(889, table);
  state.hintUnseen = true;
  s.files.set(save, JSON.stringify({ state, action: null }));
  s.files.set(recordsPath, `${JSON.stringify({ type: 'record', kind: 'hint', hint: 'stuck', count: 5 })}\n`);
  delete s.api.setBadge;
  const host = await s.open();
  expect(s.world.badges).toEqual([]);
  expect(host.intervene('hintSeen')).toBe(true);
  await s.tick();
  expect(s.world.badges).toEqual([]);
  expect(readRecords(s.files)).toHaveLength(1);
});
test('AC95 接縫 B：卡關成立寫一行並只點亮一次假 Dock 徽章', async () => {
  const s = sandbox();
  const content = loadContent(searchOnly, theme);
  const rules = createRules(content);
  const state = rules.advance(newState(890, content.table), 'depart').state;
  state.stuck = { cell: state.run.cell, deepest: { area: 0, step: 4 }, count: 4, on: false };
  state.run.step = 4;
  state.run.scrolls = 0;
  state.run.cur = { kind: 'fight', t: 0, units: state.run.team.map((member, i) => ({
    side: 'ally', sp: member.sp, member: i, alive: false, hp: 0, maxHp: member.maxHp,
  })) };
  s.files.set(save, JSON.stringify({ state, action: null }));
  const host = await s.open();
  await s.tick();
  await s.tick();
  expect(host.state.hintUnseen).toBe(true);
  expect(readRecords(s.files).filter(record => record.kind === 'hint')).toHaveLength(1);
  expect(s.world.badges).toEqual(['!']);
});

test('旅誌 AC5/7 接縫 B：重開只留兩局各最後 2,000 行；再出發仍可識別被截去的局首，歷次摘要永久保留', async () => {
  const s = sandbox(), h = await s.open();
  for (let i = 0; i < 3; i++) {
    await h.depart();
    expect(h.intervene('retreat')).toBe(true);
    await s.tick();
  }
  await h.depart();
  const rows = [];
  for (let run = 1; run <= 3; run++) {
    rows.push({ kind: 'composition', area: 'z1a1', runStart: true });
    for (let i = 1; i <= 2001; i++) rows.push({ run, i });
  }
  s.files.set(recordsPath, rows.map(r => JSON.stringify(r)).join('\n') + '\n');
  s.restart();
  const active = await s.open();
  const kept = readRecords(s.files);
  expect(kept).toHaveLength(4000);
  expect(kept[0]).toMatchObject({ run: 2, i: 2 });
  expect(kept[1999]).toMatchObject({ run: 2, i: 2001 });
  expect(kept[2000]).toMatchObject({ run: 3, i: 2 });
  expect(kept[3999]).toMatchObject({ run: 3, i: 2001 });
  expect(active.records).toEqual(kept);
  expect(active.intervene('retreat')).toBe(true);
  await s.tick(); await active.depart();
  s.restart();
  const reopened = await s.open();
  expect(reopened.state.summaries.map(x => x.outcome)).toEqual(['retreat', 'retreat', 'retreat', 'retreat']);
  expect(reopened.records).toHaveLength(2001);
  expect(reopened.records[0]).toMatchObject({ run: 3, i: 3 });
  expect(reopened.records.at(-2).outcome).toBe('retreat');
  expect(reopened.records.at(-1).kind).toBe('composition');
});

test('#102 接縫 B：升級顯示在當步；下一步保留到下次升級，不另寫紀錄或發徽章', async () => {
  const s = sandbox();
  const state = createRules(loadContent(searchOnly, theme)).advance(newState(42, searchOnly), 'depart').state;
  state.run.xp = table.xp.need;
  s.files.set(save, JSON.stringify({ state }));
  const game = await s.open();
  await s.tick();
  expect(statusNarrative(game)).toContain(theme[table.startArea]);
  expect(sceneMoments(game).pinned).toBeUndefined();
  expect(sceneMoments(game).action).toBe(theme.survey.replace('{hero}', theme.hero));
  for (let i = 1; i < table.search.actions.length; i++) await s.tick();
  const first = sceneMoments(game);
  expect(first.live).toBe('隊伍升到 2 級');
  expect(first.action).toBe(theme.gather.replace('{hero}', theme.hero));
  expect(readRecords(s.files).map(row => row.kind)).toEqual(['search']);
  const result = recordText(game, first.pinned);
  expect(result).toContain('找到');
  expect(result).toContain(first.live);
  await s.tick();
  expect(sceneMoments(game).live).toBe('');
  expect(recordText(game, sceneMoments(game).pinned)).toBe(result);
  // More ordinary records than the four normally shown still cannot evict it.
  for (let i = 0; i < 4 * table.search.actions.length; i++) await s.tick();
  expect(recordText(game, sceneMoments(game).pinned)).toBe(result);
  game.state.run.xp = game.rules.xpNeed(2);
  for (let i = 1; i < table.search.actions.length; i++) await s.tick();
  expect(sceneMoments(game).live).toBe('隊伍升到 3 級');
  expect(sceneMoments(game).pinned.id).not.toBe(first.pinned.id);
  expect(readRecords(s.files).map(row => row.kind)).toEqual(Array(6).fill('search'));
  expect(s.world.badges).toEqual([]);
});
