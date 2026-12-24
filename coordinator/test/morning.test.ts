// What the morning page promises: every problem with one name, no secrets, and a page even when the Reporter fails.
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {Coordinator, type Job} from '../src/coordinator.ts';
import type {Facts} from '../src/morning.ts';
import {costs, crash, deaf, standIns, type Script} from '../src/standins.ts';
import {FileStore} from '../src/store.ts';
import {readTeam, type Limits} from '../src/team.ts';

const example = readTeam(fileURLToPath(new URL('../team.example.json', import.meta.url))), HOUR = 3_600_000;
function set(script: Script = {}, limits: Partial<Limits> = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'morning-test-')), seen: Job[] = [];
  return {folder, seen, c: new Coordinator(new FileStore(folder), {...example, limits: {...example.limits, ...limits}}, standIns(script, seen))};
}
const day = (t: number) => new Date(t).toLocaleDateString('en-CA');
/** One of everything that can go wrong, seen from 30 hours later. */
async function trouble(script: Script = {}, limits: Partial<Limits> = {}) {
  const s = set({tasks: [() => ({tasks: [{id: 'T1', title: 'The timer', module: 'reminders', owner: 'Bo', due: day(Date.now()), days: 1, doneWhen: 'It works', dependsOn: []}]})], ...script}, limits), {c} = s;
  await c.addIdea('Remind people'); await c.work(); await c.decide('idea-1', 'Sam', 'yes'); await c.work();
  for (const by of ['Bo', 'Lena']) await c.decide('idea-1', by, 'yes').catch(() => {});
  await c.decide('idea-1', 'Asha', 'yes'); await c.work();
  await c.ask({for: 'Asha', text: 'Which colour?', suggestion: 'Blue', due: day(Date.now()), holdsUp: ['idea-1']}, 'Bo');
  const q = await c.ask({for: 'Bo', text: 'Which sound? <script>alert(1)</script>', suggestion: 'None', due: '2030-01-01'}, 'Asha');
  await c.decide(q, 'Bo', 'answer', 'A secret bell.'); await c.work();
  return {...s, later: Date.now() + 30 * HOUR};
}

test('every problem is on the page once, with the person who can solve it', async () => {
  const {c, later} = await trouble(), {facts} = await c.morning(later), has = (who: string, what: RegExp) => assert.equal(facts.flags.filter((f) => f.who === who && what.test(f.what)).length, 1, `${who} ${what}`);
  has('Bo', /T1\) was due/); has('Ivan', /T1\) has waited 30 hours for an answer to "Merge it\?"/); has('Asha', /q-1\) should have been answered.*holds up idea-1/); has('Bo', /q-2\) was answered 30 hours ago/);
  assert.equal(facts.flags.length, 4);
  assert.equal((await c.morning(Date.now() + 5 * HOUR)).facts.flags.some((f) => /Merge it/.test(f.what)), true, 'a merge is late after 4 hours');
});

test('the page shows no answers, and what people type cannot run', async () => {
  const {c, seen, later} = await trouble(), {html} = await c.morning(later);
  assert.ok(!html.includes('secret bell') && !html.includes('<script')); assert.match(html, /Which sound\?/);
  assert.ok(!JSON.stringify(seen.find((j) => j.step === 'summary')!.given).includes('secret bell'), 'the Reporter does not see answers either');
});

test('stuck work is for its owner, not for whoever could also help', async () => {
  const {c} = await trouble({tests: [crash, crash]}), {facts} = await c.morning();
  assert.deepEqual(facts.flags.map((f) => f.who), ['Bo']); assert.match(facts.flags[0].what, /stuck/);
});

test('a stuck, waiting or late task says which tasks it holds up, in the same idea only', async () => {
  const task = (id: string, dependsOn: string[] = []) => ({id, title: id, module: 'reminders', owner: 'Bo', due: day(Date.now()), days: 1, doneWhen: 'It works', dependsOn});
  const {c} = set({tasks: [() => ({tasks: [task('T1'), task('T2', ['T1']), task('T3', ['T1']), task('T4', ['T2'])]}), () => ({tasks: [task('T1')]})], tests: [crash, crash]});
  for (const idea of ['idea-1', 'idea-2']) {
    await c.addIdea('Remind people'); await c.work(); await c.decide(idea, 'Sam', 'yes'); await c.work();
    for (const by of ['Bo', 'Lena', 'Asha']) await c.decide(idea, by, 'yes').catch(() => {});
    await c.work();
  }
  const all = (await c.morning(Date.now() + 30 * HOUR)).facts.flags.map((f) => f.what);
  const of = (key: string, what: RegExp) => all.find((w) => w.includes(`(${key})`) && what.test(w))!;
  for (const what of [/stuck/, /was due/]) assert.match(of('idea-1/T1', what), /\. It holds up idea-1\/T2, idea-1\/T3$/);
  assert.match(of('idea-1/T2', /was due/), /holds up idea-1\/T4$/); assert.ok(!of('idea-1/T4', /was due/).includes('holds up'));
  for (const what of [/waited/, /was due/]) assert.ok(!of('idea-2/T1', what).includes('holds up'), 'the other idea has a T1 too');
});

