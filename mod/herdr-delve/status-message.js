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
    state?.stuck?.on ? '⚑ 卡關：連續死亡，未超越這段最遠進度' : '',
    state?.farm?.on ? '↻ 重刷：連續重刷前線以下的已通關格子' : '',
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
  const { text } = game.content;
  const { run } = game.state;
  const pending = game.pendingIntervention;
  if (pending === 'depart') return text('statusReady');
  if (pending && pending !== 'hintSeen') return pendingInterventionText(pending);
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
