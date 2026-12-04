import { div, image } from 'gpui-kit';
import { settings } from 'herdr';
import { journalZones, loreCode } from './journal.js';
import { collectionEntry } from './journal-collection.js';
import { rasterSize } from './theme-art.js';
import { recordWindows } from './record-window.js';
import { accentResult, importantRecord, recordText } from './scene-results.js';
import { pageTitle } from './theme-text.js';
import { amountText } from './camp-options.js';
import { card, commandControl, commandLink, heading, numberText, sectionLabel } from './ui-kit.js';

import { sections, summaryCounts } from './journal-reading.js';
const outcomes = { retreat: ['撤退', 'ansi3'], death: ['死亡', 'ansi1'], clear: ['通關', 'ansi2'] };
const pageSize = 12;

export function recordLine(value, event, t) {
  return div().text_color(accentResult(event) ? t.accent : t.foreground).child(value);
}

function collectionMark(initial, portrait, size, repaint, cx, t) {
  const sprite = portrait ? image(portrait).w(size).h(size) : null;
  if (repaint.use(portrait, cx)) return sprite;
  const badge = div().flex().items_center().justify_center().w(40).h(40).rounded(5)
    .border_1().border_color(t.muted).bg(t.background).text_color(t.foreground).text_size(18).font_semibold().child(initial);
  if (!sprite) return badge;
  // The native loader only starts on paint. Leave the image mounted behind
  // an opaque badge until the first scheduled redraw.
  return div().relative().w(size).h(size).child(sprite)
    .child(div().absolute().inset_0().flex().items_center().justify_center().bg(t.chrome).child(badge));
}

