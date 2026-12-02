import { expect, test } from 'bun:test';
import { createRules, newState } from '../mod/herdr-delve/rules.js';
import { loadContent } from '../mod/herdr-delve/content.js';
import table from '../mod/herdr-delve/table.json';
import theme from '../mod/herdr-delve/theme.json';

const { advance } = createRules(loadContent(table, theme));

test('營地不隨拍出發；搜索中途不進帳，完成一步才有一筆收穫', () => {
  const camp = newState(42);
  expect(advance(camp, 'beat')).toEqual({ state: camp, events: [] });
  let { state } = advance(camp, 'depart');
  const start = state;
  const actions = table.search.actions;
  for (const code of actions.slice(0, -1)) {
    const next = advance(state, 'beat');
    expect(next.events).toEqual([{ type: 'action', code }]);
    expect(next.state.run.gains).toBe(0);
    state = next.state;
  }
  const last = advance(state, 'beat');
  expect(last.events.map(e => e.type)).toEqual(['action', 'record']);
  expect(last.events[1]).toMatchObject({ step: 1, amount: last.state.run.gains });
  expect(last.state.run.gains).toBeGreaterThan(0);
  expect(last.state.run.step).toBe(2);
  expect(advance(state, 'beat')).toEqual(last);
  expect(start.run.action).toBe(0);
  expect(camp.run).toBeNull();
});

test('走完有限區域，最後一步不會重複發錢', () => {
  let { state } = advance(newState(11), 'depart');
  let records = [];
  for (let i = 0; i < table.areas[0].steps * table.search.actions.length; i++) {
    const next = advance(state, 'beat');
    records.push(...next.events.filter(e => e.type === 'record'));
    state = next.state;
  }
  expect(records.map(e => e.step)).toEqual(Array.from({ length: table.areas[0].steps }, (_, i) => i + 1));
  expect(state.run.gains).toBe(records.reduce((n, e) => n + e.amount, 0));
  expect(advance(state, 'beat')).toEqual({ state, events: [] });
});
