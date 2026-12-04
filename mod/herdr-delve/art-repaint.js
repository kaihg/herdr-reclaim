// A cold image may finish loading without invalidating its view. Share the
// two opportunities to paint across all new paths; warm paths do no work.
export function createArtRepaint() {
  const seen = new Set();
  const warming = new Set();
  let early = null, late = null;
  return {
    use(path, cx) {
      if (!path) return false;
      if (seen.has(path)) return !warming.has(path);
      seen.add(path);
      warming.add(path);
      early ??= cx.timer.after(250, timer => { early = null; warming.clear(); timer.notify(); });
      late ??= cx.timer.after(1000, timer => { late = null; timer.notify(); });
      // Mount the image now so decoding starts, but cover this first paint.
      return false;
    },
    close() {
      early?.cancel();
      late?.cancel();
      early = late = null;
      seen.clear();
      warming.clear();
    },
  };
}