test('when nothing is wrong the page says so', async () => {
  const {c} = set(), {html, facts} = await c.morning();
  assert.equal(facts.flags.length, 0); assert.match(html, /Nothing needs attention/);
});

test('a source that cannot be read is shown as a gap, never as "nothing"', async () => {
  const {c, folder} = set(); mkdirSync(join(folder, 'records')); writeFileSync(join(folder, 'records', 'decisions.md'), '| D1 | half a line\n');
  const {html} = await c.morning(); assert.match(html, /could not be read/); assert.ok(!html.includes('Nothing needs attention'));
});

test('a page that is missing, or not in the log, is a problem for the lead', async () => {
  const {c, folder} = set(), log = join(folder, 'records', 'decisions.md'); mkdirSync(join(folder, 'records', 'adr'), {recursive: true});
  writeFileSync(log, '| D1 | 2026-12-01 | One | Bo | a call | heard | adr/D1.md | Current |\n'); writeFileSync(join(folder, 'records', 'adr', 'D5.md'), '# D5');
  assert.deepEqual((await c.morning()).facts.flags.map((f) => [f.who, /D\d/.exec(f.what)![0]]), [['Lena', 'D1'], ['Lena', 'D5']]);
});

const madeUp = ({given}: Job) => {const {flags: [f]} = given.facts as Facts; return {points: [{flag: f.id, text: `${f.who} is 99 days late`}]};};
for (const [name, bad, limits] of [['breaks down', [crash, crash], {}], ['makes up a number', [madeUp, madeUp], {}], ['names a problem that is not there', [() => ({points: [{flag: 'F77', text: 'Bo'}]}), () => null], {}],
  ['asks a question', [() => ({question: {for: 'Bo', text: 'a', suggestion: 'b'}}), crash], {}], ['hangs', [deaf], {minutes: 0.002}], ['costs too much', [costs(6, 'summary')], {}]] as [string, Script[string], Partial<Limits>][]) {
  test(`a Reporter that ${name} costs us the summary, not the page`, async () => {
    const {c, later} = await trouble({summary: bad}, limits), {html, facts, missing} = await c.morning(later);
    assert.equal(facts.flags.length, 4); assert.match(html, /T1\) was due/); assert.match(missing, /did not hand over/); assert.match(html, /There is no summary today/);
    assert.ok(!c.waiting().some((w) => w.item.key.startsWith('page-')), 'nobody has to help the Reporter');
  });
}

test('the page comes out without a summary when the agents are stopped or the money is gone', async () => {
  const stopped = await trouble(); stopped.c.stop('Bo');
  const a = await stopped.c.morning(stopped.later); assert.match(a.missing, /stop switch/); assert.ok(a.facts.flags.some((f) => f.who === 'Olga'));
  stopped.c.start('Olga'); const before = stopped.seen.length; await stopped.c.work(); assert.equal(stopped.seen.length, before, 'an old page is not picked up again');
  const poor = await trouble({}, {}); poor.c.team.limits.day = 1;
  assert.match((await poor.c.morning(poor.later)).missing, /today has used/);
});

test('a Reporter that asks a question is told it cannot, and gets a second try', async () => {
  const {c, seen, later} = await trouble({summary: [() => ({question: {for: 'Bo', text: 'a', suggestion: 'b'}})]});
  assert.equal((await c.morning(later)).missing, ''); assert.match(seen.at(-1)!.wrong.join(), /cannot ask/);
});

test('one page a day or ten: each gets its own summary', async () => {
  const {c, later} = await trouble(); for (let i = 0; i < 3; i++) assert.equal((await c.morning(later)).missing, '');
});
