import { View, div } from 'gpui-kit';
import { v_flex } from 'gpui-base';
import { agents, terminals, machines, panes, theme, checking, appHome, readTextFile, writeTextFile, exec, nextCommand, window as appWindow } from 'herdr';
import { Expedition } from './host.js';

function hp(unit) {
  return `${Math.max(0, Math.round(unit.hp))} / ${Math.round(unit.maxHp)}${unit.alive ? '' : '（倒下）'}`;
}

function actionText(game) {
  const action = game.action;
  if (!action) return '主角提起了燈。';
  const text = game.content.text;
  if (typeof action === 'string') return text(action);
  let line = text(action.code);
  const fill = (key, value) => { line = line.replaceAll(`{${key}}`, String(value)); };
  if (action.actor) fill('actor', text(action.actor));
  if (action.target) fill('target', text(action.target));
  if (action.value != null) fill('value', Math.max(0, Math.round(action.value)));
  if (action.level != null) fill('level', action.level);
  return line;
}

function recordText(game, event) {
  const text = game.content.text;
  const foes = values => values.map(f => `${text(f.sp)}×${f.count}`).join('・');
  if (event.kind === 'win') return text('encounterWin').replaceAll('{area}', text(event.area)).replaceAll('{foes}', foes(event.foes));
  if (event.kind === 'wipe') return text('wipe').replaceAll('{area}', text(event.area)).replaceAll('{foes}', foes(event.foes));
  return text('searchResult').replaceAll('{step}', String(event.step)).replaceAll('{amount}', String(event.amount));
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

export default class Delve extends View {
  init(_props, cx) {
    this.game = new Expedition({ agents, terminals, machines, panes, appHome, readTextFile, writeTextFile,
      now: Date.now, seed: () => Math.floor(Math.random() * 0x100000000),
      prepareDirectory: async path => {
        const r = await exec('mkdir', ['-p', path]);
        if (r.code !== 0) throw new Error(r.stderr);
      },
    });
    if (checking()) return;
    cx.spawn(async task => {
      await this.game.open((ms, tick) => task.timer.every(ms, async timer => {
        if (await tick() && !this.game.closed && appWindow()?.visible) timer.notify();
      }));
      if (!this.game.closed) task.notify();
    });
    cx.spawn(async task => {
      while (!this.game.closed) {
        if (await nextCommand() === 'depart') await this.depart(task);
      }
    });
  }

  async depart(cx) {
    await this.game.depart();
    if (!this.game.closed) cx.notify();
  }

  async close() { await this.game.close(); }

  render(cx) {
    const g = this.game;
    const t = /** @type {Record<string, import('gpui-kit').Color>} */ (theme());
    appWindow(); // Subscribe to visibility changes; hidden ticks don't request a paint.
    const page = v_flex().id('delve').size_full().overflow_y_scroll().bg(t.background).text_color(t.foreground).p(16).gap(10);
    if (g.error) return page.child(div().child(g.error));
    if (!g.state && !checking()) return page.child(div().child('正在讀取冒險…'));
    const run = g.state?.run;
    page.child(div().text_size(12).text_color(t.muted).child('冒險手記'));
    if (!run) {
      const carried = (g.state?.carry ?? []).map(id => g.state.storage.find(ind => ind.id === id)).filter(Boolean);
      const names = carried.map(ind => g.content.text(ind.sp)).join('、');
      page.child(div().text_size(22).child('營地'))
        .child(div().child('在營地，等你出發'))
        .child(div().text_color(t.muted).child(names ? `帶出：${names}` : '倉庫裡還沒有夥伴。'))
        .child(div().id('depart').self_start().px(16).py(6).rounded(4).bg(t.solid).text_color(t.solid_foreground)
          .cursor_pointer().on_click((_e, click) => click.spawn(task => this.depart(task))).child('出發'));
      return page;
    }
    const text = g.content.text;
    const area = g.content.areas[run.area];
    const cur = run.cur;
    const status = run.complete ? '已走完這個區域' : g.resting ? '歇息 · 停在這一步中途' : '行進中';
    const kind = cur?.kind === 'fight' ? '遭遇' : '搜索';
    page.child(div().text_size(22).child(text(run.area)))
      .child(div().text_color(t.muted).child(`第 ${run.step} / ${area.steps} 步 · ${kind}`));
    const scene = v_flex().p(10).gap(6).rounded(4).bg(t.surface);
    scene.child(div().text_color(t.accent).child(status));
    if (cur?.kind === 'fight') {
      const enemies = cur.units.filter(unit => unit.side === 'enemy');
      const allies = cur.units.filter(unit => unit.side === 'ally');
      scene.child(div().child(`遭遇：${text(run.area)}・${encounterName(g, enemies)}`));
      scene.child(div().text_color(t.muted).child('敵方'));
      for (const unit of enemies) scene.child(div().child(`${text(unit.sp)}　${hp(unit)}`));
      scene.child(div().text_color(t.muted).child('我方'));
      for (const unit of allies) scene.child(div().child(`${text(unit.sp)}　${hp(unit)}`));
    } else {
      scene.child(div().text_color(t.muted).child('我方'));
      for (const member of run.team) scene.child(div().child(`${text(member.sp)}　${Math.max(0, Math.round(member.hp))} / ${Math.round(member.maxHp)}${member.alive ? '' : '（倒下）'}`));
    }
    scene.child(div().child(actionText(g)));
    page.child(scene)
      .child(div().child(`本局貨幣　${run.gains}`))
      .child(div().text_color(t.muted).child(`隊伍 Lv ${run.level} · 經驗 ${run.xp} / ${Math.round(g.content.table.xp.need * Math.pow(run.level, g.content.table.xp.power))}`))
      .child(div().text_size(12).text_color(t.muted).child('最近紀錄'));
    const records = g.records.slice(-4);
    if (!records.length) page.child(div().text_color(t.dim).child('還沒走完第一步。'));
    for (const event of records) page.child(div().child(recordText(g, event)));
    return page;
  }
}
