// The engine: work moves only along the route's declared moves, a person's decision counts once, and everything is written in the
// diary. It knows nothing about teams, agents or money limits; those are in coordinator.ts.

/** One line in the diary, kept for ever. */
export interface RunEvent {
  runId: string; itemId?: string | null;
  /** step.start, step.done, step.failed, gate.waiting, gate.decided, gate.reminded, gate.vote, cost, note, ... */
  type: string;
  /** The step or decision this is about. */
  at_state?: string | null;
  agent?: string | null; message: string; data?: Record<string, unknown>; cost?: Cost; at: string;
}
export interface Cost {aiUsd?: number}

/** Everything that came from one idea or one question. */
export interface Run {id: string; pipeline: string; /** Making a run twice with the same key gives the first one. */ key: string; subject: Record<string, unknown>; status: 'active' | 'done'; createdAt: string; updatedAt: string}

/** One piece of work on the route. */
export interface Item {
  id: string; runId: string; key: string; state: string; data: Record<string, unknown>;
  /** Goes up with every change, so two programs can't both move the same work. */
  version: number;
  /** While a step works on it: until when it is claimed. */
  leaseUntil: string | null;
  enteredAt: string; remindedAt: string | null; updatedAt: string;
}
/** What a person decided. Never guessed: only an explicit choice makes one. */
export interface GateDecision {
  itemId: string; gate: string; choice: string; by: string; channel: string;
  /** The same key a second time does nothing. */
  idempotencyKey: string; note?: string; at: string;
}
export type ItemPatch = Partial<Pick<Item, 'state' | 'data' | 'leaseUntil' | 'enteredAt' | 'remindedAt'>>;

// ---- the route's form ----
export interface StepResult {next: string; data?: Record<string, unknown>; message?: string}
export interface StepContext<P> {
  run: Run; item: Item; services: P;
  log(type: string, message: string, data?: Record<string, unknown>, cost?: Cost): Promise<void>;
  /** The latest decision about this work, or the latest at one gate. */
  lastDecision(gate?: string): Promise<GateDecision | null>;
}
export interface StepDef<P> {agent?: string; label: string; /** How long its claim lasts; 15 minutes when unset. */ leaseMs?: number; run(ctx: StepContext<P>): Promise<StepResult>; /** Where the work goes when the step fails; "failed" of the route when unset. */ onError?: string}
/** A person's decision. The work waits here until there is one. */
export interface GateDef {label: string; asks: string; /** Each choice and where it leads. */ choices: Record<string, string>}
export interface PipelineDef<P> {
  name: string; label: string; initial: string; terminal: readonly string[]; failed: string;
  /** The only moves allowed. */
  transitions: Record<string, readonly string[]>;
  steps: Record<string, StepDef<P>>; gates: Record<string, GateDef>;
}

/** Checks a route once, at the start: every move declared, and nothing that would leave work stuck. */
export function definePipeline<P>(p: PipelineDef<P>): PipelineDef<P> {
  const wrong: string[] = [], allows = (from: string, to: string) => (p.transitions[from] ?? []).includes(to);
  const states = new Set([p.initial, p.failed, ...p.terminal, ...Object.keys(p.transitions), ...Object.values(p.transitions).flat()]);
  for (const t of p.terminal) if (p.steps[t] || p.gates[t] || p.transitions[t]?.length) wrong.push(`"${t}" is an end, but something happens there`);
  for (const [s, g] of Object.entries(p.gates)) {
    if (p.steps[s]) wrong.push(`"${s}" is both a step and a decision`);
    for (const [choice, to] of Object.entries(g.choices)) if (!allows(s, to)) wrong.push(`"${s}": the choice "${choice}" leads to "${to}", which is not a declared move`);
  }
  for (const [s, step] of Object.entries(p.steps)) if (!allows(s, step.onError ?? p.failed)) wrong.push(`"${s}": there is no declared move for a failure`);
  for (const s of states) if (!p.terminal.includes(s) && !p.steps[s] && !p.gates[s]) wrong.push(`work would get stuck at "${s}"`);
  if (wrong.length) throw Error(`The route "${p.name}" is wrong: ${wrong.join('; ')}`);
  return p;
}

// ---- where work is kept ----
let made = 0;
const newId = (kind: string) => `${kind}_${Date.now().toString(36)}${(++made).toString(36)}`, now = () => new Date().toISOString();

