// The fixed form of every handover, and plain checks that it is complete and inside its limits.
import type {Team} from './team.ts';
import {isCurrent, type Decision} from './records.ts';
import type {Facts} from './morning.ts';

export interface Brief {who: string; why: string; leftOut: string}
export interface Journeys {journeys: {does: string; feels: string; whenItFails: string}[]}
export interface Interface {modules: {name: string; takes: string; gives: string}[]}
export interface Specification {how: string; goodExamples: string[]; badExamples: string[]}
export interface Task {id: string; title: string; module: string; owner: string; due: string; days: number; doneWhen: string; dependsOn: string[]}
export interface Tasks {tasks: Task[]}
export interface Tests {tests: {name: string; file: string; proves: string}[]}
export interface Build {branch: string; files: string[]; changedLines: number; notes: string}
export interface Journey {works: boolean; screenshots: string[]; problems: string[]}
export interface Finding {file: string; line: number; problem: string; howToMakeItFail: string}
export interface Review {ranTheChange: boolean; findings: Finding[]}
export interface ReleasePlan {notes: string; steps: string[]; howToGoBack: string[]; checksAfter: string[]}
export interface AfterDeploy {results: {check: string; ok: boolean}[]}
export interface Watching {problems: string[]}

type Bag = Record<string, any>;
const text = (v: unknown) => typeof v === 'string' && v.trim().length > 0;
const list = (v: unknown): any[] => Array.isArray(v) ? v : [];
/** One line for each field that is missing or empty. */
const need = (o: any, where: string, ...keys: string[]) => keys.filter((k) => !text(o?.[k])).map((k) => `${where}: "${k}" is missing`);
const some = (v: unknown, what: string) => list(v).length ? [] : [`there are no ${what}`];
export const realDate = (d: string) => /^\d{4}-\d\d-\d\d$/.test(d) && !Number.isNaN(Date.parse(d)) && new Date(d + 'T00:00:00Z').toISOString().startsWith(d);
const inside = (file: unknown, folders: string[]) => typeof file === 'string' && !file.split('/').includes('..') && folders.some((f) => file.startsWith(f));

/** Tasks that wait for each other in a circle would never start. */
function circle(tasks: Task[]): string[] {
  const left = new Map(tasks.map((t) => [t.id, new Set(list(t.dependsOn))]));
  for (let moved = true; moved;) {
    moved = false;
    for (const [id, waits] of left) if (![...waits].some((w) => left.has(w))) {left.delete(id); moved = true;}
  }
  return left.size ? [`these tasks wait for each other: ${[...left.keys()].join(', ')}`] : [];
}

function tasks(out: any, team: Team, data: Bag): string[] {
  const all = list(out?.tasks) as Task[], ids = all.map((t) => t.id), agreed = list(data.interface?.modules).map((m) => m.name);
  return [...some(all, 'tasks'), ...(new Set(ids).size < ids.length ? ['two tasks have the same id'] : []), ...circle(all), ...all.flatMap((t) => {
    const where = `task ${t.id}`, wrong = need(t, where, 'id', 'title', 'module', 'owner', 'due', 'doneWhen');
    if (text(t.module) && !agreed.includes(t.module)) wrong.push(`${where}: "${t.module}" is not in the agreed interface`);
    else if (team.modules[t.module] && t.owner !== team.modules[t.module].owner) wrong.push(`${where}: the owner of ${t.module} is ${team.modules[t.module].owner}`);
    if (!(t.days > 0 && t.days <= 2)) wrong.push(`${where}: it must take two days or less`);
    if (text(t.due) && !realDate(t.due)) wrong.push(`${where}: "${t.due}" is not a date`);
    for (const d of list(t.dependsOn)) if (!ids.includes(d)) wrong.push(`${where}: it waits for "${d}", which does not exist`);
    return wrong;
  })];
}

