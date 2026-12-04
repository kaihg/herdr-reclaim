import { div, image } from 'gpui-kit';
import { h_flex, v_flex } from 'gpui-base';
import { settings } from 'herdr';
import { card, numberText } from './ui-kit.js';
import { hpRatio, hpText } from './scene-info.js';
import { rasterSize } from './theme-art.js';

function appendPortrait(row, path, name, repaint, cx, t) {
  if (!path) return;
  const size = rasterSize(48, settings().zoom);
  const sprite = image(path).flex_none().w(size).h(size);
  if (repaint.use(path, cx)) row.child(sprite);
  else {
    const initial = String.fromCodePoint(name.trimStart().codePointAt(0));
    const badge = div().absolute().inset_0().flex().items_center().justify_center().rounded(4)
      .border_1().border_color(t.muted).bg(t.background).text_color(t.foreground).font_semibold().child(initial);
    row.child(div().relative().flex_none().w(size).h(size).child(sprite).child(badge));
  }
}

export function encounterCard(unit, trait, lock, content, t, { narrow, shortScene: compact, artRepaint }, cx, marching = false) {
  const down = unit.hp <= 0;
  const color = down ? t.muted : t.foreground;
  const tint = unit.side === 'ally' ? t.ansi2 : t.ansi1;
  const tile = card(t, narrow).flex_row().items_center().bg(t.surface)
    .px(compact ? 2 : 6).py(compact ? 0 : 3).gap(compact ? 2 : 5).text_size(13).text_color(color);
  if (unit.gatekeeper) {
    // Animate only the outline; the portrait, health and name remain at full contrast.
    if (marching && !down) tile.relative().child(div().absolute().inset_0().rounded(4).border_1()
      .border_color(t.ansi1).loop('opacity', { from: 0.75, to: 1, period: 1600 }));
    else tile.border_color(t.ansi1);
  }
  const name = content.text(unit.sp);
  // In short fights, reserve portrait height for the gatekeeper so the action stays on screen.
  if (!compact || unit.gatekeeper) appendPortrait(tile, content.art(`portrait-${unit.sp}`, t), name, artRepaint, cx, t);

  const heading = h_flex().flex_wrap().items_center().gap(4)
    .child(div().font_semibold().child(name));
  if (trait) heading.child(div().text_size(12).text_color(t.muted).child(trait));
  if (unit.gatekeeper) heading.child(div().px(3).rounded(2).bg(t.ansi1).text_color(t.background).text_size(11).child('守門者'));
  if (down) heading.child(div().text_size(12).child('倒下'));

  const track = h_flex().h(7).rounded(2).border_1().border_color(t.dim).bg(t.background);
  if (compact) track.w(42).flex_none();
  else track.flex_1();
  track.child(div().w(`${hpRatio(unit) * 100}%`).h_full().rounded(2).bg(tint));
  const health = h_flex().items_center().gap(4).child(track).child(numberText(hpText(unit)));
  if (compact) {
    // One line per unit keeps the action in view in a short three-companion fight.
    const line = h_flex().flex_1().min_w(0).flex_wrap().items_center().gap(3).child(heading).child(health);
    if (lock) line.child(lock);
    return tile.child(line);
  }
  if (lock) heading.child(lock);
  return tile.child(v_flex().min_w(0).flex_1().gap(2).child(heading).child(health));
}
