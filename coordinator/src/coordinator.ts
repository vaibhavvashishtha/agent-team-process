// The coordinator: decides what happens next, who may decide, and what may be spent. Agents only ever hand something over.
import {Orchestrator, type Item, type Run, type RunEvent, type StepContext, type StepResult} from './engine.ts';
import {join} from 'node:path';
import {problems, realDate, type Build, type Task} from './checks.ts';
import {draw, gather, plain, type Facts, type Summary} from './morning.ts';
import {isCurrent, Records, type Decision, type RecordStore, type WriteUp} from './records.ts';
import {AGENT_STEPS, LAST_STATES, makeRoute, type AgentName, type Services} from './route.ts';
import {ruleFor, type Asked, type Need, type Team} from './team.ts';
import {FileStore, type Store} from './store.ts';

export interface Job {
  step: string; key: string; label: string;
  /** Only what this step may see. */
  given: Record<string, unknown>;
  /** What people said about this work: changes asked for and answers given. */
  notes: string[];
  /** What was wrong with the last try, when there was one. */
  wrong: string[];
  /** Report money as it is used. It throws once the limit is passed. */
  spend(usd: number): Promise<void>;
  /** Goes off when the time is up, the money is gone or somebody used the stop switch. */
  signal: AbortSignal;
}
export interface Question {question: {for: string; text: string; suggestion: string}}
export type Agent = (job: Job) => Promise<unknown>;
export type Agents = Record<AgentName, Agent>;
interface Vote {by: string; as: string}
export interface Waiting {item: Item; label: string; missing: Need[]}

const TRIES = 2;
class Limit extends Error {}
class Stopped extends Error {}
const today = (at: string | number) => new Date(at).toLocaleDateString('en-CA');
const money = (usd: number) => '$' + usd.toFixed(2);

export class Coordinator implements Services {
  readonly store: Store;
  readonly team: Team;
  readonly records: RecordStore;
  private readonly agents: Agents;
  private readonly orch: Orchestrator<Services>;
  private readonly route;
  constructor(store: Store, team: Team, agents: Agents, records?: RecordStore) {
    if (!records && !(store instanceof FileStore)) throw Error('Say where decisions are written down');
    this.records = records ?? new Records(join((store as FileStore).folder, 'records'));
    this.store = store; this.team = team; this.agents = agents;
    this.route = makeRoute(team.limits); this.orch = new Orchestrator<Services>(store, this.route, this);
  }

