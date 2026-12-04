import { importantRecord, recordText } from './scene-results.js';

export const sections = { summaries: '局摘要', dex: '圖鑑', pages: '殘頁' };

export function journalRecordText(game, event) {
  const result = recordText(game, event);
  return (event.kind === 'win' || event.kind === 'flee') && !importantRecord(event) ? `遭遇結果｜${result}` : result;
}

// Nonzero catches belong on the closed summary; keep the zero counts available in details.
export function summaryCounts(s, zeros) {
  const counts = [];
  if ((s.firstCaught === 0) === zeros) counts.push(`首次捕捉 ${s.firstCaught} 種`);
  if ((s.stored === 0) === zeros) counts.push(`入庫 ${s.stored} 隻`);
  if ((s.missed === 0) === zeros) counts.push(`未入庫 ${s.missed} 隻`);
  return counts;
}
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
  if (cmd === 'toggleRecordCount' && j.section === 'records') {
    j.showCount = !j.showCount;
    return true;
  }
  if (action === 'journalSection' && Object.hasOwn(sections, value)) j.section = value;
  else if (action === 'recordRun' && j.section === 'records' && ['current', 'previous'].includes(value)) {
    j.period = value;
    j.showCount = false;
    view.recordsScroll?.scroll_to_item(0);
  }
  else if (action === 'journalDetail') { j.detail = j.detail === value ? null : value; return true; }
  else if (action === 'journalOffset' && /^\d+$/.test(value)) {
    j.offset = Number(value);
    if (j.section === 'records') view.recordsScroll?.scroll_to_item(0);
    return true;
  }
  else return false;
  j.detail = null;
  j.offset = 0;
  return true;
}
