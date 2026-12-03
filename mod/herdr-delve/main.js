import { View, div } from 'gpui-kit';
import { h_flex, v_flex, ScrollHandle } from 'gpui-base';
import { ladderCells } from './ladder.js';
import { agents, terminals, machines, panes, spaces, theme, checking, appHome, readTextFile, writeTextFile, exec, nextCommand, setBadge, window as appWindow } from 'herdr';
import { Expedition } from './host.js';
import { campControls, campPageCommand, campRejectionTarget, campView, pendingInterventionText, requestBatchRelease, talentNodeLines } from './camp-view.js';
import { modifierMultiplier } from './rules.js';
import { statusLine } from './status.js';
import { routeHintSummary, statusErrorText, statusNarrative } from './status-message.js';
import { hintRecordText } from './hint-message.js';
import { journalCommand, journalLink, renderJournal } from './journal-view.js';
import { phrase } from './theme-text.js';
import { props as modProps } from 'herdr';

const modifierLabels = { noScroll: '無回城卷', halfSupply: '補給減半', fewerActive: '少一隻上場', noCapture: '不捕捉', soloCarry: '只帶一隻' };

function dispatchCommand(command) {
  return exec('herdr-app', ['do', `herdr-delve.${command}`]);
}

async function openGameTab(game, destination) {
  const runtime = game.runtime;
  runtime.gameDestination = destination;
  if (runtime.openingGame) return;
  runtime.openingGame = true;
  try {
    const existing = spaces().flatMap(space => space.tabs).find(tab => tab.name === '主角冒險');
    if (existing) await exec('herdr-app', ['do', 'tab.select', '--id', existing.id]);
    else await exec('herdr-app', ['do', 'tab.new', '--name', '主角冒險', '--mod', 'herdr-delve']);
    await dispatchCommand(runtime.gameDestination);
  } finally { runtime.openingGame = false; }
}


function hp(unit) {
  return `${Math.max(0, Math.round(unit.hp))} / ${Math.round(unit.maxHp)}${unit.alive ? '' : '（倒下）'}`;
}

function talentName(effect) {
  return ({ carry: '帶出 +1', scroll: '回城卷 +1', regen: '每步回復 +5%', catch: '捕捉率加成',
    insight: '看穿尋常特質', storage: '倉庫上限增加', hp: '全隊血量 +8%', atk: '全隊攻擊 +8%',
    spd: '全隊速度 +5%', all: '全隊三項能力 +6%' })[effect] || effect;
}

function actionText(game) {
  const action = game.action;
  if (!action) return phrase(game.content.text, 'idleAction');
  const text = game.content.text;
  if (typeof action === 'string') return phrase(text, action);
  return phrase(text, action.code, {
    actor: action.actor && text(action.actor), target: action.target && text(action.target),
    value: Math.max(0, Math.round(action.value)), level: action.level, count: action.count,
    traitTier: action.traitTier, trait: action.trait && text(action.trait), shiny: action.shiny ? '✨' : '',
  });
}

