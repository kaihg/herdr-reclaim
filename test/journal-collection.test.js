import { expect, test } from 'bun:test';
import { collectionEntry } from '../mods/herdr-delve/journal-collection.js';
import { loadContent } from '../mods/herdr-delve/content.js';
import { journalZones } from '../mods/herdr-delve/journal.js';
import table from '../mods/herdr-delve/table.json';

const content = loadContent(table, { z1g1: '  𠮷星', z1s01: '銀狐' });
const palette = { appearance: 'dark' };

test('區域完成度只計捕捉與守門者勝利，舊版已捕捉個體仍算見過', () => {
  const dex = { z1s01: { caught: true }, z1s02: { seen: true, lore: 3, shinySeen: true },
    z1g1: { beaten: true }, z1g2: { seen: true, familiarity: 20 } };
  const rows = [...journalZones(content.areas).z1].map(code => collectionEntry(content, dex, code, palette));
  expect(rows.filter(r => r.complete)).toHaveLength(2);
  expect(rows.filter(r => r.seen)).toHaveLength(4);
});

test('物種與守門者都可用主題小圖；缺單張用名稱首字，缺主題名稱沿用代號', () => {
  const illustrated = { ...content, art: role => `pack/${role}.png` };
  expect(collectionEntry(illustrated, {}, 'z1g1', palette).portrait).toBe('pack/portrait-z1g1.png');
  expect(collectionEntry(illustrated, {}, 'z1s01', palette)).toMatchObject({ portrait: 'pack/portrait-z1s01.png', initial: '銀' });
  expect(collectionEntry(content, {}, 'z1s01', palette)).toMatchObject({ portrait: null, initial: '銀' });
  expect(collectionEntry(content, {}, 'z1g1', palette)).toMatchObject({ portrait: null, initial: '𠮷' });
  expect(collectionEntry(content, {}, 'z1g2', palette)).toMatchObject({ name: 'z1g2', initial: 'z' });
});