/** Keeps everything in memory. store.ts adds the files. */
export class MemoryStore {
  runs = new Map<string, Run>();
  itemsById = new Map<string, Item>();
  log: RunEvent[] = [];
  gate: GateDecision[] = [];

  async createRun(r: Pick<Run, 'pipeline' | 'key' | 'subject'>): Promise<Run> {
    const have = [...this.runs.values()].find((x) => x.pipeline === r.pipeline && x.key === r.key);
    if (have) return have;
    const run: Run = {...r, id: newId('run'), status: 'active', createdAt: now(), updatedAt: now()};
    this.runs.set(run.id, run);
    return run;
  }
  async getRun(id: string) {return this.runs.get(id) ?? null;}
  async updateRun(id: string, patch: Partial<Pick<Run, 'status'>>): Promise<Run> {
    const run = this.runs.get(id);
    if (!run) throw Error('no such run');
    const next = {...run, ...patch, updatedAt: now()};
    this.runs.set(id, next);
    return next;
  }
  async addItem(i: Pick<Item, 'runId' | 'key' | 'state' | 'data'>): Promise<{item: Item; created: boolean}> {
    const have = [...this.itemsById.values()].find((x) => x.runId === i.runId && x.key === i.key);
    if (have) return {item: have, created: false};
    const item: Item = {...i, id: newId('item'), version: 1, leaseUntil: null, enteredAt: now(), remindedAt: null, updatedAt: now()};
    this.itemsById.set(item.id, item);
    return {item, created: true};
  }
  async getItem(id: string) {return this.itemsById.get(id) ?? null;}
  async items(runId: string) {return [...this.itemsById.values()].filter((i) => i.runId === runId);}
  /** Changes the work only if nobody else did since "version". Gives null when somebody did. */
  async updateItem(id: string, version: number, patch: ItemPatch): Promise<Item | null> {
    const item = this.itemsById.get(id);
    if (!item || item.version !== version) return null;
    const next: Item = {...item, ...patch, version: item.version + 1, updatedAt: now()};
    this.itemsById.set(id, next);
    return next;
  }
  async appendEvent(e: RunEvent) {this.log.push(e);}
  /** False when this decision was already recorded. */
  async recordDecision(d: GateDecision): Promise<boolean> {
    if (this.gate.some((x) => x.idempotencyKey === d.idempotencyKey)) return false;
    this.gate.push(d);
    return true;
  }
  async decisions(itemId: string) {return this.gate.filter((d) => d.itemId === itemId);}
  /** Is everything stopped? */
  async pipelinePaused(_name: string): Promise<boolean> {return false;}
}

// ---- moving work ----
export type AdvanceResult = {moved: true; from: string; to: string} | {moved: false; reason: 'gone' | 'at an end' | 'paused' | 'waits for a person' | 'no step' | 'claimed'};
export type DecideResult = {ok: true; from: string; to: string} | {ok: false; reason: 'gone' | 'already recorded' | 'not at a decision' | 'paused' | 'unknown choice' | 'moved in the meantime'};

/** The only thing that moves work. Steps say where they would like it to go; this checks that the route allows it. */
export class Orchestrator<P> {
  private readonly store: MemoryStore;
  private readonly route: PipelineDef<P>;
  private readonly services: P;
  constructor(store: MemoryStore, route: PipelineDef<P>, services: P) {this.store = store; this.route = route; this.services = services;}

  startRun(key: string, subject: Record<string, unknown>): Promise<Run> {return this.store.createRun({pipeline: this.route.name, key, subject});}
  async addItem(run: Run, key: string, data: Record<string, unknown>): Promise<Item> {
    const {item, created} = await this.store.addItem({runId: run.id, key, state: this.route.initial, data});
    if (created) await this.log({runId: run.id, itemId: item.id, type: 'note', at_state: item.state, message: `Added: ${String(data.title ?? key)}`});
    return item;
  }
  log(e: Omit<RunEvent, 'at'>): Promise<void> {return this.store.appendEvent({...e, at: now()});}
  // A stop switch that can't be read counts as "stopped".
  private paused(): Promise<boolean> {return this.store.pipelinePaused(this.route.name).catch(() => true);}