  // ---- taking in and finding work ----
  async addIdea(text: string, from = 'a person'): Promise<string> {
    if (!text.trim()) throw Error('An idea needs some words');
    return this.store.alone(async () => {
      const key = 'idea-' + ([...this.store.runs.values()].filter((r) => r.key.startsWith('idea-')).length + 1), run = await this.orch.startRun(key, {idea: text, from});
      await this.orch.addItem(run, key, {title: text, idea: text});
      return key;
    });
  }
  /** Puts a question to one person. The work it holds up waits until the answer is written down. */
  async ask(q: {for: string; text: string; suggestion: string; due: string; holdsUp?: string[]}, by: string): Promise<string> {
    const {sponsor, lead} = this.team.roles, toSponsor = q.for === sponsor && sponsor !== lead, holdsUp = q.holdsUp ?? [];
    for (const who of [q.for, by]) if (!this.team.people.includes(who)) throw Error(`${who} is not on the team`);
    if (!q.text?.trim() || !q.suggestion?.trim()) throw Error('A question needs its words and your own suggestion');
    if (!realDate(q.due)) throw Error('A question needs a date for the answer, such as 2027-01-15');
    return this.store.alone(async () => {
      for (const key of holdsUp) this.find(key);
      // Questions for the sponsor go to the lead, who gives the sponsor's words.
      const asked: Asked = {...q, for: toSponsor ? lead : q.for, holdsUp, askedBy: by, sponsor: toSponsor}, key = this.nextQuestion();
      const item = await this.orch.addItem(await this.orch.startRun(key, {asked: q.text, from: by}), key, {title: q.text, asked});
      await this.orch.advance(item.id); // open for an answer at once
      return key;
    });
  }
  private nextQuestion() {return 'q-' + (this.all().filter((i) => i.data.asked).length + 1);}
  /** An answer to an agent's question is a decision too, so it also goes to the Record keeper. */
  private async keepAnswer(item: Item, by: string, text: string) {
    const q = item.data.question as Question['question'], n = (await this.store.decisions(item.id)).length;
    const run = await this.orch.startRun(`answer ${item.id} ${n}`, {asked: q.text, from: item.key});
    if (this.all().some((i) => i.runId === run.id)) return;
    const at = new Date().toISOString(), asked: Asked = {...q, due: today(at), holdsUp: [], askedBy: `the ${AGENT_STEPS[item.state.split('.')[0]].agent}, for ${item.key}`, sponsor: false};
    await this.orch.addItem(run, this.nextQuestion(), {title: q.text, asked, answer: {by, text, at}});
  }
  /** Saves the words that people agreed to. */
  async saveRecord(ctx: StepContext<Services>): Promise<string> {
    const d = ctx.item.data as {asked: Asked; answer: {by: string; text: string; at: string}; write_up: WriteUp}, {sponsor} = this.team.roles;
    const later = (await this.store.decisions(ctx.item.id)).filter((x) => x.note && x.gate !== 'to_answer').map((x) => `${x.by}: ${x.note}`);
    const id = this.records.save({...d.write_up, by: d.asked.sponsor ? `${sponsor}, through ${d.answer.by}` : d.answer.by, askedIn: ctx.item.key, question: d.asked.text, said: [`${d.answer.by}: ${d.answer.text}`, ...later], date: today(d.answer.at)});
    this.records.board(this.boardRows(ctx.item.key));
    return `Saved as ${id}`;
  }
  private boardRows(justSaved = '') {
    return this.all().filter((i) => i.data.task).map((i) => {
      const t = i.data.task as Task;
      return {key: i.key, title: t.title, owner: t.owner, due: t.due, state: plain(i.state), waits: ['merged', 'stopped'].includes(i.state) ? '' : this.heldUp(i, justSaved)};
    });
  }

  /** Makes the morning page. It comes out even when the Reporter fails, is stopped or has no money left. */
  async morning(now = Date.now()): Promise<{html: string; facts: Facts; missing: string}> {
    return this.store.alone(async () => {
      const facts = gather(this, now);
      this.records.board(this.boardRows());
      const {summary, missing} = await this.report(facts);
      return {html: draw(facts, summary, missing), facts, missing};
    });
  }
  /** Only the Reporter's part, for facts that are there already. */
  async sumUp(facts: Facts) {return this.store.alone(() => this.report(facts));}
  private async report(facts: Facts): Promise<{summary: Summary | null; missing: string}> {
    const key = `page-${facts.date}-${this.all().filter((i) => i.data.facts).length + 1}`;
    await this.orch.addItem(await this.orch.startRun(key, {page: facts.date}), key, {title: `Morning page for ${facts.date}`, facts});
    let why = this.store.isStopped() ? 'the stop switch is on' : '';
    for (let i = 0; i < 2 && !why; i++) {
      why = this.heldUp(this.find(key));
      if (!why) await this.orch.advance(this.find(key).id);
    }
    const {data, state} = this.find(key), summary = (data.summary as Summary | undefined) ?? null;
    return {summary, missing: summary ? '' : why || (state === 'reported' ? 'the Reporter did not hand over a correct one' : 'the Reporter was stopped')};
  }
  all(): Item[] {return [...this.store.itemsById.values()];}
  find(key: string): Item {
    const item = this.all().find((i) => i.key === key);
    if (!item) throw Error(`There is no "${key}"`);
    return item;
  }
  private ofRun(runId: string) {return this.all().filter((i) => i.runId === runId && i.data.task);}
  async tasksOf(runId: string) {
    const all = this.ofRun(runId), n = (state: string) => all.filter((i) => i.state === state).length;
    return {merged: n('merged'), stopped: n('stopped'), open: all.length - n('merged') - n('stopped')};
  }
  async addTasks(ctx: StepContext<Services>) {
    const d = ctx.item.data as {tasks: {tasks: Task[]}; specification: unknown; interface: unknown; journeys: unknown};
    for (const task of d.tasks.tasks) await this.orch.addItem(ctx.run, `${ctx.item.key}/${task.id}`, {title: task.title, task, specification: d.specification, interface: d.interface, journeys: d.journeys});
  }