function recordText(game, event) {
  const text = game.content.text;
  const foes = values => values.map(f => `${text(f.sp)}×${f.count}`).join('・');
  if (event.kind === 'page') return phrase(text, 'pageRecord', { page: text(event.page) });
  if (event.kind === 'migration' || event.kind === 'recovery') return event.message;
  if (event.kind === 'modifiersUnlocked') return text('modsUnlocked');
  if (event.kind === 'storageFull') return phrase(text, 'storageFull', { count: event.count });
  if (event.kind === 'hint') return hintRecordText(game.content, event);
  const captures = (event.captures || []).map(capture => `捕到${text(capture.sp)}（${text(capture.trait)}）${capture.isNew ? '（新）' : ''}${capture.shiny ? ' ✨' : ''}${capture.joined ? '' : capture.allLocked ? '，隊伍都鎖定，局末入庫' : '，沒有可替換夥伴，局末入庫'}`).join('；');
  const withCaptures = line => captures ? `${line}；${captures}` : line;
  if (event.kind === 'win' || event.kind === 'wipe') return withCaptures(phrase(text,
    event.kind === 'win' ? 'encounterWin' : 'wipe', { area: text(event.area), foes: foes(event.foes) }));
  if (event.kind === 'search') {
    const found = event.materials?.length ? `，素材 ${event.materials.map(code => text(code)).join('、')}` : '';
    return phrase(text, 'searchResult', { step: event.step, amount: event.amount, materials: found });
  }
  if (event.kind === 'composition') return `${text(event.area)}：${text(event.composition)}`;
  if (event.kind === 'supply') return phrase(text, 'returnRecord', { area: text(event.area), step: event.step, beats: game.content.table.scrollBeats });
  if (event.kind === 'flee') return withCaptures(phrase(text, 'flee', { area: text(event.area), step: event.step }));
  if (event.kind === 'end') {
    const materials = Object.entries(event.settledMaterials || {}).filter(([, amount]) => amount > 0)
      .map(([code, amount]) => `${text(code)} ${amount}`).join('、');
    const materialText = materials ? `，素材 ${materials}` : '';
    const result = phrase(text, `${event.outcome}Record`, { amount: event.settled, rate: Math.round(event.rate * 100) });
    const unlocked = event.unlocked ? phrase(text, 'unlockRecord', { cell: cellTitle(game, event.unlocked) }) : '';
    const line = `${result}${materialText}${unlocked}${event.catches ? `，捕捉入庫 ${event.catches} 隻` : ''}`;
    return event.outcome === 'retreat' ? withCaptures(line) : line;
  }
  return text('searchResult');
}

