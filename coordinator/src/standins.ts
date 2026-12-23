// Stand-in agents: no AI, no cost, no network. Each hands over a small, correct result. A script can make any step misbehave.
import {setTimeout as wait} from 'node:timers/promises';
import type {Agent, Agents, Job} from './coordinator.ts';
import type {Task, Tests} from './checks.ts';
import type {Facts} from './morning.ts';
import type {Asked} from './team.ts';

/** What a step does instead of its normal work, one entry for each time it runs. After the last one it works normally. */
export type Script = Record<string, ((job: Job) => unknown)[]>;

/** Follows simple rules: it keeps the first sentence, and asks when the answer sounds unsure. It doesn't understand anything. */
function writeDown({given, notes}: Job) {
  const asked = given.asked as Asked, said = notes.length ? notes.at(-1)!.replace(/^[^:]+: /, '') : (given.answer as {text: string}).text;
  if (/\b(not sure|maybe|depends)\b/i.test(said)) return {question: {for: asked.for, text: `What exactly do you decide? ${asked.text}`, suggestion: asked.suggestion}};
  const replaces = [...said.matchAll(/\binstead of (D\d+)/gi)].map((m) => m[1]), first = said.split(/(?<=[.!?])\s/)[0].replace(/,? instead of D\d+/gi, '');
  return {decision: /as suggested/i.test(said) ? asked.suggestion : first, sure: 'known', replaces, page: /\bjoin\b/i.test(asked.text) ? {why: 'It changes how two parts join', options: [asked.suggestion, first], result: 'Both owners build to this'} : null};
}

const good: Record<string, (job: Job) => unknown> = {
  write_up: writeDown,
  summary: ({given}) => ({points: (given.facts as Facts).flags.slice(0, 3).map((f) => ({flag: f.id, text: `${f.who}: ${f.what}`.slice(0, 160)}))}),
  brief: ({given, notes}) => ({who: 'People who forget to drink water', why: String(given.idea), leftOut: ['Sounds, and anything outside the app', ...notes].join('. ')}),
  journeys: () => ({journeys: [{does: 'Chooses to be reminded every hour', feels: 'Looked after, not nagged', whenItFails: 'The screen says that reminders are off, and why'}]}),
  interface: () => ({modules: [{name: 'reminders', takes: 'How often to remind', gives: 'A reminder that is due'}, {name: 'screens', takes: 'A reminder that is due', gives: 'How often to remind'}]}),
  specification: () => ({how: 'A timer in "reminders" tells "screens" when a reminder is due', goodExamples: ['Every hour: due at 10:00 and at 11:00'], badExamples: ['Every 0 minutes is refused']}),
  tasks: () => ({tasks: [
    {id: 'T1', title: 'The timer', module: 'reminders', owner: 'Bo', due: '2027-01-05', days: 1, doneWhen: 'A reminder is due after the chosen time', dependsOn: []},
    {id: 'T2', title: 'The reminder on screen', module: 'screens', owner: 'Asha', due: '2027-01-06', days: 1, doneWhen: 'A person sees the reminder when it is due', dependsOn: ['T1']}]}),
  tests: ({given}) => {const t = given.task as Task; return {tests: [{name: t.doneWhen, file: `test/${t.module}/${t.id}.test.ts`, proves: t.doneWhen}]};},
  build: ({given}) => {const t = given.task as Task; return {branch: `task/${t.id}`, files: [`src/${t.module}/${t.id}.ts`], changedLines: 40 + (given.tests as Tests).tests.length, notes: 'Kept it small'};},
  journey: () => ({works: true, screenshots: ['reminder.png'], problems: []}),
  review: () => ({ranTheChange: true, findings: []}),
  release_plan: () => ({notes: 'Reminders to drink water', steps: ['Put the new version live'], howToGoBack: ['Put the last version live again'], checksAfter: ['The app opens', 'A reminder appears']}),
  after_deploy: ({given}) => ({results: (given.release_plan as {checksAfter: string[]}).checksAfter.map((check) => ({check, ok: true}))}),
  watching: () => ({problems: []}),
};

/** Keeps every job it was given, so a test can see exactly what an agent saw. */
export function standIns(script: Script = {}, seen: Job[] = []): Agents {
  const left = copy(script);
  const agent: Agent = async (job) => {seen.push(job); return (left[job.step]?.shift() ?? good[job.step])(job);};
  return {Planner: agent, Tester: agent, Builder: agent, Reviewer: agent, Releaser: agent, 'Record keeper': agent, Reporter: agent};
}
const copy = (s: Script): Script => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, [...v]]));

export const ask = (who: string, text: string, suggestion: string) => () => ({question: {for: who, text, suggestion}});
export const finds = (problem: string) => ({given}: Job) => ({ranTheChange: true, findings: [{file: (given.files as string[])[0] ?? 'src/', line: 3, problem, howToMakeItFail: 'Choose every 0 minutes'}]});
export const crash = () => {throw Error('The agent broke down');};
export const hang = async ({signal}: Job) => {await wait(60_000, null, {signal});};
/** Ignores the signal, as a badly behaved agent would. */
export const deaf = () => new Promise(() => {});
export const costs = (usd: number, step: string) => async (job: Job) => {await job.spend(usd); return good[step](job);};
