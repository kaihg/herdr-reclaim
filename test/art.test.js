import { expect, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readContent } from '../mods/herdr-delve/content.js';
import { rasterSize } from '../mods/herdr-delve/theme-art.js';
import { sceneBandLayout } from '../mods/herdr-delve/scene-band-layout.js';
import table from '../mods/herdr-delve/table.json';

// Exercise the same directory read as QuickJS, including native missing-directory errors.
async function withPack(theme, files, run, { list = readdir, manifest } = {}) {
  const home = await mkdtemp(join(tmpdir(), 'delve-art-'));
  try {
    const mod = join(home, 'mods/herdr-delve');
    await mkdir(mod, { recursive: true });
    await writeFile(join(mod, 'theme.json'), JSON.stringify(theme));
    await writeFile(join(mod, 'table.json'), JSON.stringify(table));
    if (files) {
      const dir = join(mod, 'art/other/v1');
      await mkdir(dir, { recursive: true });
      for (const name of files) await writeFile(join(dir, name), '');
      if (manifest) await writeFile(join(dir, 'manifest.json'), JSON.stringify(manifest));
    }
    const content = await readContent({ appHome: () => home, readTextFile: p => readFile(p, 'utf8'), readdir: list });
    await run(content);
  } finally { await rm(home, { recursive: true, force: true }); }
}

test('無 art 的文字包不借用已安裝的素材，也不改缺字退化', () =>
  withPack({ hero: '主角' }, ['stone-dark.png'], ({ art, text }) => {
    expect(art('stone', { background: '#161616' })).toBeNull();
    expect(text('hero')).toBe('主角');
    expect(text('z1g1')).toBe('z1g1');
  }));

test('指定的版本目錄不存在時，遊戲內容仍可用，所有素材皆省略', () =>
  withPack({ art: 'other', z1: '測試區' }, null, ({ art, text }) => {
    expect(text('z1')).toBe('測試區');
    expect(art('stone', { appearance: 'light' })).toBeNull();
    expect(art('camp-next')).toBeNull();
  }));

test('缺單檔不產生破圖路徑，不借用錯誤明暗的磚，也不遮蔽同包已有的圖', () =>
  withPack({ art: 'other' }, ['stone-dark.png', 'camp-next.svg'], ({ art }) => {
    expect(art('stone', { background: '#ffffff' })).toBeNull();
    expect(art('status-rest')).toBeNull();
    expect(art('camp-next')).toBe('mods/herdr-delve/art/other/v1/camp-next.svg');
  }));

test('切換宿主配色即換磚，同一個解析器可以處理圖示與點陣圖', () =>
  withPack({ art: 'other' }, ['stone-dark.png', 'stone-light.png', 'trim.png'], ({ art }) => {
    expect(art('stone', { background: '#24252b' })).toBe('mods/herdr-delve/art/other/v1/stone-dark.png');
    expect(art('stone', { background: '#fffaf0' })).toBe('mods/herdr-delve/art/other/v1/stone-light.png');
    expect(art('trim')).toBe('mods/herdr-delve/art/other/v1/trim.png');
  }));

test('64 像素磚與 8 像素飾條補償 zoom，不因視窗縮放偏離原尺寸', () => {
  expect(rasterSize(64, 1)).toBe(64);
  expect(rasterSize(64, 1.25)).toBe(51.2);
  expect(rasterSize(8, 0.8)).toBe(10);
});

test('場景帶跟著本局區域而非下局選擇；缺當區插畫或當前配色的石磚都不留圖框', () =>
  withPack({ art: 'other' }, ['scene-camp.png', 'scene-z2a3.png', 'stone-dark.png'], ({ art }) => {
    const dark = { appearance: 'dark' }, light = { appearance: 'light' };
    const layout = (run, palette) => sceneBandLayout(run, art, palette, false, 796, 1);
    expect(layout(null, dark).scene).toBe('mods/herdr-delve/art/other/v1/scene-camp.png');
    expect(layout({ area: 'z2a3' }, dark).scene).toBe('mods/herdr-delve/art/other/v1/scene-z2a3.png');
    expect(layout({ area: 'z2a4' }, dark)).toBeNull();
    expect(layout({ area: 'z2a3' }, light)).toBeNull();
  }));

test('場景帶等比縮放且整數磚填滿左右直到插畫下緣，不漏最後半塊', () =>
  withPack({ art: 'other' }, ['scene-camp.png', 'stone-light.png'], ({ art }) => {
    for (const [width, narrow, zoom] of [[796, false, 1], [993, false, 1.25], [358, true, 1], [145, true, 0.8]]) {
      const { pictureWidth, height, rows, columns, tile } = sceneBandLayout(null, art, { appearance: 'light' }, narrow, width, zoom);
      expect(tile * zoom).toBe(64);
      expect(pictureWidth / height).toBeCloseTo(16 / 9);
      expect(pictureWidth * zoom).toBeLessThanOrEqual(width);
      expect(rows * tile).toBeGreaterThanOrEqual(height);
      const side = (width - pictureWidth * zoom) / 2;
      expect(columns * 64).toBeGreaterThanOrEqual(side);
      expect((columns - 1) * 64).toBeLessThan(side);
    }
  }));

const denied = () => { throw new TypeError('path is outside every granted read root'); };

test('出貨包的場景與肖像在實檔和清單模式下皆可解析，切換配色不換圖', async () => {
  const home = await mkdtemp(join(tmpdir(), 'delve-release-'));
  try {
    await symlink(join(import.meta.dir, '../mods'), join(home, 'mods'));
    const roles = ['scene-camp', 'scene-z1a1', 'scene-z1a2', 'scene-z1a3', 'scene-z1a4',
      'portrait-hero', 'portrait-z1g1', 'portrait-z1g2', 'portrait-z1g3', 'portrait-z1g4',
      ...Array.from({ length: 12 }, (_, i) => `portrait-z1s${String(i + 1).padStart(2, '0')}`)];
    for (const list of [readdir, denied]) {
      const { art } = await readContent({ appHome: () => home, readTextFile: p => readFile(p, 'utf8'), readdir: list });
      for (const role of roles) {
        const path = `mods/herdr-delve/art/default/v1/${role}.png`;
        expect(art(role, { appearance: 'dark' })).toBe(path);
        expect(art(role, { appearance: 'light' })).toBe(path);
      }
    }
  } finally { await rm(home, { recursive: true, force: true }); }
});

test('受限的 app home 依版本清單：圖示可用、未列出的磚與跨目錄路徑皆省略', () =>
  withPack({ art: 'other' }, ['camp-next.svg'], ({ art }) => {
    expect(art('camp-next')).toBe('mods/herdr-delve/art/other/v1/camp-next.svg');
    expect(art('stone', { appearance: 'dark' })).toBeNull();
    expect(art('../outside')).toBeNull();
  }, { list: denied, manifest: ['camp-next.svg', '../outside.png'] }));

test('受限且缺版本清單時不猜檔名', () =>
  withPack({ art: 'other' }, ['camp-next.svg'], ({ art }) => expect(art('camp-next')).toBeNull(), { list: denied }));

test('可列目錄時以現有檔案為準，不因過期清單產生破圖', () =>
  withPack({ art: 'other' }, ['trim.png'], ({ art }) => {
    expect(art('camp-next')).toBeNull();
    expect(art('trim')).toBe('mods/herdr-delve/art/other/v1/trim.png');
  }, { manifest: ['camp-next.svg'] }));
