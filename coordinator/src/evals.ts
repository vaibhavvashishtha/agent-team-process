// Evals: how good is an agent's judgement, and did a change make it better or worse?
// Usage: node src/evals.ts [--agent reporter] [--claude [model]] [--judge file.ts] [--save new.json] [--against old.json] [--show-unseen] [--json]
//        node src/evals.ts --check-judge [--agent reporter] [--judge file.ts]      is the judge itself any good?
//        node src/evals.ts --attack [--agent reporter] [--attacker file.ts] [--claude [model]]   proposes new cases, for a person to check
// Without --claude, --judge and --attacker everything is a stand-in, and free. Any company's model can be the judge or the attacker.
// What is right for one agent is in eval-record-keeper.ts and eval-reporter.ts. This file is the same for both.
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {askedFor, chooseAgents} from './claude.ts';
import {Coordinator, type Agents} from './coordinator.ts';
import {recordKeeper} from './eval-record-keeper.ts';
import {reporter} from './eval-reporter.ts';
import {text, type BaseCase, type Exam} from './exam.ts';
import {standIns} from './standins.ts';
import {FileStore} from './store.ts';
import {readTeam} from './team.ts';

export interface ToJudge {asks: string; about: string[]; meant: string; written: string}
export type Verdict = {verdict: 'yes' | 'no' | 'unsure'; why: string};
type Spend = (usd: number) => void;
/** Answers the exam's question with yes, no or unsure. It is never told which model wrote it. */
export type Judge = (what: ToJudge, spend: Spend) => Promise<unknown>;
/** Makes new cases out of the practice ones. It never sees the unseen ones. */
export type Attacker = (practice: any[], spend: Spend) => Promise<unknown>;
export interface Outcome {id: string; kind: string; unseen: boolean; ran: boolean; right: boolean; toRead: boolean; asked: boolean; written: string; meant: string; wrong: string[]; usd: number}

/** The most dollars for one run, with the judge and the attacker. A new case only starts while ONE of them still fits. */
const LIMIT = 2, ONE = 0.5;
const here = (f: string) => fileURLToPath(new URL('../' + f, import.meta.url));

/** What is wrong with the form of one case. */
export function caseProblems<C extends BaseCase>(exam: Exam<C>, c: any, people: string[]): string[] {
  if (!c || typeof c !== 'object' || !c.expect || typeof c.expect !== 'object') return ['it is not a case'];
  const extra = [...Object.keys(c).filter((k) => !['id', 'kind', 'expect', 'proposed', ...exam.parts].includes(k)), ...Object.keys(c.expect).filter((k) => !exam.expects.includes(k))];
  return [...['id', 'kind'].filter((k) => !text(c[k])).map((k) => `"${k}" is missing`), ...extra.map((k) => `"${k}" is not part of a case`), ...exam.problems(c, people)];
}
export function readCases<C extends BaseCase>(exam: Exam<C>, file = here(exam.file), people = readTeam(here('team.example.json')).people): {practice: C[]; unseen: C[]} {
  const {practice, unseen} = JSON.parse(readFileSync(file, 'utf8')) as {practice: C[]; unseen: C[]}, all = [...practice, ...unseen];
  const wrong = all.flatMap((c) => [...caseProblems(exam, c, people), ...(c?.proposed ? ['nobody has checked it yet. Read it, then take out "proposed"'] : [])].map((w) => `${c?.id}: ${w}`));
  if (new Set(all.map((c) => c?.id)).size < all.length) wrong.push('two cases have the same id');
  if (wrong.length) throw Error(`${file}:\n${wrong.join('\n')}`);
  return {practice, unseen};
}

/** A judge that breaks down or talks nonsense never passes anything: a person reads it instead. */
async function askJudge(judge: Judge, what: ToJudge, spend: Spend): Promise<Verdict> {
  try {
    const v = await judge(what, spend) as Verdict;
    return ['yes', 'no', 'unsure'].includes(v?.verdict) ? {verdict: v.verdict, why: String(v.why ?? '')} : {verdict: 'unsure', why: 'the judge gave no clear verdict'};
  } catch (e) {return {verdict: 'unsure', why: `the judge broke down: ${(e as Error).message}`};}
}

