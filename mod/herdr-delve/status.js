import { div, svg } from 'gpui-kit';
import { h_flex } from 'gpui-base';
import { exec, settings } from 'herdr';
import { statusMarkers } from './status-message.js';
import { SEGMENT, SEGMENT_GAP, STATUS_FONT, STRIP_GAP, statusStrip } from './status-strip.js';
import { focusButton } from './ui-kit.js';

const dispatch = action => exec('herdr-app', ['do', `herdr-delve.${action}`]);
const marchFrames = ['▸', '▹'];

function modeIcon(mode, game, t) {
  if (mode === 'camp') return div().flex_none().child('⛺');
  const path = game.content.art(`status-${mode}`, t);
  const icon = h_flex().flex_none().items_center().text_color(t.foreground);
  if (path) icon.child(svg(path).w(16).h(16));
  if (mode === 'march') {
    // Native frames animate text, not SVG paths; keep a marching chevron
    // beside the boot. Without artwork the same chevron is the entire icon.
    icon.child(div().w(12).text_color(t.accent).child(marchFrames[0]).frames(marchFrames, 480));
  } else if (!path) icon.child('☾');
  return icon;
}

export function statusLine(view, colors) {
  const game = view.game;
  const model = statusStrip(game, view.statusTextWidth ?? 0);
  const row = h_flex().size_full().items_center().gap(STRIP_GAP);
  if (model.mode) row.child(modeIcon(model.mode, game, colors));
  const middle = h_flex().id('status-story').flex_1().min_w(0).items_center().gap(STRIP_GAP)
    .on_size_change((size, cx) => {
      const width = Math.floor(size.width / settings().zoom);
      if (view.statusTextWidth !== width) { view.statusTextWidth = width; cx.notify(); }
    });
  middle.child(div().flex_1().min_w(0).text_size(STATUS_FONT).text_ellipsis().cursor_pointer()
    .on_click((_event, click) => click.spawn(() => dispatch('openGame'))).child(model.sentence));
  if (model.segments) {
    const progress = h_flex().flex_none().gap(SEGMENT_GAP)
      .accessibility_label(`區域 ${model.filled}／${model.segments}`);
    for (let i = 0; i < model.segments; i++) {
      const cell = div().w(SEGMENT).h(SEGMENT).border_1().border_color(colors.muted);
      progress.child(i < model.filled ? cell.bg(colors.muted) : cell);
    }
    middle.child(progress);
  }
  row.child(middle);
  const markers = statusMarkers(game);
  if (markers) row.child(div().flex_shrink_0().text_color(colors.accent).child(markers));
  if (model.mode) {
    const camp = model.mode === 'camp';
    row.child(h_flex().flex_none().items_center().child(focusButton(camp ? 'depart' : 'openCampFromStatus',
      camp ? '出發 ›' : '營地', dispatch, colors, camp ? 'primary' : 'secondary', camp && Boolean(game.pendingIntervention))));
  }
  return row;
}
