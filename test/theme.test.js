import { expect, test } from 'bun:test';
import { loadContent } from '../mods/herdr-delve/content.js';
import { journalZones, loreCode, pageCode } from '../mods/herdr-delve/journal.js';
import { cellParts, ladderCells } from '../mods/herdr-delve/ladder.js';
import { phrase } from '../mods/herdr-delve/theme-text.js';
import table from '../mods/herdr-delve/table.json';
import theme from '../mods/herdr-delve/theme.json';

const { areas, text } = loadContent(table, theme);
function requireText(code) {
  expect(theme[code], code).toBeString();
  expect(text(code), code).not.toBe(code);
  expect(text(code), code).toMatch(/\p{Script=Han}/u);
  return text(code);
}

test('出貨主題包：逐項查詢內容表的地名、物種、技能名稱與動作、六種類型、詞綴、特質、素材及區域組成', () => {
  const codes = [table.startArea, ...Object.keys(areas), ...Object.keys(journalZones(areas)),
    ...Object.keys(table.species), ...Object.keys(table.gatekeepers), ...table.actions, ...table.search.actions,
    ...table.composition.map(c => c.code), ...table.difficulty.fixed.map(d => d.code), ...table.difficulty.affixPool.map(a => a.code),
    ...table.materials.ordinary, table.materials.rare, ...Object.values(table.traits).flatMap(Object.keys), ...Object.keys(table.skills),
    ...Object.keys(table.skills).map(code => `skill:${code}`), ...Array.from({ length: 6 }, (_, i) => `type:${i}`)];
  for (const code of codes) requireText(code);
  for (const skill of Object.keys(table.skills)) expect(text(`skill:${skill}`)).not.toMatch(/[{}]/);
});

test('#96 新特質各有獨立中文名稱，不混入主題專詞', () => {
  const names = ['grit', 'first', 'desperate', 'regen', 'empower', 'flow', 'keepAffix'].map(requireText);
  expect(new Set(names).size).toBe(7);
  for (const name of names) expect(name).not.toMatch(/\u8853\u58eb|\u5974\u5f79/);
});

test('出貨旅誌：實際圖鑑與難度階梯的每個里程碑都有獨立的單行正文', () => {
  const keys = new Set();
  for (const [zone, entries] of Object.entries(journalZones(areas))) {
    keys.add(pageCode('dex', zone)); keys.add(pageCode('clear', zone));
    for (const entry of entries) {
      for (let part = 1; part <= table.journal.familiarity.length + 1; part++) keys.add(loreCode(entry, part));
      if (table.gatekeepers[entry]) keys.add(pageCode('gate', entry));
    }
  }
  for (const cell of ladderCells(table, areas)) keys.add(pageCode('layer', cellParts(cell)[1]));
  expect(new Set([...keys].map(requireText)).size).toBe(keys.size);
});

test('出貨敘事：狀態、事件與營地動作可以填入實際值，不留下代號或未填欄位', () => {
  const slots = { zone: text('z1'), layer: text('normal'), area: text(table.startArea), step: 3, encounter: '', enemy: text(table.starter.species),
    actor: text(table.starter.species), target: text(areas[table.startArea].gatekeeper), value: 7, count: 2, beats: table.scrollBeats,
    page: text(pageCode('clear', 'z1')), amount: 12, rate: 70, materials: '', foes: text(table.starter.species),
    gate: text(areas[table.startArea].gatekeeper), cell: text('normal'), traitTier: 2, shiny: '', level: 3 };
  for (const key of ['hero', 'captureVerb', 'idleAction', 'statusMarch', 'statusRest', 'statusCamp', 'statusEnemy', 'stuckMark', 'farmMark',
    'statusReady', 'statusSearch', 'statusEnemyShort', 'statusGate', 'statusGateShort', 'statusSupply', 'statusBlocked',
    'stuckRecord', 'farmRecord', 'attack', 'encounterWin', 'wipe', 'flee', 'levelUp', 'searchResult', 'captureAttempt', 'captureSuccess',
    'supply', 'returnRecord', 'deathRecord', 'clearRecord', 'retreatRecord', 'unlockRecord', 'modsUnlocked', 'pageRecord', 'storageFull',
    'setCell', 'setMods', 'setCarry', 'buyTalent', 'release', 'releaseBatch', 'keep', 'unkeep', 'lock', 'unlock', ...table.actions, ...Object.keys(table.skills)]) {
    requireText(key);
    expect(phrase(text, key, slots), key).not.toMatch(/[{}]/);
  }
  expect(phrase(text, 'captureAttempt', slots)).toBe(`${text('hero')}攤開契紙，試著捕捉${slots.target}`);
  expect(phrase(text, 'idleAction')).toContain(text('hero'));
});

test('主題專詞不進入內容表、模組程式或測試', async () => {
  const root = new URL('../', import.meta.url).pathname;
  const hero = '\u8853\u58eb';
  expect(theme.hero).toBe(hero);
  expect(theme.captureVerb).toBe('捕捉');
  expect(Object.values(theme).join('\n')).not.toContain('\u5974\u5f79');
  for (const folder of ['mods/herdr-delve', 'test']) {
    for await (const path of new Bun.Glob('**/*').scan({ cwd: root + folder, onlyFiles: true })) {
      if (folder === 'mods/herdr-delve' && path === 'theme.json') continue;
      const body = await Bun.file(`${root}${folder}/${path}`).text();
      expect(body, `${folder}/${path}`).not.toContain('\u5974\u5f79');
      expect(body, `${folder}/${path}`).not.toContain(hero);
    }
  }
});