/** The Record keeper may hand over these fields and nothing else, whatever an answer told it to do. */
function writeUp(o: any, data: Bag): string[] {
  const now = (data.decisions as Decision[]).filter(isCurrent).map((d) => d.id), other = Object.keys(o).filter((k) => !['decision', 'sure', 'replaces', 'page'].includes(k));
  return [...need(o, 'the decision', 'decision'), ...(other.length ? [`it also hands over ${other.join(', ')}, which has no place here`] : []),
    ...(o.decision?.length > 300 ? ['the decision is longer than 300 letters'] : []),
    ...(/\bas (you )?suggested\b/i.test(o.decision ?? '') ? ['the decision has to make sense without the question, so "as suggested" is not enough'] : []),
    ...(['known', 'inferred', 'heard'].includes(o.sure) ? [] : ['it does not say whether this is known, inferred or heard']),
    ...(Array.isArray(o.replaces) ? o.replaces.filter((id: string) => !now.includes(id)).map((id: string) => `${id} is not a current decision`) : ['there is no list of decisions it replaces']),
    ...(o.page === null ? [] : [...need(o.page, 'the page', 'why', 'result'), ...some(o.page?.options, 'options on the page')])];
}
/** Every point stands on a flag, names its person and adds no number of its own. */
function summary(o: any, facts: Facts): string[] {
  const points = list(o?.points), used = points.map((p) => p?.flag);
  return [...(Array.isArray(o?.points) ? [] : ['there is no list of points']), ...(points.length > 3 ? ['there are more than three points'] : []), ...(new Set(used).size < used.length ? ['two points are about the same flag'] : []),
    ...(facts.flags.length && !points.length ? ['there are flags, but no points'] : []),
    ...points.flatMap((p) => {
      const f = facts.flags.find((x) => x.id === p?.flag);
      if (!f) return [`"${p?.flag}" is not one of the flags`];
      if (!text(p.text) || p.text.length > 160) return [`${f.id}: the text is missing or longer than 160 letters`];
      const known: string[] = `${f.who} ${f.what}`.match(/\d+/g) ?? [], made = (p.text.match(/\d+/g) ?? []).filter((n: string) => !known.includes(n));
      return [...(p.text.includes(f.who) ? [] : [`${f.id}: it does not name ${f.who}`]), ...(made.length ? [`${f.id}: ${made.join(', ')} is not in the facts`] : [])];
    })];
}

const CHECKS: Record<string, (out: any, team: Team, data: Bag) => string[]> = {
  brief: (o) => need(o, 'the brief', 'who', 'why', 'leftOut'),
  journeys: (o) => [...some(o?.journeys, 'journeys'), ...list(o?.journeys).flatMap((j, i) => need(j, `journey ${i + 1}`, 'does', 'feels', 'whenItFails'))],
  interface: (o, team) => [...some(o?.modules, 'modules'), ...list(o?.modules).flatMap((m) => [...need(m, `module ${m?.name}`, 'name', 'takes', 'gives'), ...(Object.hasOwn(team.modules, m?.name) ? [] : [`"${m?.name}" is not one of the team's modules`])])],
  specification: (o) => [...need(o, 'the specification', 'how'), ...some(o?.goodExamples, 'good examples'), ...some(o?.badExamples, 'bad examples')],
  tasks,
  tests: (o, team, data) => [...some(o?.tests, 'tests'), ...list(o?.tests).flatMap((t) => [...need(t, `test ${t?.name}`, 'name', 'file', 'proves'),
    ...(inside(t?.file, team.modules[data.task.module].tests) ? [] : [`${t?.file} is outside the test folders of ${data.task.module}`])])],
  build: (o, team, data) => [...need(o, 'the build', 'branch', 'notes'), ...some(o?.files, 'changed files'),
    ...list(o?.files).filter((f) => !inside(f, team.modules[data.task.module].folders)).map((f) => `${f} is outside the folders of ${data.task.module}`),
    ...(o?.changedLines > 0 && o.changedLines <= team.limits.changedLines ? [] : [`${o?.changedLines} changed lines; the limit is ${team.limits.changedLines}`])],
  journey: (o) => typeof o?.works !== 'boolean' ? ['it does not say whether the journey works'] : o.works ? some(o.screenshots, 'screenshots') : some(o.problems, 'problems named'),
  review: (o) => [...(o?.ranTheChange === true ? [] : ['the reviewer did not run the change']), ...(Array.isArray(o?.findings) ? [] : ['there is no list of findings']),
    ...list(o?.findings).flatMap((f, i) => [...need(f, `finding ${i + 1}`, 'file', 'problem', 'howToMakeItFail'), ...(f?.line > 0 ? [] : [`finding ${i + 1}: there is no line`])])],
  release_plan: (o) => [...need(o, 'the release plan', 'notes'), ...some(o?.steps, 'steps'), ...some(o?.howToGoBack, 'steps to go back'), ...some(o?.checksAfter, 'checks for after the deploy')],
  // Every planned check has to be reported, so a skipped one can't pass quietly.
  after_deploy: (o, _team, data) => list(data.release_plan?.checksAfter).filter((c) => !list(o?.results).some((r) => r?.check === c && typeof r.ok === 'boolean')).map((c) => `no result for "${c}"`),
  write_up: (o, _team, data) => writeUp(o, data),
  summary: (o, _team, data) => summary(o, data.facts),
  watching: (o) => Array.isArray(o?.problems) ? [] : ['there is no list of problems'],
};

/** What is wrong with a handover. An empty list means it may move on. */
export function problems(step: string, out: unknown, team: Team, data: Bag): string[] {
  if (!CHECKS[step]) throw Error(`No check for "${step}"`);
  if (!out || typeof out !== 'object') return ['nothing was handed over'];
  return CHECKS[step](out, team, data);
}
