import { activity } from './activity.js';
import { readContent } from './content.js';
import { createRules, newState } from './rules.js';

const INTERVAL = 2000;
const REST_DELAY = 5000;

export class Expedition {
  constructor(api) {
    this.api = api;
    this.directory = `${api.appHome()}/data/herdr-delve`;
    this.path = `${this.directory}/save.json`;
    this.records = [];
    this.resting = false;
    this.closed = false;
    this.error = null;
  }

  async open(every) {
    try {
      this.content = await readContent(this.api);
      this.rules = createRules(this.content);
      await this.api.prepareDirectory(this.directory);
      this.previous = await this.api.readTextFile(this.path);
      if (this.previous === null) {
        this.state = newState(this.api.seed(), this.content.table);
      } else {
        const saved = JSON.parse(this.previous);
        if (saved.state?.rules !== 1 || !Array.isArray(saved.records)) throw new Error('無法辨識存檔');
        this.state = saved.state;
        if (!Array.isArray(this.state.storage) || !Array.isArray(this.state.carry)) {
          const base = newState(this.api.seed(), this.content.table);
          this.state.storage = base.storage;
          this.state.carry = base.carry;
        }
        if (this.state.run && (!Array.isArray(this.state.run.team) || !Array.isArray(this.state.run.plan))) this.state.run = null;
        this.records = saved.records;
        this.action = saved.action;
      }
      if (this.closed) return;
      this.lastTick = this.api.now();
      every(INTERVAL, () => this.tick());
    } catch (e) {
      this.error = e.message.startsWith('內容表無法載入：') ? e.message : `存檔無法載入：${this.path}：${e.message}`;
    }
  }

  async depart() {
    if (this.closed || this.error || !this.state || this.state.run) return;
    const { state, events } = this.rules.advance(this.state, 'depart');
    this.state = state;
    for (const event of events) if (event.type === 'record') this.records.push(event);
    this.idleSince = this.api.now();
    await this.save();
  }

  async tick() {
    if (this.closed || this.error) return false;
    const now = this.api.now(), elapsed = now - this.lastTick;
    this.lastTick = now;
    if (elapsed > 2 * INTERVAL || elapsed <= 0 || !this.state.run || this.state.run.complete) return false;
    const api = this.api;
    if (activity(api.agents(), api.terminals(), api.machines(), api.panes()) !== 'moving') {
      this.idleSince ??= now;
      if (this.resting || now - this.idleSince < REST_DELAY) return false;
      this.resting = true;
      return true;
    }
    this.idleSince = null;
    this.resting = false;
    const { state, events } = this.rules.advance(this.state, 'beat');
    this.state = state;
    for (const event of events) {
      if (event.type === 'action') this.action = event;
      if (event.type === 'record') {
        this.records.push(event);
        await this.save();
      }
    }
    return true;
  }

  save() {
    const text = JSON.stringify({ state: this.state, records: this.records, action: this.action });
    const write = async () => {
      if (this.error || text === this.previous) return;
      try {
        await this.api.writeTextFile(this.path, text, this.previous);
        this.previous = text;
      } catch (e) {
        this.error = `存檔無法寫入：${this.path}：${e.message}`;
      }
    };
    // Start immediately when idle (close has a bounded lifetime), serialize overlapping checkpoints.
    const pending = this.writing ? this.writing.then(write) : write();
    this.writing = pending;
    return pending.finally(() => { if (this.writing === pending) this.writing = null; });
  }

  async close() {
    this.closed = true;
    if (this.state && !this.error) await this.save();
  }
}