  // ---- money: counted from the diary, so a restart or a crash forgets nothing ----
  private costs(keep: (e: RunEvent) => boolean = () => true) {return this.store.log.filter((e) => e.type === 'cost' && keep(e)).reduce((sum, e) => sum + (e.cost?.aiUsd ?? 0), 0);}
  spent(at = Date.now()) {const now = today(at); return {today: this.costs((e) => today(e.at) === now), trial: this.costs()};}
  spentOn(run: Run) {return this.costs((e) => e.runId === run.id);}
  private mostFor(step: string) {return step === 'build' ? this.team.limits.build : this.team.limits.run;}

  /** The tasks that have to come before this one. */
  private before(item: Item): Item[] {
    const needs = (item.data.task as Task).dependsOn;
    return this.ofRun(item.runId).filter((o) => needs.includes((o.data.task as Task).id));
  }
  stoppedBefore(ctx: StepContext<Services>) {return this.before(ctx.item).filter((o) => o.state === 'stopped').map((o) => o.key);}

  /** Why this piece of work can't start its next step yet. Empty when it can. */
  heldUp(item: Item, justSaved = ''): string {
    const state = item.state, {limits} = this.team;
    const q = this.all().find((i) => i.key !== justSaved && !['recorded', 'stopped'].includes(i.state) && (i.data.asked as Asked | undefined)?.holdsUp.some((k) => item.key === k || item.key.startsWith(k + '/')));
    if (q) return `waits for the answer to ${q.key}`;
    if (state === 'waiting') {
      const waits = this.before(item).filter((o) => o.state !== 'merged' && o.state !== 'stopped').map((o) => o.key);
      if (waits.length) return `waits for ${waits.join(', ')}`;
    }
    if (state === 'building') {const open = this.ofRun(item.runId).filter((i) => !['merged', 'stopped'].includes(i.state)); if (open.length) return `${open.length} tasks are still open`;}
    if (state === 'build' && !item.data.build) {
      const open = this.all().filter((i) => i.data.build && !(LAST_STATES as readonly string[]).includes(i.state)).length, most = limits.openPerReviewer * limits.reviewers;
      if (open >= most) return `${open} changes already wait for review; the most is ${most}`;
    }
    if (AGENT_STEPS[state]) {
      const {today: day, trial} = this.spent(), most = this.mostFor(state);
      if (trial + most > limits.trial) return `the trial has used ${money(trial)} of ${money(limits.trial)}, and this step may need ${money(most)}`;
      if (day + most > limits.day) return `today has used ${money(day)} of ${money(limits.day)}, and this step may need ${money(most)}`;
    }
    return '';
  }

  /** Does every step that may be done now, one after another, until only people can move things on. */
  async work(): Promise<{steps: number; held: {key: string; why: string}[]}> {
    return this.store.alone(async () => {
      const skip = new Set<string>();
      let steps = 0;
      // Nobody else can be working now, so a claim that is still there was left by a run that crashed.
      for (const i of this.all()) if (i.leaseUntil) await this.store.updateItem(i.id, i.version, {leaseUntil: null});
      while (!this.store.isStopped()) {
        const item = this.all().find((i) => this.route.steps[i.state] && !i.data.facts && !skip.has(i.id) && !this.heldUp(i));
        if (!item) break;
        const r = await this.orch.advance(item.id);
        if (r.moved) steps++; else skip.add(item.id);
      }
      const held = this.all().filter((i) => this.route.steps[i.state] && !i.data.facts).map((i) => ({key: i.key, why: this.store.isStopped() ? 'the stop switch is on' : this.heldUp(i) || 'another run holds it'}));
      return {steps, held};
    });
  }

