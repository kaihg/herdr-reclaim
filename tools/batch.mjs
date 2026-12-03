// bun tools/batch.mjs [人數=30] [行進小時=120] [light|absent|farmer]
// 三種策略：light 每局末整理營地，absent 完全不介入，farmer 卡關退一格重刷五局。
// 基準：env -u OVR bun tools/batch.mjs 60 150 light > baseline.json（stdout 報表、stderr 耗時）。
// 單因子：OVR='{"difficulty":{"fixed":{"0":{"atk":0.544}}}}' bun tools/batch.mjs 20 40 light
// 以索引物件只改普通層攻擊，不取代整個 fixed 陣列；覆寫只在本次執行有效。
// 比較時固定人數、時數與策略。clearRate＝通關局／已結束局；firstClear 只統計首通者，與 players 一起看。
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { beatsPerHour, play, policies, simulation } from './simulation.mjs';

function shard({ offset, stride, players, beats, policy }) {
  const sim = simulation(process.env.OVR), rows = [];
  for (let i = offset; i < players; i += stride) rows.push(play(sim, 7919 + i * 104729, beats, policy));
  return rows;
}

function summarize(rows, beats, policy) {
  const n = rows.length, sample = rows[0];
  const sum = f => rows.reduce((total, row) => total + f(row), 0);
  const ratio = (a, b) => b ? a / b : null;
  const tallyMean = f => ratio(sum(s => f(s).sum), sum(s => f(s).n));
  function times(f) {
    const values = rows.map(f).filter(b => b != null).sort((a, b) => a - b);
    const q = p => values.length ? values[Math.floor(values.length * p)] / beatsPerHour : null;
    return { players: values.length, p10h: q(.1), p50h: q(.5), p90h: q(.9) };
  }
  const cells = {};
  for (const code of Object.keys(sample.cells)) {
    const runs = sum(s => s.cells[code].runs), clears = sum(s => s.cells[code].clears);
    cells[code] = { firstClear: times(s => s.cells[code].first), runs, clears, clearRate: ratio(clears, runs),
      currencyPerHour: ratio(sum(s => s.cells[code].cash) * beatsPerHour, sum(s => s.cells[code].beats)) };
  }
  const runs = Object.values(cells).reduce((a, c) => a + c.runs, 0);
  const talents = {};
  for (const key of new Set(rows.flatMap(s => Object.keys(s.buys)).sort())) talents[key] = times(s => s.buys[key]);
  return { policy, players: n, hours: beats / beatsPerHour, beatsPerPlayer: beats, cells,
    actionsPerCompletedStep: Object.fromEntries(Object.keys(sample.steps).map(k => [k, tallyMean(s => s.steps[k])])),
    teamLevelAtGateWin: Object.fromEntries(Object.keys(sample.gates).map(k => [k, tallyMean(s => s.gates[k])])),
    cleanClearMinutes: ratio(sum(s => s.cleanClearBeats.sum) * 60, sum(s => s.cleanClearBeats.n) * beatsPerHour),
    currencyPerHour: sum(s => Object.values(s.cells).reduce((a, c) => a + c.cash, 0)) / (n * beats / beatsPerHour),
    capture: { attempts: sum(s => s.tries), caught: sum(s => s.catches), tiers: sample.tiers.map((_, i) => sum(s => s.tiers[i])),
      shiny: sum(s => s.shiny), perEndedRun: ratio(sum(s => s.settledCatches), runs), missedStorage: sum(s => s.missed) },
    stuckFlags: sum(s => s.stuck), stuckFlagsPerPlayer: sum(s => s.stuck) / n,
    finalPerPlayer: { storageUsed: sum(s => s.storage) / n, storageCapacity: sum(s => s.cap) / n, currency: sum(s => s.cash) / n },
    talentPurchase: talents, allTalents: times(s => s.allBought),
  };
}

if (!isMainThread) {
  parentPort.postMessage(shard(workerData));
} else {
  const [p = '30', h = '120', policy = 'light', ...extra] = process.argv.slice(2);
  const players = Number(p), beats = Math.floor(Number(h) * beatsPerHour);
  if (!Number.isSafeInteger(players) || players < 1 || !Number.isSafeInteger(beats) || beats < 1 || !policies.includes(policy) || extra.length) {
    throw Error('用法：bun tools/batch.mjs [正整數人數] [行進小時（至少一拍）] [light|absent|farmer]');
  }
  const start = performance.now(), stride = Math.min(players, availableParallelism());
  const options = { players, beats, policy, stride, offset: 0 };
  const rows = stride === 1 ? shard(options) : (await Promise.all(Array.from({ length: stride }, (_, offset) =>
    new Promise((resolve, reject) => {
      const worker = new Worker(new URL(import.meta.url), { workerData: { ...options, offset } });
      worker.once('message', resolve);
      worker.once('error', reject);
      worker.once('exit', code => reject(Error(`worker ${offset} exited ${code} before reporting`)));
    })))).flat();
  console.log(JSON.stringify(summarize(rows, beats, policy), null, 2));
  console.error(`${players} × ${beats / beatsPerHour}h ${policy}: ${((performance.now() - start) / 1000).toFixed(2)}s (${stride} workers)`);
}
