import { View, div } from 'gpui-kit';
import { v_flex } from 'gpui-base';
import { agents, terminals, machines, panes, theme, checking, appHome, readTextFile, writeTextFile, exec, nextCommand, window as appWindow } from 'herdr';
import { Expedition } from './host.js';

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
      return page.child(div().text_size(22).child('營地'))
        .child(div().child('在營地，等你出發'))
        .child(div().id('depart').self_start().px(16).py(6).rounded(4).bg(t.solid).text_color(t.solid_foreground)
          .cursor_pointer().on_click((_e, click) => click.spawn(task => this.depart(task))).child('出發'));
    }
    const text = g.content.text;
    const status = run.complete ? '已走完這個區域' : g.resting ? '歇息 · 停在這一步中途' : g.action ? '行進中' : '準備搜索';
    page.child(div().text_size(22).child(text(run.area)))
      .child(div().text_color(t.muted).child(`第 ${run.step} / ${g.content.areas[run.area].steps} 步 · 搜索`))
      .child(v_flex().p(10).gap(6).rounded(4).bg(t.surface)
        .child(div().text_color(t.accent).child(status))
        .child(div().child(g.action ? text(g.action) : '主角提起了燈。')))
      .child(div().child(`本局貨幣　${run.gains}`))
      .child(div().text_size(12).text_color(t.muted).child('最近紀錄'));
    const records = g.records.slice(-4);
    if (!records.length) page.child(div().text_color(t.dim).child('還沒走完第一步。'));
    for (const e of records) page.child(div().child(text('searchResult').replaceAll('{step}', String(e.step)).replaceAll('{amount}', String(e.amount))));
    return page;
  }
}
