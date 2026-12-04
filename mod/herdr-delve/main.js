import { View, div } from 'gpui-kit';
import { h_flex, v_flex, ScrollHandle } from 'gpui-base';
import { ladderCells } from './ladder.js';
import { agents, terminals, machines, panes, spaces, theme, checking, appHome, readTextFile, writeTextFile, exec, nextCommand, setBadge, window as appWindow } from 'herdr';
import { readdir } from 'fs/promises';
import { Expedition } from './host.js';
import { campControls, campPageCommand, campPreparation, campView, individualDetails, pendingInterventionText, requestBatchRelease, talentNodeLines } from './camp-view.js';
import { directoryEntry, individualCard, optionCard } from './camp-cards.js';
import { amountText, carryOption, hasBuyableTalent, modifierConflict, modifierLabels, talentCostReason } from './camp-options.js';
import { branchNames, materialNeeds, talentEffect, talentPrice } from './talent-view.js';
import { feedbackAt } from './camp-feedback.js';
import { modifierMultiplier } from './rules.js';
import { statusLine } from './status.js';
import { blockedNarrative, gameScene, restMarker, routeHints, statusErrorText } from './status-message.js';
import { currentAlly, healthText, hpText, retreatBooking, sceneDetailsButton, scenePageCommand, showWorkHint, stepText } from './scene-info.js';
import { encounterCard } from './encounter-card.js';
import { cellTitle, recordText, sceneMoments } from './scene-results.js';
import { routeOverview } from './ladder-view.js';
import { sceneBand } from './scene-band.js';
import { journalCommand } from './journal-reading.js';
import { recordLine, renderJournal } from './journal-view.js';
import { createArtRepaint } from './art-repaint.js';
import { card, commandControl, commandLink, focusButton, heading, numberText, sectionLabel, sheet } from './ui-kit.js';
import { props as modProps } from 'herdr';


function restDeadline(cx) {
  return (ms, change) => cx.timer.after(ms, timer => { if (change()) timer.notify(); });
}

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

const traitTiers = ['尋常', '出眾', '卓越'];

function enemyTrait(unit, talents) {
  if (unit.gatekeeper || !(unit.traitTier > 1 || talents?.catch >= 2)) return '';
  return `${traitTiers[(unit.traitTier || 1) - 1]}特質${unit.shiny ? ' ✨ 異色' : ''}`;
}

function waitingMark() {
  return div().flex_none().child('⏳').loop('opacity', { from: 0.45, to: 1, period: 1200 });
}

function waitingLine(value) {
  return h_flex().items_center().gap(4).child(waitingMark()).child(div().min_w(0).child(value.replace(/^⏳ /, '')));
}

