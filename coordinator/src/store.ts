// Saved state in one folder, so nothing is lost when the program stops: state.json (where everything is), diary.jsonl (every
// step, decision and cost, only ever added to) and STOPPED (the stop switch). One program at a time may change the state.
import {appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, truncateSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {MemoryStore, type GateDecision, type Item, type Run, type RunEvent} from './engine.ts';

const isRunning = (pid: number) => {try {process.kill(pid, 0); return true;} catch (e) {return (e as {code?: string}).code === 'EPERM';}};

/** What the coordinator needs from the place where work is kept. FileStore below is one such place; a database can be another. */
export interface Store extends MemoryStore {
  /** Does the work with the state to itself, on what is saved now. */
  alone<T>(work: () => Promise<T>): Promise<T>;
  isStopped(): boolean;
  whoStopped(): string;
  stop(by: string): void | Promise<void>;
  start(by: string): void | Promise<void>;
}

export class FileStore extends MemoryStore implements Store {
  readonly folder: string;
  private held = false;
  constructor(folder: string) {super(); this.folder = folder; mkdirSync(folder, {recursive: true}); this.load();}
  private at(name: string) {return join(this.folder, name);}

  private load() {
    if (existsSync(this.at('state.json'))) {
      const s = JSON.parse(readFileSync(this.at('state.json'), 'utf8')) as {runs: Run[]; items: Item[]; decisions: GateDecision[]};
      this.runs = new Map(s.runs.map((r) => [r.id, r])); this.itemsById = new Map(s.items.map((i) => [i.id, i])); this.gate = s.decisions;
    }
    if (!existsSync(this.at('diary.jsonl'))) return;
    const lines = readFileSync(this.at('diary.jsonl'), 'utf8').split('\n').filter(Boolean);
    this.log = lines.flatMap((line, i) => {
      try {return [JSON.parse(line) as RunEvent];} catch (e) {
        // A power cut can leave half a last line. Anything broken earlier is not ours to skip: costs are counted from here.
        if (i === lines.length - 1) return [];
        throw Error(`diary.jsonl is broken at line ${i + 1}`, {cause: e});
      }
    });
  }
  /** Takes away half a last line, so that the next line does not join on to it. */
  private repairDiary() {
    if (!existsSync(this.at('diary.jsonl'))) return;
    const bytes = readFileSync(this.at('diary.jsonl')), end = bytes.lastIndexOf(10) + 1;
    if (end < bytes.length) truncateSync(this.at('diary.jsonl'), end);
  }
  // Written beside the old file and then swapped, so a crash leaves the old one or the new one, never half of each.
  private save() {
    if (!this.held) throw Error('The state may only be changed inside "alone"');
    writeFileSync(this.at('state.json.new'), JSON.stringify({runs: [...this.runs.values()], items: [...this.itemsById.values()], decisions: this.gate}, null, 1));
    renameSync(this.at('state.json.new'), this.at('state.json'));
  }

  /** Does the work with the state to itself, on what is saved now. */
  async alone<T>(work: () => Promise<T>): Promise<T> {
    if (this.held) return work();
    const lock = this.at('lock');
    if (existsSync(lock) && !isRunning(Number(readFileSync(lock, 'utf8')) || -1)) rmSync(lock);
    let handle: number;
    try {handle = openSync(lock, 'wx');} catch {throw Error('The coordinator is busy in another window. Try again in a moment');}
    writeFileSync(handle, String(process.pid)); closeSync(handle);
    this.held = true;
    try {this.repairDiary(); this.load(); return await work();} finally {this.held = false; rmSync(lock, {force: true});}
  }

  override async createRun(r: Parameters<MemoryStore['createRun']>[0]) {const out = await super.createRun(r); this.save(); return out;}
  override async updateRun(id: string, patch: Parameters<MemoryStore['updateRun']>[1]) {const out = await super.updateRun(id, patch); this.save(); return out;}
  override async addItem(i: Parameters<MemoryStore['addItem']>[0]) {const out = await super.addItem(i); this.save(); return out;}
  override async updateItem(id: string, version: number, patch: Parameters<MemoryStore['updateItem']>[2]) {const out = await super.updateItem(id, version, patch); if (out) this.save(); return out;}
  override async recordDecision(d: GateDecision) {const out = await super.recordDecision(d); if (out) this.save(); return out;}
  override async appendEvent(e: RunEvent) {await super.appendEvent(e); appendFileSync(this.at('diary.jsonl'), JSON.stringify(e) + '\n');}

  // The stop switch is its own file, so it works while an agent holds the state.
  isStopped(): boolean {
    try {statSync(this.at('STOPPED')); return true;} catch (e) {return (e as {code?: string}).code !== 'ENOENT';}
  }
  whoStopped() {try {return readFileSync(this.at('STOPPED'), 'utf8');} catch {return '';}}
  stop(by: string) {writeFileSync(this.at('STOPPED'), `${by}, ${new Date().toISOString()}`); void this.appendEvent({runId: '', type: 'stop', message: `${by} stopped every agent`, at: new Date().toISOString()});}
  start(by: string) {rmSync(this.at('STOPPED'), {force: true}); void this.appendEvent({runId: '', type: 'start', message: `${by} started the agents again`, at: new Date().toISOString()});}
  async pipelinePaused() {return this.isStopped();}
}
