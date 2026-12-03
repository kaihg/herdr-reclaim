import { div } from 'gpui-kit';
import { h_flex } from 'gpui-base';
import { exec } from 'herdr';
import { pendingInterventionText } from './camp-view.js';
import { statusErrorText } from './status-message.js';

function narrative(game) {
  if (game.error) return statusErrorText(game.error);
  if (game.writeError) return statusErrorText(game.writeError);
  if (game.readOnly) return statusErrorText(game.readOnlyMessage || '存檔目前唯讀。');
  if (game.pendingIntervention) return pendingInterventionText(game.pendingIntervention);
  const run = game.state.run;
  let line;
  if (!run) line = '在營地，等你出發';
  else if (game.resting) line = `☾ 歇息・${game.content.text(run.area)}（停在這一步中途）`;
  else {
    const area = game.content.text(run.area);
    const split = run.cell.lastIndexOf(':');
    const zone = game.content.text(split < 0 ? run.cell : run.cell.slice(0, split));
    const layer = split < 0 ? 'normal' : run.cell.slice(split + 1);
    const layerName = /^affix\d+$/.test(layer) ? `詞綴層 ${layer.slice(5)}` : game.content.text(layer);
    const enemy = run.cur?.kind === 'fight' && run.cur.units.find(unit => unit.side === 'enemy');
    line = `▸ 行進中・${zone}・${layerName}・${area}・第 ${run.step} 步${enemy ? `・與${game.content.text(enemy.sp)}交戰` : ''}`;
  }
  return line;
}

const button = (label, action, colors, disabled) => {
  const node = div().px(8).py(4).rounded(4).bg(colors.surface).text_color(disabled ? colors.muted : colors.foreground);
  if (disabled) return node.child(label);
  return node.cursor_pointer().on_click((_event, click) => click.spawn(async () => {
    await exec('herdr-app', ['do', `herdr-delve.${action}`]);
  })).child(label);
};

export function statusLine(game, colors) {
  const row = h_flex().size_full().items_center().justify_between().gap(8);
  row.child(div().flex_1().min_w(0).text_ellipsis().cursor_pointer()
    .on_click((_event, click) => click.spawn(async () => {
      await exec('herdr-app', ['do', 'herdr-delve.openGame']);
    })).child(narrative(game)));
  if (!game.error && game.state) {
    row.child(button(game.state.run ? '營地' : '出發 ›', game.state.run ? 'openCampFromStatus' : 'depart', colors, Boolean(game.pendingIntervention)));
  }
  return row;
}
