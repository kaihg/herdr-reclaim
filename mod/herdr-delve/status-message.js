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

export function statusNarrative(game) {
  const error = statusErrorText(game);
  if (error) return error;
  if (!game?.state || !game?.content) return '正在讀取冒險…';

  const run = game.state.run;
  const { text } = game.content;
  const markers = [
    game.state.stuck?.on ? text('stuckMark') : '',
    game.state.farm?.on ? text('farmMark') : '',
  ].filter(Boolean);
  const suffix = markers.length ? `　${markers.join('　')}` : '';
  if (game.pendingIntervention) return `${pendingInterventionText(game.pendingIntervention)}${suffix}`;
  if (!run) return text('statusCamp') + suffix;
  if (game.resting) return phrase(text, 'statusRest', { area: text(run.area) }) + suffix;

  const area = game.content.text(run.area);
  const split = run.cell.lastIndexOf(':');
  const zone = game.content.text(split < 0 ? run.cell : run.cell.slice(0, split));
  const layer = split < 0 ? 'normal' : run.cell.slice(split + 1);
  const layerName = /^affix\d+$/.test(layer) ? `詞綴層 ${layer.slice(5)}` : game.content.text(layer);
  const enemy = run.cur?.kind === 'fight' && run.cur.units.find(unit => unit.side === 'enemy');
  const encounter = enemy ? phrase(text, 'statusEnemy', { enemy: text(enemy.sp) }) : '';
  return phrase(text, 'statusMarch', { zone, layer: layerName, area, step: run.step, encounter }) + suffix;
}