  // ---- running one agent ----
  async runAgent(step: string, ctx: StepContext<Services>): Promise<StepResult> {
    const s = AGENT_STEPS[step], data = {...ctx.item.data, ...(step === 'write_up' ? {decisions: this.records.decisions().filter(isCurrent)} : {})} as Record<string, any>, most = this.mostFor(step);
    // The same step started again and again without an end means that it brings the whole program down.
    const starts = this.store.log.filter((e) => e.itemId === ctx.item.id && e.type === 'step.start' && e.at_state === step && e.at >= ctx.item.enteredAt).length;
    if (starts > TRIES) throw Error(`This step was cut off ${starts - 1} times`);
    const build = data.build as Build | undefined, extra: Record<string, unknown> = {branch: build?.branch, files: build?.files, merged: step === 'release_plan' ? this.ofRun(ctx.run.id).filter((i) => i.state === 'merged').map((i) => i.data.title) : undefined};
    const given = structuredClone(Object.fromEntries(s.sees.map((k) => [k, extra[k] ?? data[k]])));
    const notes = (await this.store.decisions(ctx.item.id)).filter((d) => d.note).map((d) => `${d.by}: ${d.note}`);
    let used = 0, wrong: string[] = [];
    for (let attempt = 1; attempt <= TRIES; attempt++) {
      let out: unknown;
      try {
        out = await this.guard(s.agent, {step, key: ctx.item.key, label: s.label, given, notes, wrong: [...wrong]}, async (usd) => {
          if (!(usd >= 0)) throw new Limit('It reported a cost that is not a number');
          used += usd; await ctx.log('cost', `${s.agent}: ${money(usd)}`, undefined, {aiUsd: usd});
          if (used > most) throw new Limit(`It used ${money(used)}; the limit for this step is ${money(most)}`);
        });
      } catch (e) {
        if (e instanceof Stopped) return {next: step, message: 'Stopped by the switch. It starts again from the beginning of this step'};
        if (e instanceof Limit) throw e;
        wrong = [e instanceof Error ? e.message : String(e)];
        await ctx.log('try.failed', `Try ${attempt} of ${TRIES}: ${wrong[0]}`);
        continue;
      }
      const q = (out as Question | null)?.question;
      if (q && s.optional) wrong = ['this step cannot ask questions'];
      else if (q) {
        wrong = [...(this.team.people.includes(q.for) ? [] : [`the question is for "${q.for}", who is not on the team`]), ...(q.text?.trim() ? [] : ['the question has no words']), ...(q.suggestion?.trim() ? [] : ['the question has no suggestion'])];
        if (!wrong.length) return {next: step + '.question', data: {question: q}, message: `Asked ${q.for}: ${q.text}`};
      } else wrong = problems(step, out, this.team, data);
      if (!wrong.length) return this.accept(step, ctx, structuredClone(out) as Record<string, any>);
      await ctx.log('handover.refused', `Try ${attempt} of ${TRIES}: ${wrong.join('; ')}`);
    }
    throw Error(`Not right after ${TRIES} tries: ${wrong.join('; ')}`);
  }

  private async accept(step: string, ctx: StepContext<Services>, out: Record<string, any>): Promise<StepResult> {
    if (step === 'watching') for (const p of out.problems as string[]) {
      // After a crash this step runs again, and must not raise the same thing twice.
      const from = `the Releaser, ${ctx.item.key}`, there = [...this.store.runs.values()].some((r) => r.subject.from === from && r.subject.idea === p);
      if (!there) await ctx.log('new.idea', `Raised: ${await this.addIdea(p, from)} ${p}`);
    }
    const more: Record<string, unknown> = {};
    if (step === 'write_up') {
      // Somebody else's decision is only replaced when that person agrees as well.
      const {answer} = ctx.item.data as {answer: {by: string}}, all = this.records.decisions().filter((d: Decision) => isCurrent(d) && out.replaces.includes(d.id));
      more.mustAgree = all.map((d) => ({id: d.id, who: d.by.split(', through ').pop()!})).map((m) => ({...m, who: this.team.people.includes(m.who) ? m.who : this.team.roles.lead})).filter((m) => m.who !== answer.by);
    }
    return {next: AGENT_STEPS[step].next(out), data: {[step]: out, ...more}, message: `${AGENT_STEPS[step].label}: done`};
  }

