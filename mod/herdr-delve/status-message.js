import { pendingInterventionText } from './camp-view.js';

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
  const markers = [
    game.state.stuck?.on ? '⚑ 卡關' : '',
    game.state.farm?.on ? '↻ 重刷' : '',
  ].filter(Boolean);
  const suffix = markers.length ? `　${markers.join('　')}` : '';
  if (game.pendingIntervention) return `${pendingInterventionText(game.pendingIntervention)}${suffix}`;
  if (!run) return `在營地，等你出發${suffix}`;
  if (game.resting) return `☾ 歇息・${game.content.text(run.area)}（停在這一步中途）${suffix}`;

  const area = game.content.text(run.area);
  const split = run.cell.lastIndexOf(':');
  const zone = game.content.text(split < 0 ? run.cell : run.cell.slice(0, split));
  const layer = split < 0 ? 'normal' : run.cell.slice(split + 1);
  const layerName = /^affix\d+$/.test(layer) ? `詞綴層 ${layer.slice(5)}` : game.content.text(layer);
  const enemy = run.cur?.kind === 'fight' && run.cur.units.find(unit => unit.side === 'enemy');
  return `▸ 行進中・${zone}・${layerName}・${area}・第 ${run.step} 步${enemy ? `・與${game.content.text(enemy.sp)}交戰` : ''}${suffix}`;
}
