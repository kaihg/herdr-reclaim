function cellTitle(content, cell) {
  const split = cell.lastIndexOf(':');
  const zone = split < 0 ? cell : cell.slice(0, split);
  const layer = split < 0 ? 'normal' : cell.slice(split + 1);
  return `${content.text(zone)}・${/^affix\d+$/.test(layer) ? `詞綴層 ${layer.slice(5)}` : content.text(layer)}`;
}

export function hintRecordText(content, event) {
  if (event.hint === 'stuck') {
    return `連續 ${event.count} 局死在${content.text(content.areas[event.area].gatekeeper)}附近`;
  }
  return `連續 ${event.count} 局重刷 ${cellTitle(content, event.cell)}`;
}
