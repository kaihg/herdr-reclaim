import { CITY_BUILDINGS, TOWN_UPGRADE_POPULATION, WORK_YIELD, populationCapacity } from "./rules.js";
import { revealedCells, surfaceAt } from "./city-map.js";
import { CENTER_CELLS, cellsAround, keyOf } from "./grid.js";

// 只有完工實體建築有規模；城鎮中心、道路與時代都不是建築表裡的項目。
export const buildingCount = (buildings) => buildings.reduce((n, b) => n + Number(Object.hasOwn(CITY_BUILDINGS, b.building)), 0);
const denominator = (n) => 2 * (n + 15);
export const maintenanceRate = (n) => n / denominator(n);

export function workforce(buildings) {
  const capacity = populationCapacity(buildings);
  let demand = 0, assigned = 0;
  const understaffed = new Set();
  // 清單是 journal 的完工順序。早完工的需求優先；晚完工的小棟也不能插隊。
  for (const b of buildings) {
    const jobs = CITY_BUILDINGS[b.building]?.jobs ?? 0;
    demand += jobs;
    if (jobs && demand > capacity) understaffed.add(b);
    else assigned += jobs;
  }
  return { capacity, demand, assigned, understaffed };
}
export function townUpgradeBlockers(city, staff = workforce(city.buildings)) {
  if (city.era === "town") return ["already_town"];
  if (city.queue.some(item => item.building === "townUpgrade")) return ["upgrade_queued"];
  const reasons = [];
  if (staff.capacity < TOWN_UPGRADE_POPULATION) reasons.push("population_locked");
  if (!city.buildings.some(b => b.building === "library" && !staff.understaffed.has(b))) reasons.push("library_inactive");
  return reasons;
}

/** 已揭開、未被占地或較早完工的產場取走的格子，供候選選址共用。 */
export function remainingResources(city, revealed, before, ring) {
  const available = revealed ? new Set(revealed) : revealedCells(city);
  if (ring) for (const cell of ring) available.add(keyOf(cell));
  allocateProduction(city, available, null, before);
  return available;
}

/** 預覽先把完工探索圈納入分配，再按原有順序讓較早的產場取走資源。 */
export function productionBonus(city, site, available, { anticipating = false, revealed } = {}) {
  const def = CITY_BUILDINGS[site.building];
  const matches = [];
  if (!def || (!def.production && !anticipating)) return { matches, amount: 0 };
  const area = site.w == null ? { ...site, ...def.footprint } : site;
  const ring = anticipating ? [...cellsAround(area, def.reveal)] : null;
  if (!def.production) return { matches, amount: 0, ring };
  if (!available || anticipating) available = remainingResources(city, revealed, site, ring);
  for (const cell of cellsAround(area, 1)) {
    if (available.has(keyOf(cell)) && def.production.terrain.includes(surfaceAt(city, cell))) matches.push(cell);
  }
  const amount = Math.min(matches.length, def.production.cap);
  return ring ? { matches, amount, ring } : { matches, amount };
}

/** 每個相符格歸第一棟，即使它已達上限也不轉給後來的產場。 */
export function grossYield(city, available) {
  if (!available && !city.buildings.some(b => CITY_BUILDINGS[b.building]?.production)) return WORK_YIELD;
  const gross = { ...WORK_YIELD };
  allocateProduction(city, available ?? revealedCells(city), gross);
  return gross;
}

function allocateProduction(city, available, gross, before) {
  const { understaffed } = workforce(city.buildings);
  for (const cell of CENTER_CELLS) available.delete(keyOf(cell));
  for (const list of [city.buildings, city.queue]) {
    for (const item of list) {
      // 預定路線會保留占地，但要等完工才取代原料地。
      if (item.building !== "road") for (const cell of item.cells) available.delete(keyOf(cell));
    }
  }
  for (const b of city.buildings) {
    if (b === before) break; // 查一棟已完工建築時，只扣掉排在它之前的產場。
    const producer = CITY_BUILDINGS[b.building]?.production;
    if (!producer || understaffed.has(b)) continue;
    const { matches, amount } = productionBonus(city, b, available);
    for (const cell of matches) available.delete(keyOf(cell));
    if (gross) gross[producer.material] += 1 + amount;
  }
}

function gcd(a, b) {
  while (b) [a, b] = [b, a % b];
  return a;
}

/** 規模不變時可以合算數份。分母會隨完工改變；用最簡分數跨份累積，
 * checkpoint 存十進位字串，不讓浮點誤差把剛好達到整數的一份延到下筆。 */
export function creditUnits(stock, total, carry, n, units, yieldPerUnit) {
  const d = BigInt(denominator(n));
  const net = (d - BigInt(n)) * BigInt(units);
  for (const [key, gross] of Object.entries(yieldPerUnit)) {
    const previous = carry[key];
    const p = previous ? BigInt(previous[0]) : 0n;
    const q = previous ? BigInt(previous[1]) : 1n;
    const numerator = net * BigInt(gross) * q + p * d;
    const divisor = d * q;
    const whole = Number(numerator / divisor);
    stock[key] += whole;
    total[key] += whole;
    const rest = numerator % divisor;
    if (!rest) delete carry[key];
    else {
      const factor = gcd(rest, divisor);
      carry[key] = [String(rest / factor), String(divisor / factor)];
    }
  }
}