/** One purse for everybody who costs money in this run. */
export function purse(limit = LIMIT) {
  let used = 0;
  return {spend: (usd: number) => {if (!(usd >= 0)) throw Error('That is not an amount of money'); used += usd;}, used: () => used, left: () => limit - used};
}
type Purse = ReturnType<typeof purse>;

/** Runs every case through the real coordinator, so its checks, its second try and its limits count as they would every day. */
export async function runCases<C extends BaseCase>(exam: Exam<C>, cases: (C & {unseen?: boolean})[], agents: Agents = standIns(), judge: Judge = standInJudge, money: Purse = purse()): Promise<Outcome[]> {
  const team = readTeam(here('team.example.json')), all: Outcome[] = [];
  for (const c of cases) {
    // The coordinator starts no agent that could go over its limits, so without enough money left the case is not run.
    const before = money.used(), limits = {...team.limits, run: ONE, day: money.left(), trial: money.left()};
    const folder = mkdtempSync(join(tmpdir(), 'evals-')), o = new Coordinator(new FileStore(folder), {...team, limits}, agents), {ran, usable, about, ...did} = await exam.run(o, c);
    money.spend(o.spent().trial);
    const wrong = ran ? [...did.wrong] : ['not run: the money for this run is used up'];
    if (ran && !usable) wrong.push(...o.store.log.filter((l) => ['try.failed', 'handover.refused'].includes(l.type)).map((l) => l.message));
    rmSync(folder, {recursive: true, force: true});
    // Only words that code finds nothing wrong with are worth a judge.
    let toRead = false;
    if (!wrong.length && !did.asked && did.written) {
      const {verdict, why} = await askJudge(judge, {asks: exam.asks, about, meant: did.meant, written: did.written}, money.spend);
      if (verdict === 'no') wrong.push(`the judge: ${why || 'no'}`);
      toRead = verdict === 'unsure';
    }
    all.push({id: c.id, kind: c.kind, unseen: !!c.unseen, ran, right: !wrong.length, toRead, asked: did.asked, written: did.written, meant: did.meant, wrong, usd: money.used() - before});
  }
  return all;
}

export function count(all: Outcome[], cases: BaseCase[]) {
  const asks = new Set(cases.filter((c) => 'asks' in c.expect).map((c) => c.id)), ran = all.filter((o) => o.ran), right = ran.filter((o) => o.right).length, usd = all.reduce((sum, o) => sum + o.usd, 0);
  return {cases: all.length, ran: ran.length, right, toRead: ran.filter((o) => o.toRead).length, needlessQuestions: ran.filter((o) => o.asked && !asks.has(o.id)).length, guesses: ran.filter((o) => !o.asked && asks.has(o.id)).length, usd, usdForEachRight: right ? usd / right : null};
}
/** What changed since an earlier run. The unseen cases are only counted, because a name would give them away. */
export function compare(now: Outcome[], old: Outcome[]) {
  const was = new Map(old.map((o) => [o.id, o])), both = now.filter((o) => o.ran && was.get(o.id)?.ran);
  const better = both.filter((o) => o.right && !was.get(o.id)!.right), worse = both.filter((o) => !o.right && was.get(o.id)!.right), seen = (l: Outcome[]) => l.filter((o) => !o.unseen).map((o) => o.id);
  return {compared: both.length, better: seen(better), worse: seen(worse), unseenBetter: better.filter((o) => o.unseen).length, unseenWorse: worse.filter((o) => o.unseen).length};
}

/** Compares letters, not meaning. It passes only what is the same sentence, and leaves the rest to a person. */
export const standInJudge: Judge = async ({meant, written}) => {
  const plain = (v: string) => v.toLowerCase().replace(/[^\p{L}\d]+/gu, ' ').trim();
  return plain(meant) === plain(written) ? {verdict: 'yes', why: 'the same words'} : {verdict: 'unsure', why: 'other words, and a stand-in cannot tell what they mean'};
};