function campPage(page, game, narrow, view, t, hasError) {
  const text = game.content.text;
  const state = game.state, run = state.run;
  const modifiers = state.modifiers || [];
  const carryLimit = Math.min(modifiers.includes('soloCarry') ? 1 : game.content.table.capture.maxCarry,
    1 + Math.max(0, state.talents?.team ?? state.talents?.carry ?? 0));
  const storageCapacity = game.content.table.capture.maxStorage + game.content.table.talents.storage
    .slice(0, state.talents?.storage || 0).reduce((sum, node) => sum + node.capacity, 0);
  const { entries, maxSelected } = game.content.table.modifiers;
  const modifierSummary = modifiers.length ? modifiers.map(code => modifierLabels[code] ?? code).join('、') : '未選';
  const multiplier = modifierMultiplier(modifiers, game.content.table).text;
  const firstCell = ladderCells(game.content.table, game.content.areas)[0];
  const modifiersUnlocked = state.modifiersUnlocked === true || state.cleared.includes(firstCell);
  const section = view.campSection;
  const inside = narrow && section;
  const prep = inside ? null : campPreparation(game);
  const modsSummary = modifiersUnlocked ? `${modifierSummary} · 結算 ×${multiplier}` : '尚未開放';
  const menu = [
    ['next', '改選下一局', prep?.destination ?? ''],
    ['mods', '修飾', game.pendingIntervention?.startsWith('setMods:')
      ? h_flex().items_center().justify_end().gap(4).child(modsSummary).child(waitingMark()) : modsSummary],
    ['carry', '帶出', `${state.carry.length}/${carryLimit} 隻`],
    ['talents', '天賦樹', !game.readOnly && !game.pendingIntervention && hasBuyableTalent(state, game.content) ? '有可購買的天賦' : ''],
    ['storage', '倉庫', `${state.storage.length}/${storageCapacity} 隻`],
  ];
  const link = (cmd, label, selected = false) => commandLink(cmd, label, dispatchCommand, t, selected);
  const sectionName = section && menu.find(row => row[0] === section)[1];
  const navigation = h_flex().gap(6)
    .child(link(inside ? 'backCamp' : 'closeCamp', inside ? '返回目錄' : '回到冒險'));
  // Direct children of the scroll handle: optional error, header, section, footer.
  view.campFooterIndex = ['carry', 'storage', 'talents'].includes(section) ? 2 + Number(hasError) : null;
  if (view.campFooterIndex !== null) navigation.child(link('campEnd', '到頁尾'));
  const header = card(t, narrow).child(heading(inside ? `營地 › ${sectionName}` : '營地')).child(navigation);
  if (game.readOnly) header.child(div().text_color(t.muted).child(gameScene(game)));
  else if (game.pendingIntervention === 'depart') header.child(waitingLine(gameScene(game)).text_color(t.muted));
  page.child(header);
  const now = Date.now(), receipt = game.runtime.campReceipt;
  const control = (command, label, reason = '') => commandControl(div(), command, label, dispatchCommand, t,
    { muted: !!reason, disabled: !!(game.readOnly || game.pendingIntervention) });
  const response = (parent, key, success, reason = '', note = reason) => {
    const message = feedbackAt(game, key, now, success, reason);
    if (message && receipt?.phase === 'pending') parent.child(waitingLine(message).text_color(t.muted));
    else if (message || note) parent.child(div().text_color(message ? t.foreground : t.muted).child(message || note));
  };
  const selectedContent = () => {
    // All section navigation goes through campPageCommand.
    const out = card(t, narrow);
    if (!inside) out.child(sectionLabel(sectionName, t));
    if (run && (section === 'next' || section === 'carry')) out.child(sectionLabel('下一局生效', t));
    if (section === 'carry' || section === 'storage') {
      out.gap(6);
      const carry = new Set(state.carry), storage = section === 'storage';
      const names = state.storage.filter(ind => carry.has(ind.id)).map(ind => text(ind.sp));
      out.child(heading(`已選帶出 ${carry.size}／${carryLimit}：${names.join('、')}`));
      if (storage) {
        out.child(numberText(`倉庫空間 ${state.storage.length}／${storageCapacity}`).text_color(t.muted));
        const batch = v_flex().gap(3);
        const count = game.rules.releaseBatchCount(state);
        if (!count) batch.child(div().text_color(t.muted).child('批次放生：沒有符合條件的個體。'));
        else if (view.releaseBatchUntil > now) {
          batch.child(div().child(`將放生 ${count} 隻，無法復原；跳過異色、留著、已選帶出。`))
            .child(h_flex().gap(12).child(control('releaseBatch', '確定放生')).child(link('cancelBatchRelease', '取消')));
        } else batch.child(control('releaseBatch', '批次放生'));
        response(batch, 'releaseBatch', '已完成批次放生');
        out.child(batch);
      }
      const candidates = storage ? null : v_flex().gap(8);
      const released = section === 'storage' && receipt?.phase === 'success' && receipt.input.startsWith('release:');
      const releasedLine = () => response(out, receipt.row, `已放生：${text(receipt.species)}`);
      for (const [index, individual] of state.storage.entries()) {
        if (released && receipt.index === index) releasedLine();
        const picked = carry.has(individual.id);
        const row = individualCard(individual, picked, text, t, narrow);
        const details = individualDetails(game, individual, view);
        const actions = div().flex().flex_wrap().items_center().gap(8)
          .child(link(`toggleIndividual:${individual.id}`, details ? '收合詳情' : '查看詳情 ›'));
        if (section === 'carry') {
          const { label, reason, note } = carryOption(picked, carry.size, carryLimit);
          const ids = picked ? state.carry.filter(id => id !== individual.id) : [...state.carry, individual.id];
          actions.child(control(`setCarry:${ids.join(',')}`, label, reason));
          row.child(actions);
          if (details) row.child(div().text_color(t.muted).child(details));
          response(row, `setCarry:${individual.id}`, picked ? '已選為下一局帶出' : '已移出帶出', reason, note);
        } else {
          const keep = `keep:${individual.id}`, release = `release:${individual.id}`;
          actions.child(control(keep, individual.keep ? '取消留著' : '留著'));
          // Separate the irreversible action from “keep”, even when the row wraps.
          const last = state.storage.length === 1;
          const reason = picked ? (last ? '倉庫最後一隻，不能放生。' : '請先移出帶出名單。') : '';
          const releaseArea = v_flex().min_w(0).pl(8).border_l(1).border_color(t.border)
            .child(control(release, picked ? '不能放生' : '放生', reason));
          response(releaseArea, release, '', reason, last ? '倉庫最後一隻' : '');
          actions.child(releaseArea);
          row.child(actions);
          if (details) row.child(div().text_color(t.muted).child(details));
          response(row, keep, individual.keep ? '已標記留著' : '已取消留著');
        }
        if (storage || picked) out.child(row);
        else candidates.child(row);
      }
      if (released && receipt.index === state.storage.length) releasedLine();
      if (!storage && state.storage.length > carry.size) {
        const title = carry.size >= carryLimit ? `可選個體 · 帶出已滿 ${carry.size}／${carryLimit}，先移出一隻` : '可選個體';
        out.child(div().text_color(t.muted).child(title)).child(candidates);
      }
      return out;
    }
    if (section === 'talents') {
      const { table } = game.content;
      out.child(heading('各分支的下一個節點'));
      for (const branch in branchNames) {
        const nodes = table.talents[branch], rank = state.talents?.[branch] || 0;
        const next = nodes[rank], cmd = `buyTalent:${branch}`;
        const lines = next ? talentNodeLines(narrow, talentEffect(next), talentPrice(next, text)) : ['已完成'];
        const row = optionCard(branchNames[branch], lines, t, narrow, !next);
        if (next) {
          const reason = talentCostReason(state, next, text);
          if (reason) row.child(control(cmd, '購買（尚不足）', reason));
          else row.child(focusButton(cmd, '購買', dispatchCommand, t, 'primary', !!(game.readOnly || game.pendingIntervention)));
          response(row, `${cmd}:${rank}`, '', reason);
        }
        // The purchase advances rank; its receipt still belongs to the node just learned.
        if (rank && receipt?.phase === 'success' && receipt.row === `${cmd}:${rank - 1}`) {
          response(row, receipt.row, `已學會：${talentEffect(nodes[rank - 1])}`);
        }
        out.child(row);
      }
      const mats = state.mats || {}, codes = [...table.materials.ordinary, table.materials.rare];
      out.child(div().child(`營地已持有：${amountText(state.currency || 0)} 貨幣、素材 ${amountText(codes.reduce((n, code) => n + (mats[code] || 0), 0))} 件`))
        .child(link('toggleTalentMaterials', view.talentMaterials ? '收合素材清單' : '查看素材清單 ›'));
      if (view.talentMaterials) {
        for (const code of codes) {
          const group = v_flex().gap(2).child(div().child(`${text(code)}：持有 ${amountText(mats[code] || 0)}`));
          const needs = materialNeeds(state, table, code);
          if (!needs.length) group.child(div().text_color(t.muted).child('目前節點不需要'));
          for (const { branch, amount, missing } of needs) group.child(div().text_color(t.muted)
            .child(`${branchNames[branch]}需 ${amountText(amount)}，${missing ? `還差 ${amountText(missing)}` : '已足夠'}`));
          out.child(group);
        }
      }
      out.child(link('toggleTalentNodes', view.talentNodes ? '收合其他節點' : '查看已購與未解鎖節點 ›'));
      if (view.talentNodes) for (const branch in branchNames) {
        const rank = state.talents?.[branch] || 0;
        for (const [i, node] of table.talents[branch].entries()) {
          if (i === rank) continue;
          const title = `${branchNames[branch]} ${i + 1}（${i < rank ? '已購' : '未解鎖'}）`;
          out.child(optionCard(title, talentNodeLines(narrow, talentEffect(node), talentPrice(node, text)), t, narrow, true));
        }
      }
      return out;
    }
    if (section === 'mods') {
      const booking = retreatBooking(run, game.resting);
      if (booking) {
        if (booking.notice) out.child(div().text_color(t.muted).child(booking.notice));
        out.child(control(booking.command, booking.label));
        if (game.pendingIntervention === booking.command) out.child(waitingLine(pendingInterventionText(booking.command)).text_color(t.muted));
      }
      if (run) out.child(sectionLabel('下一局生效', t));
      const modsFull = modifiers.length >= maxSelected;
      out.child(numberText(`已選 ${modifiers.length}／${maxSelected}${modsFull ? '（已滿，先移除一項）' : ''} · 結算 ×${multiplier}`));
      if (!modifiersUnlocked) {
        const reason = `修飾尚未開放。請先通關「${cellTitle(game, firstCell)}」。`;
        const row = card(t, narrow).border_dashed().border_color(t.muted);
        response(row, receipt?.input.startsWith('setMods:') ? receipt.row : 'mods:locked', '', reason);
        out.child(row.child(link('selectCamp:carry', '前往整備帶出 ›')));
        return out;
      }
      for (const [code, entry] of Object.entries(entries)) {
        const label = modifierLabels[code] ?? code;
        const picked = modifiers.includes(code);
        const next = picked ? modifiers.filter(m => m !== code) : [...modifiers, code];
        const conflict = picked ? '' : modifierConflict(modifiers, next, entries);
        const full = !picked && modsFull;
        const reason = conflict || (full ? '已選滿，請先移除一項。' : '');
        const lines = [];
        if (code === 'halfSupply') lines.push('補給只恢復一半血量');
        if (code === 'fewerActive') lines.push(`上場上限 ${game.content.table.combat.teamSize - 1} 隻`);
        if (code === 'soloCarry') lines.push('只限出發時的帶出名單');
        lines.push(numberText(`結算 ×${entry.multiplier}`).text_color(t.muted));
        const row = optionCard(`${picked ? '✓ ' : ''}${label}`, lines, t, narrow);
        row.child(control(`setMods:${next.join(',')}`, picked ? '移除' : full ? '選擇（已滿）' : '選擇', reason));
        response(row, `setMods:${code}`, picked ? `已選擇${label}` : `已移除${label}`, reason, conflict);
        out.child(row);
      }
      return out;
    }

    const layer = view.campLayer ?? state.cell.split(':')[1];
    const model = campView(state, game.content.table, game.content.areas, layer);
    const layerTitle = code => /^affix\d+$/.test(code) ? `詞綴層 ${code.slice(5)}` : text(code);
    out.child(heading(`已選：${cellTitle(game, state.cell)}`));
    out.child(div().child(`正在查看：${layerTitle(layer)}`));
    if (run) out.child(div().text_color(t.muted).child(`目前：${cellTitle(game, run.cell)}`));
    out.child(div().text_color(t.muted).child(`前線：${cellTitle(game, model.frontier)}`));
    const next = model.cells[model.cells.indexOf(model.frontier) + 1];
    if (next && !state.unlocked.includes(next)) out.child(div().text_color(t.muted).child(`首次通關前線後可解鎖：${cellTitle(game, next)}`));
    out.child(link('toggleCampLadder', view.fullLadder ? '收合完整難度階梯' : '查看完整難度階梯'));
    if (view.fullLadder) {
      const tabs = h_flex().gap(4).flex_wrap();
      for (const entry of model.layers) tabs.child(link(`selectLayer:${entry.code}`, layerTitle(entry.code), layer === entry.code));
      out.child(tabs);
    }
    for (const entry of model.rows) {
      const cell = entry.cell;
      const unlocked = entry.unlocked;
      const clearedCell = entry.cleared;
      const previous = entry.required;
      const status = clearedCell ? '已通關（可重刷）' : unlocked ? '已解鎖' : '未解鎖';
      const row = card(t, narrow);
      row.child(div().child(`${cellTitle(game, cell)}　${status}`));
      const reason = entry.inRun ? '這是本局的格子。' : !unlocked ? `請先通關「${cellTitle(game, previous)}」` : '';
      row.child(control(`setCell:${cell}`, entry.nextRun ? '已選為下一局' : '選為下一局', reason));
      response(row, `setCell:${cell}`, '已選為下一局', reason, entry.inRun ? '本局' : reason);
      out.child(row);
    }
    return out;
  };
  const directory = () => {
    const menuCard = card(t, narrow).child(sectionLabel('目錄', t));
    if (!narrow) menuCard.w(256);
    for (const [key, title, summary] of menu) {
      menuCard.child(directoryEntry(key, title, summary, section === key, game.content.art, dispatchCommand, t, narrow));
    }
    return menuCard;
  };
  const preparation = () => {
    const panel = card(t, narrow);
    const inRunOverview = run && !section;
    if (inRunOverview) panel.child(sectionLabel('下一局生效', t));
    panel.child(heading(inRunOverview ? prep.destination : `下一局：${prep.destination}`)).child(div().child(`帶出：${prep.party}`));
    if (prep.canDepart) panel.child(commandControl(div().id('depart'), 'depart', '出發', dispatchCommand, t, { kind: 'primary' }));
    return panel;
  };
  if (narrow) {
    if (section) page.child(selectedContent());
    else page.child(preparation()).child(directory());
  } else {
    const right = v_flex().flex_1().min_w(0).gap(8).pl(10).border_l(1).border_color(t.border);
    const sectionFirst = section === 'carry' || section === 'storage' || section === 'mods';
    if (!sectionFirst) right.child(preparation());
    if (section) right.child(selectedContent());
    if (sectionFirst) right.child(preparation());
    page.child(h_flex().flex_none().items_start().gap(10).child(directory()).child(right));
  }
  if (view.campFooterIndex !== null) page.child(link('campTop', '回到頁首'));
  return page;
}

