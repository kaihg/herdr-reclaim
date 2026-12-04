import { activity } from './activity.js';
import { campReceipt } from './camp-feedback.js';
import { readContent } from './content.js';
import { createRules, newState } from './rules.js';
import { reconcileLadderState } from './ladder.js';
import { retainedRecords } from './record-window.js';

const INTERVAL = 2000;
const REST_DELAY = 5000;
const RULES_VERSION = 3;
const SAVE_LIMIT = 512 * 1024;
const READ_LIMIT = 1024 * 1024;

function runtimeFor(api, directory) {
  if (api.runtime) return api.runtime(directory);
  const registry = globalThis.__herdrDelveRuntimes || (globalThis.__herdrDelveRuntimes = Object.create(null));
  return registry[directory] || (registry[directory] = {
    owner: null, queue: [], pending: null, state: null, action: null, records: null, error: null,
    writeError: null, version: 0, heartbeat: 0,
  });
}

function byteLength(text) {
  let size = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x80) size++;
    else if (code < 0x800) size += 2;
    else if (code >= 0xD800 && code <= 0xDBFF && i + 1 < text.length
      && text.charCodeAt(i + 1) >= 0xDC00 && text.charCodeAt(i + 1) <= 0xDFFF) {
      size += 4;
      i++;
    } else size += 3;
  }
  return size;
}

function checkSize(text, limit, label) {
  const size = byteLength(text);
  if (size > limit) throw new Error(`${label}超過 ${limit === SAVE_LIMIT ? '512 KiB' : '1 MiB'}（${size} bytes）`);
}

function parseSave(text, path) {
  if (text === null) return null;
  checkSize(text, READ_LIMIT, '讀取存檔');
  let saved;
  try { saved = JSON.parse(text); }
  catch (e) { throw new Error(`${path}：${e.message}`); }
  const state = saved?.state;
  if (!state || !Number.isInteger(state.rules)) throw new Error(`${path}：無法辨識存檔規則版本`);
  if (state.rules <= RULES_VERSION) {
    if (!Number.isFinite(state.currency) || !Array.isArray(state.storage) || !Array.isArray(state.carry)) {
      throw new Error(`${path}：永久進度資料格式錯誤`);
    }
    if (state.run != null && (!Number.isFinite(state.run.gains)
      || (state.rules === RULES_VERSION && (!Array.isArray(state.run.team) || !Array.isArray(state.run.plan))))) {
      throw new Error(`${path}：本局進度資料格式錯誤`);
    }
    if (state.rules < RULES_VERSION && !Array.isArray(saved.records)) {
      throw new Error(`${path}：舊版紀錄格式錯誤`);
    }
  }
  if (state.rules <= RULES_VERSION && saved.pendingRecords !== undefined && !Array.isArray(saved.pendingRecords)) {
    throw new Error(`${path}：待寫紀錄格式錯誤`);
  }
  return saved;
}

export class Expedition {
  constructor(api) {
    this.api = api;
    this.directory = `${api.appHome()}/data/herdr-delve`;
    this.path = `${this.directory}/save.json`;
    this.backupPath = `${this.path}.bak`;
    this.recordsPath = `${this.directory}/records.jsonl`;
    this.runtime = runtimeFor(api, this.directory);
    this.records = [];
    this.pendingRecords = null;
    this.nextRecordId = 1;
    this.writing = null;
    this.persisting = null;
    this.interventions = this.runtime.queue;
    this.resting = false;
    this.error = null;
    this.readOnly = false;
    this.writeError = this.runtime.writeError || null;
    this.closed = false;
    this.closing = false;
    this.ready = false;
    this.runtimeVersion = -1;
  }

  get pendingIntervention() { return this.runtime.pending; }
  get rejection() { return this.runtime.rejection; }
  // This app-wide API is write-only; badgeOwned tracks our prior "!" call, not the current value.
  showBadge() {
    if (this.runtime.badgeOwned || typeof this.api.setBadge !== 'function') return false;
    this.api.setBadge('!');
    this.runtime.badgeOwned = true;
    return true;
  }