function encounterName(game, units) {
  const text = game.content.text;
  const groups = [];
  const at = new Map();
  for (const unit of units) {
    if (at.has(unit.sp)) groups[at.get(unit.sp)].count++;
    else { at.set(unit.sp, groups.length); groups.push({ sp: unit.sp, count: 1 }); }
  }
  return groups.map(g => `${text(g.sp)}×${g.count}`).join('・');
}
function cellTitle(game, cell) {
  const split = cell.lastIndexOf(':');
  const zone = split < 0 ? cell : cell.slice(0, split);
  const layer = split < 0 ? 'normal' : cell.slice(split + 1);
  return `${game.content.text(zone)}・${/^affix\d+$/.test(layer) ? `詞綴層 ${layer.slice(5)}` : game.content.text(layer)}`;
}
function campPage(game, narrow, view) {
  const t = /** @type {Record<string, import('gpui-kit').Color>} */ (theme());
  const text = game.content.text;
  const state = game.state, run = state.run;
  const page = v_flex().size_full().overflow_y_scroll().track_scroll(view.campScroll).bg(t.background).text_color(t.foreground).p(12).gap(10);
  const modifiers = state.modifiers || [];
  const carryLimit = Math.min(modifiers.includes('soloCarry') ? 1 : game.content.table.capture.maxCarry,
    1 + Math.max(0, state.talents?.team ?? state.talents?.carry ?? 0));
  const storageCapacity = game.content.table.capture.maxStorage + game.content.table.talents.storage
    .slice(0, state.talents?.storage || 0).reduce((sum, node) => sum + node.capacity, 0);
  const labels = modifierLabels;
  const modifierSummary = modifiers.length ? modifiers.map(code => labels[code]).join('、') : '未選';
  const multiplier = modifierMultiplier(modifiers, game.content.table).text;
  const modifiersUnlocked = state.modifiersUnlocked === true || state.cleared.includes(ladderCells(game.content.table, game.content.areas)[0]);
  const menu = [
    ['next', '下一局', `${cellTitle(game, state.cell)}${game.pendingIntervention ? ' ⏳' : ''}`],
    ['mods', '修飾', `${modifiersUnlocked ? `${modifierSummary} · ×${multiplier}` : '通關第一格後開放'}${game.pendingIntervention?.startsWith('setMods:') ? ' ⏳' : ''}`],
    ['carry', '帶出', `${state.carry.length}/${carryLimit} 隻`],
    ['talents', '天賦樹', `${Object.values(state.talents || {}).reduce((sum, value) => sum + (Number(value) || 0), 0)} 項已購`],
    ['storage', '倉庫', `${state.storage.length}/${storageCapacity} 隻`],
  ];
  const select = key => dispatchCommand(`selectCamp:${key}`);
  const item = (key, title, summary) => {
    const selected = (view.campSection || 'next') === key;
    return div().id(`camp:${key}`).p(8).rounded(4).bg(selected ? t.surface : t.background)
      .cursor_pointer().on_click((_e, click) => click.spawn(task => { if (select(key)) task.notify(); }))
      .child(`${title}　${summary}`);
  };
  page.child(div().flex().justify_between()
    .child(div().text_size(20).child('營地'))
    .child(div().px(8).py(4).cursor_pointer().on_click((_e, click) => click.spawn(task => {
      dispatchCommand('closeCamp'); task.notify();
    }))
      .child('‹ 主畫面')));
  page.child(div().text_color(t.muted).child(run
    ? `這一局：${cellTitle(game, run.cell)}，照常進行；改動只影響下一局`
    : '這一局：在營地，等待出發'));
  const selectedContent = () => {
    const section = view.campSection || 'next';
    if (section === 'carry' || section === 'storage') {
      const out = v_flex().gap(8);
      const carry = new Set(state.carry);
      const rejection = game.rejection?.until > Date.now() ? game.rejection : null;
      const rejectionTarget = campRejectionTarget(state, section, rejection);
      out.child(div().text_size(16).child(section === 'carry' ? '帶出' : '倉庫'));
      if (rejection && rejectionTarget === null) {
        out.child(div().text_color(t.accent).child(`✕ ${rejection.why}`));
      }
      for (const individual of state.storage) {
        const picked = carry.has(individual.id);
        const title = `${text(individual.sp)}・${text(individual.trait)}${individual.shiny ? ' ✨' : ''}${individual.keep ? '・留著' : ''}`;
        const row = h_flex().gap(6).child(div().child(`${title}（評分 ${Math.round(game.rules.score(individual.sp, individual.trait, individual.skills))}）`));
        if (section === 'carry') {
          row.child(div().cursor_pointer().on_click((_e, click) => click.spawn(task => {
            const ids = picked ? state.carry.filter(id => id !== individual.id) : [...state.carry, individual.id];
            dispatchCommand(`setCarry:${ids.join(',')}`); task.notify();
          })).child(picked ? '移出帶出' : '加入帶出'));
        } else {
          row.child(div().cursor_pointer().on_click((_e, click) => click.spawn(task => {
            dispatchCommand(`keep:${individual.id}`); task.notify();
          })).child(individual.keep ? '取消留著' : '留著'));
          row.child(div().cursor_pointer().on_click((_e, click) => click.spawn(task => {
            dispatchCommand(`release:${individual.id}`); task.notify();
          })).child('放生'));
        }
        out.child(row);
        if (rejection && rejectionTarget === individual.id) {
          out.child(div().text_color(t.accent).child(`✕ ${rejection.why}`));
        }
      }
      if (section === 'storage') {
        const armed = view.releaseBatchUntil > Date.now();
        const count = game.rules.releaseBatchCount(state);
        out.child(div().cursor_pointer().on_click((_e, click) => click.spawn(task => {
          if (requestBatchRelease(view)) { task.notify(); return; }
          dispatchCommand('releaseBatch'); task.notify();
        })).child(armed ? `確定放生 ${count} 隻？再按一次` : '批次放生'));
      }
      return out;
    }
    if (section === 'talents') {
      const out = v_flex().gap(8);
      const mats = state.mats || {};
      out.child(div().text_size(16).child('天賦樹'));
      const summary = div().flex().flex_wrap().gap(6).text_color(t.muted)
        .child(div().child(`貨幣 ${state.currency || 0}`));
      for (const code of ['A', 'B', 'C', 'D', 'R']) summary.child(div().child(`${text(code)} ${mats[code] || 0}`));
      out.child(summary);
      const branches = [['team', '隊伍'], ['supply', '補給'], ['catch', '捕捉'], ['storage', '倉庫'], ['power', '戰力']];
      for (const [branch, title] of branches) {
        const nodes = game.content.table.talents[branch];
        const bought = state.talents?.[branch] || 0;
        const row = v_flex().gap(3).p(7).rounded(4).bg(t.surface);
        row.child(div().child(`${title}　${bought}/${nodes.length}`));
        for (let i = 0; i < nodes.length; i++) {
          const node = nodes[i], owned = i < bought;
          const price = `${node.currency} 金${node.material ? `・${text(node.material)} ${node.amount}` : ''}${node.gems ? `・${text('R')} ${node.gems}` : ''}`;
          const [titleLine, detailLine] = talentNodeLines(narrow, `${owned ? '✓ ' : ''}${talentName(node.effect)}`, price);
          const waiting = game.pendingIntervention === `buyTalent:${branch}`;
          const buy = !owned && i === bought ? div().cursor_pointer().on_click((_e, click) => click.spawn(task => {
            dispatchCommand(`buyTalent:${branch}`); task.notify();
          })).child(waiting ? pendingInterventionText(game.pendingIntervention) : '購買') : null;
          const nodeRow = narrow
            ? v_flex().gap(3).child(div().child(titleLine))
            : h_flex().gap(6).child(div().child(titleLine));
          if (narrow) {
            const details = h_flex().gap(6).child(div().child(detailLine));
            if (buy && !waiting) details.child(buy);
            nodeRow.child(details);
            if (buy && waiting) nodeRow.child(buy);
          } else if (buy) nodeRow.child(buy);
          row.child(nodeRow);
          if (game.rejection?.what === `buyTalent:${branch}` && game.rejection.until > Date.now() && i === bought) {
            const why = game.rejection.why.replace(/^(素材不足 )([^：]+)/, (_, prefix, code) => prefix + text(code));
            row.child(div().text_color(t.accent).child(`✕ ${why}`));
          }
        }
        out.child(row);
      }
      return out;
    }
    if (section === 'mods') {
      const out = v_flex().gap(8);
      const rejection = game.rejection?.until > Date.now() && game.rejection.what.startsWith('setMods:') ? game.rejection : null;
      const rejectionTarget = campRejectionTarget(state, section, rejection, modifiersUnlocked);
      out.child(div().text_size(16).child('修飾'));
      if (!modifiersUnlocked) {
        out.child(div().child('通關難度階梯第一格後開放修飾。'));
        if (rejection && rejectionTarget === 'header') {
          out.child(div().text_color(t.accent).child(`✕ ${rejection.why}`));
        }
        return out;
      }
      const selected = new Set(modifiers);
      for (const [code, label] of Object.entries(labels)) {
        const row = v_flex().gap(4).p(7).rounded(4).bg(t.surface);
        const waiting = game.pendingIntervention?.startsWith('setMods:');
        row.child(div().child(`${selected.has(code) ? '✓ ' : ''}${label}　×${game.content.table.modifiers.entries[code].multiplier}`));
        row.child(div().cursor_pointer().on_click((_e, click) => click.spawn(task => {
          if (waiting) return;
          const next = new Set(selected);
          if (next.has(code)) next.delete(code); else next.add(code);
          dispatchCommand(`setMods:${[...next].join(',')}`); task.notify();
        })).child(selected.has(code) ? '移除' : '選擇'));
        if (rejection && rejectionTarget === code) {
          row.child(div().text_color(t.accent).child(`✕ ${rejection.why}`));
        }
        out.child(row);
      }
      if (rejection && rejectionTarget === null) {
        out.child(div().text_color(t.accent).child(`✕ ${rejection.why}`));
      }
      if (game.pendingIntervention?.startsWith('setMods:')) {
        out.child(div().text_color(t.accent).child(pendingInterventionText(game.pendingIntervention)));
      }
      out.child(div().text_color(t.muted).child(`下一局結算倍率　×${multiplier}　（${modifierSummary}）`));
      return out;
    }

    if (section !== 'next') return div().child(`${menu.find(row => row[0] === section)?.[1]}：此票尚未實作`);
    const model = campView(state, game.content.table, game.content.areas, view.campLayer);
    const frontier = model.frontier;
    const out = v_flex().gap(8);
    out.child(div().text_color(t.muted).child(`下一局與這一局${model.sameAsRun ? '相同' : '不同'}；前線：${cellTitle(game, frontier)}；首次通關後前往：${cellTitle(game, model.nextCell)}`));
    const layerTabs = h_flex().gap(6).flex_wrap();
    for (const layer of model.layers) {
      const tag = layer.allCleared ? ' ✓' : !layer.allUnlocked ? ' 🔒' : layer.selected ? ' •' : '';
      layerTabs.child(div().px(8).py(5).rounded(4).bg(view.campLayer === layer.code ? t.accent : t.surface)
        .text_color(view.campLayer === layer.code ? t.solid_foreground : t.foreground).cursor_pointer()
        .on_click((_e, click) => click.spawn(task => {
          dispatchCommand(`selectLayer:${layer.code}`); task.notify();
        }))
        .child(`${/^affix\d+$/.test(layer.code) ? `詞綴層 ${layer.code.slice(5)}` : text(layer.code)} ${layer.cleared}/${layer.total}${tag}`));
    }
    out.child(layerTabs);
    for (const entry of model.rows) {
      const cell = entry.cell, zone = entry.zone;
      const unlocked = entry.unlocked;
      const clearedCell = entry.cleared;
      const previous = entry.required;
      const status = clearedCell ? '已通關（重刷）' : entry.frontier ? '前線' : unlocked ? '已解鎖' : `未解鎖（先通關 ${cellTitle(game, previous)}）`;
      const marker = `${entry.inRun ? '▸ 這一局 ' : ''}${entry.nextRun ? '下一局 ' : ''}`;
      const row = v_flex().gap(3).p(7).rounded(4).bg(t.surface);
      row.child(div().child(`${text(zone)}・${/^affix\d+$/.test(view.campLayer) ? `詞綴層 ${view.campLayer.slice(5)}` : text(view.campLayer)}　${status}　${marker}`));
      if (game.rejection?.what === cell && game.rejection.until > Date.now()) {
        const why = game.rejection.why.replace(/「([^」]+:[^」]+)」/, (_, cell) => `「${cellTitle(game, cell)}」`);
        row.child(div().text_color(t.accent).child(`✕ ${why}`));
      }
      row.on_click((_e, click) => click.spawn(task => {
        dispatchCommand(`setCell:${cell}`); task.notify();
      }));
      out.child(row);
    }
    if (!run) out.child(div().id('camp:depart').px(12).py(8).self_start().rounded(4).bg(t.solid)
      .text_color(t.solid_foreground).cursor_pointer()
      .on_click((_e, click) => click.spawn(task => { dispatchCommand('depart'); task.notify(); }))
      .child(game.pendingIntervention === 'depart' ? '⏳ 出發' : '出發'));
    if (game.pendingIntervention) out.child(div().text_color(t.accent).child(pendingInterventionText(game.pendingIntervention)));
    return out;
  };
  const directory = v_flex().gap(4);
  for (const [key, title, summary] of menu) directory.child(item(key, title, summary));
  if (narrow && view.campSection === null) {
    page.child(directory);
    return page;
  }
  if (narrow) {
    page.child(div().cursor_pointer().on_click((_e, click) => click.spawn(task => {
      dispatchCommand('backCamp'); task.notify();
    }))
      .child('‹ 營地'));
    page.child(selectedContent());
  } else {
    page.child(h_flex().gap(12).child(directory).child(selectedContent()));
  }
  return page;
}

