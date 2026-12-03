import { div } from 'gpui-kit';
import { journalZones, loreCode, zoneComplete } from './journal.js';
import { recordWindows } from './record-window.js';

const sections = { summaries: '局摘要', dex: '圖鑑', pages: '殘頁' };
const outcomes = { retreat: '撤退', death: '死亡', clear: '通關' };
const pageSize = 12;

export function journalCommand(view, cmd) {
  if (cmd === 'closeJournal' || cmd === 'openCamp' || cmd === 'showScene') {
    view.journal = null;
    if (cmd === 'showScene') {
      view.campPage = false;
      view.sceneScroll.scroll_to_item(0);
      return true;
    }
    return cmd === 'closeJournal';
  }
  if (cmd === 'openJournal' || cmd === 'openRecords') {
    view.campPage = false;
    view.journal = view[cmd] ??= { section: cmd === 'openJournal' ? 'summaries' : 'records', offset: 0,
      period: view.game.state?.run ? 'current' : 'previous', detail: null };
    return true;
  }
  const j = view.journal;
  if (!j || typeof cmd !== 'string') return false;
  const [action, value] = cmd.split(':');
  if (action === 'journalSection' && Object.hasOwn(sections, value)) j.section = value;
  else if (action === 'recordRun' && ['current', 'previous'].includes(value)) j.period = value;
  else if (action === 'journalDetail') { j.detail = j.detail === value ? null : value; return true; }
  else if (action === 'journalOffset' && /^\d+$/.test(value)) { j.offset = Number(value); return true; }
  else return false;
  j.detail = null;
  j.offset = 0;
  return true;
}

export function journalLink(command, label, dispatch, t, selected = false) {
  return div().id(command).self_start().px(8).py(4).rounded(4).bg(selected ? t.accent : t.surface)
    .text_color(selected ? t.solid_foreground : t.foreground).cursor_pointer()
    .on_click((_e, click) => click.spawn(async task => { await dispatch(command); task.notify(); })).child(label);
}

export function renderJournal(page, game, view, t, dispatch, cellTitle, recordText) {
  const { state, content, records } = game, { text, table } = content;
  const j = view.journal, fullLog = j.section === 'records';
  const row = () => div().flex().flex_wrap().gap(6);
  const link = (cmd, title, selected) => journalLink(cmd, title, dispatch, t, selected);
  const line = value => page.child(div().child(value));
  page.child(row().child(div().text_size(20).child(fullLog ? '全部紀錄' : '旅誌'))
    .child(link('closeJournal', '‹ 主畫面')));
  const tabs = row();
  if (fullLog) {
    for (const [key, title] of [['current', '本局'], ['previous', '上一局']]) tabs.child(link(`recordRun:${key}`, title, j.period === key));
  } else {
    for (const [key, title] of Object.entries(sections)) tabs.child(link(`journalSection:${key}`, title, j.section === key));
  }
  page.child(tabs);
  function range(count) {
    const offset = Math.min(j.offset, count ? Math.floor((count - 1) / pageSize) * pageSize : 0);
    const end = Math.min(count, offset + pageSize);
    if (count > pageSize) {
      const nav = row();
      if (offset) nav.child(link(`journalOffset:${offset - pageSize}`, '‹ 較新'));
      nav.child(div().child(`${offset + 1}–${end} / ${count}`));
      if (end < count) nav.child(link(`journalOffset:${end}`, '較早 ›'));
      page.child(nav);
    }
    return [offset, end];
  }
  if (fullLog) {
    const [lo, hi] = recordWindows(records, !!state.run, table.journal.recordLimit)[j.period];
    const [offset, end] = range(hi - lo);
    line('目前可查看本局與上一局；更早請到旅誌查看局摘要。');
    if (lo === hi) line(j.period === 'previous' ? '上一局還沒有紀錄' : state.run ? '還沒走完第一步。' : '還沒出發。出發後，經過的事會記在這裡。');
    for (let i = hi - end; i < hi - offset; i++) line(recordText(game, records[i]));
  } else if (j.section === 'summaries') {
    const summaries = state.summaries || [];
    if (!summaries.length) line('還沒有局摘要。完成一局後，這裡會留下結果。');
    const [offset, end] = range(summaries.length);
    for (let n = offset; n < end; n++) {
      const i = summaries.length - n - 1, s = summaries[i];
      line(`第 ${i + 1} 局　${cellTitle(game, s.cell)}・${outcomes[s.outcome]}　止步：${s.gatekeeper ? text(s.gatekeeper) : '—'}`);
      line(`結算貨幣 ${s.currency}　素材 ${s.materialCount} 件　入庫 ${s.stored} 隻　未入庫 ${s.missed} 隻　首次捕捉 ${s.firstCaught} 種`);
      page.child(link(`journalDetail:${i}`, j.detail === String(i) ? '收合素材明細' : '素材明細 ›'));
      if (j.detail === String(i)) line(Object.entries(s.materials).filter(([, n]) => n).map(([key, n]) => `${text(key)} ×${n}`).join('、') || '沒有素材');
    }
  } else if (j.section === 'dex') {
    const dex = state.dex || {};
    for (const [zone, entries] of Object.entries(journalZones(content.areas))) {
      line(`${text(zone)}・${zoneComplete(entries, dex, table.gatekeepers) ? '圖鑑完成' : '圖鑑未完成'}`);
      for (const code of entries) {
        const e = dex[code] || {}, gate = !!table.gatekeepers[code];
        const seen = e.seen || e.caught || e.beaten;
        page.child(link(`journalDetail:${code}`, `${text(code)}　${seen ? '見過' : '未見過'}・${gate ? e.beaten ? '打倒過' : '未打倒' : e.caught ? '捕捉過' : '未捕捉'} ›`));
        if (j.detail !== code) continue;
        const unlocked = e.lore ?? (seen ? 1 : 0);
        line(`熟悉度 ${e.familiarity ?? (seen ? 1 : 0)}　記載 ${unlocked}/3${gate ? '' : e.shinySeen ? '　見過異色' : '　未見過異色'}`);
        if (!seen) line('遇見牠後，會寫下第一段記載。');
        if (seen) {
          const entry = gate ? table.gatekeepers[code] : table.species[code];
          line(`${text(`type:${entry.type}`)}・${gate ? '固定技能' : '候選技能'}：${entry.skills.map(skill => text(`skill:${skill}`)).join('、')}`);
          if (!gate) {
            const traits = new Set(state.storage.filter(ind => ind.sp === code && ind.trait).map(ind => text(ind.trait)));
            if (traits.size) line(`倉庫：${[...traits].join('、')}`);
          }
        }
        for (let part = 1; part <= unlocked; part++) line(text(loreCode(code, part)));
      }
    }
  } else {
    const pages = state.pages || [];
    if (!pages.length) line('首次打倒守門者等里程碑會留下殘頁。');
    for (const code of pages) line(text(code));
    line('主題包權利聲明：請見模組目錄的 THEME-NOTICE。');
  }
  return page;
}
