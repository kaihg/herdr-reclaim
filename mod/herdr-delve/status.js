import { div } from 'gpui-kit';
import { h_flex } from 'gpui-base';
import { exec, settings } from 'herdr';
import { statusMarkers, statusNarrative } from './status-message.js';

const button = (label, action, colors, disabled) => {
  const node = div().flex_shrink_0().px(8).py(4).rounded(4).bg(colors.surface).text_color(disabled ? colors.muted : colors.foreground);
  if (disabled) return node.child(label);
  return node.cursor_pointer().on_click((_event, click) => click.spawn(async () => {
    await exec('herdr-app', ['do', `herdr-delve.${action}`]);
  })).child(label);
};

export function statusLine(view, colors) {
  const game = view.game;
  const row = h_flex().size_full().items_center().justify_between().gap(8);
  row.child(div().flex_1().min_w(0).text_size(14).text_ellipsis().cursor_pointer()
    .on_size_change((size, cx) => {
      const capacity = Math.min(28, Math.floor(size.width / settings().zoom / 14));
      if (view.statusCapacity !== capacity) { view.statusCapacity = capacity; cx.notify(); }
    })
    .on_click((_event, click) => click.spawn(async () => {
      await exec('herdr-app', ['do', 'herdr-delve.openGame']);
    })).child(statusNarrative(game, view.statusCapacity)));
  const markers = statusMarkers(game);
  if (markers) row.child(div().flex_shrink_0().text_color(colors.accent).child(markers));
  if (!game.error && !game.writeError && !game.readOnly && game.state) {
    row.child(button(game.state.run ? '營地' : '出發 ›', game.state.run ? 'openCampFromStatus' : 'depart', colors, !game.state.run && Boolean(game.pendingIntervention)));
  }
  return row;
}