  clearBadge() {
    if (!this.runtime.badgeOwned || typeof this.api.setBadge !== 'function') return false;
    this.api.setBadge('');
    this.runtime.badgeOwned = false;
    return true;
  }

  claim(now) {
    const runtime = this.runtime;
    if (runtime.error) return false;
    if (runtime.owner === this) { runtime.heartbeat = now; return true; }
    if (runtime.owner?.closing) return false;
    if (!runtime.owner || runtime.owner.closed || now - runtime.heartbeat > 3 * INTERVAL) {
      runtime.owner = this;
      if (runtime.state) this.syncRuntime();
      runtime.heartbeat = now;
    }
    return runtime.owner === this;
  }

  publishRuntime() {
    const runtime = this.runtime;
    runtime.state = this.state;
    runtime.action = this.action;
    runtime.records = this.records;
    runtime.rejection = this.rejection;
    runtime.saveText = this.previous;
    runtime.backupText = this.backup;
    runtime.logText = this.logPrevious;
    runtime.pendingRecords = this.pendingRecords;
    runtime.nextRecordId = this.nextRecordId;
    runtime.version++;
    runtime.heartbeat = this.api.now();
    runtime.error = this.writeFailed ? null : this.error;
    runtime.writeError = this.writeError;
    this.runtimeVersion = runtime.version;
  }

  syncRuntime() {
    const runtime = this.runtime;
    if (runtime.state) this.state = runtime.state;
    this.action = runtime.action;
    if (runtime.records) this.records = runtime.records;
    if (runtime.saveText !== undefined) this.previous = runtime.saveText;
    if (runtime.backupText !== undefined) this.backup = runtime.backupText;
    if (runtime.logText !== undefined) this.logPrevious = runtime.logText;
    if (runtime.pendingRecords !== undefined) this.pendingRecords = runtime.pendingRecords;
    if (runtime.nextRecordId !== undefined) this.nextRecordId = runtime.nextRecordId;
    this.error = runtime.error;
    this.writeError = runtime.writeError || null;
    this.runtimeVersion = runtime.version;
    return true;
  }

