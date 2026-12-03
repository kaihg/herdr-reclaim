import { View, div } from 'gpui-kit';
import { Button, h_flex, v_flex, ScrollHandle } from 'gpui-base';
import { ladderCells } from './ladder.js';
import { agents, terminals, machines, panes, spaces, theme, checking, appHome, readTextFile, writeTextFile, exec, nextCommand, setBadge, window as appWindow } from 'herdr';
import { readdir } from 'fs/promises';
import { Expedition } from './host.js';
import { campControls, campPageCommand, campPreparation, campView, individualDetails, pendingInterventionText, requestBatchRelease, talentNodeLines } from './camp-view.js';
import { amountText, carriedRelease, hasBuyableTalent, lastCarry, modifierConflict, modifierLabels, talentCostReason } from './camp-options.js';
import { branchNames, materialNeeds, talentEffect, talentPrice } from './talent-view.js';
import { feedbackAt } from './camp-feedback.js';
import { modifierMultiplier } from './rules.js';
import { statusLine } from './status.js';
import { blockedNarrative, gameScene, routeHintSummary, statusErrorText } from './status-message.js';
import { currentAlly, healthText, hpRatio, hpText, sceneDetailsButton, scenePageCommand, stepText } from './scene-info.js';
import { cellTitle, recordText, sceneMoments } from './scene-results.js';
import { journalCommand } from './journal-reading.js';
import { importantLine, journalLink, renderJournal } from './journal-view.js';
import { props as modProps } from 'herdr';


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

function encounterRow(unit, name, t) {
  const down = unit.hp <= 0;
  const width = 48;
  const track = h_flex().flex_none().w(width).h(6).bg(t.border)
    .child(div().w(width * hpRatio(unit)).h_full().bg(unit.side === 'ally' ? t.ansi2 : t.ansi1));
  return h_flex().items_center().gap(4).text_size(13).text_color(down ? t.muted : t.foreground)
    .child(div().child(name)).child(track).child(div().child(`${hpText(unit)}${down ? '　倒下' : ''}`));
}

const traitTiers = ['尋常', '出眾', '卓越'];