export default class Delve extends View {
  init(props, cx) {
    this.part = modProps()?.part || props?.part || 'game';
    this.narrow = false;
    this.campPage = false;
    this.campSection = null;
    this.campLayer = null;
    this.fullLadder = false;
    this.releaseBatchTimer = null;
    if (this.part !== 'status') {
      this.artRepaint = createArtRepaint();
      this.sceneScroll = ScrollHandle.new();
      this.campScroll = ScrollHandle.new();
      this.journalScroll = ScrollHandle.new();
      this.recordsScroll = ScrollHandle.new();
    }
    this.game = new Expedition({ agents, terminals, machines, panes, appHome, readTextFile, writeTextFile, readdir, setBadge,
      now: Date.now, seed: () => Math.floor(Math.random() * 0x100000000),
      prepareDirectory: async path => {
        const r = await exec('mkdir', ['-p', path]);
        if (r.code !== 0) throw new Error(r.stderr);
      },
    });
    if (checking()) return;
    cx.spawn(async task => {
      await this.game.open((ms, tick) => task.timer.every(ms, async timer => {
        const changed = await tick(restDeadline(timer));
        if (changed && !this.game.closed) timer.notify();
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
        if (scenePageCommand(this, normalized)) { task.notify(); continue; }
        if (journalCommand(this, normalized)) { task.notify(); continue; }
        if (campPageCommand(this, command)) { task.notify(); continue; }
        if (normalized === 'releaseBatch' && requestBatchRelease(this)) { task.notify(); continue; }
        if (this.game.intervene(normalized)) task.notify();
      }
    });
  }

  async close() {
    this.artRepaint?.close();
    this.sceneScroll?.release();
    this.campScroll?.release();
    this.journalScroll?.release();
    this.recordsScroll?.release();
    await this.game.close();
  }

  render(cx) {
    this.game.observeRest(restDeadline(cx));
    if (this.part === 'status') { appWindow(); return statusLine(this, theme()); }
    const g = this.game;
    const error = statusErrorText(g);
    const t = /** @type {Record<string, import('gpui-kit').Color>} */ (theme());
    const visible = appWindow()?.visible;
    const root = v_flex().id('delve').size_full().items_center().bg(t.canvas)
      .on_size_change((size, sizeCx) => {
        const narrow = size.width < 560;
        const short = narrow && size.height < 360;
        if (narrow !== this.narrow || short !== this.shortScene) {
          this.narrow = narrow;
          this.shortScene = short;
          sizeCx.notify();
        }
      });
    const narrow = this.narrow;
    const scroll = this.journal?.section === 'records' ? this.recordsScroll : this.journal ? this.journalScroll
      : this.campPage ? this.campScroll : this.sceneScroll;
    const page = sheet(t, narrow).overflow_y_scroll().track_scroll(scroll);
    if (error) {
      const notice = card(t, narrow).child(div().child(blockedNarrative(g)))
        .child(commandLink('toggleErrorDetails', this.errorDetails ? '收合技術細節' : '查看技術細節', dispatchCommand, t));
      if (this.errorDetails) notice.child(div().child(error));
      page.child(notice);
      if (g.error || g.writeError) return root.child(page);
    }
    if (!g.state || !g.content) return root.child(page.child(div().child('正在翻開冒險紀錄…')));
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
    const text = g.content.text;
    if (visible && g.state.hintUnseen && !g.pendingIntervention) dispatchCommand('hintSeen');
    const occasion = visible && !error && !this.campPage && !this.journal && !g.pendingIntervention
      && (run ? g.resting && 'rest' : 'camp');
    const teachWork = showWorkHint(this, localStorage, occasion);
    if (this.journal) return root.child(renderJournal(page, g, this, t, dispatchCommand, cellTitle, cx));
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
      return root.child(campPage(page, g, narrow, this, t, !!error));
    }
    const { table } = g.content;
    const row = () => div().flex().flex_wrap().items_center().gap(6);
    const note = value => div().text_size(13).text_color(t.muted).child(value);
    const button = (cmd, label, primary = false) => focusButton(cmd, label, dispatchCommand, t,
      primary ? 'primary' : 'secondary', cmd !== 'openCamp' && (g.readOnly || !!g.pendingIntervention));
    const activeCell = run?.cell || g.state.cell;
    const moment = sceneMoments(g);
    const fight = run?.cur?.kind === 'fight' ? run.cur : null;
    const live = moment.live && div().text_color(moment.liveCapture ? t.accent : t.foreground).child(moment.live);
    const compactFight = fight && this.shortScene;
    if (compactFight) page.p(2).gap(2);
    const panel = () => {
      const el = card(t, narrow);
      return compactFight ? el.px(4).py(1).gap(1) : el;
    };
    const scene = panel();
    const titleText = (!g.readOnly && moment.title) || gameScene(g);
    const title = heading(!error && g.pendingIntervention === 'depart' ? waitingLine(titleText) : titleText);
    if (!compactFight) {
      const band = sceneBand(this, run, g.content.art, t, cx);
      if (band) scene.child(band);
    }
    const marker = restMarker(g);
    scene.child(marker ? row().child(title).child(note(marker)) : title);
    if (live && !fight) scene.child(live);
    if (run) scene.child(note(`${text(run.area)} · ${cellTitle(g, activeCell)} · ${stepText(run, g.content.areas[run.area], text)}`));
    else {
      scene.child(note(`帶出：${campPreparation(g).party}`));
    }
    const workHint = 'herdr 裡有代理程式工作時，隊伍會繼續行進。';
    if (teachWork) scene.child(note(workHint));
    for (const hint of routeHints(g.state)) {
      scene.child(row().child(note(text(hint.mark)))
        .child(focusButton(hint.command, hint.label, dispatchCommand, t, 'link')));
    }
    const overview = () => routeOverview(g, narrow, t);
    if (!narrow) scene.child(overview());
    page.child(scene);
    const controls = row();
    if (run) controls.child(numberText(`回城卷剩 ${run.scrolls} 張`));
    if (campActions.departure) controls.child(button('depart', '出發', true));
    if (campActions.campPage) controls.child(button('openCamp', '開啟營地頁'));
    if (run) controls.child(button('retreat', '撤退'));
    const actions = panel().child(controls);
    const reservation = retreatBooking(run, g.resting);
    const booking = reservation && row();
    if (reservation) {
      if (reservation.notice) booking.child(note(reservation.notice));
      booking.child(button(reservation.command, reservation.label));
    }
    // In a short encounter pane, keep immediate retreat above the units and defer the reservation.
    if (booking && !compactFight) actions.child(booking);
    if (g.pendingIntervention && !['hintSeen', 'depart'].includes(g.pendingIntervention)) {
      actions.child(waitingLine(pendingInterventionText(g.pendingIntervention)).text_size(13).text_color(t.muted));
    }
    page.child(actions);

    const body = (narrow ? v_flex() : h_flex().items_start()).flex_none().gap(narrow ? 4 : 8);
    const section = () => narrow ? panel() : panel().flex_1();
    const records = section();
    if (run) {
      const party = section();
      if (compactFight) party.line_height('17px').gap(2);
      const group = () => v_flex().min_w(0).gap(compactFight ? 0 : 3);
      const allies = group().child(sectionLabel(`夥伴　·　隊伍 ${run.level} 級`, t));
      run.team.forEach((member, index) => {
        const trait = member.trait ? text(member.trait) : '';
        const unit = currentAlly(run, index);
        const lock = button(`lock:${member.id}`, member.locked ? '🔓 解除鎖定' : '🔒 鎖定');
        if (fight) allies.child(encounterCard(unit, trait, lock, g.content, t, this, cx));
        else allies.child(row().child(div().child(`${text(member.sp)}${trait ? `・${trait}` : ''}　${healthText(unit)}`)).child(lock));
      });
      if (fight) {
        const groups = narrow ? v_flex().gap(compactFight ? 1 : 4) : h_flex().items_start().gap(8);
        const foes = group().child(sectionLabel('遭遇', t));
        if (!narrow) {
          // Keep both groups on one line; let the records wrap below them at medium widths.
          body.flex_wrap();
          party.min_w(510);
          records.min_w(220);
          allies.flex_1();
          foes.flex_1();
        }
        const addFoe = unit => foes.child(encounterCard(unit, enemyTrait(unit, run.talents ?? g.state.talents),
          null, g.content, t, this, cx, !!moment.action));
        const gate = fight.units.find(unit => unit.side === 'enemy' && unit.gatekeeper);
        if (gate) addFoe(gate);
        for (const unit of fight.units) {
          if (unit.side === 'enemy' && !unit.gatekeeper) addFoe(unit);
        }
        party.child(groups.child(allies).child(foes));
      } else party.child(allies);
      if (moment.action) {
        const mark = div().w(12).flex_none().text_color(t.accent).child('›')
          .loop('opacity', { from: 0.35, to: 1, period: 1600 });
        party.child(h_flex().items_center().px(4).text_size(14).font_semibold()
          .child(mark).child(div().min_w(0).child(moment.action)));
      }
      if (live && fight) party.child(live);
      if (compactFight && booking) party.child(booking);
      body.child(party);
    }
    // Narrow panes keep the entire encounter above the map; short panes defer it to details.
    if (narrow && !this.shortScene) body.child(panel().child(overview()));
    records.child(sectionLabel('最近紀錄', t));
    if (!g.records.length) records.child(note(run ? '還沒走完第一步。' : '還沒出發。'));
    if (moment.pinned) records.child(recordLine(recordText(g, moment.pinned), moment.pinned, t));
    let slots = moment.pinned ? 3 : 4, start = g.records.length;
    while (start && slots) if (g.records[--start] !== moment.pinned) slots--;
    for (let i = start; i < g.records.length; i++) {
      const event = g.records[i];
      if (event === moment.pinned) continue;
      // The full recovery record retains the diagnostic file path.
      records.child(recordLine(event.kind === 'recovery' ? event.message.split('：', 1)[0] : recordText(g, event), event, t));
    }
    records.child(row().child(commandLink('openJournal', '旅誌', dispatchCommand, t))
      .child(commandLink('openRecords', '全部紀錄', dispatchCommand, t)));
    page.child(body.child(records));
    const details = panel().child(sceneDetailsButton(this,
      (cmd, label) => focusButton(cmd, label, dispatchCommand, t, 'link')));
    if (!this.sceneDetails) return root.child(page.child(details));

    if (this.shortScene) details.child(overview());
    details.child(note(workHint)).child(note('鎖定後不會被自動換下'));
    if (run) {
      details.child(numberText(`隊伍 ${run.level} 級 · 經驗 ${run.xp}／${g.rules.xpNeed(run.level)}`));
      const detail = (unit, name) => {
        const affixes = unit.affixes?.length ? `　詞綴：${unit.affixes.map(text).join('、')}` : '';
        details.child(note(`${name}　${hpText(unit)}${affixes}`));
      };
      run.team.forEach((member, i) => detail(currentAlly(run, i), `${text(member.sp)}${member.trait ? `・${text(member.trait)}` : ''}`));
      for (const unit of run.cur?.units || []) {
        if (unit.side !== 'enemy') continue;
        const trait = enemyTrait(unit, run.talents ?? g.state.talents);
        detail(unit, `${unit.gatekeeper ? '守門者' : '遭遇'}：${text(unit.sp)}${trait ? `　${trait}` : ''}`);
      }
      details.child(numberText(`這一局找到的貨幣　${amountText(run.gains)}`))
        .child(note(`本局素材（尚未結算）　${Object.entries(run.materials || {}).filter(([, n]) => n).map(([code, n]) => `${text(code)} ${amountText(n)}`).join('　') || '尚無'}`))
        .child(note(`本局修飾　${run.modifiers?.length
          ? `${run.modifiers.map(code => modifierLabels[code]).join('、')}　結算 ×${modifierMultiplier(run.modifiers, table).text}`
          : '無　結算 ×1'}`));
    }
    return root.child(page.child(details));
  }
}