  async open(every) {
    this.claim(this.api.now());
    try {
      this.content = await readContent(this.api);
      this.rules = createRules(this.content);
      await this.api.prepareDirectory(this.directory);
      const readCandidate = async path => {
        let text;
        try { text = await this.api.readTextFile(path); }
        catch (error) { return { text: null, saved: null, error, readError: true }; }
        try { return { text, saved: parseSave(text, path), error: null, readError: false }; }
        catch (error) { return { text, saved: null, error, readError: false }; }
      };
      const primary = await readCandidate(this.path);
      const backup = await readCandidate(this.backupPath);
      let saved = primary.saved, recovered = false;
      if (primary.error) {
        if (backup.error) throw new Error(`兩份存檔都無法讀取：${this.path}；${this.backupPath}：${backup.error.message}`);
        if (!backup.saved) throw primary.error;
        saved = backup.saved;
        recovered = true;
      } else if (saved === null) {
        if (backup.error) throw backup.error;
        if (backup.saved !== null) { saved = backup.saved; recovered = true; }
      }
      this.recovered = recovered;
      if (primary.readError && saved) {
        this.readOnly = true;
        this.readOnlyMessage = `主存檔無法讀取，已改讀備份；目前唯讀：${this.path}`;
      } else if (backup.readError && saved) {
        this.readOnly = true;
        this.readOnlyMessage = `備份存檔無法讀取；為保護現有進度，目前唯讀：${this.backupPath}`;
      }
      if (saved === null) {
        this.state = newState(this.api.seed(), this.content.table);
        this.state.rules = RULES_VERSION;
      } else {
        this.state = saved.state;
        this.action = saved.action;
        this.checkpoint = saved.checkpoint || 0;
        this.pendingRecords = Array.isArray(saved.pendingRecords) ? saved.pendingRecords : null;
        if (this.state.rules > RULES_VERSION) {
          this.readOnly = true;
          this.newerRules = true;
          this.readOnlyMessage = `存檔由較新版規則建立；目前為唯讀，請使用較新版 mod：${this.path}`;
        } else if (this.state.rules < RULES_VERSION && !this.readOnly) {
          this.state = { ...this.state, rules: RULES_VERSION };
          const zone = /^([a-z]\d+)a\d+$/.exec(this.content.table.startArea)?.[1] || 'z1';
          const first = `${zone}:${this.content.table.difficulty.fixed[0].code}`;
          this.state.cleared = Array.isArray(this.state.cleared) ? this.state.cleared : [];
          this.state.unlocked = Array.isArray(this.state.unlocked) ? this.state.unlocked : [first];
          this.state.cell = this.state.cell || first;
          if (this.state.run) {
            const settled = this.state.run.gains;
            this.state.currency += settled;
            this.state.run = null;
            this.migrationRecord = { type: 'record', kind: 'migration', message: '規則已更新，本局以撤退結算', settled };
          }
          this.migrated = true;
        }
      }

      if (!this.readOnly && reconcileLadderState(this.state, this.content.table, this.content.areas)) this.migrated = true;
      this.previous = primary.text;
      this.backup = backup.text;
      const log = await this.api.readTextFile(this.recordsPath);
      if (log !== null) {
        checkSize(log, READ_LIMIT, '讀取紀錄');
        this.logPrevious = log;
        this.records = log.split('\n').filter(Boolean).map(line => JSON.parse(line));
      } else this.logPrevious = null;
      for (const record of this.records) if (Number.isInteger(record.id)) this.nextRecordId = Math.max(this.nextRecordId, record.id + 1);
      if (this.closed) return;
      if (this.runtime.owner === this && primary.readError && recovered && !this.newerRules) {
        const message = `主存檔無法讀取，已改讀備份；目前唯讀：${this.path}`;
        if (!this.records.some(record => record.kind === 'recovery' && record.message === message)) {
          await this.writeRecords([{ type: 'record', kind: 'recovery', message, id: this.nextRecordId++ }]);
        }
      }
      const pending = this.pendingRecords ? [...this.pendingRecords] : [];
      if (!this.records.length && Array.isArray(saved?.records)) pending.push(...saved.records);
      if (!this.readOnly && recovered) {
        pending.push({ type: 'record', kind: 'recovery', message: `主檔損壞，已改讀備份：${this.path}` });
        this.recovered = true;
      }
      if (!this.readOnly && this.migrationRecord) pending.push(this.migrationRecord);
      if (!this.readOnly && this.runtime.owner === this) {
        if (pending.length) {
          const tagged = pending.map(event => ({ ...event, id: Number.isInteger(event.id) ? event.id : this.nextRecordId++ }));
          this.nextRecordId = Math.max(this.nextRecordId, ...tagged.map(event => event.id + 1));
          this.pendingRecords = tagged;
          await this.save();
          if (this.error) return;
          await this.writeRecords(tagged);
          this.pendingRecords = null;
          await this.save();
          if (this.error) return;
        } else if (this.migrated || this.recovered) {
          await this.save();
          if (this.error) return;
        }
        if (!pending.length && this.logPrevious && byteLength(this.logPrevious) <= SAVE_LIMIT) await this.writeRecords([]);
      }
      if (this.closed) return;
      if (!this.readOnly && this.runtime.owner === this && this.state?.hintUnseen) this.showBadge();
      if (this.readOnly && this.runtime.owner === this) this.runtime.owner = null;
      this.lastTick = this.api.now();
      this.previousTick = this.lastTick;
      if (this.runtime.owner === this) this.publishRuntime();
      else this.syncRuntime();
      every(INTERVAL, after => this.tick(after));
    } catch (e) {
      this.playerError = e.playerMessage;
      this.error = e.message.startsWith('內容表無法載入：') ? e.message : `存檔無法載入：${this.path}：${e.message}`;
      this.runtime.error = this.error;
      if (this.runtime.owner === this) this.runtime.owner = null;
    } finally {
      this.ready = true;
    }
  }

