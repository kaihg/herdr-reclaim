import { pendingInterventionText } from './camp-view.js';
import { phrase } from './theme-text.js';

export function statusErrorText(game) {
  if (!game) return '';
  if (game.error) return game.error;
  if (game.writeError) return game.writeError;
  if (game.readOnly) return game.readOnlyMessage || '存檔由較新版規則建立；目前為唯讀，請使用較新版 mod。';
  return '';
}

export function blockedNarrative(game) {
  if (game.writeError) return '無法寫入冒險進度。請保留存檔與備份，並檢查儲存空間與寫入權限。';
  if (game.error) return !game.content ? '無法載入冒險內容。請確認安裝完整。'
    : '無法讀取冒險存檔。這次沒有覆寫原檔。請先保留原檔與備份，再請協助檢查。';
  if (game.newerRules) return '可以查看進度，目前不能繼續冒險。請使用支援此存檔的新版。';
  return game.recovered ? '無法存取主存檔，目前顯示備份。請保留兩份檔案並檢查讀取權限。'
    : '無法存取備份，目前不寫入進度。請保留兩份檔案並檢查讀取權限。';
}

export function gameScene(game) {
  const { state, content, rules } = game;
  if (game.readOnly) return `存檔中的隊伍在${state.run ? content.text(state.run.area) : '營地'}。`;
  if (game.pendingIntervention === 'depart') return content.text('statusReady');
  if (state.run) return sceneNarrative(game);
  return `前往${content.text(rules.departureArea(state.cell))}`;
}

export function restMarker(game) {
  return game.state.run && game.resting && !game.readOnly ? '☾ 歇息' : '';
}

export function* routeHints(state) {
  if (state.stuck?.on) yield { mark: 'stuckMark', command: 'campSection:carry', label: '調整帶出' };
  if (state.farm?.on) yield { mark: 'farmMark', command: 'campSection:next', label: '查看前線' };
}

export function statusMarkers(game) {
  if (!game?.content || statusErrorText(game)) return '';
  const { text } = game.content;
  const stuck = game.state?.stuck?.on && text('stuckMark');
  const farm = game.state?.farm?.on && text('farmMark');
  return stuck && farm ? `${stuck} ${farm}` : stuck || farm || '';
}

export function statusNarrative(game, capacity = 28) {
  if (statusErrorText(game)) return game.content ? game.content.text('statusBlocked') : game.playerError || 'statusBlocked';
  if (!game?.state || !game.content) return '正在翻開冒險紀錄…';
  const pending = game.pendingIntervention;
  if (pending && pending !== 'depart' && pending !== 'hintSeen') return pendingInterventionText(pending);
  const run = game.state.run;
  if (game.resting && run && run.cur?.kind !== 'fight') {
    return phrase(game.content.text, 'statusRest', { area: game.content.text(run.area) });
  }
  return sceneNarrative(game, capacity);
}

export function sceneNarrative(game, capacity = Infinity) {
  const { text } = game.content;
  const { run } = game.state;
  if (game.pendingIntervention === 'depart') return text('statusReady');
  if (!run) return phrase(text, 'statusCamp');
  const area = text(run.area);
  if (run.supply) return text('statusSupply');
  if (run.cur?.kind === 'fight') {
    const units = run.cur.units;
    const gate = units.find(unit => unit.side === 'enemy' && unit.gatekeeper);
    const foe = gate || units.find(unit => unit.side === 'enemy');
    if (foe) {
      const key = gate ? 'statusGate' : 'statusEnemy';
      const slots = { enemy: text(foe.sp), area };
      const sentence = phrase(text, key, slots);
      return sentence.length > capacity ? phrase(text, `${key}Short`, slots) : sentence;
    }
  }
  return phrase(text, run.cur?.kind === 'search' ? 'statusSearch' : 'statusMarch', { area });
}
