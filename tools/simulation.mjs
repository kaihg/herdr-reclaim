import { readFileSync } from 'node:fs';
import { loadContent } from '../mods/herdr-delve/content.js';
import { ladderCells } from '../mods/herdr-delve/ladder.js';
import { createRules, newState } from '../mods/herdr-delve/rules.js';

// 接縫 A 不讀時鐘；與宿主的 2 秒行進節拍同單位。
export const beatsPerHour = 1800;
export const policies = ['light', 'absent', 'farmer'];
const readJSON = file => JSON.parse(readFileSync(new URL(`../mods/herdr-delve/${file}.json`, import.meta.url), 'utf8'));

function overlay(base, patch, path) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw Error(`${path} 需要 JSON 物件`);
  for (const [key, value] of Object.entries(patch)) {
    if (!Object.hasOwn(base, key)) throw Error(`${path}.${key} 未知欄位`);
    if (value && typeof value === 'object' && !Array.isArray(value)) overlay(base[key], value, `${path}.${key}`);
    else base[key] = value;
  }
}

export function simulation(override) {
  const table = readJSON('table');
  if (override !== undefined) overlay(table, JSON.parse(override), 'OVR');
  const content = loadContent(table, readJSON('theme'));
  return { ...content, ...createRules(content), cells: ladderCells(table, content.areas) };
}

function capacity(table, rank) {
  return table.capture.maxStorage + table.talents.storage.slice(0, rank).reduce((n, node) => n + node.capacity, 0);
}

// #75 的帶出策略：用等級 8 評估，先各取不同定位，再補剩餘名額。
function bestCarry(sim, storage, limit) {
  const ranked = storage.map(ind => {
    const { hp, atk, spd } = sim.stats(8, ind.sp, ind.trait);
    const score = hp / 5 + atk * 2 + spd / 10 + ind.skills.reduce((n, skill) => n + sim.table.skills[skill].w, 0);
    return { id: ind.id, role: sim.table.species[ind.sp].role, score };
  }).sort((a, b) => b.score - a.score);
  const ids = [], roles = new Set();
  for (const { role, id } of ranked) {
    if (!roles.has(role)) { ids.push(id); roles.add(role); }
    if (ids.length === limit) return ids;
  }
  for (const { id } of ranked) {
    if (!ids.includes(id)) ids.push(id);
    if (ids.length === limit) break;
  }
  return ids;
}

function planCamp(sim, state, queue) {
  // 同拍可送多筆購買；只預留預算，扣款、驗證與局初快照一律交給 advance。
  const { talents } = sim.table, ranks = { ...state.talents }, mats = { ...state.mats };
  let cash = state.currency;
  for (;;) {
    let branch, cheapest;
    for (const [br, nodes] of Object.entries(talents)) {
      const node = nodes[ranks[br]];
      if (!node || node.currency > cash || (node.material && node.amount > mats[node.material]) || node.gems > mats.R) continue;
      if (!cheapest || node.currency < cheapest.currency) { cheapest = node; branch = br; }
    }
    if (!cheapest) break;
    queue.push(`buyTalent:${branch}`);
    cash -= cheapest.currency;
    if (cheapest.material) mats[cheapest.material] -= cheapest.amount;
    if (cheapest.gems) mats.R -= cheapest.gems;
    ranks[branch]++;
  }
  const ids = bestCarry(sim, state.storage, Math.min(sim.table.capture.maxCarry, 1 + ranks.team));
  if (ids.join(',') !== state.carry.join(',')) queue.push(`setCarry:${ids}`);
  if (state.storage.length >= capacity(sim.table, ranks.storage) - 3) queue.push('releaseBatch');
}

export function play(sim, seed, beats, policy) {
  const { table, areas, cells, advance } = sim;
  let state = advance(newState(seed, table), 'depart').state;
  const tally = () => ({ sum: 0, n: 0 });
  const s = {
    cells: Object.fromEntries(cells.map(k => [k, { runs: 0, clears: 0, beats: 0, cash: 0, first: null }])),
    steps: { fight: tally(), search: tally(), gate: tally() }, gates: Object.fromEntries(Object.keys(areas).map(k => [k, tally()])),
    tries: 0, catches: 0, tiers: [0, 0, 0], shiny: 0, missed: 0, settledCatches: 0, stuck: 0,
    cleanClearBeats: tally(), buys: {}, allBought: null,
  };
  const queue = [];
  let start = 0, wiped = false, farmCell, farmStartsLeft = 0;
  for (let b = 1; b <= beats; b++) {
    for (const cmd of queue) {
      const next = advance(state, cmd);
      state = next.state;
      for (const e of next.events) {
        if (e.type === 'reject') throw Error(`seed=${seed} beat=${b} ${cmd}: ${e.why}`);
        if (e.code === 'buyTalent') {
          s.buys[`${e.branch}:${e.rank}`] = b;
          if (Object.keys(table.talents).every(k => state.talents[k] === table.talents[k].length)) s.allBought = b;
        }
      }
    }
    queue.length = 0;
    const before = state, next = advance(state, 'beat');
    state = next.state;
    let ended = false;
    for (const e of next.events) {
      if (e.code === 'captureAttempt') s.tries++;
      if (e.code === 'captureSuccess') { s.catches++; s.tiers[e.traitTier - 1]++; if (e.shiny) s.shiny++; }
      if (e.kind === 'hint' && e.hint === 'stuck') s.stuck++;
      if (e.kind === 'wipe') wiped = true;
      if (e.kind === 'search' || e.kind === 'win') {
        const gate = e.step === areas[e.area].steps;
        const step = s.steps[e.kind === 'search' ? 'search' : gate ? 'gate' : 'fight'];
        step.n++; step.sum += e.actions ?? table.search.actions.length;
        if (gate) {
          const g = s.gates[e.area]; g.n++;
          // 比照 #75，以擊倒守門者時的隊伍等級計（含這一拍取得的經驗）。
          g.sum += next.events.reduce((lv, ev) => ev.type === 'level' ? ev.level : lv, before.run.level);
        }
      }
      if (e.kind !== 'end') continue;
      ended = true;
      const c = s.cells[e.cell], duration = b - start;
      c.runs++; c.cash += e.settled; c.beats += duration;
      if (e.outcome === 'clear') {
        c.clears++; c.first ??= b;
        if (!wiped) { s.cleanClearBeats.n++; s.cleanClearBeats.sum += duration; }
      }
      s.missed += e.storageMissed || 0;
      s.settledCatches += (e.catches || 0) + (e.storageMissed || 0);
      start = b; wiped = false;
    }
    // 貨幣與素材只在 end 入帳；兩次結算之間沒有新買得起的節點。
    if (!ended || policy === 'absent') continue;
    planCamp(sim, state, queue);
    if (policy !== 'farmer') continue;
    const front = cells.find(c => !state.cleared.includes(c)) ?? cells.at(-1);
    if (farmStartsLeft) {
      if (state.run.cell === farmCell && --farmStartsLeft === 0) queue.push(`setCell:${front}`);
    } else if (state.stuck.on && state.run.cell === front && cells.indexOf(front) > 0) {
      farmCell = cells[cells.indexOf(front) - 1]; farmStartsLeft = 5;
      queue.push(`setCell:${farmCell}`);
    }
  }
  return { ...s, storage: state.storage.length, cap: capacity(table, state.talents.storage), cash: state.currency };
}