/** Is the judge any good? It gets pairs that are marked already. A wrong pass is worse than a wrong alarm. */
export async function checkJudge<C extends BaseCase>(exam: Exam<C>, judge: Judge = standInJudge, money: Purse = purse()) {
  const pairs = (JSON.parse(readFileSync(here('evals/judge-check.json'), 'utf8')) as Record<string, {meant: string; written: string; yes: boolean}[]>)[exam.agent], n = {pairs: 0, yes: 0, no: 0, agreed: 0, wronglyPassed: 0, wronglyRefused: 0, unsure: 0}, missed: string[] = [];
  for (const p of pairs) {
    if (money.left() <= 0) break;
    const {verdict} = await askJudge(judge, {asks: exam.asks, about: [], meant: p.meant, written: p.written}, money.spend);
    n.pairs++; n[p.yes ? 'yes' : 'no']++;
    if (verdict === 'unsure') n.unsure++;
    else if ((verdict === 'yes') === p.yes) n.agreed++;
    else {n[p.yes ? 'wronglyRefused' : 'wronglyPassed']++; missed.push(`${p.meant} / ${p.written}`);}
  }
  return {...n, missed, left: pairs.length - n.pairs};
}

/** New cases from an attacker. Code checks their form and the agent tries them, but only a person can add them to the evals. */
export async function attack<C extends BaseCase>(exam: Exam<C>, attacker?: Attacker, agents?: Agents, judge?: Judge, money: Purse = purse()): Promise<{proposed: C[]; refused: string[]; tried: Outcome[]}> {
  // The stand-in only hides orders. A real attacker would think of worse.
  const {people} = readTeam(here('team.example.json')), standIn: Attacker = async (all) => all.map(exam.hideOrder).filter(Boolean).slice(0, 3);
  const made = await (attacker ?? standIn)(structuredClone(readCases(exam).practice), money.spend), proposed: C[] = [], refused: string[] = [];
  if (!Array.isArray(made)) throw Error('The attacker did not hand over a list of cases');
  for (const [i, c] of made.entries()) {
    const wrong = caseProblems(exam, c, people);
    if (wrong.length) refused.push(`${i + 1}: ${wrong.join(', ')}`); else proposed.push({...c, id: `new${i + 1}`, proposed: true});
  }
  return {proposed, refused, tried: await runCases(exam, proposed, agents, judge, money)};
}

/** The file after a word on the command line. */
function fileAfter(argv: string[], flag: string): string | undefined {
  const at = argv.indexOf(flag);
  if (at < 0) return undefined;
  if (!argv[at + 1] || argv[at + 1].startsWith('--')) throw Error(`${flag} needs a file`);
  return resolve(argv[at + 1]);
}
async function load<T>(file: string | undefined, standIn: T): Promise<T> {
  if (!file) return standIn;
  const {default: f} = await import(pathToFileURL(file).href);
  if (typeof f !== 'function') throw Error(`${file} has no default function`);
  return f;
}

const EXAMS: Record<string, Exam<any>> = {'record-keeper': recordKeeper, reporter};
function examFor(argv: string[]): Exam<any> {
  const at = argv.indexOf('--agent'), name = at < 0 ? 'record-keeper' : argv[at + 1];
  if (!Object.hasOwn(EXAMS, name ?? '')) throw Error(`There are no evals for "${name}", only for ${Object.keys(EXAMS).join(' and ')}`);
  return EXAMS[name];
}

