import { div, image } from 'gpui-kit';
import { h_flex, v_flex } from 'gpui-base';
import { settings } from 'herdr';
import { card, numberText } from './ui-kit.js';
import { hpRatio, hpText } from './scene-info.js';
import { rasterSize } from './theme-art.js';

function appendPortrait(row, code, art, t) {
  const path = art(`portrait-${code}`, t);
  if (!path) return;
  const size = rasterSize(48, settings().zoom);
  row.child(image(path).flex_none().w(size).h(size));
}

export function encounterCard(unit, trait, lock, content, t, narrow, compact) {
  const down = unit.hp <= 0;
  const color = down ? t.muted : t.foreground;
  const tint = unit.side === 'ally' ? t.ansi2 : t.ansi1;
  const tile = card(t, narrow).flex_row().items_center().bg(t.surface)
    .px(compact ? 2 : 6).py(compact ? 0 : 3).gap(compact ? 2 : 5).text_size(13).text_color(color);
  if (unit.gatekeeper) tile.border_color(t.ansi1);
  appendPortrait(tile, unit.sp, content.art, t);

  const heading = h_flex().flex_wrap().items_center().gap(4)
    .child(div().font_semibold().child(content.text(unit.sp)));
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
