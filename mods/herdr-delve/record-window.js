// Before runStart existed the first area's composition marked departure in old logs.
const startsRun = row => row.runStart || (row.kind === 'composition' && /a1$/.test(row.area));

export function recordWindows(rows, active, limit) {
  let start = rows.length;
  while (start > 0 && !startsRun(rows[--start])) { /* find latest departure */ }
  const last = [Math.max(start, rows.length - limit), rows.length];
  if (!active) return { current: [rows.length, rows.length], previous: last };
  let previous = start;
  while (previous > 0 && !startsRun(rows[--previous])) { /* find previous departure */ }
  return { current: last, previous: [Math.max(previous, start - limit), start] };
}

export function retainedRecords(rows, active, limit) {
  const { previous: [a, b], current: [c, d] } = recordWindows(rows, active, limit);
  if (a === 0 && b === c) return rows;
  const kept = rows.slice(a, b);
  if (c < d) {
    // Keep the boundary even if the original departure aged out of this run.
    kept.push(startsRun(rows[c]) ? rows[c] : { ...rows[c], runStart: true });
    for (let i = c + 1; i < d; i++) kept.push(rows[i]);
  }
  return kept;
}
