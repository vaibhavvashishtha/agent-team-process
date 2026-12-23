// The route: every step, every decision and every allowed move. Nothing can happen that is not written here.
// One piece of work is an idea or a task. An idea waits at "building" while its tasks go through their own steps.
import {definePipeline, type GateDef, type PipelineDef, type StepContext, type StepDef, type StepResult} from './engine.ts';
import type {Journey, Review} from './checks.ts';

export type AgentName = 'Planner' | 'Tester' | 'Builder' | 'Reviewer' | 'Releaser' | 'Record keeper' | 'Reporter';
export interface AgentStep {
  agent: AgentName; label: string;
  /** What the agent is given. It never sees anything that is not listed. */
  sees: string[];
  next(out: any): string;
  /** It may fail without stopping anything: nobody is asked to help, and it can't ask questions. */
  optional?: boolean;
}

const to = (state: string) => () => state;
export const AGENT_STEPS: Record<string, AgentStep> = {
  brief: {agent: 'Planner', label: 'Write the brief', sees: ['idea'], next: to('journeys')},
  journeys: {agent: 'Planner', label: 'Write the user journeys', sees: ['idea', 'brief'], next: to('build_it')},
  interface: {agent: 'Planner', label: 'Draft the interface', sees: ['brief', 'journeys'], next: to('specification')},
  specification: {agent: 'Planner', label: 'Write the specification', sees: ['brief', 'journeys', 'interface'], next: to('tasks')},
  tasks: {agent: 'Planner', label: 'Split the work into tasks', sees: ['interface', 'specification'], next: to('design_right')},
  tests: {agent: 'Tester', label: 'Write the tests', sees: ['task', 'specification'], next: to('build')},
  build: {agent: 'Builder', label: 'Build the task', sees: ['task', 'specification', 'interface', 'tests', 'toFix'], next: to('journey')},
  journey: {agent: 'Tester', label: 'Try the journey in the product', sees: ['task', 'specification', 'journeys', 'branch'], next: (o: Journey) => o.works ? 'review' : 'fix'},
  review: {agent: 'Reviewer', label: 'Review the change', sees: ['task', 'specification', 'tests', 'branch', 'files', 'journey'], next: (o: Review) => o.findings.length ? 'fix' : 'merge_it'},
  release_plan: {agent: 'Releaser', label: 'Write the release plan', sees: ['brief', 'tasks', 'merged'], next: to('go_live')},
  after_deploy: {agent: 'Releaser', label: 'Run the checks after the deploy', sees: ['release_plan'], next: (o: {results: {ok: boolean}[]}) => o.results.every((r) => r.ok) ? 'watching' : 'went_wrong'},
  watching: {agent: 'Releaser', label: 'Watch what is live', sees: ['release_plan'], next: to('done')},
  write_up: {agent: 'Record keeper', label: 'Write the answer down', sees: ['asked', 'answer', 'decisions'], next: to('check_words')},
  summary: {agent: 'Reporter', label: 'Choose what to say first', sees: ['facts'], next: to('reported'), optional: true},
};
export const LAST_STATES = ['done', 'merged', 'stopped', 'recorded', 'reported'] as const;
export const FIXES = 2;

/** What the route needs from the coordinator. */
export interface Services {
  runAgent(step: string, ctx: StepContext<Services>): Promise<StepResult>;
  addTasks(ctx: StepContext<Services>): Promise<void>;
  saveRecord(ctx: StepContext<Services>): Promise<string>;
  /** Tasks this one needs that a person has stopped. */
  stoppedBefore(ctx: StepContext<Services>): string[];
  tasksOf(runId: string): Promise<{merged: number; stopped: number; open: number}>;
}

const DECISIONS: Record<string, GateDef> = {
  build_it: {label: 'Build it?', asks: 'sponsor', choices: {yes: 'interface', change: 'brief', no: 'stopped'}},
  design_right: {label: 'Is the design right?', asks: 'owners', choices: {yes: 'add_tasks', change: 'interface', no: 'stopped'}},
  merge_it: {label: 'Merge it?', asks: 'colleague', choices: {yes: 'merged', change: 'build', no: 'stopped'}},
  go_live: {label: 'Go live?', asks: 'sponsor', choices: {yes: 'after_deploy', change: 'release_plan', no: 'stopped'}},
  to_answer: {label: 'A question', asks: 'person', choices: {answer: 'write_up', 'not-needed': 'stopped'}},
  check_words: {label: 'Are these the right words?', asks: 'person', choices: {yes: 'save_record', change: 'write_up'}},
  went_wrong: {label: 'A check failed after the deploy. What now?', asks: 'integrator', choices: {'went-back': 'release_plan', keep: 'watching'}},
};

