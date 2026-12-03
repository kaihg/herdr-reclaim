import { expect, test } from 'bun:test';
import { statusErrorText } from '../mod/herdr-delve/status-message.js';

test('AC1 狀態列錯誤摘要單行保留檔名與失敗原因', () => {
  const readError = '存檔無法載入：/tmp/hr-qa-87/app/data/herdr-delve/save.json：/tmp/hr-qa-87/app/data/herdr-delve/save.json：unexpected token';
  const backupError = `兩份存檔都無法讀取：/tmp/hr-qa-87/app/data/herdr-delve/save.json；/tmp/hr-qa-87/app/data/herdr-delve/save.json.bak：${readError}`;
  const writeError = "存檔無法寫入：/tmp/hr-qa-87/app/data/herdr-delve/save.json：'herdr.writeTextFile': Permission denied (os error 13)";
  const contentError = '內容表無法載入：table.unknownField：未知欄位';

  expect(statusErrorText(readError)).toBe('存檔讀取失敗：save.json・格式錯誤');
  expect(statusErrorText(backupError)).toBe('存檔讀取失敗：save.json、save.json.bak・格式錯誤');
  expect(statusErrorText(writeError)).toBe('存檔寫入失敗：save.json・權限不足');
  expect(statusErrorText(contentError)).toBe(contentError);
  for (const message of [readError, backupError, writeError, contentError]) {
    expect(statusErrorText(message)).not.toMatch(/[\r\n]/);
  }
});
