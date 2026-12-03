import { div } from 'gpui-kit';
import { journalZones, loreCode, zoneComplete } from './journal.js';
import { recordWindows } from './record-window.js';
import { importantRecord, recordText } from './scene-results.js';
import { pageTitle } from './theme-text.js';
import { amountText } from './camp-options.js';

import { sections, summaryCounts } from './journal-reading.js';
const outcomes = { retreat: '撤退', death: '死亡', clear: '通關' };
const pageSize = 12;

export function importantLine(value, t) {
  return div().text_color(t.accent).child(value);
}
export function journalLink(command, label, dispatch, t, selected = false) {
  return div().id(command).self_start().px(8).py(4).rounded(4).bg(selected ? t.accent : t.surface)
    .text_color(selected ? t.solid_foreground : t.foreground).cursor_pointer()
    .on_click((_e, click) => click.spawn(async task => { await dispatch(command); task.notify(); })).child(label);
}

export function renderJournal(page, game, view, t, dispatch, cellTitle) {
  const { state, content, records } = game, { text, table } = content;
  const j = view.journal, fullLog = j.section === 'records';
  const row = () => div().flex().flex_wrap().gap(6);
  const link = (cmd, title, selected) => journalLink(cmd, title, dispatch, t, selected);
  const line = value => page.child(div().child(value));
  const prose = value => div().min_w(0).w_full().max_w(620).flex_none().whitespace_normal().child(value);
  const units = values => {
    const group = row();
    for (const value of values) group.child(div().flex_none().whitespace_nowrap().child(value));
    return group;
  };
  page.child(row().child(div().text_size(20).child(fullLog ? '全部紀錄' : '旅誌'))
    .child(link('closeJournal', '‹ 回到冒險')));
  const tabs = row();
  if (fullLog) {
    page.child(prose('目前可查看本局與上一局；更早請到旅誌'));
    for (const [key, title] of [['current', '本局'], ['previous', '上一局']])
      tabs.child(link(`recordRun:${key}`, j.period === key ? `${title} ✓` : title, j.period === key));
  } else {
    for (const [key, title] of Object.entries(sections)) tabs.child(link(`journalSection:${key}`, j.section === key ? `${title} ✓` : title, j.section === key));
  }
  page.child(tabs);
  function range(count) {
    const offset = Math.min(j.offset, count ? Math.floor((count - 1) / pageSize) * pageSize : 0);
    const end = Math.min(count, offset + pageSize);
    if (fullLog ? count > 0 : count > pageSize) {
      const nav = row();
      if (offset) nav.child(link(`journalOffset:${offset - pageSize}`, '‹ 較新'));
      if (!fullLog) nav.child(div().child(`${offset + 1}–${end} / ${count}`));
      if (end < count) nav.child(link(`journalOffset:${end}`, '較早 ›'));
      if (fullLog) nav.child(link('toggleRecordCount', `共 ${count} 筆 ${j.showCount ? '▾' : '›'}`));
      page.child(nav);
      if (fullLog && j.showCount)
        page.child(div().text_color(t.muted).child(`目前顯示第 ${count - end + 1}–${count - offset} 筆（由早至新）`));
    }
    return [offset, end];
  }
  if (fullLog) {
    const [lo, hi] = recordWindows(records, !!state.run, table.journal.recordLimit)[j.period];
    page.child(div().mt(4).text_size(18).child(j.period === 'previous' ? '上一局紀錄' : '本局紀錄'));
    const [offset, end] = range(hi - lo);
    if (lo === hi) line(j.period === 'previous' ? '上一局還沒有紀錄' : state.run ? '還沒走完第一步。' : '還沒出發。出發後，經過的事會記在這裡。');
    for (let i = hi - end; i < hi - offset; i++) {
      const event = records[i];
      let result = recordText(game, event);
      const block = div().flex().flex_col().gap(2).min_w(0).w_full().max_w(620).flex_none().whitespace_normal();
      if (event.kind === 'composition') block.child(div().mt(4).text_size(16).child('進入區域'));
      else if (event.kind === 'end') block.p(8).bg(t.surface).child(div().text_size(18).child('局末結算'));
      else if (event.kind === 'win' || event.kind === 'wipe' || event.kind === 'flee') result = `遭遇結果｜${result}`;
      block.child(importantRecord(event) ? importantLine(`重要結果｜${result}`, t) : div().child(result));
      page.child(block);
    }
  } else if (j.section === 'summaries') {
    const summaries = state.summaries || [];
    if (!summaries.length) line('還沒有局摘要。完成一局後，這裡會留下結果。');
    const [offset, end] = range(summaries.length);
    for (let n = offset; n < end; n++) {
      const i = summaries.length - n - 1, s = summaries[i];
      const expanded = j.detail === String(i);
      const card = div().flex().flex_col().flex_none().gap(4).py(6)
        .child(div().text_size(17).child(`${outcomes[s.outcome]}｜${cellTitle(game, s.cell)}`))
        .child(units([`結算 ${amountText(s.currency)} 貨幣、`, `素材 ${amountText(s.materialCount)} 件`]));
      if (s.outcome === 'death' && Object.hasOwn(table.gatekeepers, s.gatekeeper))
        card.child(div().child(`止步：${text(s.gatekeeper)}`));
      const highlights = summaryCounts(s, false);
      if (highlights.length) card.child(units(highlights));
      card.child(link(`journalDetail:${i}`, `第 ${i + 1} 局・${expanded ? '收合明細' : '查看明細 ›'}`));
      if (expanded) {
        const zeros = summaryCounts(s, true);
        if (zeros.length) card.child(units(zeros));
        const materials = Object.entries(s.materials).filter(([, n]) => n).map(([key, n]) => `${text(key)} ×${amountText(n)}`);
        card.child(materials.length ? units(materials) : div().child('沒有素材'));
      }
      page.child(card);
    }
  } else if (j.section === 'dex') {
    const dex = state.dex || {};
    for (const [zone, entries] of Object.entries(journalZones(content.areas))) {
      line(`${text(zone)}・${zoneComplete(entries, dex, table.gatekeepers) ? '圖鑑完成' : '圖鑑未完成'}`);
      for (const code of entries) {
        const e = dex[code] || {}, gate = !!table.gatekeepers[code];
        const seen = e.seen || e.caught || e.beaten;
        const status = gate ? `守門者・${e.beaten ? '打倒過' : seen ? '見過，未打倒' : '未見過，未打倒'}`
          : e.caught ? '捕捉過' : seen ? '見過，未捕捉' : '未見過';
        page.child(link(`journalDetail:${code}`, `${text(code)}｜${status} ${j.detail === code ? '⌄' : '›'}`));
        if (j.detail !== code) continue;
        const unlocked = e.lore ?? (seen ? 1 : 0);
        if (!seen) line('遇見牠後，會寫下第一段記載。');
        for (let part = 1; part <= unlocked; part++) page.child(prose(text(loreCode(code, part))));
        line(`熟悉度 ${e.familiarity ?? (seen ? 1 : 0)}　記載 ${unlocked}/3${gate ? '' : e.shinySeen ? '　見過異色' : '　未見過異色'}`);
        if (seen) {
          const entry = gate ? table.gatekeepers[code] : table.species[code];
          line(`${text(`type:${entry.type}`)}・${gate ? '固定技能' : '候選技能'}：${entry.skills.map(skill => text(`skill:${skill}`)).join('、')}`);
          if (!gate) {
            const traits = new Set(state.storage.filter(ind => ind.sp === code && ind.trait).map(ind => text(ind.trait)));
            if (traits.size) line(`倉庫：${[...traits].join('、')}`);
          }
        }
      }
    }
  } else {
    const pages = state.pages || [];
    if (!pages.length) line('首次打倒守門者等里程碑會留下殘頁。');
    for (const code of pages) {
      const story = text(code);
      const title = pageTitle(story);
      if (title) page.child(div().mt(8).text_size(17).child(title));
      page.child(prose(story.slice(title.length).trimStart()));
    }
    line('主題包權利聲明：請見模組目錄的 THEME-NOTICE。');
  }
  return page;
}
