import { expect, test } from 'bun:test';
import { newState } from '../mods/herdr-delve/rules.js';
import { play, simulation } from '../tools/simulation.mjs';

test('局末結算只算給剛結束的格子；營地策略下一拍才花錢，完全不介入則保留', () => {
  const sim = simulation('{"search":{"base":10000}}'), seed = 7919;
  let state = sim.advance(newState(seed, sim.table), 'depart').state, beats = 0;
  while (!state.summaries.length && beats < 5000) { state = sim.advance(state, 'beat').state; beats++; }
  const [end] = state.summaries;
  expect(end.currency).toBeGreaterThan(0);
  const cutoff = play(sim, seed, beats, 'light');
  expect(cutoff.cells[end.cell]).toMatchObject({ cash: end.currency, runs: 1, beats });
  expect(cutoff.buys).toEqual({});
  const next = play(sim, seed, beats + 1, 'light');
  expect(Object.values(next.buys)).toContain(beats + 1);
  expect(next.cash).toBeLessThan(end.currency);
  expect(play(sim, seed, beats + 1, 'absent').cash).toBe(end.currency);
});
