import { expect, test } from 'bun:test';
import { Expedition } from '../mods/herdr-delve/host.js';
import { statusErrorText, statusNarrative } from '../mods/herdr-delve/status-message.js';
import theme from '../mods/herdr-delve/theme.json';

const content = { text: key => key === 'area' ? '荒廢的迴廊' : theme[key] ?? key };

test('AC2 接縫 B：尚未 open 的 Expedition 敘事顯示讀取中且不拋錯', () => {
  const game = new Expedition({
    appHome: () => '/tmp/status-message-unopened',
    runtime: () => ({ queue: [] }),
  });

  expect(() => statusNarrative(game)).not.toThrow();
  expect(statusNarrative(game)).toBe('正在翻開冒險紀錄…');
});

test('#100 待發、等工作、歇息各指出不同的下一步', () => {
  const game = { state: { run: null }, content };
  expect(statusNarrative(game)).toBe(`${theme.hero}在營地，等你出發`);
  game.pendingIntervention = 'depart';
  expect(statusNarrative(game)).toBe('準備出發，等工作開始');
  game.pendingIntervention = null;
  game.state.run = { area: 'area', cur: null };
  expect(statusNarrative(game)).toBe(`${theme.hero}提燈走進荒廢的迴廊`);
  game.resting = true;
  expect(statusNarrative(game)).toBe('隊伍在荒廢的迴廊歇息');
});

test('#100 具名事件優先；隨從在前也顯示守門者，窄句保留完整敵名', () => {
  const name = '守在荒廢城牆邊的古老石像';
  const unit = { side: 'enemy', sp: name };
  const run = { area: 'area', cur: { kind: 'fight', units: [unit] } };
  const game = { state: { run }, content };
  expect(statusNarrative(game)).toBe(`${name}從荒廢的迴廊逼近`);
  expect(statusNarrative(game, 14)).toBe(`遇${name}`);
  run.cur.units.push({ side: 'enemy', gatekeeper: true, sp: '守夜人' });
  expect(statusNarrative(game)).toBe('守門者守夜人擋住去路');
  game.resting = true;
  expect(statusNarrative(game)).toBe('守門者守夜人擋住去路');
  game.resting = false;
  run.cur = { kind: 'search' };
  expect(statusNarrative(game)).toBe(`${theme.hero}在荒廢的迴廊翻找瓦礫`);
  run.supply = 2;
  expect(statusNarrative(game)).toBe('用了回城卷，隊伍正在補給');
  game.resting = true;
  expect(statusNarrative(game)).toBe('隊伍在荒廢的迴廊歇息');
});

test('AC2 狀態列敘事：顯示待生效句型', () => {
  expect(statusNarrative({ state: { run: null }, content, pendingIntervention: 'retreat' }))
    .toBe('⏳ 正在撤退…');
});

test('#100 存檔、寫入、內容與唯讀錯誤只在技術細節保留原文', () => {
  const corruptError = '存檔無法載入：/tmp/hr-qa-87-894fbba/app/data/herdr-delve/save.json：兩份存檔都無法讀取：/tmp/hr-qa-87-894fbba/app/data/herdr-delve/save.json：Expected property name or \'}\' in JSON at position 1';
  const writeError = "存檔無法寫入：/tmp/hr-qa-87-894fbba/app/data/herdr-delve/save.json：'herdr.writeTextFile': Permission denied (os error 13)";
  const contentError = '內容表無法載入：table.unknownField：未知欄位';

  for (const [game, message] of [[{ error: corruptError, content }, corruptError],
    [{ writeError, content }, writeError], [{ error: contentError, playerError: theme.statusBlocked }, contentError],
    [{ readOnly: true, readOnlyMessage: writeError, content }, writeError]]) {
    expect(statusErrorText(game)).toBe(message);
    expect(statusNarrative(game)).toBe('冒險暫時無法開啟 ›');
    expect(statusErrorText(game)).not.toMatch(/[\r\n]/);
  }
});