  /** Runs the agent against the clock, the money and the stop switch. Whichever ends first wins. */
  private async guard(name: AgentName, job: Omit<Job, 'spend' | 'signal'>, spend: Job['spend']): Promise<unknown> {
    const ends = new AbortController(), timers: NodeJS.Timeout[] = [];
    let over = false;
    try {
      return await new Promise((done, fail) => {
        const end = (e: Error) => {over = true; fail(e); ends.abort(e);};
        timers.push(setTimeout(() => end(new Limit(`It took longer than ${this.team.limits.minutes} minutes`)), this.team.limits.minutes * 60_000));
        timers.push(setInterval(() => {if (this.store.isStopped()) end(new Stopped());}, 100));
        const pay: Job['spend'] = async (usd) => {
          // Money used after the end is gone all the same, so it still counts towards the day and the trial.
          if (over) {await spend(usd).catch(() => {}); throw new Limit('This run has already ended');}
          try {await spend(usd);} catch (e) {end(e as Error); throw e;}
        };
        Promise.resolve().then(() => this.agents[name]({...job, spend: pay, signal: ends.signal})).then(done, fail);
      });
    } finally {over = true; timers.forEach(clearTimeout);}
  }

  // ---- people ----
  /** The yeses given so far. Every decision that moves the work on clears them. */
  private votes(item: Item): Vote[] {return (item.data.votes as Vote[] | null | undefined) ?? [];}
  waiting(): Waiting[] {
    return this.all().filter((i) => this.route.gates[i.state]).map((item) => {
      const given = this.votes(item), missing = ruleFor(item, this.team).needs.filter((n) => !given.some((v) => v.as === n.as));
      const step = item.state.split('.')[0], about = AGENT_STEPS[step]?.label ?? this.route.steps[step]?.label;
      return {item, missing, label: this.route.gates[item.state].label + (item.state.includes('.') ? ` (${about})` : '')};
    });
  }

  choices(item: Item): string[] {return Object.keys(this.route.gates[item.state].choices);}
  /** Why a person is needed: the question that was asked, or what went wrong. */
  why(item: Item): string {
    const q = item.data.question as Question['question'] | undefined;
    if (item.state.endsWith('.question') && q) return `\n  ${q.text}\n  suggestion: ${q.suggestion}`;
    const {asked: a, write_up: w} = item.data as {asked?: Asked; write_up?: WriteUp};
    if (item.state === 'to_answer' && a) return `\n  ${a.text}\n  suggestion: ${a.suggestion}\n  due: ${a.due}${a.sponsor ? `\n  this is for ${this.team.roles.sponsor}: give their own words and the date` : ''}`;
    if (item.state === 'check_words' && w) return `\n  "${w.decision}"${w.replaces.length ? `\n  it replaces: ${w.replaces.join(', ')}` : ''}${w.page ? '\n  it also gets a page of its own' : ''}`;
    return item.state.endsWith('.help') ? `\n  ${String(item.data.lastError)}` : '';
  }