export default class Delve extends View {
  init(props, cx) {
    this.part = modProps()?.part || props?.part || 'game';
    this.narrow = false;
    this.campPage = false;
    this.campSection = null;
    this.campLayer = 'normal';
    this.releaseBatchTimer = null;
    if (this.part !== 'status') {
      this.sceneScroll = ScrollHandle.new();
      this.campScroll = ScrollHandle.new();
      this.journalScroll = ScrollHandle.new();
      this.recordsScroll = ScrollHandle.new();
    }
    this.game = new Expedition({ agents, terminals, machines, panes, appHome, readTextFile, writeTextFile, setBadge,
      now: Date.now, seed: () => Math.floor(Math.random() * 0x100000000),
      prepareDirectory: async path => {
        const r = await exec('mkdir', ['-p', path]);
        if (r.code !== 0) throw new Error(r.stderr);
      },
    });
    if (checking()) return;
    cx.spawn(async task => {
      await this.game.open((ms, tick) => task.timer.every(ms, async timer => {
        const changed = await tick();
        if (changed && !this.game.closed && (this.part === 'status' || appWindow()?.visible)) timer.notify();
      }));
      if (!this.game.closed) task.notify();
    });
    cx.spawn(async task => {
      while (!this.game.closed) {
        const command = await nextCommand();
        const normalized = typeof command === 'string' && command.startsWith('herdr-delve.')
          ? command.slice('herdr-delve.'.length) : command;
        if (normalized === 'openGame' || normalized === 'openCampFromStatus') {
          await openGameTab(this.game, normalized === 'openGame' ? 'showScene' : 'openCamp');
          continue;
        }
        if (normalized === 'toggleErrorDetails') {
          if (this.part !== 'status' && statusErrorText(this.game)) {
            this.errorDetails = !this.errorDetails;
            task.notify();
          }
          continue;
        }
        if (normalized === 'showScene' && this.part === 'status') continue;
        if (journalCommand(this, normalized)) { task.notify(); continue; }
        if (campPageCommand(this, command)) { task.notify(); continue; }
        if (normalized === 'releaseBatch' && requestBatchRelease(this)) { task.notify(); continue; }
        if (this.game.intervene(normalized)) task.notify();
      }
    });
  }

