import { phrase } from './theme-text.js';

function cellTitle(content, cell) {
  const split = cell.lastIndexOf(':');
  const zone = split < 0 ? cell : cell.slice(0, split);
  const layer = split < 0 ? 'normal' : cell.slice(split + 1);
  return `${content.text(zone)}・${/^affix\d+$/.test(layer) ? `詞綴層 ${layer.slice(5)}` : content.text(layer)}`;
}

export function hintRecordText(content, event) {
  if (event.hint === 'stuck') {
    return phrase(content.text, 'stuckRecord', { count: event.count, gate: content.text(content.areas[event.area].gatekeeper) });
  }
  return phrase(content.text, 'farmRecord', { count: event.count, cell: cellTitle(content, event.cell) });
}
