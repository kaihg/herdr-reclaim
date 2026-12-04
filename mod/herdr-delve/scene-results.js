import { pageTitle, phrase } from './theme-text.js';
import { hintRecordText } from './hint-message.js';
import { amountText } from './camp-options.js';
import { cellParts } from './ladder.js';

export function cellTitle(game, cell, layerOnly = false) {
  const [zone, layer] = cellParts(cell);
  const title = /^affix\d+$/.test(layer) ? `詞綴層 ${layer.slice(5)}` : game.content.text(layer);
  return layerOnly ? title : `${game.content.text(zone)}・${title}`;
}

function actionText(game) {
  const { action, content: { text } } = game;
  if (!action) return phrase(text, 'idleAction');
  if (typeof action === 'string') return phrase(text, action);
  return phrase(text, action.code, {
    actor: action.actor && text(action.actor), target: action.target && text(action.target),
    value: Math.max(0, Math.round(action.value)), level: action.level, count: action.count,
    traitTier: action.traitTier, trait: action.trait && text(action.trait), shiny: action.shiny ? '✨' : '',
  });
}

function captureText(text, capture) {
  const success = phrase(text, 'captureSuccess', { target: text(capture.sp), shiny: capture.shiny ? ' ✨ 異色' : '' });
  const trait = capture.trait ? `（${text(capture.trait)}）` : '';
  const destination = capture.joined === true ? '，加入隊伍' : capture.joined === false
    ? `，${capture.allLocked ? '隊伍都鎖定' : '沒有可替換夥伴'}，局末入庫` : '';
  return `${success}${trait}${capture.isNew === true ? '，首次捕捉' : ''}${destination}`;
}

function outcomeTitle(game, event) {
  const { text, areas } = game.content;
  if (event.kind === 'end') {
    if (event.outcome === 'death') return text('deathRecord');
    if (event.outcome === 'clear') return phrase(text, 'clearRecord', { target: text(areas[event.area]?.gatekeeper || event.area) });
  }
  if (event.kind === 'supply') return text('returnRecord');
  if (event.gatekeeper) return `打倒${text(event.gatekeeper)}${event.nextArea ? `，前往${text(event.nextArea)}` : ''}`;
  return '';
}

export function recordText(game, event) {
  const text = game.content.text;
  const captures = event.captures?.map(capture => captureText(text, capture)).join('；');
  const stepResult = line => [captures, line, event.level && phrase(text, 'levelUp', { level: event.level })].filter(Boolean).join('；');
  switch (event.kind) {
    case 'page': return phrase(text, 'pageRecord', { page: pageTitle(text(event.page)) || event.page });
    case 'migration': case 'recovery': return event.message;
    case 'modifiersUnlocked': return text('modsUnlocked');
    case 'storageFull': return phrase(text, 'storageFull', { count: event.count });
    case 'hint': return hintRecordText(game.content, event);
    case 'composition': {
      // Historical records used "balanced" for the mix now named "even".
      const mix = event.composition === 'balanced' ? 'even' : event.composition;
      return `${text(event.area)}：${text(mix)}`;
    }
    case 'win': case 'wipe': {
      const foes = event.foes.map(f => `${text(f.sp)}×${f.count}`).join('・');
      const result = phrase(text, event.kind === 'win' ? 'encounterWin' : 'wipe', { area: text(event.area), foes });
      return stepResult(event.gatekeeper ? `${outcomeTitle(game, event)}；${result}` : result);
    }
    case 'search': {
      const materials = event.materials?.length ? `，找到${event.materials.map(text).join('、')}` : '';
      return stepResult(phrase(text, 'searchResult', { step: event.step, amount: amountText(event.amount), materials }));
    }
    case 'supply': return `${outcomeTitle(game, event)}；補給後重試${text(event.area)}第 ${event.step} 步`;
    case 'flee': return stepResult(phrase(text, 'flee', { area: text(event.area), step: event.step }));
    case 'end': {
      const title = outcomeTitle(game, event);
      const amount = amountText(event.settled);
      const lines = [title ? `${title}，結算貨幣 ${amount}（${Math.round(event.rate * 100)}%）`
        : phrase(text, 'retreatRecord', { amount })];
      for (const [code, amount] of Object.entries(event.settledMaterials || {})) if (amount) lines.push(`${text(code)} ${amountText(amount)}`);
      if (event.catches) lines.push(`捕捉入庫 ${event.catches} 隻`);
      if (event.storageMissed) lines.push(`未入庫 ${event.storageMissed} 隻`);
      // Older end rows did not distinguish a new unlock from an already open cell.
      if (event.unlocked && event.nextCell) lines.push(phrase(text, 'unlockRecord', { cell: cellTitle(game, event.unlocked) }));
      if (event.nextCell) lines.push(`下一局已出發：${cellTitle(game, event.nextCell)}`);
      else if (title) lines.push('局末自動出發');
      return stepResult(lines.join('；'));
    }
    default: return text(event.kind);
  }
}

// Pinning includes setbacks and level gains. Reserve the accent for rewards.
export function accentResult(row) {
  return !!(row.captures?.length || row.kind === 'modifiersUnlocked' ||
    (row.kind === 'end' && (row.outcome === 'clear' || (row.unlocked && row.nextCell))));
}

export function importantRecord(row) {
  return !!(row.level || row.gatekeeper || row.captures?.length || row.kind === 'supply' ||
    (row.kind === 'end' && (row.outcome === 'clear' || row.outcome === 'death')));
}

// Live captures belong to the encounter until its one step record is written. The
// latest important row then stays pinned; ordinary steps cannot evict it.
export function sceneMoments(game) {
  const { run } = game.state, text = game.content.text;
  const action = run && !game.readOnly && !game.resting ? actionText(game) : '';
  const capture = run?.cur?.captures?.at(-1);
  if (capture) return { action, live: captureText(text, capture), liveCapture: true };
  let betweenSteps = !!run && !run.cur;
  for (let i = game.records.length - 1; i >= 0; i--) {
    const row = game.records[i];
    if (importantRecord(row)) {
      const live = [];
      const liveCapture = betweenSteps && row.kind !== 'end' && !!row.captures?.length;
      if (liveCapture) live.push(captureText(text, row.captures[0]));
      if (betweenSteps && row.level) live.push(phrase(text, 'levelUp', { level: row.level }));
      return { action, pinned: row, title: betweenSteps && !game.resting ? outcomeTitle(game, row) : '', live: live.join('；'), liveCapture };
    }
    if (['win', 'wipe', 'flee', 'search', 'end'].includes(row.kind)) betweenSteps = false;
  }
  return { action };
}
