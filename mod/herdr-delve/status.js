import { div } from 'gpui-kit';
import { h_flex } from 'gpui-base';
import { exec } from 'herdr';
import { statusNarrative } from './status-message.js';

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
    })).child(statusNarrative(game)));
  if (!game.error && !game.writeError && !game.readOnly && game.state) {
    row.child(button(game.state.run ? '營地' : '出發 ›', game.state.run ? 'openCampFromStatus' : 'depart', colors, Boolean(game.pendingIntervention)));
  }
  return row;
}