  async close() {
    this.sceneScroll?.release();
    this.campScroll?.release();
    this.journalScroll?.release();
    this.recordsScroll?.release();
    await this.game.close();
  }

  render(cx) {
    if (this.part === 'status') { appWindow(); return statusLine(this, theme()); }
    const g = this.game;
    const error = statusErrorText(g);
    const t = /** @type {Record<string, import('gpui-kit').Color>} */ (theme());
    appWindow(); // Subscribe to visibility changes; expired rejection still forces a repaint.
    const page = v_flex().id('delve').size_full().bg(t.background).text_color(t.foreground).p(16).gap(10)
      .on_size_change((size, sizeCx) => {
        const narrow = size.width < 560;
        if (narrow !== this.narrow) { this.narrow = narrow; sizeCx.notify(); }
      });
    if (!this.campPage || error) {
      const scroll = this.journal?.section === 'records' ? this.recordsScroll : this.journal ? this.journalScroll : this.sceneScroll;
      page.overflow_y_scroll().track_scroll(scroll);
    }
    if (error) {
      page.child(div().child(statusNarrative(g)))
        .child(journalLink('toggleErrorDetails', this.errorDetails ? '收合技術細節' : '查看技術細節 ›', dispatchCommand, t));
      if (this.errorDetails) page.child(div().child(error));
      if (g.error || g.writeError) return page;
    }
    if (!g.state || !g.content) return page.child(div().child(checking() ? '檢查中…' : '正在讀取冒險…'));
    const rejection = g.rejection;
    if (rejection && this.rejectionTimer !== rejection) {
      this.rejectionTimer = rejection;
      cx.timer.after(Math.max(0, rejection.until - Date.now()), timer => {
        if (this.rejectionTimer === rejection) this.rejectionTimer = null;
        if (this.game.closed) return;
        this.game.clearRejection(rejection);
        timer.notify();
      });
    }
    const run = g.state?.run;
    const campActions = campControls(g.state);
    page.child(div().text_size(12).text_color(t.muted).child('冒險手記'));
    const text = g.content.text;
    const narrow = this.narrow;
    if (appWindow()?.visible && g.state.hintUnseen && !g.pendingIntervention) dispatchCommand('hintSeen');
    if (this.journal) return renderJournal(page, g, this, t, dispatchCommand, cellTitle, recordText);
    if (this.campPage) {
      if (this.releaseBatchUntil > Date.now() && this.releaseBatchTimer !== this.releaseBatchUntil) {
        const deadline = this.releaseBatchUntil;
        this.releaseBatchTimer = deadline;
        cx.timer.after(deadline - Date.now(), timer => {
          if (this.releaseBatchUntil !== deadline || this.game.closed) return;
          this.releaseBatchUntil = 0;
          this.releaseBatchTimer = null;
          timer.notify();
        });
      }
      return page.child(campPage(g, narrow, this));
    }
    const route = div().flex().flex_wrap().gap(6);
    const routeNode = (label, active) => div().px(6).py(3).rounded(4)
      .bg(active ? t.accent : t.surface).text_color(active ? t.solid_foreground : t.foreground).child(label);
    const cells = ladderCells(g.content.table, g.content.areas);
    const activeCell = run?.cell || g.state.cell;
    const activeIndex = Math.max(0, cells.indexOf(activeCell));
    const nearby = cells.slice(Math.max(0, activeIndex - 2), activeIndex + 2);
    for (const cell of nearby) route.child(routeNode(cellTitle(g, cell), cell === activeCell));
    page.child(route);
    const hints = routeHintSummary(g.state);
    if (hints) page.child(div().text_color(t.accent).child(hints));
    const button = (input, label) => {
      const node = div().id(input).self_start().px(12).py(6).rounded(4);
      if (g.pendingIntervention) return node.bg(t.surface).text_color(t.muted).child(label);
      return node.bg(t.solid).text_color(t.solid_foreground).cursor_pointer()
        .on_click((_e, click) => click.spawn(task => {
          dispatchCommand(input);
          task.notify();
        })).child(label);
    };
    const campButton = () => div().id('open-camp').self_start().px(12).py(6).rounded(4).bg(t.solid)
      .text_color(t.solid_foreground).cursor_pointer()
      .on_click((_e, click) => click.spawn(task => {
        dispatchCommand('openCamp'); task.notify();
      })).child('營地頁');
    const journalLinks = () => div().flex().flex_wrap().gap(8)
      .child(journalLink('openJournal', '旅誌 ›', dispatchCommand, t))
      .child(journalLink('openRecords', '全部紀錄 ›', dispatchCommand, t));
    if (!run) {
      const carried = (g.state?.carry ?? []).map(id => g.state.storage.find(ind => ind.id === id)).filter(Boolean);
      const names = carried.map(ind => g.content.text(ind.sp)).join('、');
      page.child(div().text_size(22).child('營地'))
        .child(div().child(g.records.at(-1)?.outcome === 'retreat' ? '撤退了，在營地等你出發' : '在營地，等你出發'))
        .child(div().text_color(t.muted).child(names ? `帶出：${names}` : '倉庫裡還沒有夥伴。'))
        .child(g.pendingIntervention && g.pendingIntervention !== 'hintSeen' ? div().text_color(t.accent).child(statusNarrative(g)) : div());
      if (campActions.departure) page.child(button('depart', '出發'));
      if (campActions.campPage) page.child(campButton());
      for (const event of g.records.slice(-4).filter(event => event.kind === 'migration' || event.kind === 'recovery')) {
        page.child(div().text_color(t.muted).child(recordText(g, event)));
      }
      page.child(journalLinks());
      return page;
    }
    const area = g.content.areas[run.area];
    const cur = run.cur;
    const status = run.complete ? '已走完這個區域' : g.resting ? '歇息 · 有工作進行時會繼續' : '行進中';
    const kind = run.supply ? '補給' : cur?.kind === 'fight' ? '遭遇' : cur?.kind === 'search' ? '搜索' : '行進';
    page.child(div().text_size(22).child(`${cellTitle(g, run.cell)} · ${text(run.area)}`))
      .child(div().text_color(t.muted).child(`第 ${run.step} / ${area.steps} 步 · ${kind}`));
    const scene = v_flex().p(10).gap(6).rounded(4).bg(t.surface);
    scene.child(div().text_color(t.accent).child(status));
    if (cur?.kind === 'fight') {
      const enemies = cur.units.filter(unit => unit.side === 'enemy');
      const allies = cur.units.filter(unit => unit.side === 'ally');
      scene.child(div().child(`遭遇：${text(run.area)}・${encounterName(g, enemies)}`));
      const side = (label, units) => {
        const column = v_flex().gap(3);
        column.child(div().text_color(t.muted).child(label));
        for (const unit of units) {
          const member = unit.side === 'ally' ? run.team[unit.member] : null;
          const markers = [
            unit.side === 'ally' && unit.trait ? `・${text(unit.trait)}` : '',
            unit.side === 'enemy' && !unit.gatekeeper && (unit.traitTier > 1 || (run.talents ?? g.state.talents)?.catch >= 2)
              ? `特質階級 ${unit.traitTier}${unit.shiny ? ' ✨' : ''}` : '',
            unit.affixes?.length ? `詞綴：${unit.affixes.map(code => text(code)).join('、')}` : '',
          ].filter(Boolean).join('　');
          const row = div().child(`${member?.locked ? '🔒 ' : ''}${text(unit.sp)}${markers}　${hp(unit)}`);
          if (member) row.child(button(`lock:${member.id}`, member.locked ? '🔓 解除鎖定' : '🔒 鎖定'));
          column.child(row);
        }
        return column;
      };
      const sides = narrow ? v_flex().gap(6) : h_flex().gap(12);
      scene.child(sides.child(side('敵方', enemies)).child(side('我方', allies)));
    } else {
      scene.child(div().text_color(t.muted).child('我方'));
      for (const member of run.team) {
        const row = div().child(`${member.locked ? '🔒 ' : ''}${text(member.sp)}${member.trait ? `・${text(member.trait)}` : ''}　${Math.max(0, Math.round(member.hp))} / ${Math.round(member.maxHp)}${member.alive ? '' : '（倒下）'}`);
        row.child(button(`lock:${member.id}`, member.locked ? '🔓 解除鎖定' : '🔒 鎖定'));
        scene.child(row);
      }
    }
    scene.child(div().child(actionText(g)));
    page.child(scene)
      .child(div().child(`本局貨幣　${run.gains}`))
      .child(div().text_color(t.muted).child(`本局素材　${['A', 'B', 'C', 'D', 'R'].filter(code => run.materials?.[code]).map(code => `${text(code)} ${run.materials[code]}`).join('　') || '尚無'}`))
      .child(div().text_color(t.muted).child(`隊伍 Lv ${run.level} · 經驗 ${run.xp} / ${Math.round(g.content.table.xp.need * Math.pow(run.level, g.content.table.xp.power))}`))
      .child(div().text_size(12).text_color(t.muted).child('最近紀錄'));
    const records = g.records.slice(-4);
    if (!records.length) page.child(div().text_color(t.dim).child('還沒走完第一步。'));
    for (const event of records) page.child(div().child(recordText(g, event)));
    page.child(journalLinks());
    page.child(div().text_color(t.muted).child(`本局修飾　${(run.modifiers || []).length
      ? `${run.modifiers.map(code => modifierLabels[code]).join('、')}　結算 ×${modifierMultiplier(run.modifiers, g.content.table).text}`
      : '無　結算 ×1'}`));
    page.child(div().child(`回城卷　${run.scrolls}${run.supply ? ` · 補給 ${run.supply} 拍` : ''}`));
    if (g.pendingIntervention && g.pendingIntervention !== 'hintSeen') page.child(div().text_color(t.accent)
      .child(pendingInterventionText(g.pendingIntervention)));
    const controls = narrow ? v_flex().gap(8) : h_flex().gap(8);
    controls.child(button('retreat', '撤退'))
      .child(run.pendingRetreat ? button('cancelRetreat', '取消預約撤退') : button('reserveRetreat', '預約到下一位守門者前撤退'));
    if (campActions.campPage) controls.child(campButton());
    page.child(controls);
    return page;
  }
}