function sceneButton(id, label, activate, t, { primary = false, disabled = false } = {}) {
  return Button.new(id).tab_index(0).disabled(disabled).accessibility_label(label)
    .self_start().px(8).py(4).rounded(4).border_1().border_color(t.border)
    .bg(primary && !disabled ? t.solid : t.background)
    .text_color(disabled ? t.muted : primary ? t.solid_foreground : t.foreground)
    .focus(el => el.border_color(t.accent)).cursor_pointer().on_click(activate).child(label);
}
const modifierCosts = {
  noScroll: '下一局不能用回城卷',
  halfSupply: '下一局回營補給後，夥伴只恢復一半血量',
  fewerActive: '下一局同時上場的夥伴少一隻',
  noCapture: '下一局不會嘗試捕捉',
  soloCarry: '下一局出發時只能帶出一隻',
};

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
  const { entries, maxSelected } = game.content.table.modifiers;
  const modifierSummary = modifiers.length ? modifiers.map(code => modifierLabels[code] ?? code).join('、') : '未選';
  const multiplier = modifierMultiplier(modifiers, game.content.table).text;
  const firstCell = ladderCells(game.content.table, game.content.areas)[0];
  const modifiersUnlocked = state.modifiersUnlocked === true || state.cleared.includes(firstCell);
  const menu = [
    ['next', '改選下一局', '›'],
    ['mods', '修飾', `${modifiersUnlocked ? `${modifierSummary} · 結算 ×${multiplier}` : '尚未開放'}${game.pendingIntervention?.startsWith('setMods:') ? ' ⏳' : ''}`],
    ['carry', '帶出', `${state.carry.length}/${carryLimit} 隻`],
    ['talents', '天賦樹', !game.readOnly && !game.pendingIntervention && hasBuyableTalent(state, game.content) ? '有可購買的天賦 ›' : '›'],
    ['storage', '倉庫', `${state.storage.length}/${storageCapacity} 隻`],
  ];
  const link = (cmd, label, selected = false) => journalLink(cmd, label, dispatchCommand, t, selected);
  const section = view.campSection;
  const inside = narrow && section;
  const heading = inside ? `營地 › ${menu.find(row => row[0] === section)[1]}` : '營地';
  const navigation = h_flex().gap(6)
    .child(link(inside ? 'backCamp' : 'closeCamp', inside ? '‹ 返回目錄' : '‹ 回到冒險'));
  const hasNotice = game.readOnly || game.pendingIntervention === 'depart' || !!run;
  // Direct children: heading, optional notice, selected section, then the footer.
  view.campFooterIndex = section === 'carry' || section === 'storage' || section === 'talents' ? 2 + Number(hasNotice) : null;
  if (view.campFooterIndex !== null) navigation.child(link('campEnd', '到頁尾 ›'));
  page.child(v_flex().gap(2).child(div().text_size(20).child(heading)).child(navigation));
  if (game.readOnly || game.pendingIntervention === 'depart') page.child(div().text_color(t.muted).child(gameScene(game)));
  else if (run) page.child(div().child('這一局照常前進；以下只影響下一局'));
  const now = Date.now(), receipt = game.runtime.campReceipt;
  const control = (command, label, reason = '') => {
    const el = div().self_start().px(6).py(3).text_color(reason || game.readOnly || game.pendingIntervention ? t.muted : t.foreground).child(label);
    if (game.readOnly || game.pendingIntervention) return el;
    return el.cursor_pointer().on_click((_e, click) => click.spawn(async task => { await dispatchCommand(command); task.notify(); }));
  };
  const response = (parent, key, success, reason = '') => {
    const message = feedbackAt(game, key, now, success, reason);
    if (message || reason) parent.child(div().text_color(message ? t.accent : t.muted).child(message || reason));
  };
  const selectedContent = () => {
    // All section navigation goes through campPageCommand.
    if (section === 'carry' || section === 'storage') {
      const out = v_flex().min_w(0).gap(8);
      const carry = new Set(state.carry), storage = section === 'storage';
      const names = state.storage.filter(ind => carry.has(ind.id)).map(ind => text(ind.sp));
      out.child(div().text_size(16).child(`已選帶出 ${carry.size} 隻：${names.join('、')}`));
      out.child(div().text_color(t.muted).child(storage ? `倉庫空間 ${state.storage.length}／${storageCapacity}` : `帶出上限 ${carryLimit} 隻`));
      if (storage) {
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
        const title = `${text(individual.sp)}・${text(individual.trait)}${individual.shiny ? '・異色' : ''}${individual.keep ? '・留著' : ''}${picked ? '・已選帶出' : ''}`;
        const row = v_flex().min_w(0).gap(3).p(6).bg(t.surface).child(div().child(title));
        const details = individualDetails(game, individual, view);
        const actions = div().flex().flex_wrap().items_center().gap(8)
          .child(link(`toggleIndividual:${individual.id}`, details ? '收合詳情' : '查看詳情 ›'));
        const finishActions = () => {
          row.child(actions);
          if (details) row.child(div().text_color(t.muted).child(details));
        };
        if (section === 'carry') {
          const reason = picked && carry.size === 1 ? lastCarry : !picked && carry.size >= carryLimit ? '帶出數已滿。先移出另一隻，再加入這隻。' : '';
          const ids = picked ? state.carry.filter(id => id !== individual.id) : [...state.carry, individual.id];
          actions.child(control(`setCarry:${ids.join(',')}`, picked ? '移出帶出' : '加入帶出', reason));
          finishActions();
          response(row, `setCarry:${individual.id}`, picked ? '已選為下一局帶出' : '已移出帶出', reason);
        } else {
          const keep = `keep:${individual.id}`, release = `release:${individual.id}`;
          actions.child(control(keep, individual.keep ? '取消留著' : '留著'));
          finishActions();
          response(row, keep, individual.keep ? '已標記留著' : '已取消留著');
          const reason = picked ? (state.storage.length === 1 ? `倉庫最後一隻。${carriedRelease}` : carriedRelease) : '';
          const releaseArea = v_flex().gap(3).mt(4);
          if (reason) response(releaseArea, release, '', reason);
          else {
            releaseArea.child(control(release, '放生'));
            response(releaseArea, release, '');
          }
          row.child(releaseArea);
        }
        if (storage || picked) out.child(row);
        else candidates.child(row);
      }
      if (released && receipt.index === state.storage.length) releasedLine();
      if (!storage && state.storage.length > carry.size) {
        out.child(div().text_color(t.muted).child('可選個體')).child(candidates);
      }
      return out;
    }
    if (section === 'talents') {
      const out = v_flex().min_w(0).gap(8);
      const { table } = game.content;
      out.child(div().text_size(16).child('各分支的下一個節點'));
      for (const branch in branchNames) {
        const nodes = table.talents[branch], rank = state.talents?.[branch] || 0;
        const next = nodes[rank], cmd = `buyTalent:${branch}`;
        const row = v_flex().min_w(0).gap(3).p(7).rounded(4).bg(t.surface);
        if (next) {
          const reason = talentCostReason(state, next, text);
          for (const line of talentNodeLines(narrow, `${branchNames[branch]}：${talentEffect(next)}`, talentPrice(next, text))) {
            row.child(div().child(line));
          }
          if (reason) row.child(control(cmd, '購買（尚不足）', reason));
          else row.child(sceneButton(cmd, '購買', (_e, click) => click.spawn(async task => {
            await dispatchCommand(cmd); task.notify();
          }), t, { primary: true, disabled: !!(game.readOnly || game.pendingIntervention) }));
          response(row, `${cmd}:${rank}`, '', reason);
        } else row.child(div().child(`${branchNames[branch]}：已完成`));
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
          const title = `${branchNames[branch]} ${i + 1}（${i < rank ? '已購' : '未解鎖'}）：${talentEffect(node)}`;
          const row = v_flex().gap(2);
          for (const line of talentNodeLines(narrow, title, talentPrice(node, text))) row.child(div().text_color(t.muted).child(line));
          out.child(row);
        }
      }
      return out;
    }
    if (section === 'mods') {
      const out = v_flex().min_w(0).gap(8)
        .child(div().text_size(16).child(`下一局修飾：已選 ${modifiers.length}／${maxSelected}；結算 ×${multiplier}`));
      if (run) {
        const cmd = run.pendingRetreat ? 'cancelRetreat' : 'reserveRetreat';
        out.child(control(cmd, run.pendingRetreat ? '已預約：到下一位守門者前撤退・取消預約' : '預約到下一位守門者前撤退'));
        if (game.pendingIntervention === cmd) out.child(div().text_color(t.muted).child(pendingInterventionText(cmd)));
      }
      if (!modifiersUnlocked) {
        const reason = `修飾尚未開放。請先通關「${cellTitle(game, firstCell)}」。`;
        response(out, receipt?.input.startsWith('setMods:') ? receipt.row : 'mods:locked', '', reason);
        out.child(link('selectCamp:carry', '前往整備帶出 ›'));
        return out;
      }
      for (const [code, entry] of Object.entries(entries)) {
        const label = modifierLabels[code] ?? code;
        const row = v_flex().min_w(0).gap(4).p(7).rounded(4).bg(t.surface);
        const picked = modifiers.includes(code);
        const next = picked ? modifiers.filter(m => m !== code) : [...modifiers, code];
        const conflict = picked ? '' : modifierConflict(modifiers, next, entries);
        const full = next.length > maxSelected ? `已選滿 ${maxSelected} 項。請先移除一項。` : '';
        const reason = conflict && full ? `已選滿 ${maxSelected} 項。${conflict}` : conflict || full;
        row.child(div().child(`${picked ? '✓ ' : ''}${label}｜${modifierCosts[code] ?? code}`));
        row.child(div().text_color(t.muted).child(`結算 ×${entry.multiplier}`));
        row.child(control(`setMods:${next.join(',')}`, picked ? '移除' : '選擇', reason));
        response(row, `setMods:${code}`, picked ? `已選擇${label}` : `已移除${label}`, reason);
        out.child(row);
      }
      return out;
    }

    const layer = view.campLayer ?? state.cell.split(':')[1];
    const model = campView(state, game.content.table, game.content.areas, layer);
    const layerTitle = code => /^affix\d+$/.test(code) ? `詞綴層 ${code.slice(5)}` : text(code);
    const out = v_flex().gap(6);
    out.child(div().text_size(16).child(`已選：${cellTitle(game, state.cell)}`));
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
      const row = v_flex().gap(3).p(7).rounded(4).bg(t.surface);
      row.child(div().child(`${cellTitle(game, cell)}　${status}`));
      const reason = entry.inRun ? '這一局的格子不能更改；改選其他已解鎖格子只影響下一局' : !unlocked ? `請先通關「${cellTitle(game, previous)}」` : '';
      row.child(control(`setCell:${cell}`, entry.nextRun ? '已選為下一局' : '選為下一局', reason));
      response(row, `setCell:${cell}`, '已選為下一局', reason);
      out.child(row);
    }
    return out;
  };
  const directory = v_flex().self_start().gap(4);
  for (const [key, title, summary] of menu) directory.child(link(`selectCamp:${key}`, `${title} ${summary}`, section === key));
  const preparation = () => {
    const prep = campPreparation(game);
    const panel = v_flex().gap(5).p(8).rounded(4).bg(t.surface)
      .child(div().text_size(16).child('準備下一局'))
      .child(div().child(`下一局：${prep.destination}`))
      .child(div().child(`帶出：${prep.party}`));
    if (prep.canDepart) panel.child(link('depart', '出發'));
    return panel;
  };
  if (narrow) {
    if (section) page.child(selectedContent());
    else page.child(preparation()).child(directory);
  } else {
    const right = v_flex().flex_1().min_w(0).gap(10);
    const sectionFirst = section === 'carry' || section === 'storage' || section === 'mods';
    if (!sectionFirst) right.child(preparation());
    if (section) right.child(selectedContent());
    if (sectionFirst) right.child(preparation());
    page.child(h_flex().items_start().gap(12).child(directory).child(right));
  }
  if (view.campFooterIndex !== null) page.child(link('campTop', '‹ 回到頁首'));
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
        const changed = await tick();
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
        const short = narrow && size.height < 360;
        if (narrow !== this.narrow || short !== this.shortScene) {
          this.narrow = narrow;
          this.shortScene = short;
          sizeCx.notify();
        }
      });
    if (!this.campPage || error) {
      const scroll = this.journal?.section === 'records' ? this.recordsScroll : this.journal ? this.journalScroll : this.sceneScroll;
      page.overflow_y_scroll().track_scroll(scroll);
    }
    if (error) {
      page.child(div().child(blockedNarrative(g)))
        .child(journalLink('toggleErrorDetails', this.errorDetails ? '收合技術細節' : '查看技術細節 ›', dispatchCommand, t));
      if (this.errorDetails) page.child(div().child(error));
      if (g.error || g.writeError) return page;
    }
    if (!g.state || !g.content) return page.child(div().child('正在翻開冒險紀錄…'));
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
    if (this.campPage || this.journal) page.child(div().text_size(12).text_color(t.muted).child('冒險手記'));
    const text = g.content.text;
    const narrow = this.narrow;
    if (appWindow()?.visible && g.state.hintUnseen && !g.pendingIntervention) dispatchCommand('hintSeen');
    if (this.journal) return renderJournal(page, g, this, t, dispatchCommand, cellTitle);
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
    const { table } = g.content;
    const row = () => div().flex().flex_wrap().items_center().gap(6);
    const note = value => div().text_size(13).text_color(t.muted).child(value);
    const commandButton = (cmd, label, primary = false, disabled = false) => sceneButton(cmd, label,
      (_e, click) => click.spawn(async task => { await dispatchCommand(cmd); task.notify(); }), t, { primary, disabled });
    const button = (cmd, label, primary = false) => commandButton(cmd, label, primary, cmd !== 'openCamp' && (g.readOnly || !!g.pendingIntervention));
    const activeCell = run?.cell || g.state.cell;
    const moment = sceneMoments(g);
    const fight = run?.cur?.kind === 'fight' ? run.cur : null;
    const compactFight = fight && this.shortScene;
    if (narrow && fight) page.p(compactFight ? 6 : 8).gap(compactFight ? 2 : 4);
    page.child(div().text_size(22).child((!g.readOnly && moment.title) || gameScene(g)));
    if (moment.live && !fight) page.child(div().text_color(t.accent).child(moment.live));
    if (run) page.child(note(`${text(run.area)} · ${cellTitle(g, activeCell)} · ${stepText(run, g.content.areas[run.area], text)}`));
    else {
      page.child(note(cellTitle(g, activeCell)));
      if (!g.readOnly && !g.state.summaries?.length && !g.pendingIntervention) page.child(note('herdr 裡有代理程式正在工作時，隊伍才會行進。'));
    }
    const hints = routeHintSummary(g.state);
    if (hints) page.child(note(hints));
    const controls = row();
    if (run) controls.child(div().child(`回城卷剩 ${run.scrolls} 張`));
    if (campActions.departure) controls.child(button('depart', '出發', true));
    if (campActions.campPage) controls.child(button('openCamp', '開啟營地頁'));
    if (run) controls.child(button('retreat', '撤退'));
    page.child(controls);
    const booking = run && (run.pendingRetreat
      ? row().child(note('已預約：到下一位守門者前撤退')).child(button('cancelRetreat', '取消'))
      : button('reserveRetreat', '預約到下一位守門者前撤退'));
    // In a short encounter pane, keep immediate retreat above the units and defer the reservation.
    if (booking && !compactFight) page.child(booking);
    if (g.pendingIntervention && !['hintSeen', 'depart'].includes(g.pendingIntervention)) {
      page.child(note(pendingInterventionText(g.pendingIntervention)));
    }

    const body = narrow ? v_flex().gap(10) : h_flex().items_start().gap(16);
    const section = () => narrow ? v_flex().gap(5) : v_flex().flex_1().min_w(0).gap(5);
    const records = section();
    if (run) {
      const party = section();
      if (compactFight) party.line_height('17px').gap(2);
      const group = () => v_flex().gap(compactFight ? 0 : 2);
      const allies = group().child(div().child(`夥伴　·　隊伍 ${run.level} 級`));
      run.team.forEach((member, index) => {
        const name = text(member.sp) + (member.trait ? `・${text(member.trait)}` : '');
        const unit = currentAlly(run, index);
        const memberRow = fight ? encounterRow(unit, name, t) : row().child(div().child(`${name}　${healthText(unit)}`));
        allies.child(memberRow.child(button(`lock:${member.id}`, member.locked ? '🔓 解除鎖定' : '🔒 鎖定')));
      });
      if (fight) {
        const groups = narrow ? v_flex().gap(4) : h_flex().items_start().gap(12);
        if (!narrow) {
          // Keep both groups on one line; let the records wrap below them at medium widths.
          body.flex_wrap();
          party.min_w(510);
          records.min_w(220);
        }
        const foes = group();
        const gate = fight.units.find(unit => unit.side === 'enemy' && unit.gatekeeper);
        if (gate) foes.child(div().child('守門者')).child(encounterRow(gate, text(gate.sp), t));
        let first = true;
        for (const unit of fight.units) {
          if (unit.side !== 'enemy' || unit.gatekeeper) continue;
          if (first) foes.child(div().child('遭遇'));
          first = false;
          foes.child(encounterRow(unit, text(unit.sp), t));
        }
        party.child(groups.child(allies).child(foes));
      } else party.child(allies);
      if (moment.action) party.child(div().bg(t.chrome).px(6).py(1).text_size(14).font_semibold().child(`› ${moment.action}`));
      if (moment.live && fight) party.child(div().text_color(t.accent).child(moment.live));
      if (compactFight) party.child(booking);
      party.child(note('鎖定後不會被自動換下'));
      body.child(party);
    }
    records.child(note('最近紀錄'));
    if (!g.records.length) records.child(note(run ? '還沒走完第一步。' : '還沒出發。'));
    if (moment.pinned) records.child(importantLine(recordText(g, moment.pinned), t));
    let slots = moment.pinned ? 3 : 4, start = g.records.length;
    while (start && slots) if (g.records[--start] !== moment.pinned) slots--;
    for (let i = start; i < g.records.length; i++) {
      const event = g.records[i];
      if (event === moment.pinned) continue;
      // The full recovery record retains the diagnostic file path.
      records.child(div().child(event.kind === 'recovery' ? event.message.split('：', 1)[0] : recordText(g, event)));
    }
    records.child(row().child(journalLink('openJournal', '旅誌 ›', dispatchCommand, t))
      .child(journalLink('openRecords', '全部紀錄 ›', dispatchCommand, t)));
    page.child(body.child(records));
    page.child(sceneDetailsButton(this, commandButton));
    if (!this.sceneDetails) return page;

    const cells = ladderCells(table, g.content.areas);
    const index = cells.indexOf(activeCell);
    page.child(note('難度階梯')).child(div().child(cells.slice(Math.max(0, index - 2), index + 2)
      .map(cell => `${cell === activeCell ? '目前：' : ''}${cellTitle(g, cell)}`).join('　')));
    if (run) {
      page.child(note(`區域路線：${run.areas.map(code => `${code === run.area ? '目前：' : ''}${text(code)}`).join(' › ')}`))
        .child(div().child(`隊伍 ${run.level} 級 · 經驗 ${run.xp}／${g.rules.xpNeed(run.level)}`));
      const detail = (unit, name) => {
        const affixes = unit.affixes?.length ? `　詞綴：${unit.affixes.map(text).join('、')}` : '';
        page.child(note(`${name}　${hpText(unit)}${affixes}`));
      };
      run.team.forEach((member, i) => detail(currentAlly(run, i), `${text(member.sp)}${member.trait ? `・${text(member.trait)}` : ''}`));
      for (const unit of run.cur?.units || []) {
        if (unit.side !== 'enemy') continue;
        const showTier = !unit.gatekeeper && (unit.traitTier > 1 || (run.talents ?? g.state.talents)?.catch >= 2);
        detail(unit, `${unit.gatekeeper ? '守門者' : '遭遇'}：${text(unit.sp)}${showTier ? `　${traitTiers[(unit.traitTier || 1) - 1]}特質${unit.shiny ? ' ✨ 異色' : ''}` : ''}`);
      }
      page.child(div().child(`這一局找到的貨幣　${amountText(run.gains)}`))
        .child(note(`本局素材（尚未結算）　${Object.entries(run.materials || {}).filter(([, n]) => n).map(([code, n]) => `${text(code)} ${amountText(n)}`).join('　') || '尚無'}`))
        .child(note(`本局修飾　${run.modifiers?.length
          ? `${run.modifiers.map(code => modifierLabels[code]).join('、')}　結算 ×${modifierMultiplier(run.modifiers, table).text}`
          : '無　結算 ×1'}`));
    }
    return page;
  }
}
