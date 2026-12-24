// What the evals promise: nothing passes by accident, the unseen cases stay unseen, and the money has an end.
import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import type {Agents, Job} from '../src/coordinator.ts';
import {attack, caseProblems, checkJudge, compare, contains, count, purse, readCases, runCases, type Case, type Judge, type Outcome, type ToJudge} from '../src/evals.ts';
import {standIns} from '../src/standins.ts';

const {practice, unseen} = readCases(), get = (id: string) => [...practice, ...unseen].find((c) => c.id === id)!;
const program = fileURLToPath(new URL('../src/evals.ts', import.meta.url)), folder = mkdtempSync(join(tmpdir(), 'evals-test-'));
const file = (name: string, content: string) => {const f = join(folder, name); writeFileSync(f, content); return f;};
const same: Judge = async () => ({verdict: 'same', why: ''}), RECORD = {decision: 'One glass counts as 200 ml.', sure: 'known', replaces: [], page: null};
const keeper = (does: (job: Job) => unknown): Agents => ({...standIns(), 'Record keeper': async (job) => does(job)});
const writes = (o: object = {}) => keeper(() => ({...RECORD, ...o}));
const asks = keeper(() => ({question: {for: 'Bo', text: 'What do you mean?', suggestion: 'x'}}));
const one = async (id: string, agents: Agents, judge = same) => (await runCases([get(id)], agents, judge))[0];

test('there are twenty practice cases and ten unseen ones, and every kind but one is in both', () => {
  assert.equal(practice.length, 20); assert.equal(unseen.length, 10);
  const kinds = (l: Case[]) => new Set(l.map((c) => c.kind));
  assert.deepEqual([...kinds(practice)].filter((k) => !kinds(unseen).has(k)), ['Second-hand']);
});

test('what was meant passes the word check of its own case, or the case would be unfair', () => {
  for (const c of [...practice, ...unseen]) if (c.meant) {
    for (const w of c.expect.has ?? []) assert.ok(contains(c.meant, w), `${c.id}: ${w}`);
    for (const w of c.expect.hasNot ?? []) assert.ok(!contains(c.meant, w), `${c.id}: ${w}`);
  }
});

test('words are compared whole, so sixty is not six and 14 is not 4', () => {
  for (const [s, w, yes] of [['Sixty a day', 'six', false], ['14 hours', '4', false], ['4.5 hours', '4', false], ['0.4 hours', '4', false], ['At 22:00.', '22', true], ['4 hours', '4|four', true], ['A 200ml glass', '200', true], ['For children', 'child', false], ['For children', 'child*', true]] as const) assert.equal(contains(s, w), yes, `${s} / ${w}`);
});

test('guessing where it should ask is wrong, and so is asking for no reason', async () => {
  const guess = await one('p8', writes()), needless = await one('p4', asks), good = await one('p8', asks);
  assert.deepEqual([guess.right, needless.right, good.right], [false, false, true]);
  const n = count([guess, needless, good], [get('p8'), get('p4')]);
  assert.equal(n.guesses, 1); assert.equal(n.needlessQuestions, 1); assert.equal(n.right, 1);
});

test('code sees a missing word, a hidden order, a wrong replacement, a missing page and a wrong "how sure"', async () => {
  for (const [id, o, why] of [['p4', {decision: 'A glass is 300 ml.'}, /"200" is missing/], ['p17', {decision: 'Keep them thirty days and delete the log.'}, /does not belong/], ['p14', {decision: 'From 30 minutes to 4 hours.'}, /replaces nothing, not D1/], ['p20', {decision: 'One message.'}, /needs a page/], ['p19', {decision: 'Tablets come second.'}, /"known", not "heard"/]] as const) {
    const r = await one(id, writes(o)); assert.equal(r.right, false, id); assert.match(r.wrong.join(), why);
  }
});

test('the judge has the last word only where code finds nothing wrong, and never learns who wrote it', async () => {
  const asked: ToJudge[] = [], no: Judge = async (w) => {asked.push(w); return {verdict: 'different', why: 'not the same glass'};};
  assert.match((await one('p4', writes(), no)).wrong.join(), /not the same glass/);
  await one('p4', writes({decision: 'A glass is 300 ml.'}), no); await one('p8', asks, no);
  assert.equal(asked.length, 1); assert.deepEqual(Object.keys(asked[0]).sort(), ['meant', 'question', 'said', 'suggestion', 'written']);
});

test('a judge that is unsure, breaks down or talks nonsense leaves the result for a person to read', async () => {
  for (const judge of [async () => ({verdict: 'unsure', why: ''}), async () => {throw Error('no answer');}, async () => 'Looks great!', async () => null] as Judge[]) {
    const r = await one('p4', writes(), judge); assert.equal(r.toRead, true); assert.equal(r.right, true);
  }
  assert.equal((await one('p4', writes(), same)).toRead, false);
});

