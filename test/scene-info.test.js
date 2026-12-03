import { currentAlly, healthText, stepText } from '../mod/herdr-delve/scene-info.js';
import { sceneNarrative, statusNarrative } from '../mod/herdr-delve/status-message.js';
import { loadContent } from '../mod/herdr-delve/content.js';
import { createRules, newState } from '../mod/herdr-delve/rules.js';
import table from '../mod/herdr-delve/table.json';
import theme from '../mod/herdr-delve/theme.json';

const content = loadContent(table, theme);
const rules = createRules(content);

test.each([[0, '倒下'], [0.1, '重傷'], [24.99, '重傷'], [25, '重傷'], [25.01, '血量充足'], [50, '血量充足']])(
  '#101 血量 %f／50：不先四捨五入再分級', (hp, expected) => {
    expect(healthText({ hp, maxHp: 50 })).toBe(expected);
  });

test('#101 遭遇中讀取現役夥伴即時血量：不讀被換下的同位置個體或上一步的隊伍快照', () => {
  const team = [{ hp: 50, maxHp: 50 }];
  const units = [{ side: 'ally', member: 0, hp: 0, maxHp: 50 },
    { side: 'ally', member: 0, hp: 11, maxHp: 50 }];
  expect(healthText(currentAlly({ team, cur: { units } }, 0))).toBe('重傷');
  expect(healthText(currentAlly({ team, cur: { kind: 'search' } }, 0))).toBe('血量充足');
});

test('#101 接縫 A：預告僅限未進場；進場顯示守門者，等待介入不覆蓋眼前場景', () => {
  const state = rules.advance(newState(101, table), 'depart').state;
  const area = content.areas[state.run.area];
  const progress = run => stepText(run, area, content.text);
  expect(progress(state.run)).toBe(`第 1／${area.steps} 步`);
  state.run.step = area.steps;
  expect(progress(state.run)).toBe(`已走 ${area.steps - 1} 步，下一步是守門者`);
  expect(progress({ ...state.run, supply: 1 })).toBe(`第 ${area.steps}／${area.steps} 步`);
  const entered = rules.advance(state, 'beat').state;
  expect(progress(entered.run)).toBe(`守門者：${content.text(area.gatekeeper)}`);
  const game = { state: entered, content, pendingIntervention: 'retreat' };
  expect(sceneNarrative(game)).toBe(`守門者${content.text(area.gatekeeper)}擋住去路`);
  expect(statusNarrative(game)).toContain('撤退');
});

test('#101 接縫 A：先選多人再改只帶一隻，待發名單等於真正出發的隊伍', () => {
  const state = newState(101, table);
  const first = state.storage[0];
  state.storage.push({ ...first, id: 2 });
  state.carry = [2, first.id];
  state.talents.team = 1;
  state.modifiersUnlocked = true;
  const selected = rules.advance(state, 'setMods:soloCarry').state;
  expect(rules.departureParty(selected).map(ind => ind.id)).toEqual([first.id]);
  expect(rules.advance(selected, 'depart').state.run.team.map(ind => ind.id)).toEqual([first.id]);
});
