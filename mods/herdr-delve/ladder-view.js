import { div } from 'gpui-kit';
import { h_flex, v_flex } from 'gpui-base';
import { cellParts, ladderCells } from './ladder.js';
import { nearbyCells, routeStops, stopName } from './route-progress.js';
import { cellTitle } from './scene-results.js';
import { sectionLabel } from './ui-kit.js';

const row = () => h_flex().min_w(0).flex_wrap().items_center().gap(3);
const chip = t => div().min_w(0).px(4).rounded(3).border_1().border_color(t.border)
  .text_size(12).bg(t.background).text_color(t.muted);

export function routeOverview(game, narrow, t) {
  const { state, content: { table, areas, text } } = game;
  const cells = nearbyCells(ladderCells(table, areas), state);
  // The scene names the active zone. Omit it only when every chip shares it.
  const zone = cellParts(state.run?.cell || state.cell)[0];
  const layerOnly = narrow && cells.every(({ cell }) => cellParts(cell)[0] === zone);
  const ladder = row().child(sectionLabel('難度階梯', t));
  for (const { cell, current, frontier, cleared, locked } of cells) {
    const item = chip(t);
    if (current) item.bg(t.accent).border_color(t.accent).text_color(t.accent_foreground);
    const marks = `${cleared ? '✓ 已通關 ' : ''}${frontier ? '◎ 前線 ' : ''}${locked ? '🔒 未解鎖 ' : ''}${current ? '目前 ' : ''}`;
    ladder.child(item.child(marks + cellTitle(game, cell, layerOnly)));
  }

  const route = row().child(sectionLabel('區域路線', t));
  for (const { kind, status, code } of routeStops(state, areas)) {
    const gate = kind === 'gate', current = status === 'current';
    const mark = current ? '▸目前' : status === 'visited' ? '✓' : '○';
    const stop = chip(t).child(`${mark} ${gate ? '☠ ' : ''}${stopName(code, text, narrow)}`);
    if (status === 'visited') stop.text_color(t.foreground);
    if (current) stop.border_color(t.accent).text_color(t.foreground).font_semibold();
    else if (gate) stop.border_color(t.muted);
    route.child(kind === 'camp' ? stop : h_flex().min_w(0).gap(2).items_center()
      .child(div().text_size(11).text_color(t.muted).child('─')).child(stop));
  }
  return v_flex().min_w(0).gap(3).child(ladder).child(route);
}