export function renderJournal(page, game, view, t, dispatch, cellTitle, cx) {
  const { state, content, records } = game, { text, table } = content;
  const j = view.journal, fullLog = j.section === 'records';
  const row = () => div().flex().flex_wrap().gap(6);
  const panel = () => card(t, view.narrow);
  const link = (cmd, title, selected) => commandLink(cmd, title, dispatch, t, selected);
  const prose = value => div().min_w(0).w_full().max_w(620).flex_none().whitespace_normal().child(value);
  const units = values => {
    const group = row();
    for (const value of values) group.child(numberText(value).flex_none().whitespace_nowrap());
    return group;
  };
  const header = panel().child(sectionLabel('冒險手記', t)).child(row().items_center()
    .child(heading(fullLog ? '全部紀錄' : '旅誌')).child(link('closeJournal', '回到冒險')));
  const tabs = row();
  if (fullLog) {
    header.child(prose('目前可查看本局與上一局；更早請到旅誌'));
    for (const [key, title] of [['current', '本局'], ['previous', '上一局']])
      tabs.child(link(`recordRun:${key}`, title, j.period === key));
  } else {
    for (const [key, title] of Object.entries(sections)) tabs.child(link(`journalSection:${key}`, title, j.section === key));
  }
  header.child(tabs);
  page.child(header);
  function range(parent, count) {
    const offset = Math.min(j.offset, count ? Math.floor((count - 1) / pageSize) * pageSize : 0);
    const end = Math.min(count, offset + pageSize);
    if (fullLog ? count > 0 : count > pageSize) {
      const nav = row();
      if (offset) nav.child(link(`journalOffset:${offset - pageSize}`, '較新'));
      if (!fullLog) nav.child(numberText(`${offset + 1}–${end} / ${count}`));
      if (end < count) nav.child(link(`journalOffset:${end}`, '較早'));
      if (fullLog) nav.child(link('toggleRecordCount', `共 ${count} 筆${j.showCount ? '・收合' : ''}`));
      parent.child(nav);
      if (fullLog && j.showCount)
        parent.child(numberText(`目前顯示第 ${count - end + 1}–${count - offset} 筆（由早至新）`).text_color(t.muted));
    }
    return [offset, end];
  }
  if (fullLog) {
    const [lo, hi] = recordWindows(records, !!state.run, table.journal.recordLimit)[j.period];
    const list = panel().child(sectionLabel(j.period === 'previous' ? '上一局紀錄' : '本局紀錄', t));
    const [offset, end] = range(list, hi - lo);
    if (lo === hi) list.child(prose(j.period === 'previous' ? '上一局還沒有紀錄' : state.run ? '還沒走完第一步。' : '還沒出發。出發後，經過的事會記在這裡。'));
    for (let i = hi - end; i < hi - offset; i++) {
      const event = records[i];
      let result = recordText(game, event);
      const block = div().flex().flex_col().gap(2).min_w(0).w_full().max_w(620).flex_none().whitespace_normal();
      if (event.kind === 'composition') block.child(sectionLabel('進入區域', t));
      else if (event.kind === 'end') block.child(heading('局末結算'));
      else if (event.kind === 'win' || event.kind === 'wipe' || event.kind === 'flee') result = `遭遇結果｜${result}`;
      block.child(recordLine(importantRecord(event) ? `重要結果｜${result}` : result, event, t));
      list.child(block);
    }
    page.child(list);
  } else if (j.section === 'summaries') {
    const summaries = state.summaries || [];
    const list = div().flex().flex_col().flex_none().gap(8).child(sectionLabel('局摘要', t));
    if (!summaries.length) list.child(prose('還沒有局摘要。完成一局後，這裡會留下結果。'));
    const [offset, end] = range(list, summaries.length);
    for (let n = offset; n < end; n++) {
      const i = summaries.length - n - 1, s = summaries[i];
      const expanded = j.detail === String(i);
      const [outcome, ink] = outcomes[s.outcome];
      const entry = panel().child(div().flex().items_center().gap(7)
        .child(div().w(9).h(15).flex_none().rounded(2).bg(t[ink]))
        .child(heading(`${outcome}｜${cellTitle(game, s.cell)}`).min_w(0)))
        .child(units([`結算 ${amountText(s.currency)} 貨幣、`, `素材 ${amountText(s.materialCount)} 件`]));
      if (s.outcome === 'death' && Object.hasOwn(table.gatekeepers, s.gatekeeper))
        entry.child(div().child(`止步：${text(s.gatekeeper)}`));
      const highlights = summaryCounts(s, false);
      if (highlights.length) entry.child(units(highlights));
      entry.child(link(`journalDetail:${i}`, `第 ${i + 1} 局・${expanded ? '收合明細' : '查看明細'}`));
      if (expanded) {
        const zeros = summaryCounts(s, true);
        if (zeros.length) entry.child(units(zeros));
        const materials = Object.entries(s.materials).filter(([, n]) => n).map(([key, n]) => `${text(key)} ×${amountText(n)}`);
        entry.child(materials.length ? units(materials) : div().child('沒有素材'));
      }
      list.child(entry);
    }
    page.child(list);
  } else if (j.section === 'dex') {
    const dex = state.dex || {};
    const size = rasterSize(48, settings().zoom);
    for (const [zone, entries] of Object.entries(journalZones(content.areas))) {
      const title = row().items_center();
      const group = div().flex().flex_col().min_w(0).gap(view.narrow ? 3 : 5);
      let completed = 0;
      for (const code of entries) {
        const { record: e, gate, complete, seen, status, name, portrait, initial } = collectionEntry(content, dex, code, t);
        if (complete) completed++;
        const mark = collectionMark(initial, portrait, size, view.artRepaint, cx, t);
        const icon = div().flex().w(Math.max(size, 40)).flex_none().items_center().justify_center()
          .opacity(complete ? 1 : seen ? 0.78 : 0.5).child(mark);
        const cmd = `journalDetail:${code}`;
        const line = div().id(cmd).flex().items_center().gap(6).min_w(0).w_full()
          .border_b(1).border_color(t.border).child(icon);
        group.child(commandControl(line, cmd, `${name}｜${status}${j.detail === code ? '・收合' : ''}`, dispatch, t, { kind: 'link' }));
        if (j.detail !== code) continue;
        const unlocked = e.lore ?? (seen ? 1 : 0);
        if (!seen) group.child(prose('遇見牠後，會寫下第一段記載。'));
        for (let part = 1; part <= unlocked; part++) group.child(prose(text(loreCode(code, part))));
        group.child(numberText(`熟悉度 ${e.familiarity ?? (seen ? 1 : 0)}　記載 ${unlocked}/3${gate ? '' : e.shinySeen ? '　見過異色' : '　未見過異色'}`));
        if (seen) {
          const entry = gate ? table.gatekeepers[code] : table.species[code];
          group.child(prose(`${text(`type:${entry.type}`)}・${gate ? '固定技能' : '候選技能'}：${entry.skills.map(skill => text(`skill:${skill}`)).join('、')}`));
          if (!gate) {
            const traits = new Set(state.storage.filter(ind => ind.sp === code && ind.trait).map(ind => text(ind.trait)));
            if (traits.size) group.child(prose(`倉庫：${[...traits].join('、')}`));
          }
        }
      }
      title.child(heading(`${text(zone)}・${completed === entries.size ? '圖鑑完成' : '圖鑑未完成'}`))
        .child(numberText(`${completed}／${entries.size}`));
      page.child(panel().child(sectionLabel('圖鑑', t)).child(title).child(group));
    }
  } else {
    const pages = state.pages || [];
    if (!pages.length) page.child(panel().child(sectionLabel('殘頁', t)).child(prose('首次打倒守門者等里程碑會留下殘頁。')));
    for (const code of pages) {
      const story = text(code);
      const title = pageTitle(story);
      const entry = panel().gap(12).py(14).mb(6).child(sectionLabel('殘頁', t));
      if (title) entry.child(heading(title));
      page.child(entry.child(prose(story.slice(title.length).trimStart()).line_height('25px')));
    }
    page.child(prose('主題包權利聲明：請見模組目錄的 THEME-NOTICE。').py(8).text_size(12).text_color(t.muted));
  }
  return page;
}
