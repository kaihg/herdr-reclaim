// A legacy catch or victory proves a sighting even if the old save lacks `seen`.
export function collectionEntry(content, dex, code, palette) {
  const record = dex[code] || {}, gate = !!content.table.gatekeepers[code];
  const complete = !!(gate ? record.beaten : record.caught), seen = complete || !!record.seen;
  const status = gate ? `守門者・${complete ? '打倒過' : seen ? '見過，未打倒' : '未見過，未打倒'}`
    : complete ? '捕捉過' : seen ? '見過，未捕捉' : '未見過';
  const name = content.text(code);
  const portrait = gate ? content.art(`portrait-${code}`, palette) : null;
  return { record, gate, complete, seen, status, name, portrait,
    initial: portrait ? null : String.fromCodePoint(name.trimStart().codePointAt(0)) };
}