  /** Does the step that the work stands at, once, and moves it on. */
  async advance(itemId: string): Promise<AdvanceResult> {
    const item = await this.store.getItem(itemId), run = item && await this.store.getRun(item.runId);
    if (!item || !run) return {moved: false, reason: 'gone'};
    if (this.route.terminal.includes(item.state)) return {moved: false, reason: 'at an end'};
    if (await this.paused()) return {moved: false, reason: 'paused'};
    if (this.route.gates[item.state]) return {moved: false, reason: 'waits for a person'};
    const step = this.route.steps[item.state];
    if (!step) return {moved: false, reason: 'no step'};
    if (item.leaseUntil && Date.parse(item.leaseUntil) > Date.now()) return {moved: false, reason: 'claimed'};
    const mine = await this.store.updateItem(item.id, item.version, {leaseUntil: new Date(Date.now() + (step.leaseMs ?? 15 * 60_000)).toISOString()});
    if (!mine) return {moved: false, reason: 'claimed'};

    const about = {runId: run.id, itemId: item.id, at_state: item.state, agent: step.agent ?? null};
    const ctx: StepContext<P> = {
      run, item: mine, services: this.services,
      log: (type, message, data, cost) => this.log({...about, type, message, data, cost}),
      lastDecision: async (gate) => (await this.store.decisions(item.id)).filter((d) => !gate || d.gate === gate).at(-1) ?? null,
    };
    await this.log({...about, type: 'step.start', message: step.label});
    let to: string, data: Record<string, unknown> | undefined;
    try {
      const r = await step.run(ctx);
      if (!(this.route.transitions[item.state] ?? []).includes(r.next)) throw Error(`"${item.state}" tried to move to "${r.next}", which is not a declared move`);
      to = r.next; data = r.data;
      await this.log({...about, type: 'step.done', message: r.message ?? `${step.label}: done`, data: {to}});
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      to = step.onError ?? this.route.failed; data = {lastError: message};
      await this.log({...about, type: 'step.failed', message});
    }
    if (!await this.store.updateItem(mine.id, mine.version, {state: to, data: {...mine.data, ...data}, leaseUntil: null, enteredAt: now(), remindedAt: null})) return {moved: false, reason: 'claimed'};
    if (this.route.gates[to]) await this.log({runId: run.id, itemId: item.id, type: 'gate.waiting', at_state: to, message: this.route.gates[to].label});
    await this.finish(run.id);
    return {moved: true, from: item.state, to};
  }

  /** Records a person's decision and moves the work. The caller checks who may decide. */
  async decide(d: Omit<GateDecision, 'at' | 'gate'>): Promise<DecideResult> {
    const item = await this.store.getItem(d.itemId);
    if (!item) return {ok: false, reason: 'gone'};
    if ((await this.store.decisions(item.id)).some((x) => x.idempotencyKey === d.idempotencyKey)) return {ok: false, reason: 'already recorded'};
    const gate = this.route.gates[item.state];
    if (!gate) return {ok: false, reason: 'not at a decision'};
    if (await this.paused()) return {ok: false, reason: 'paused'};
    if (!Object.hasOwn(gate.choices, d.choice)) return {ok: false, reason: 'unknown choice'};
    const to = gate.choices[d.choice];
    if (!await this.store.recordDecision({...d, gate: item.state, at: now()})) return {ok: false, reason: 'already recorded'};
    if (!await this.store.updateItem(item.id, item.version, {state: to, enteredAt: now(), remindedAt: null})) return {ok: false, reason: 'moved in the meantime'};
    await this.log({runId: item.runId, itemId: item.id, type: 'gate.decided', at_state: item.state, message: `${gate.label}: ${d.choice} (${d.channel})`, data: {by: d.by, channel: d.channel, choice: d.choice, note: d.note, to}});
    await this.finish(item.runId);
    return {ok: true, from: item.state, to};
  }

  /** Reminds people about work that waits for them. */
  async nudge(itemId: string, by: string, remind: () => Promise<void>): Promise<void> {
    const item = await this.store.getItem(itemId);
    if (!item || !this.route.gates[item.state]) return;
    await remind();
    await this.store.updateItem(item.id, item.version, {remindedAt: now()});
    await this.log({runId: item.runId, itemId: item.id, type: 'gate.reminded', at_state: item.state, message: `Reminder sent by ${by}`});
  }

  private async finish(runId: string) {
    if ((await this.store.items(runId)).every((i) => this.route.terminal.includes(i.state)) && (await this.store.getRun(runId))?.status === 'active') await this.store.updateRun(runId, {status: 'done'});
  }
}