  async writeRecords(events) {
    const lastId = this.records.at(-1)?.id || 0;
    const pending = events.filter(event => !Number.isInteger(event.id) || event.id > lastId);
    // An already oversized file is a save error, not permission to overwrite it.
    if (this.logPrevious) checkSize(this.logPrevious, SAVE_LIMIT, '紀錄');
    const rows = pending.length ? this.records.concat(pending) : this.records;
    const kept = retainedRecords(rows, !!this.state.run, this.content.table.journal.recordLimit);
    if (!pending.length && kept === rows) return;
    const encode = records => records.map(event => JSON.stringify(event)).join('\n') + '\n';
    const text = kept === rows ? (this.logPrevious || '') + encode(pending) : encode(kept);
    checkSize(text, SAVE_LIMIT, '紀錄');
    await this.api.writeTextFile(this.recordsPath, text, this.logPrevious);
    this.logPrevious = text;
    this.records = kept;
    this.runtime.logText = this.logPrevious;
  }

  async persistRecords(events) {
    const persist = async () => {
      try {
        const pending = events.map(event => ({ ...event, id: Number.isInteger(event.id) ? event.id : this.nextRecordId++ }));
        this.nextRecordId = Math.max(this.nextRecordId, ...pending.map(event => event.id + 1));
        this.pendingRecords = pending;
        await this.save();
        if (this.error) return;
        await this.writeRecords(pending);
        this.pendingRecords = null;
        await this.save();
      } catch (e) {
        await this.yieldAfterWriteFailure(e, this.recordsPath);
      }
    };
    const pending = this.persisting ? this.persisting.then(persist) : persist();
    this.persisting = pending;
    return pending.finally(() => { if (this.persisting === pending) this.persisting = null; });
  }

  intervene(input) {
    const state = this.runtime.state || this.state;
    const lock = typeof input === 'string' && /^lock:\d+$/.test(input);
    const cell = typeof input === 'string' && /^setCell:.+$/.test(input);
    const storage = typeof input === 'string' && /^(?:keep|release):\d+$/.test(input);
    const batch = input === 'releaseBatch';
    const carry = typeof input === 'string' && /^setCarry:(?:\d+(?:,\d+)*)?$/.test(input);
    const modifiers = typeof input === 'string' && /^setMods:(?:[a-zA-Z0-9]+(?:,[a-zA-Z0-9]+)*)?$/.test(input);
    const talent = typeof input === 'string' && /^buyTalent:(?:team|supply|catch|storage|power)$/.test(input);
    const seen = input === 'hintSeen';
    if (this.closed || this.error || this.runtime.error || this.readOnly || !state || this.pendingIntervention) return false;
    if (!['depart', 'retreat', 'reserveRetreat', 'cancelRetreat'].includes(input) && !lock && !cell && !storage && !batch && !carry && !talent && !modifiers && !seen) return false;
    if (seen ? !state.hintUnseen : input === 'depart' ? state.run !== null : lock ? !state.run?.team.some(member => member.id === Number(input.slice(5)))
      : modifiers ? false : storage || batch || carry || talent ? false : !cell && state.run === null) return false;
    if (input === 'reserveRetreat' && state.run.pendingRetreat) return false;
    if (input === 'cancelRetreat' && !state.run.pendingRetreat) return false;
    if (!seen) this.runtime.campReceipt = campReceipt(input, state, this);
    if (modifiers) {
      const rejection = this.rules.advance(state, input).events.find(event => event.type === 'reject');
      if (rejection) {
        this.setRejection(rejection, this.api.now());
        if (this.runtime.owner === this) this.publishRuntime();
        else this.runtime.version++;
        return true;
      }
    }
    this.runtime.queue.push(input);
    this.runtime.pending = input;
    this.runtime.version++;
    return true;
  }
  setRejection(event, now) {
    if (this.runtime.campReceipt) this.runtime.campReceipt.phase = 'rejected';
    this.runtime.rejection = { ...event, until: now + 4000 };
  }


