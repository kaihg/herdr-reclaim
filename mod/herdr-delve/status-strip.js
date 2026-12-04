import { statusErrorText, statusNarrative } from './status-message.js';

export const STATUS_FONT = 14;
export const SEGMENT = 8;
export const SEGMENT_GAP = 2;
export const STRIP_GAP = 4;

// width is the measured middle of the row: mode, markers and button have
// already taken their space. Measuring this parent keeps the decision stable
// when adding/removing the progress strip inside it.
export function statusStrip(game, width) {
  const run = game.state?.run;
  const mode = !game.state || statusErrorText(game) ? null : !run ? 'camp' : game.resting ? 'rest' : 'march';
  let sentence = statusNarrative(game, Infinity);
  // #100's rest phrase already contains the moon. Show it once, in the mode slot.
  if (mode === 'rest' && sentence.startsWith('☾ ')) sentence = sentence.slice(2);
  const count = mode && run ? run.areas.length : 0;
  const current = count ? run.areas.indexOf(run.area) + 1 : 0;
  const stripWidth = count * SEGMENT + (count - 1) * SEGMENT_GAP + STRIP_GAP;
  // At 440px leave at least 22 full-width characters for the story; at 380px
  // keep this space for text instead. Never shorten a story to fit decoration.
  const progress = current > 0 && width >= Math.max(22, sentence.length) * STATUS_FONT + stripWidth;
  const capacity = Math.floor((width - (progress ? stripWidth : 0)) / STATUS_FONT);
  if (mode === 'march' && sentence.length > capacity) sentence = statusNarrative(game, capacity);
  return { mode, sentence, filled: progress ? current : 0, segments: progress ? count : 0 };
}
