import { div, image } from 'gpui-kit';
import { h_flex } from 'gpui-base';
import { settings } from 'herdr';
import { sceneBandLayout } from './scene-band-layout.js';

export function sceneBand(view, run, art, t, cx) {
  if (view.shortScene) return null;
  const layout = sceneBandLayout(run, art, t, view.narrow, view.sceneBandWidth ?? 0, settings().zoom);
  if (!layout) return null;
  const { scene, stone, height, pictureWidth, tile, rows, columns } = layout;
  const sceneReady = view.artRepaint.use(scene, cx);
  const edgesReady = !columns || view.artRepaint.use(stone, cx);
  const band = div().relative().w_full().h(height).flex_none().overflow_hidden().rounded(3).bg(t.raised)
    .on_size_change((size, cx) => {
      const width = Math.round(size.width);
      if (width !== view.sceneBandWidth) { view.sceneBandWidth = width; cx.notify(); }
    });
  for (let y = 0; y < rows && columns; y++) {
    const left = h_flex().absolute().top(y * tile).left(0);
    const right = h_flex().absolute().top(y * tile).right(0);
    for (let x = 0; x < columns; x++) {
      left.child(image(stone).w(tile).h(tile).flex_none());
      right.child(image(stone).w(tile).h(tile).flex_none());
    }
    band.child(left).child(right);
  }
  band.child(h_flex().relative().size_full().justify_center().child(
    h_flex().w(pictureWidth).justify_center().child(image(scene).h(height))));
  // Mount the rasters before covering them: the native decoder starts on paint.
  if (!sceneReady || !edgesReady) {
    const wall = div().absolute().inset_0().flex().flex_col().bg(t.border).gap(1);
    for (const bricks of [5, 4, 5]) {
      const course = h_flex().flex_1().gap(1);
      for (let i = 0; i < bricks; i++) course.child(div().flex_1().h_full().bg(t.surface));
      wall.child(course);
    }
    band.child(wall);
  }
  return band;
}