  /** One person's answer. Says what happened in plain words, and throws when the person may not give it. */
  async decide(key: string, by: string, choice: string, note = ''): Promise<string> {
    return this.store.alone(async () => {
      const item = this.find(key), gate = this.route.gates[item.state];
      if (!this.team.people.includes(by)) throw Error(`${by} is not on the team`);
      if (!gate) throw Error(`${key} is not waiting for a decision`);
      if (this.store.isStopped()) throw Error('The stop switch is on, so nothing can be decided');
      if (!Object.hasOwn(gate.choices, choice)) throw Error(`The choices are: ${Object.keys(gate.choices).join(', ')}`);
      if ((choice === 'change' || choice === 'answer' || choice === 'by-hand') && !note.trim()) throw Error('Say it in a note, so the work can go on from it');
      const rule = ruleFor(item, this.team), given = this.votes(item), {sponsor, lead} = this.team.roles;
      const quoting = !!rule.leadMayQuoteSponsor && by === lead && by !== sponsor;
      if (quoting && !note.trim()) throw Error(`${lead} speaks for ${sponsor} here, so the note must give the sponsor's own words and their date`);
      const as = quoting ? sponsor : by;
      if (!rule.needs.some((n) => n.who.includes(as))) throw Error(`This is for ${rule.needs.map((n) => `${n.as} (${n.who.join(' or ')})`).join(', then ')}`);
      const missing = rule.needs.filter((n) => !given.some((v) => v.as === n.as));
      if (choice === 'yes') {
        if (rule.differentPeople && given.some((v) => v.by === by)) throw Error(`${by} already said yes. The next yes must come from somebody else`);
        const open = rule.inOrder ? missing.slice(0, 1) : missing, gives = open.filter((n) => n.who.includes(as));
        if (!gives.length) throw Error(rule.inOrder ? `This is for ${open[0].as} (${open[0].who.join(' or ')}) first` : `${by} already said yes`);
        const yes = [...given, ...(rule.differentPeople ? gives.slice(0, 1) : gives).map((n) => ({by, as: n.as}))], left = rule.needs.filter((n) => !yes.some((v) => v.as === n.as));
        if (left.length) {
          await this.store.updateItem(item.id, item.version, {data: {...item.data, votes: yes}});
          await this.orch.log({runId: item.runId, itemId: item.id, type: 'gate.vote', at_state: item.state, message: `${gate.label} ${by} says yes. Still needed: ${left.map((n) => n.as).join(', ')}`, data: {by, note}});
          return `Noted. Still needed: ${left.map((n) => `${n.as} (${n.who.join(' or ')})`).join(', ')}`;
        }
      }
      // A person stepped in, so the count of failed fixes starts again. A change made by hand still goes to the Tester and Reviewer.
      const fresh: Record<string, unknown> = {...item.data, votes: null, fixes: 0};
      if (choice === 'by-hand') Object.assign(fresh, {build: {branch: note, files: [], changedLines: 0, notes: `Made by hand by ${by}`}, journey: null, review: null});
      if (choice === 'answer' && item.state === 'to_answer') fresh.answer = {by, text: note, at: new Date().toISOString()};
      if (choice === 'answer' && item.state.endsWith('.question') && !item.data.asked) await this.keepAnswer(item, by, note);
      const now = await this.store.updateItem(item.id, item.version, {data: fresh});
      const r = await this.orch.decide({itemId: item.id, choice, by, channel: quoting ? `for ${sponsor}` : 'command', note: note || undefined, idempotencyKey: `${item.id} ${now!.version}`});
      if (!r.ok) throw Error(`Not recorded: ${r.reason}`);
      return `${key} goes on to: ${r.to}`;
    });
  }

  stop(by: string): void | Promise<void> {
    if (!this.team.people.includes(by)) throw Error(`${by} is not on the team`);
    return this.store.stop(by);
  }
  start(by: string): void | Promise<void> {
    const {agentsOwner, deputy} = this.team.roles;
    if (by !== agentsOwner && by !== deputy) throw Error(`Only ${agentsOwner} or ${deputy} may start the agents again`);
    return this.store.start(by);
  }

  /** Reminds people about decisions older than a day, once a day. Silence never moves anything. */
  async remind(tell: (who: string[], what: string) => void, afterHours = 24): Promise<number> {
    return this.store.alone(async () => {
      if (this.store.isStopped()) return 0;
      const late = this.waiting().filter(({item}) => Date.now() - Date.parse(item.remindedAt ?? item.enteredAt) >= afterHours * 3_600_000);
      for (const {item, missing, label} of late) await this.orch.nudge(item.id, 'the coordinator', async () => tell([...new Set(missing.flatMap((n) => n.who))], `${item.key}, ${label} ${String(item.data.title)}`));
      return late.length;
    });
  }
}
