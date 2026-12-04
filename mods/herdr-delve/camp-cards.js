import { div, svg } from 'gpui-kit';
import { h_flex, v_flex } from 'gpui-base';
import { card, commandControl } from './ui-kit.js';

const fallbackIcons = { next: '⚑', mods: '⚖', carry: '🎒', talents: '🌿', storage: '📦' };

export function directoryEntry(key, title, summary, selected, art, dispatch, t, narrow) {
  const cmd = `selectCamp:${key}`;
  const path = art(`camp-${key}`, t);
  const icon = path ? svg(path).w(20).h(20).text_color(t.foreground) : div().child(fallbackIcons[key]);
  const row = card(t, narrow).flex_row().items_center().id(cmd)
    .child(icon.flex_none()).child(div().flex_none().font_semibold().text_color(t.foreground).child(selected ? `✓ ${title}` : title))
    .child(div().flex_1().min_w(0).text_right().text_color(t.muted).child(summary));
  // The entire card is the existing link's hit target, including its trailing arrow.
  return commandControl(row, cmd, '›', dispatch, t, { kind: 'link' }).w_full().px(7).py(5)
    .bg(t.surface).border_color(selected ? t.accent : t.border);
}

function chip(label, t) {
  return div().flex_none().px(4).py(1).rounded(3).border_1().border_color(t.border).bg(t.background).child(label);
}

export function individualCard(individual, picked, text, t, narrow) {
  const labels = h_flex().flex_wrap().gap(4).items_center()
    .child(div().font_semibold().child(text(individual.sp))).child(chip(text(individual.trait), t));
  if (individual.shiny) labels.child(chip('異色', t));
  if (individual.keep) labels.child(chip('留著', t));
  if (picked) labels.child(chip('已選帶出', t));
  return card(t, narrow).p(7).bg(t.surface).child(labels);
}

export function optionCard(title, lines, t, narrow, inactive = false) {
  const row = card(t, narrow).bg(t.surface);
  if (inactive) row.border_dashed().border_color(t.muted).text_color(t.muted);
  const details = v_flex().flex_1().min_w(0).gap(2);
  for (const line of lines) details.child(div().child(line));
  return row.child(h_flex().items_start().gap(9)
    .child(div().flex_none().font_semibold().child(title)).child(details));
}
