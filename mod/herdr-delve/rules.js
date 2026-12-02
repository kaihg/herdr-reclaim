const TYPE_COUNT = 6;


// Herdr's QuickJS runtime has no deep-clone global; the state is JSON save data.
const clone = value => JSON.parse(JSON.stringify(value));
export function newState(seed, table) {
  const sp = table.starter.species;
  return {
    currency: 0,
    rules: 2,
    rng: seed >>> 0,
    nextId: 2,
    storage: [{ id: 1, sp, trait: table.starter.trait, skills: table.species[sp].skills.slice(0, 2) }],
    carry: [1],
    run: null,
  };
}

// One beat is one action; a step ends only on a record. Combat is fully derived
// from the content table: stats, roles, rarity, area multipliers and skills.
export function createRules({ table, areas }) {
  const areaList = Object.values(areas);
  function areaOf(code) { return areas[code]; }
  function mixArea(state, areaIndex) {
    const area = areaList[areaIndex];
    const mix = table.composition[Math.floor(rand(state) * table.composition.length)];
    const plan = [];
    for (let i = 0; i < mix.encounters; i++) plan.push('fight');
    for (let i = 0; i < mix.searches; i++) plan.push('search');
    shuffle(state, plan);
    return { area, plan, mix: mix.code };
  }
  function rand(state) {
    let t = (state.rng = (state.rng + 0x6D2B79F5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function pick(state, pairs) {
    let total = 0;
    for (const pair of pairs) total += pair[1];
    let r = rand(state) * total;
    for (const pair of pairs) { r -= pair[1]; if (r < 0) return pair[0]; }
    return pairs[pairs.length - 1][0];
  }

  function shuffle(state, values) {
    for (let i = values.length - 1; i > 0; i--) {
      const j = Math.floor(rand(state) * (i + 1));
      const t = values[i];
      values[i] = values[j];
      values[j] = t;
    }
    return values;
  }

  function stats(level, sp, trait, gatekeeper = false) {
    const entity = gatekeeper ? table.gatekeepers[sp] : table.species[sp];
    const role = table.roleStat[entity.role];
    const areaStat = areaList[entity.area].stat;
    const scale = 1 + table.stat.growth * (level - 1);
    const rarity = gatekeeper ? 1 : table.rarity[entity.rarity].stat;
    let hp = table.stat.hp * role.hp * rarity * areaStat * scale;
    let atk = table.stat.atk * role.atk * rarity * areaStat * scale;
    let spd = table.stat.spd * role.spd;
    if (gatekeeper) { hp *= table.gatekeeper.hp; atk *= table.gatekeeper.atk; }
    const fx = trait ? table.traits[trait] : null;
    if (fx?.hp) hp *= fx.hp;
    if (fx?.atk) atk *= fx.atk;
    if (fx?.spd) spd *= fx.spd;
    return { hp, atk, spd };
  }

  function typeMult(attacker, defender) {
    const gap = (defender - attacker + TYPE_COUNT) % TYPE_COUNT;
    if (gap === 1 || gap === 2) return table.combat.typeWeak;
    if (gap === 4 || gap === 5) return table.combat.typeResist;
    return 1;
  }

  function xpNeed(level) { return Math.round(table.xp.need * Math.pow(level, table.xp.power)); }

  function startRun(state, events = []) {
    const ids = new Set(state.carry);
    let carried = state.storage.filter(ind => ids.has(ind.id)).slice(0, table.combat.teamSize);
    if (!carried.length) carried = state.storage.slice(0, table.combat.teamSize);
    const team = carried.map(ind => {
      const st = stats(1, ind.sp, ind.trait);
      return { id: ind.id, sp: ind.sp, trait: ind.trait, skills: ind.skills.slice(), hp: st.hp, maxHp: st.hp, alive: true };
    });
    const { area, plan, mix } = mixArea(state, 0);
    events.push({ type: 'record', kind: 'composition', area: area.code, composition: mix });
    return { area: area.code, areaIndex: 0, step: 1, action: 0, gains: 0, complete: false, level: 1,
      xp: 0, team, plan, cur: null, scrolls: table.baseScrolls, supply: 0 };
  }

  function makeUnit(side, sp, level, trait, hp, skills, member, gatekeeper = false) {
    const st = stats(level, sp, trait, gatekeeper);
    const species = gatekeeper ? table.gatekeepers[sp] : table.species[sp];
    return {
      side, sp, level, trait, skills: skills.slice(), member,
      role: species.role, type: species.type,
      hp, maxHp: st.hp, atk: st.atk, spd: st.spd, alive: hp > 0,
      next: 100 / st.spd, cd: {}, taken: 1, skill: 1, cdMinus: 0, lowAtk: 1, regen: 0,
      taunt: 0, stance: 0, stanceMult: 1, counter: 0, counterRatio: 0,
      cover: 0, coverBy: null, coverUntil: 0, weak: 0, dot: 0, dotLeft: 0, dotCode: '',
    };
  }

  function enterStep(state) {
    const run = state.run;
    const area = areaOf(run.area);
    if (run.step === area.steps) {
      const sp = area.gatekeeper, boss = table.gatekeepers[sp];
      const level = area.level + table.gatekeeperLevelBonus;
      const units = run.team.map((member, i) => makeUnit('ally', member.sp, run.level, member.trait,
        member.alive ? member.hp : 0, member.skills, i));
      const st = stats(level, sp, null, true);
      units.push(makeUnit('enemy', sp, level, null, st.hp, boss.skills, null, true));
      const minionLevel = area.level + table.levelSpread;
      const pool = area.species.map(code => [code, table.rarity[table.species[code].rarity].weight]);
      for (let i = 0; i < table.gatekeeper.minions; i++) {
        const minion = pick(state, pool), minionStats = stats(minionLevel, minion, null);
        units.push(makeUnit('enemy', minion, minionLevel, null, minionStats.hp, table.species[minion].skills.slice(0, 2), null));
      }
      return { kind: 'fight', t: 0, gatekeeper: sp, units, haste: { ally: 0, enemy: 0 }, hasteMult: 1, weakMult: 1 };
    }
    if (run.plan[run.step - 1] === 'search') return { kind: 'search', done: 0 };
    const units = run.team.map((member, i) => makeUnit('ally', member.sp, run.level, member.trait,
      member.alive ? member.hp : 0, member.skills, i));
    const size = pick(state, area.size);
    const pool = area.species.map(sp => [sp, table.rarity[table.species[sp].rarity].weight]);
    const level = area.level + Math.min(table.levelSpread, Math.floor((run.step - 1) / (area.steps - 1) * (table.levelSpread + 1)));
    for (let i = 0; i < size; i++) {
      const sp = pick(state, pool), st = stats(level, sp, null);
      units.push(makeUnit('enemy', sp, level, null, st.hp, table.species[sp].skills.slice(0, 2), null));
    }
    return { kind: 'fight', t: 0, units, haste: { ally: 0, enemy: 0 }, hasteMult: 1, weakMult: 1 };
  }


  function searchBeat(state, events) {
    const run = state.run, cur = run.cur, search = table.search;
    const action = search.actions[cur.done];
    events.push({ type: 'action', code: action });
    if (cur.done + 1 < search.actions.length) {
      cur.done++;
      run.action = cur.done;
      return;
    }
    const amount = Math.round(search.base * (search.minFactor + rand(state) * (search.maxFactor - search.minFactor)));
    run.gains += amount;
    events.push({ type: 'record', kind: 'search', step: run.step, area: run.area, amount });
    endStep(state, events);
  }

  function endStep(state, events) {
    const run = state.run, area = areaOf(run.area);
    while (run.xp >= xpNeed(run.level)) {
      run.xp -= xpNeed(run.level);
      run.level++;
      events.push({ type: 'level', level: run.level });
      for (const member of run.team) {
        const st = stats(run.level, member.sp, member.trait);
        if (member.alive) member.hp = Math.min(st.hp, (member.hp / member.maxHp) * st.hp);
        else member.hp = 0;
        member.maxHp = st.hp;
      }
    }
    for (const member of run.team) {
      if (member.alive) member.hp = Math.min(member.maxHp, member.hp + member.maxHp * table.combat.regen);
    }
    run.cur = null;
    if (run.step >= area.steps) {
      if (run.areaIndex + 1 >= areaList.length) {
        finishRun(state, events, 'clear');
        return;
      }
      run.areaIndex++;
      const next = mixArea(state, run.areaIndex);
      run.area = next.area.code;
      run.plan = next.plan;
      run.step = 1;
      events.push({ type: 'record', kind: 'composition', area: run.area, composition: next.mix });
    } else { run.step++; run.action = 0; }
  }

  function finishRun(state, events, outcome) {
    const run = state.run;
    const settled = outcome === 'death' ? Math.floor(run.gains * table.deathSettlement) : run.gains;
    state.currency = (state.currency || 0) + settled;
    events.push({ type: 'record', kind: 'end', outcome, area: run.area, step: run.step, settled, rate: outcome === 'death' ? table.deathSettlement : 1 });
    state.run = startRun(state, events);
  }

  function foesOf(fight, unit) { return fight.units.filter(x => x.alive && x.side !== unit.side); }
  function friendsOf(fight, unit) { return fight.units.filter(x => x.alive && x.side === unit.side); }
  function speedOf(fight, unit) {
    return unit.spd * (fight.haste[unit.side] > fight.t ? fight.hasteMult : 1);
  }
  function atkOf(fight, unit) {
    return unit.atk * (unit.weak > fight.t ? fight.weakMult : 1) * (unit.hp < unit.maxHp * 0.5 ? unit.lowAtk : 1);
  }

  function pickTarget(state, fight, unit) {
    const foes = foesOf(fight, unit);
    const taunter = foes.find(x => x.taunt > fight.t);
    if (taunter) return taunter;
    const guards = foes.filter(x => x.role === 'grd');
    if (guards.length && rand(state) < table.combat.guardDraw) return guards[Math.floor(rand(state) * guards.length)];
    if (unit.side === 'ally') {
      let best = foes[0], score = -Infinity;
      for (const x of foes) {
        const sc = typeMult(unit.type, x.type) * 1000 - x.hp / x.maxHp * 100;
        if (sc > score) { score = sc; best = x; }
      }
      return best;
    }
    return foes[Math.floor(rand(state) * foes.length)];
  }

  function down(state, fight, unit, events) {
    unit.alive = false;
    unit.hp = 0;
    if (unit.side === 'enemy') {
      const multiplier = fight.gatekeeper === unit.sp ? table.xp.gatekeeperMultiplier : 1;
      const xp = table.xp.perLevel * unit.level * multiplier;
      state.run.xp += xp;
      events.push({ type: 'kill', sp: unit.sp, level: unit.level, xp });
    }
  }

  function hit(state, events, fight, attacker, initial, power, isSkill, code) {
    let target = initial;
    if (!target || !target.alive) return;
    let covered = false;
    if (target.coverBy != null && target.coverUntil > fight.t) {
      const cover = fight.units[target.coverBy];
      if (cover?.alive) { target = cover; covered = true; }
    }
    const mult = typeMult(attacker.type, target.type);
    let value = atkOf(fight, attacker) * power * mult
      * (1 - table.combat.spread / 2 + table.combat.spread * rand(state));
    if (isSkill) value *= attacker.skill;
    value *= target.taken;
    if (target.role === 'grd') value *= table.combat.guardTaken;
    if (target.stance > fight.t) value *= target.stanceMult;
    target.hp -= value;
    events.push({ type: 'action', code, effect: 'hit', side: attacker.side, actor: attacker.sp,
      target: target.sp, targetSide: target.side, value, mult, covered });
    if (target.hp <= 0) down(state, fight, target, events);
    if (target.counter > fight.t) {
      const back = value * target.counterRatio;
      attacker.hp -= back;
      events.push({ type: 'action', code, effect: 'counter', side: target.side, actor: target.sp,
        target: attacker.sp, targetSide: attacker.side, value: back });
      if (attacker.hp <= 0 && attacker.alive) down(state, fight, attacker, events);
    }
  }

  function useSkill(state, events, fight, unit, name, skill) {
    const friends = friendsOf(fight, unit), foes = foesOf(fight, unit);
    const announce = (effect, extra = {}) => events.push({
      type: 'action', code: name, effect, side: unit.side, actor: unit.sp, ...extra,
    });
    switch (skill.kind) {
      case 'hit':
        hit(state, events, fight, unit, pickTarget(state, fight, unit), skill.power, true, name);
        return true;
      case 'multi':
        for (let i = 0; i < skill.hits; i++) {
          const targets = foesOf(fight, unit);
          if (!targets.length) break;
          hit(state, events, fight, unit, pickTarget(state, fight, unit), skill.power, true, name);
        }
        return true;
      case 'aoe':
        if (foes.length < 2) return false;
        for (const target of foes) if (target.alive) hit(state, events, fight, unit, target, skill.power, true, name);
        return true;
      case 'dot': {
        const target = pickTarget(state, fight, unit);
        if (!target || target.dotLeft > 0) return false;
        const amount = atkOf(fight, unit) * skill.tick * unit.skill * typeMult(unit.type, target.type);
        hit(state, events, fight, unit, target, skill.power, true, name);
        if (target.alive) { target.dot = amount; target.dotLeft = skill.ticks; target.dotCode = name; }
        return true;
      }
      case 'taunt':
        if (unit.taunt > fight.t || friends.length < 2) return false;
        unit.taunt = fight.t + skill.dur;
        announce('taunt');
        return true;
      case 'stance':
        if (unit.stance > fight.t || unit.hp > unit.maxHp * 0.8) return false;
        unit.stance = fight.t + skill.dur;
        unit.stanceMult = skill.mult;
        announce('stance');
        return true;
      case 'counter':
        if (unit.counter > fight.t) return false;
        unit.counter = fight.t + skill.dur;
        unit.counterRatio = skill.ratio;
        announce('counter');
        return true;
      case 'cover': {
        if (unit.cover > fight.t) return false;
        const wounded = friends.filter(x => x !== unit && x.hp < x.maxHp * 0.5);
        if (!wounded.length) return false;
        unit.cover = fight.t + skill.dur;
        wounded[0].coverBy = fight.units.indexOf(unit);
        wounded[0].coverUntil = fight.t + skill.dur;
        announce('cover', { target: wounded[0].sp });
        return true;
      }
      case 'heal': {
        let low = null;
        for (const x of friends) if (x.hp < x.maxHp * 0.6 && (!low || x.hp / x.maxHp < low.hp / low.maxHp)) low = x;
        if (!low) return false;
        const value = Math.min(low.maxHp - low.hp, atkOf(fight, unit) * skill.power * unit.skill);
        low.hp += value;
        announce('heal', { target: low.sp, value });
        return true;
      }
      case 'mend': {
        if (friends.filter(x => x.hp < x.maxHp * 0.8).length < 2) return false;
        const value = atkOf(fight, unit) * skill.power * unit.skill;
        for (const x of friends) {
          const heal = Math.min(x.maxHp - x.hp, value);
          if (heal <= 0) continue;
          x.hp += heal;
          announce('mend', { target: x.sp, value: heal });
        }
        return true;
      }
      case 'haste':
        if (fight.haste[unit.side] > fight.t) return false;
        fight.haste[unit.side] = fight.t + skill.dur;
        fight.hasteMult = skill.mult;
        announce('haste');
        return true;
      case 'weaken':
        if (!foes.some(x => x.weak <= fight.t)) return false;
        fight.weakMult = skill.mult;
        for (const x of foes) x.weak = fight.t + skill.dur;
        announce('weaken');
        return true;
      default:
        return false;
    }
  }

  function act(state, events, fight, unit) {
    if (unit.dotLeft > 0) {
      const value = unit.dot;
      unit.dotLeft--;
      unit.hp -= value;
      events.push({ type: 'action', code: unit.dotCode, effect: 'dot', side: unit.side, actor: unit.sp,
        target: unit.sp, targetSide: unit.side, value });
      if (unit.hp <= 0) { down(state, fight, unit, events); return; }
    }
    if (unit.regen) unit.hp = Math.min(unit.maxHp, unit.hp + unit.maxHp * unit.regen);
    unit.next += 100 / speedOf(fight, unit);
    for (const k of Object.keys(unit.cd)) if (unit.cd[k] > 0) unit.cd[k]--;
    for (const name of unit.skills) {
      if ((unit.cd[name] || 0) > 0) continue;
      const skill = table.skills[name];
      if (useSkill(state, events, fight, unit, name, skill)) {
        unit.cd[name] = Math.max(0, skill.cd - unit.cdMinus);
        return;
      }
    }
    hit(state, events, fight, unit, pickTarget(state, fight, unit), 1, false, 'attack');
  }

  function fightBeat(state, events) {
    const run = state.run, fight = run.cur;
    let actor = null, best = Infinity;
    for (const unit of fight.units) if (unit.alive && unit.next < best) { best = unit.next; actor = unit; }
    if (actor) act(state, events, fight, actor);
    fight.t++;
    const allies = fight.units.some(u => u.side === 'ally' && u.alive);
    const enemies = fight.units.some(u => u.side === 'enemy' && u.alive);
    if (!allies) wipe(state, events);
    else if (!enemies) win(state, events);
    else if (fight.t > table.fightCap) {
      if (fight.gatekeeper) wipe(state, events);
      else {
        writeBack(run, fight);
        events.push({ type: 'record', kind: 'flee', step: run.step, area: run.area, actions: fight.t });
        endStep(state, events);
      }
    }
  }

  function counts(units) {
    const out = [];
    const at = new Map();
    for (const unit of units) {
      if (at.has(unit.sp)) out[at.get(unit.sp)].count++;
      else { at.set(unit.sp, out.length); out.push({ sp: unit.sp, count: 1 }); }
    }
    return out;
  }

  function writeBack(run, fight) {
    for (const unit of fight.units) {
      if (unit.side !== 'ally' || unit.member == null) continue;
      const member = run.team[unit.member];
      member.hp = unit.alive ? unit.hp : 0;
      member.maxHp = unit.maxHp;
      member.alive = unit.alive;
    }
  }

  function win(state, events) {
    const run = state.run, fight = run.cur;
    writeBack(run, fight);
    events.push({ type: 'record', kind: 'win', step: run.step, area: run.area, actions: fight.t,
      foes: counts(fight.units.filter(u => u.side === 'enemy')) });
    endStep(state, events);
  }

  function wipe(state, events) {
    const run = state.run, fight = run.cur;
    writeBack(run, fight);
    events.push({ type: 'record', kind: 'wipe', step: run.step, area: run.area, actions: fight.t,
      foes: counts(fight.units.filter(u => u.side === 'enemy')) });
    if (run.scrolls <= 0) {
      finishRun(state, events, 'death');
      return;
    }
    run.scrolls--;
    run.supply = table.scrollBeats;
    run.cur = null;
    events.push({ type: 'record', kind: 'supply', step: run.step, area: run.area });
  }

  function beat(state, events) {
    const run = state.run;
    if (run.supply > 0) {
      run.supply--;
      events.push({ type: 'action', code: 'supply' });
      if (!run.supply) for (const member of run.team) {
        member.alive = true;
        member.hp = member.maxHp;
      }
      return;
    }
    if (!run.cur) run.cur = enterStep(state);
    if (run.cur.kind === 'search') searchBeat(state, events);
    else fightBeat(state, events);
  }

  function advance(state, input) {
    if (input === 'depart') {
      if (state.run) return { state, events: [] };
      const next = clone(state);
      const events = [];
      next.run = startRun(next, events);
      return { state: next, events };
    }
    if (!state.run || state.run.complete) return { state, events: [] };
    if (input === 'reserveRetreat' || input === 'cancelRetreat') {
      if (input === 'reserveRetreat' && state.run.pendingRetreat) return { state, events: [] };
      if (input === 'cancelRetreat' && !state.run.pendingRetreat) return { state, events: [] };
      const next = clone(state);
      next.run.pendingRetreat = input === 'reserveRetreat';
      return { state: next, events: [] };
    }
    if (input !== 'beat' && input !== 'retreat') return { state, events: [] };
    const next = clone(state);
    const events = [];
    if (input === 'retreat' || (input === 'beat' && next.run.pendingRetreat &&
        next.run.step === areaOf(next.run.area).steps)) {
      const run = next.run;
      next.currency = (next.currency || 0) + run.gains;
      events.push({ type: 'record', kind: 'end', outcome: 'retreat', area: run.area, step: run.step,
        settled: run.gains, rate: 1 });
      next.run = null;
    } else beat(next, events);
    return { state: next, events };
  }
  return { advance, stats, typeMult, xpNeed };
}