  clearRejection(expected) {
    if (this.closed || this.runtime.rejection !== expected || expected.until > this.api.now()) return false;
    this.runtime.rejection = null;
    this.runtime.version++;
    return true;
  }

  depart() { return this.intervene('depart'); }

  readActivity() {
    const { api, runtime } = this;
    // A new view may be the first one to observe the last worker stopping.
    const sample = activity(api.agents(), api.terminals(), api.machines(), api.panes(), runtime.workers);
    runtime.workers = sample.workers;
    return sample;
  }

  sampleRest(now, sample, after) {
    // Share the onset, not the rendered flag or a timer tied to another view.
    if (sample?.state === 'moving') this.runtime.idleSince = null;
    if (!this.state?.run || this.state.run.complete || sample.state === 'moving') {
      this.resting = false;
      this.restTimer?.cancel();
      this.restTimer = null;
      return;
    }
    const idleSince = this.runtime.idleSince ??= Math.min(now, sample.stoppedAt ?? now);
    this.resting = now - idleSince >= REST_DELAY;
    if (!after || this.resting || this.restTimer) return;
    this.restTimer = after(idleSince + REST_DELAY - now, () => {
      this.restTimer = null;
      if (this.closed || this.closing) return false;
      this.observeRest();
      return true;
    });
  }

  // Render delivery is not the stop time. Both clocks (render and existing
  // tick) can arm this view's one-shot from the same source report.
  observeRest(after) {
    if (!this.ready || this.closed || this.closing || this.error || this.readOnly) return;
    const active = this.state?.run && !this.state.run.complete;
    this.sampleRest(this.api.now(), active ? this.readActivity() : null, after);
  }

  async tick(after) {
    if (this.closed || this.closing || this.error || this.runtime.error || this.readOnly || this.ticking) return false;
    this.ticking = true;
    try {
      const now = this.api.now();
      const versionBeforeClaim = this.runtimeVersion;
      this.lastTick = now;
      if (!this.claim(now)) {
        const changed = this.runtime.version !== this.runtimeVersion;
        if (changed || this.runtime.error) this.syncRuntime();
        const wasResting = this.resting;
        this.observeRest(after);
        return changed || this.resting !== wasResting;
      }
      // A different copy may have queued departure while this owner was idle.
      // Consume its view revision even when there is no simulation step to publish.
      this.runtimeVersion = this.runtime.version;
      if (this.rejection && this.rejection.until <= this.api.now()) {
        this.runtime.rejection = null;
        this.publishRuntime();
        return true;
      }
      const elapsed = now - (this.previousTick ?? now - INTERVAL);
      this.previousTick = now;
      const sample = this.readActivity(), moving = sample.state === 'moving';
      const wasResting = this.resting;
      this.sampleRest(now, sample, after);
      const viewChanged = this.resting !== wasResting || this.runtimeVersion !== versionBeforeClaim;
      if (elapsed > 2 * INTERVAL || elapsed <= 0) return viewChanged;
      const input = this.interventions[0];
      if (input && (input !== 'depart' || moving)) {
        this.interventions.shift();
        const { state, events } = this.rules.advance(this.state, input);
        this.state = state;
        for (const event of events) {
          // Only toggling a current companion's lock speaks on the scene; camp replies stay on their rows.
          if (event.type === 'action' && (event.code === 'lock' || event.code === 'unlock')) this.action = event;
          if (event.type === 'hintSeen') this.clearBadge();
          if (event.type === 'reject') this.setRejection(event, now);
          if (event.type === 'record' && event.kind === 'hint') this.showBadge();
        }
        const records = events.filter(event => event.type === 'record');
        if (records.length) await this.persistRecords(records);
        else await this.save();
        const receipt = this.runtime.campReceipt;
        if (receipt?.input === input && receipt.phase === 'pending') {
          if (!this.error && (events.some(event => event.type === 'action') || input === 'releaseBatch')) receipt.phase = 'success';
          else this.runtime.campReceipt = null;
        }
        this.runtime.pending = null;
        if (!this.state.run || this.state.run.complete) this.sampleRest(now, null);
        this.publishRuntime();
        return true;
      }
      if (!this.state.run || this.state.run.complete || !moving) return viewChanged;
      const { state, events } = this.rules.advance(this.state, 'beat');
      this.state = state;
      let stepRecord, level;
      for (const event of events) {
        if (event.type === 'action') this.action = event;
        if (event.kind === 'win' || event.kind === 'flee' || event.kind === 'search') stepRecord = event;
        if (event.type === 'level') stepRecord.level = level = event.level;
        if (event.kind === 'end' && level) event.level = level;
        if (event.type === 'record' && event.kind === 'hint') this.showBadge();
      }
      const records = events.filter(event => event.type === 'record');
      if (records.length) await this.persistRecords(records);
      this.publishRuntime();
      return true;
    } finally { this.ticking = false; }
  }