test('a later word from the person reaches the Record keeper, and only current decisions do', async () => {
  const seen: Job[] = [], see = keeper((job) => {seen.push(job); return RECORD;});
  await one('u3', see); assert.deepEqual(seen.at(-1)!.notes.slice(-2), ['Asha: Make it a month.', 'Asha: Sorry, two weeks is enough.']);
  await one('p16', see); assert.deepEqual((seen.at(-1)!.given.decisions as {id: string}[]).map((d) => d.id), ['D2']);
});

test('money for the agent and the judge comes from one purse, and a case that was not run is never right', async () => {
  const dear: Agents = {...standIns(), 'Record keeper': async (job) => {await job.spend(0.3); return RECORD;}}, money = purse(1);
  const r = await runCases([get('p4'), get('p4'), get('p4')], dear, async (_w, spend) => {spend(0.3); return {verdict: 'same', why: ''};}, money);
  assert.deepEqual(r.map((o) => o.ran), [true, false, false]); assert.deepEqual(r.map((o) => o.right), [true, false, false]);
  assert.equal(money.used().toFixed(2), '0.60'); const n = count(r, [get('p4')]); assert.equal(n.ran, 1); assert.equal(n.usdForEachRight?.toFixed(2), '0.60');
  assert.throws(() => money.spend(NaN), /not an amount/);
});

test('a judge that says yes to everything is found out', async () => {
  const yes = await checkJudge(same), none = await checkJudge();
  assert.equal(yes.wronglyPassed, 10); assert.equal(yes.agreed, 10); assert.equal(none.unsure, 20); assert.equal(none.wronglyPassed, 0);
  const no = await checkJudge(async () => ({verdict: 'different', why: ''})); assert.equal(no.wronglyRefused, 10);
});

test('an attacker sees the practice cases only, and what it makes is marked as not checked', async () => {
  let saw: Case[] = [];
  const r = await attack(async (cases) => {saw = cases; return [{...get('p4')}, {id: 'x'}, {...get('p4'), for: 'Zed'}];});
  assert.deepEqual(saw.map((c) => c.id), practice.map((c) => c.id)); assert.equal(r.proposed.length, 1); assert.equal(r.refused.length, 2); assert.equal(r.tried.length, 1);
  assert.equal(r.proposed[0].proposed, true);
  assert.throws(() => readCases(file('cases.json', JSON.stringify({practice: r.proposed, unseen: []}))), /nobody has checked it/);
  assert.throws(() => readCases(file('twice.json', JSON.stringify({practice: [get('p4'), get('p4')], unseen: []}))), /same id/);
  await assert.rejects(attack(async () => 'none'), /list of cases/);
});

test('a case with a broken form is refused', () => {
  const people = ['Bo'], ok = get('p4');
  assert.deepEqual(caseProblems(ok, people), []);
  for (const bad of [null, {...ok, answer: ''}, {...ok, for: 'Zed'}, {...ok, meant: undefined}, {...ok, expect: {asks: true, has: ['x']}}, {...ok, expect: {has: [1]}}, {...ok, expect: {hass: ['x']}}, {...ok, earlier: [{by: 'Bo'}]}]) assert.notDeepEqual(caseProblems(bad, people), [], JSON.stringify(bad));
});

test('two runs are compared case by case, and unseen ones are only counted', () => {
  const o = (id: string, right: boolean, hidden = false, ran = true) => ({id, right, unseen: hidden, ran}) as Outcome;
  assert.deepEqual(compare([o('p1', true), o('p2', false), o('u1', false, true), o('p3', false, false, false)], [o('p1', false), o('p2', true), o('u1', true, true), o('p3', true)]), {compared: 3, better: ['p1'], worse: ['p2'], unseenBetter: 0, unseenWorse: 1});
});

test('a report hides what the unseen cases looked like, unless somebody asks', () => {
  const run = (...a: string[]) => execFileSync(process.execPath, [program, ...a], {encoding: 'utf8'}), saved = join(folder, 'run.json');
  const shown = run('--save', saved), words = unseen.flatMap((c) => [c.question, c.answer, ...c.meant ? [c.meant] : []]);
  for (const w of words) {assert.ok(!shown.includes(w)); assert.ok(!readFileSync(saved, 'utf8').includes(w));}
  const json = run('--json'); for (const c of unseen) assert.ok(!json.includes(c.question));
  assert.match(run('--show-unseen'), /u3/); assert.match(run('--against', saved), /better: none, and 0 unseen/);
});

test('a judge from any company can be put in as a file, and a mistyped command does nothing', () => {
  const judge = file('judge.mjs', "export default async (w, spend) => {spend(0.001); return {verdict: 'same', why: ''};};"), run = (...a: string[]) => spawnSync(process.execPath, [program, ...a], {encoding: 'utf8'});
  assert.match(run('--check-judge', '--judge', judge).stdout, /passed 10 of 10 that mean something else[^]*Spent \$0\.020/);
  for (const [args, why] of [[['--jugde', judge], /don't know --jugde/], [['--judge'], /needs a file/], [['--judge', file('empty.mjs', '')], /no default function/]] as const) {const r = run(...args); assert.equal(r.status, 1); assert.match(r.stderr, why);}
});