/** Steps done by plain code, without an agent. */
const CODE_STEPS: Record<string, {step: StepDef<Services>; moves: string[]}> = {
  start: {moves: ['brief', 'waiting', 'to_answer', 'write_up', 'summary'], step: {label: 'Take in new work', run: async ({item: {data: d}}) => ({next: d.task ? 'waiting' : d.facts ? 'summary' : d.answer ? 'write_up' : d.asked ? 'to_answer' : 'brief'})}},
  add_tasks: {moves: ['building'], step: {label: 'Put the tasks on the board', run: async (ctx) => {await ctx.services.addTasks(ctx); return {next: 'building'};}}},
  building: {moves: ['release_plan'], step: {label: 'Check that every task is finished', run: async (ctx) => {
    const n = await ctx.services.tasksOf(ctx.run.id);
    if (n.open) throw Error(`${n.open} tasks are still open`);
    if (n.stopped && (await ctx.lastDecision('building.help'))?.choice !== 'without') throw Error(`${n.stopped} of ${n.stopped + n.merged} tasks were stopped. Go on without them?`);
    if (!n.merged) throw Error('No task was merged, so there is nothing to release');
    return {next: 'release_plan'};
  }}},
  save_record: {moves: ['recorded'], step: {label: 'Save it in the decision log', run: async (ctx) => ({next: 'recorded', message: await ctx.services.saveRecord(ctx)})}},
  waiting: {moves: ['tests'], step: {label: 'Start: nothing holds this task up', run: async (ctx) => {
    const gone = ctx.services.stoppedBefore(ctx);
    if (gone.length && (await ctx.lastDecision('waiting.help'))?.choice !== 'without') throw Error(`It needs ${gone.join(', ')}, which was stopped. Go on without it?`);
    return {next: 'tests'};
  }}},
  fix: {moves: ['build'], step: {label: 'Send the problems back to the Builder', run: async (ctx) => {
    const d = ctx.item.data as {fixes?: number; journey?: Journey; review?: Review}, fixes = (d.fixes ?? 0) + 1;
    const toFix = d.journey?.works === false ? d.journey.problems : (d.review?.findings ?? []).map((f) => `${f.file}:${f.line} ${f.problem}. To make it fail: ${f.howToMakeItFail}`);
    if (fixes > FIXES) throw Error(`Still not right after ${FIXES} rounds of fixes: ${toFix.join('; ')}`);
    return {next: 'build', data: {fixes, toFix, journey: null, review: null}};
  }}},
};

export function makeRoute(limits: {minutes: number}): PipelineDef<Services> {
  const steps: PipelineDef<Services>['steps'] = {}, gates: PipelineDef<Services>['gates'] = {...DECISIONS}, transitions: Record<string, string[]> = {};
  // Every step that can fail has its own "help" decision, so a retry comes back to exactly that step.
  const addHelp = (state: string, choices: Record<string, string>) => {gates[state + '.help'] = {label: 'A person takes over', asks: 'owner', choices: {...choices, no: 'stopped'}};};
  for (const [state, s] of Object.entries(AGENT_STEPS)) {
    steps[state] = {agent: s.agent, label: s.label, leaseMs: (2 * limits.minutes + 1) * 60_000, onError: s.optional ? s.next({}) : state + '.help', run: (ctx) => ctx.services.runAgent(state, ctx)};
    const after = {journey: ['review', 'fix'], review: ['merge_it', 'fix'], after_deploy: ['watching', 'went_wrong']}[state] ?? [s.next({})];
    // Back to itself: the stop switch was used while the agent worked.
    transitions[state] = [...after, state, ...(s.optional ? [] : [state + '.help', state + '.question'])];
    if (s.optional) continue;
    gates[state + '.question'] = {label: 'A question', asks: 'person', choices: {answer: state, no: 'stopped'}};
    addHelp(state, state === 'build' ? {again: 'build', 'by-hand': 'journey'} : {again: state});
  }
  for (const [state, {step, moves}] of Object.entries(CODE_STEPS)) {
    steps[state] = {...step, onError: state + '.help'};
    transitions[state] = [...moves, state + '.help'];
    addHelp(state, state === 'building' || state === 'waiting' ? {without: state} : state === 'save_record' ? {again: 'write_up'} : state === 'fix' ? {again: 'build', 'by-hand': 'journey'} : {again: state});
  }
  for (const [state, g] of Object.entries(gates)) transitions[state] = [...new Set(Object.values(g.choices))];
  return definePipeline({name: 'agent-team', label: 'From an idea to a watched release', initial: 'start', terminal: LAST_STATES, failed: 'stopped', steps, gates, transitions});
}