  save() {
    if (this.readOnly) return Promise.resolve();
    const write = async () => {
      if (this.error) return;
      const payload = { state: this.state, action: this.action };
      if (this.pendingRecords?.length) payload.pendingRecords = this.pendingRecords;
      const text = JSON.stringify(payload);
      try {
        checkSize(text, SAVE_LIMIT, '存檔');
        if (text === this.previous) return;
        if (!this.recovered && this.previous !== null) {
          checkSize(this.previous, SAVE_LIMIT, '備份存檔');
          await this.api.writeTextFile(this.backupPath, this.previous, this.backup);
          this.backup = this.previous;
        }
        await this.api.writeTextFile(this.path, text, this.previous);
        this.previous = text;
        this.runtime.saveText = this.previous;
        this.runtime.backupText = this.backup;
        this.recovered = false;
        this.writeError = null;
        this.runtime.writeError = null;
        this.migrated = false;
      } catch (e) {
        await this.yieldAfterWriteFailure(e);
      }
    };
    const pending = this.writing ? this.writing.then(write) : write();
    this.writing = pending;
    return pending.finally(() => { if (this.writing === pending) this.writing = null; });
  }

  async yieldAfterWriteFailure(error, path = this.path) {
    if (this.runtime.owner !== this) return;
    this.error = `存檔無法寫入：${path}：${error.message}`;
    this.writeError = this.error;
    this.writeFailed = true;
    this.runtime.writeError = this.writeError;
    this.runtime.owner = null;
    this.runtime.heartbeat = 0;
    this.runtime.error = null;
    try {
      const text = await this.api.readTextFile(this.path);
      const saved = parseSave(text, this.path);
      if (saved) {
        this.runtime.state = saved.state;
        this.runtime.action = saved.action;
        this.runtime.saveText = text;
        this.runtime.backupText = this.backup;
        this.previous = text;
        this.state = saved.state;
        this.action = saved.action;
      }
    } catch {}
    this.runtime.version++;
  }

  async close() {
    if (this.closed || this.closing) return;
    this.restTimer?.cancel();
    this.closing = true;
    if (!this.ready) {
      this.closed = true;
      this.closing = false;
      if (this.runtime.owner === this) this.runtime.owner = null;
      return;
    }
    try {
      if (this.runtime.owner === this) {
        if (this.persisting) await this.persisting;
        if (this.state && !this.error && !this.readOnly) await this.save();
        this.publishRuntime();
        this.runtime.owner = null;
      }
    } finally {
      this.closed = true;
      this.closing = false;
    }
  }
}
