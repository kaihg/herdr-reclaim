import { pendingInterventionText } from './camp-view.js';
import { phrase } from './theme-text.js';

export function statusErrorText(game) {
  if (!game) return '';
  if (game.error) return game.error;
  if (game.writeError) return game.writeError;
  if (game.readOnly) return game.readOnlyMessage || '存檔由較新版規則建立；目前為唯讀，請使用較新版 mod。';
  return '';
}

export function routeHintSummary(state) {
  return [
    state?.stuck?.on ? '⚑ 卡關：到營地調整帶出' : '',
    state?.farm?.on ? '↻ 重刷：可在營地查看前線' : '',
  ].filter(Boolean).join('　');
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
  if (!game?.state || !game.content) return '正在讀取冒險…';
  const pending = game.pendingIntervention;
  if (pending && pending !== 'depart' && pending !== 'hintSeen') return pendingInterventionText(pending);
  return sceneNarrative(game, capacity);
}

export function sceneNarrative(game, capacity = Infinity) {
  const { text } = game.content;
  const { run } = game.state;
  if (game.pendingIntervention === 'depart') return text('statusReady');
  if (!run) return phrase(text, 'statusCamp');
  const area = text(run.area);
  if (game.resting) return phrase(text, 'statusRest', { area });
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
