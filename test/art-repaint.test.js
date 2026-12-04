import { expect, test } from 'bun:test';
import { createArtRepaint } from '../mods/herdr-delve/art-repaint.js';

// Drive the same timer.after/cancel/notify interface as the native view without sleeping.
function clock() {
  let now = 0, paints = 0;
  const tasks = new Map();
  const cx = { timer: { after(delay, run) {
    const task = { cancel: () => tasks.delete(task) };
    tasks.set(task, { due: now + delay, run });
    return task;
  } }, notify: () => paints++ };
  return { cx, paints: () => paints, pending: () => tasks.size, advance(ms) {
    const end = now + ms;
    while (tasks.size) {
      const [task, { due, run }] = [...tasks].sort((a, b) => a[1].due - b[1].due)[0];
      if (due > end) break;
      now = due; tasks.delete(task); run(cx);
    }
    now = end;
  } };
}

test('首次顯示的一批素材共用載入重繪，重訪不建立週期性工作', () => {
  const c = clock(), art = createArtRepaint();
  expect(art.use(null, c.cx)).toBe(false); expect(c.pending()).toBe(0);
  for (const path of ['屠夫.png', '王.png', '屠夫.png']) expect(art.use(path, c.cx)).toBe(false);
  c.advance(300); expect(c.paints()).toBe(1);
  expect(art.use('王.png', c.cx)).toBe(true);
  c.advance(800); expect(c.paints()).toBe(2);
  art.use('屠夫.png', c.cx); c.advance(5000);
  expect(c.paints()).toBe(2); expect(c.pending()).toBe(0);
});

test('不同畫面的首載各自重繪；關閉只取消自己未到期的重繪', () => {
  const c = clock(), otherClock = clock();
  const journal = createArtRepaint(), encounter = createArtRepaint();
  journal.use('守門者.png', c.cx); encounter.use('守門者.png', otherClock.cx);
  c.advance(300); otherClock.advance(300);
  journal.close();
  expect(c.pending()).toBe(0);
  c.advance(2000); otherClock.advance(2000);
  expect([c.paints(), otherClock.paints()]).toEqual([1, 2]);
  encounter.use('新場景.png', otherClock.cx); otherClock.advance(1200);
  expect(otherClock.paints()).toBe(4);
});