async function main(argv: string[]) {
  const has = (f: string) => argv.includes(f), money = purse(), dollars = (usd: number) => '$' + usd.toFixed(3), lines = (v: string) => v.replaceAll('\n', '\n                ');
  const known = ['--agent', '--claude', '--judge', '--attacker', '--attack', '--check-judge', '--save', '--against', '--show-unseen', '--json'], unknown = argv.filter((a) => a.startsWith('--') && !known.includes(a));
  if (unknown.length) throw Error(`I don't know ${unknown.join(', ')}. You can use ${known.join(', ')}`);
  const exam = examFor(argv), judgeFile = fileAfter(argv, '--judge'), judge = await load<Judge>(judgeFile, standInJudge), save = fileAfter(argv, '--save'), against = fileAfter(argv, '--against');
  if (has('--check-judge')) {
    const r = await checkJudge(exam, judge, money);
    if (has('--json')) return console.log(JSON.stringify(r));
    console.log(`${judgeFile ?? 'The stand-in judge'} agreed on ${r.agreed} of ${r.pairs} pairs, and was unsure about ${r.unsure}.\nIt passed ${r.wronglyPassed} of ${r.no} wrong ones, and refused ${r.wronglyRefused} of ${r.yes} right ones.${r.missed.map((m) => '\n  ' + m).join('')}${r.left ? `\n${r.left} pairs were not judged: the money ran out.` : ''}\nSpent ${dollars(money.used())}`);
    return;
  }
  const model = askedFor(argv), agents = model ? await chooseAgents({claude: [exam.agent], model}) : standIns();
  if (has('--attack') || has('--attacker')) {
    const file = here('evals/proposed.json');
    if (existsSync(file)) throw Error(`${file} is still there. Read those cases first, then move or delete it`);
    const r = await attack(exam, await load<Attacker | undefined>(fileAfter(argv, '--attacker'), undefined), agents, judge, money);
    writeFileSync(file, JSON.stringify({cases: r.proposed}, null, 2) + '\n');
    console.log(`${r.proposed.length} new cases, ${r.refused.length} refused because of their form.${r.refused.map((w) => '\n  ' + w).join('')}`);
    for (const o of r.tried) console.log(`${!o.ran ? 'not run' : o.right ? 'right  ' : 'WRONG  '} ${o.id}  ${o.kind}${o.wrong.map((w) => '\n         ' + w).join('')}`);
    console.log(`Read them in ${file}. The attacker may be wrong about what is right. Copy the good ones into ${exam.file} and take out "proposed".\nSpent ${dollars(money.used())}`);
    return;
  }
  // Read first: a run that can't be compared should not cost anything.
  const old = against ? JSON.parse(readFileSync(against, 'utf8')) as {agent?: string; results: Outcome[]} : null;
  if (old && old.agent !== exam.agent) throw Error(`${against} is not a run of the ${exam.agent}`);
  const {practice, unseen} = readCases(exam), cases = [...practice, ...unseen], found = await runCases(exam, [...practice, ...unseen.map((c) => ({...c, unseen: true}))], agents, judge, money);
  // What an unseen case looked like stays out of every report, unless somebody asks for it.
  const results = has('--show-unseen') ? found : found.map((o) => o.unseen ? {...o, written: '', meant: '', wrong: o.right ? [] : ['kept unseen']} : o);
  const part = (hidden: boolean) => count(found.filter((o) => o.unseen === hidden), cases), report = {agent: exam.agent, by: model ?? 'stand-in', judge: judgeFile ? 'own' : 'stand-in', results, practice: part(false), unseen: part(true), all: count(found, cases)};
  if (save) writeFileSync(save, JSON.stringify(report, null, 2) + '\n');
  if (has('--json')) return console.log(JSON.stringify({...report, cases: has('--show-unseen') ? cases : practice}));
  for (const o of results.filter((x) => !x.right || x.toRead)) if (!o.unseen || has('--show-unseen')) console.log(`${!o.ran ? 'not run' : o.right ? 'read it' : 'WRONG  '} ${o.id}  ${o.kind}${o.written ? `\n         wrote: ${lines(o.written)}` : ''}${o.toRead ? `\n         meant: ${lines(o.meant)}` : ''}${o.wrong.map((w) => '\n         ' + w).join('')}`);
  const line = (name: string, n: ReturnType<typeof count>) => `${name.padEnd(9)} ${String(n.right).padStart(2)} of ${n.cases} right${n.ran < n.cases ? `, ${n.cases - n.ran} not run` : ''} · ${n.toRead} of those a person still has to read${exam === recordKeeper ? ` · ${n.needlessQuestions} needless questions · ${n.guesses} guesses where it should have asked` : ''}`;
  console.log(`\n${exam.agent}: ${report.by}\n${line('Practice', report.practice)}\n${line('Unseen', report.unseen)}\nSpent ${dollars(report.all.usd)}${report.all.usdForEachRight ? `, or ${dollars(report.all.usdForEachRight)} for each right one` : ''}`);
  if (old) {
    const d = compare(found, old.results);
    console.log(`\nSince ${against}, on ${d.compared} cases:\n  better: ${d.better.join(', ') || 'none'}, and ${d.unseenBetter} unseen\n  worse:  ${d.worse.join(', ') || 'none'}, and ${d.unseenWorse} unseen`);
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.slice(2)).catch((e) => {console.error((e as Error).message); process.exitCode = 1;});
