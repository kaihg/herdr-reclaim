import { expect, test } from 'bun:test';
import { Expedition } from '../mod/herdr-delve/host.js';
import { statusErrorText, statusNarrative } from '../mod/herdr-delve/status-message.js';
import theme from '../mod/herdr-delve/theme.json';

const content = { text: key => key === 'area' ? '荒廢的迴廊' : theme[key] ?? key };

test('AC2 接縫 B：尚未 open 的 Expedition 敘事顯示讀取中且不拋錯', () => {
  const game = new Expedition({
    appHome: () => '/tmp/status-message-unopened',
    runtime: () => ({ queue: [] }),
  });

  expect(() => statusNarrative(game)).not.toThrow();
  expect(statusNarrative(game)).toBe('正在讀取冒險…');
});

test('AC2 狀態列敘事：顯示營地句型', () => {
  expect(statusNarrative({ state: { run: null }, content })).toBe('在營地，等你出發');
});

test('AC2 狀態列敘事：顯示行進句型', () => {
  const run = { area: 'area', cell: 'z1:nightmare', step: 3, cur: null };
  expect(statusNarrative({ state: { run }, content })).toBe('▸ 行進中・\u5d14\u65af\u7279\u59c6\u5730\u7262・惡夢・荒廢的迴廊・第 3 步');
});

test('AC2 狀態列敘事：顯示歇息句型', () => {
  const run = { area: 'area', cell: 'z1:nightmare', step: 3, cur: null };
  expect(statusNarrative({ state: { run }, content, resting: true })).toBe('☾ 歇息・荒廢的迴廊（停在這一步中途）');
});

test('AC2 狀態列敘事：顯示待生效句型', () => {
  expect(statusNarrative({ state: { run: null }, content, pendingIntervention: 'retreat' }))
    .toBe('⏳ 已收到「撤退」，下一拍生效');
});

test('AC1 狀態列與遊戲頁共用完整存檔錯誤字串', () => {
  const corruptError = '存檔無法載入：/tmp/hr-qa-87-894fbba/app/data/herdr-delve/save.json：兩份存檔都無法讀取：/tmp/hr-qa-87-894fbba/app/data/herdr-delve/save.json：Expected property name or \'}\' in JSON at position 1';
  const writeError = "存檔無法寫入：/tmp/hr-qa-87-894fbba/app/data/herdr-delve/save.json：'herdr.writeTextFile': Permission denied (os error 13)";
  const contentError = '內容表無法載入：table.unknownField：未知欄位';

  for (const message of [corruptError, writeError, contentError]) {
    const game = { error: message };
    expect(statusErrorText(game)).toBe(message);
    expect(statusNarrative(game)).toBe(statusErrorText(game));
    expect(statusErrorText(game)).not.toMatch(/[\r\n]/);
  }
});
