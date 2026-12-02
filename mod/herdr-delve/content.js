function invalid(path, why) {
  throw new Error(`內容表無法載入：${path}：${why}`);
}

function object(value, path) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid(path, '需要物件');
}

function fields(value, path, names) {
  object(value, path);
  for (const k of Object.keys(value)) if (!names.includes(k)) invalid(`${path}.${k}`, '未知欄位');
  for (const k of names) if (!Object.hasOwn(value, k)) invalid(`${path}.${k}`, '缺欄位');
}

function list(value, path) {
  if (!Array.isArray(value) || !value.length) invalid(path, '需要非空清單');
  return value;
}

function freeze(value) {
  if (value && typeof value === 'object') {
    for (const entry of Object.values(value)) freeze(entry);
    Object.freeze(value);
  }
  return value;
}

export function loadContent(table, theme) {
  fields(table, 'table', ['startArea', 'areas', 'actions', 'search']);
  const codes = new Set(['searchResult']);
  function register(code, path) {
    if (typeof code !== 'string' || !/^[a-z][a-zA-Z0-9]*$/.test(code)) invalid(path, '代號格式錯誤');
    if (codes.has(code)) invalid(path, `代號重複 ${code}`);
    codes.add(code);
  }
  const areas = Object.create(null);
  list(table.areas, 'table.areas').forEach((area, i) => {
    const path = `table.areas[${i}]`;
    fields(area, path, ['code', 'steps']);
    register(area.code, `${path}.code`);
    if (!Number.isSafeInteger(area.steps) || area.steps < 1) invalid(`${path}.steps`, '需要正整數');
    areas[area.code] = area;
  });
  if (typeof table.startArea !== 'string' || !areas[table.startArea]) invalid('table.startArea', '找不到區域代號');
  list(table.actions, 'table.actions').forEach((code, i) => register(code, `table.actions[${i}]`));
  const s = table.search;
  fields(s, 'table.search', ['actions', 'base', 'minFactor', 'maxFactor']);
  list(s.actions, 'table.search.actions').forEach((code, i) => {
    if (!table.actions.includes(code)) invalid(`table.search.actions[${i}]`, '找不到動作代號');
  });
  for (const k of ['base', 'minFactor', 'maxFactor']) {
    if (!Number.isFinite(s[k]) || s[k] <= 0) invalid(`table.search.${k}`, '需要正數');
  }
  if (s.maxFactor < s.minFactor) invalid('table.search.maxFactor', '不可小於 minFactor');
  object(theme, 'theme');
  for (const [key, value] of Object.entries(theme)) {
    if (!codes.has(key)) invalid(`theme.${key}`, '未知代號');
    if (typeof value !== 'string' || !value.trim() || /[\r\n]/.test(value)) invalid(`theme.${key}`, '需要單行文字');
  }
  freeze(table);
  Object.freeze(theme);
  return Object.freeze({ table, areas: Object.freeze(areas), text: code => Object.hasOwn(theme, code) ? theme[code] : code });
}

export async function readContent(api) {
  async function file(name) {
    const path = `${api.appHome()}/mods/herdr-delve/${name}.json`;
    try {
      const text = await api.readTextFile(path);
      if (text === null) throw new Error('找不到檔案');
      return JSON.parse(text);
    } catch (e) {
      invalid(name, String(e.message).split('\n')[0]);
    }
  }
  const [table, theme] = await Promise.all([file('table'), file('theme')]);
  return loadContent(table, theme);
}
