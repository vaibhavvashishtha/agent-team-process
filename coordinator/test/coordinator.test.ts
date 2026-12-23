// What the coordinator promises, tried with stand-in agents. Each test uses its own new folder.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {appendFileSync, mkdtempSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {setTimeout as wait} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {Coordinator, type Job} from '../src/coordinator.ts';
import {ask, costs, crash, deaf, finds, hang, standIns, type Script} from '../src/standins.ts';
import {FileStore} from '../src/store.ts';
import {checkTeam, readTeam, type Limits, type Team} from '../src/team.ts';

const example = readTeam(fileURLToPath(new URL('../team.example.json', import.meta.url)));
const teamWith = (limits: Partial<Limits> = {}): Team => ({...structuredClone(example), limits: {...example.limits, ...limits}});
const newFolder = () => mkdtempSync(join(tmpdir(), 'coordinator-test-'));

function set(script: Script = {}, limits: Partial<Limits> = {}, folder = newFolder()) {
  const seen: Job[] = [], c = new Coordinator(new FileStore(folder), teamWith(limits), standIns(script, seen));
  const state = (key = 'idea-1') => c.find(key).state;
  return {c, seen, folder, state};
}
type Set = ReturnType<typeof set>;
const STAGES = ['build_it', 'design_right', 'merge_it', 'go_live', 'done'] as const;
/** Says yes to everything until the idea (or its first task) stands at this stage. */
async function until(s: Set, stage: (typeof STAGES)[number]) {
  const {c} = s;
  if (!c.all().length) await c.addIdea('Remind people to drink water');
  await c.work();
  const steps: [string, string, string[]][] = [['build_it', 'idea-1', ['Sam']], ['design_right', 'idea-1', ['Bo', 'Asha', 'Lena']], ['merge_it', 'idea-1/T1', ['Asha', 'Ivan']], ['go_live', 'idea-1', ['Ivan']]];
  for (const [at, key, who] of steps.slice(0, STAGES.indexOf(stage))) {
    for (const by of who) await c.decide(key, by, 'yes');
    await c.work();
    if (at === 'merge_it') {for (const by of ['Bo', 'Ivan']) await c.decide('idea-1/T2', by, 'yes'); await c.work();}
  }
}
const diary = (s: Set) => s.c.store.log.map((e) => e.message).join('\n');

test('an idea goes from start to finish when everybody says yes', async () => {
  const s = set(); await until(s, 'done');
  assert.equal(s.state(), 'done'); assert.equal(s.state('idea-1/T1'), 'merged'); assert.equal(s.state('idea-1/T2'), 'merged');
  assert.equal(s.c.spent().trial, 0);
});

for (const [stage, key, who, back] of [['build_it', 'idea-1', 'Sam', 'build_it'], ['design_right', 'idea-1', 'Lena', 'design_right'], ['merge_it', 'idea-1/T1', 'Ivan', 'merge_it'], ['go_live', 'idea-1', 'Sam', 'go_live']] as const) {
  test(`"${stage}": no stops the work, and a change goes back to the agent with the note`, async () => {
    const no = set(); await until(no, stage);
    await no.c.decide(key, who, 'no'); await no.c.work();
    assert.equal(no.state(key), 'stopped');
    const change = set(); await until(change, stage);
    await assert.rejects(change.c.decide(key, who, 'change'), /Say it in a note/);
    change.seen.length = 0;
    await change.c.decide(key, who, 'change', 'Make it smaller'); await change.c.work();
    assert.equal(change.state(key), back);
    assert.match(change.seen[0].notes.join(), /Make it smaller/);
  });
}

test('only the right people decide, and every one of them has to', async () => {
  const s = set(); await until(s, 'build_it');
  await assert.rejects(s.c.decide('idea-1', 'Bo', 'yes'), /This is for the sponsor/);
  await assert.rejects(s.c.decide('idea-1', 'Zed', 'yes'), /not on the team/);
  await assert.rejects(s.c.decide('idea-1', 'Lena', 'yes'), /own words/);
  await assert.rejects(s.c.decide('idea-1', 'Sam', 'maybe'), /The choices are/);
  await until(s, 'design_right');
  await s.c.decide('idea-1', 'Bo', 'yes');
  await assert.rejects(s.c.decide('idea-1', 'Bo', 'yes'), /already said yes/);
  await s.c.decide('idea-1', 'Asha', 'yes');
  assert.equal(s.state(), 'design_right');
  await s.c.decide('idea-1', 'Lena', 'yes');
  assert.equal(s.state(), 'add_tasks');
});

test('a merge needs a colleague first and then the integrator, never one person twice or the owner', async () => {
  const s = set(); await until(s, 'merge_it');
  await assert.rejects(s.c.decide('idea-1/T1', 'Bo', 'yes'), /This is for/);
  await assert.rejects(s.c.decide('idea-1/T1', 'Ivan', 'yes'), /a colleague of the task's owner .* first/);
  await s.c.decide('idea-1/T1', 'Asha', 'yes');
  await assert.rejects(s.c.decide('idea-1/T1', 'Asha', 'yes'), /somebody else/);
  await assert.rejects(s.c.decide('idea-1/T1', 'Lena', 'yes'), /the integrator .* first/);
  assert.equal(s.state('idea-1/T1'), 'merge_it');
  await s.c.decide('idea-1/T1', 'Ivan', 'yes'); assert.equal(s.state('idea-1/T1'), 'merged');
});

test('a yes from before a change does not count for the new version', async () => {
  const s = set(); await until(s, 'design_right');
  await s.c.decide('idea-1', 'Bo', 'yes'); await s.c.decide('idea-1', 'Asha', 'change', 'Name it better'); await s.c.work();
  assert.equal(s.c.waiting()[0].missing.length, 3);
});

test('silence gets one reminder a day and never counts as yes', async () => {
  const s = set(); await until(s, 'build_it');
  const told: string[] = [], tell = (who: string[]) => {told.push(...who);};
  assert.equal(await s.c.remind(tell), 0);
  const item = s.c.find('idea-1'), old = new Date(Date.now() - 25 * 3_600_000).toISOString();
  await s.c.store.alone(async () => {await s.c.store.updateItem(item.id, item.version, {enteredAt: old});});
  assert.equal(await s.c.remind(tell), 1); assert.equal(await s.c.remind(tell), 0);
  assert.deepEqual(told, ['Sam']); await s.c.work(); assert.equal(s.state(), 'build_it');
});

test('a handover that is not complete goes back once with what is wrong, then to a person', async () => {
  const once = set({brief: [() => ({who: 'Everybody'})]}); await until(once, 'build_it');
  assert.equal(once.state(), 'build_it'); assert.match(once.seen[1].wrong.join(), /"why" is missing/);
  const twice = set({brief: [() => null, crash]}); await until(twice, 'build_it');
  assert.equal(twice.state(), 'brief.help'); assert.match(twice.c.why(twice.c.find('idea-1')), /broke down/);
  await twice.c.decide('idea-1', 'Lena', 'again'); await twice.c.work(); assert.equal(twice.state(), 'build_it');
});

test('a change outside its module or above the size limit is refused', async () => {
  const build = (files: string[], changedLines: number) => () => ({branch: 'b', files, changedLines, notes: 'n'});
  const s = set({build: [build(['src/screens/x.ts'], 10), build(['src/reminders/../screens/x.ts'], 10)]}); await until(s, 'merge_it');
  assert.equal(s.state('idea-1/T1'), 'build.help'); assert.match(diary(s), /outside the folders of reminders/);
  const big = set({build: [build(['src/reminders/x.ts'], 401)]}); await until(big, 'merge_it');
  assert.match(diary(big), /401 changed lines; the limit is 400/); assert.equal(big.state('idea-1/T1'), 'merge_it');
});

test('an agent sees only what its step lists', async () => {
  const s = set(); await until(s, 'merge_it');
  const review = s.seen.find((j) => j.step === 'review')!;
  assert.deepEqual(Object.keys(review.given).sort(), ['branch', 'files', 'journey', 'specification', 'task', 'tests']);
  assert.ok(!JSON.stringify(review.given).includes('Kept it small'), 'the Reviewer must not read the Builder\'s own notes');
});

test('the Builder gets two rounds of fixes, then a person takes over', async () => {
  const bad = finds('Every 0 minutes is accepted'), s = set({review: [bad, bad, bad, bad]}); await until(s, 'merge_it');
  assert.equal(s.state('idea-1/T1'), 'fix.help'); assert.equal(s.seen.filter((j) => j.step === 'build').length, 3);
  assert.match(JSON.stringify(s.seen.filter((j) => j.step === 'build')[1].given.toFix), /0 minutes/);
  await s.c.decide('idea-1/T1', 'Bo', 'by-hand', 'task/by-hand'); await s.c.work();
  assert.equal(s.state('idea-1/T1'), 'merge_it');
  assert.equal(s.seen.filter((j) => j.step === 'review').length, 5, 'work done by hand is reviewed too, and has its own rounds of fixes');
});

test('a question waits for the person asked, and the agent gets the answer', async () => {
  const s = set({specification: [ask('Bo', 'Any time?', 'Yes')]}); await until(s, 'design_right').catch(() => {});
  assert.equal(s.state(), 'specification.question');
  await assert.rejects(s.c.decide('idea-1', 'Asha', 'answer', 'Yes'), /person asked/);
  await s.c.decide('idea-1', 'Bo', 'answer', 'Up to 4 hours'); await s.c.work();
  assert.equal(s.state(), 'design_right'); assert.match(s.seen.filter((j) => j.step === 'specification')[1].notes.join(), /4 hours/);
});

test('a run that costs too much stops at once, and the money is counted', async () => {
  const s = set({brief: [costs(5.5, 'brief')]}); await until(s, 'build_it');
  assert.equal(s.state(), 'brief.help'); assert.equal(s.c.spent().trial, 5.5);
  assert.equal(s.seen.length, 1, 'no second try after a limit');
});

test('a step does not start when the day or the trial may not have the money for it', async () => {
  const day = set({brief: [costs(4, 'brief')]}, {day: 8}); await until(day, 'build_it');
  assert.equal(day.state(), 'journeys'); assert.match((await day.c.work()).held[0].why, /today has used \$4\.00 of \$8\.00/);
  const trial = set({brief: [costs(4, 'brief')]}, {trial: 8}); await until(trial, 'build_it');
  assert.match((await trial.c.work()).held[0].why, /the trial has used/);
});

test('an agent that takes too long is cut off, even when it does not listen', async () => {
  for (const slow of [hang, deaf]) {
    const s = set({brief: [slow]}, {minutes: 0.002}); await until(s, 'build_it');
    assert.equal(s.state(), 'brief.help'); assert.match(s.c.why(s.c.find('idea-1')), /longer than/);
  }
});

test('no new build starts while reviewers have too many changes waiting', async () => {
  const s = set({}, {openPerReviewer: 1, reviewers: 1});
  await s.c.addIdea('One'); await s.c.addIdea('Two'); await s.c.work();
  for (const key of ['idea-1', 'idea-2']) await s.c.decide(key, 'Sam', 'yes');
  await s.c.work();
  for (const key of ['idea-1', 'idea-2']) for (const by of ['Bo', 'Asha', 'Lena']) await s.c.decide(key, by, 'yes');
  const {held} = await s.c.work();
  assert.equal(s.state('idea-1/T1'), 'merge_it'); assert.equal(s.state('idea-2/T1'), 'build');
  assert.match(held.find((h) => h.key === 'idea-2/T1')!.why, /already wait for review/);
});

test('the stop switch ends a running agent, blocks decisions, and only two people can start again', async () => {
  const s = set({brief: [deaf]}); await s.c.addIdea('Slow'); const working = s.c.work();
  await wait(50); s.c.stop('Bo'); await working;
  assert.equal(s.state(), 'brief'); assert.equal((await s.c.work()).steps, 0);
  assert.throws(() => s.c.start('Bo'), /Only Olga or Dev/);
  s.c.start('Dev'); await s.c.work(); assert.equal(s.state(), 'build_it');
  s.c.stop('Asha'); await assert.rejects(s.c.decide('idea-1', 'Sam', 'yes'), /stop switch/);
});

test('when the program is killed in the middle of a step, the next run carries on from there', async () => {
  const folder = newFolder(), src = (f: string) => JSON.stringify(new URL('../src/' + f, import.meta.url).href);
  const code = `import {Coordinator} from ${src('coordinator.ts')}; import {FileStore} from ${src('store.ts')}; import {standIns, deaf} from ${src('standins.ts')};
    const c = new Coordinator(new FileStore(${JSON.stringify(folder)}), ${JSON.stringify(example)}, standIns({journeys: [() => {console.log('in the step'); return deaf();}]}));
    await c.addIdea('Remind people'); await c.work();`;
  const child = spawn(process.execPath, ['--input-type=module-typescript', '-e', code], {stdio: ['ignore', 'pipe', 'inherit']});
  await new Promise((done) => child.stdout.once('data', done));
  await assert.rejects(set({}, {}, folder).c.work(), /busy in another window/);
  const gone = new Promise((done) => child.once('exit', done)); child.kill('SIGKILL'); await gone;
  appendFileSync(join(folder, 'diary.jsonl'), '{"runId":"half a li');
  const s = set({}, {}, folder); assert.equal(s.state(), 'journeys');
  await s.c.work(); assert.equal(s.state(), 'build_it');
  for (const line of readFileSync(join(folder, 'diary.jsonl'), 'utf8').trim().split('\n')) JSON.parse(line);
  assert.equal(s.seen.filter((j) => j.step === 'brief').length, 0, 'finished steps are not done again');
});

test('a failed check after the deploy goes to a person, and going back leads to a new release plan', async () => {
  const fail = ({given}: Job) => ({results: (given.release_plan as {checksAfter: string[]}).checksAfter.map((check) => ({check, ok: false}))});
  const s = set({after_deploy: [fail]}); await until(s, 'done');
  assert.equal(s.state(), 'went_wrong');
  await s.c.decide('idea-1', 'Ivan', 'went-back'); await s.c.work(); assert.equal(s.state(), 'go_live');
});

test('a problem seen while watching becomes a new idea, which waits for its own yes', async () => {
  const s = set({watching: [() => ({problems: ['Reminders come late']})]}); await until(s, 'done');
  assert.equal(s.state(), 'done'); assert.equal(s.c.find('idea-2').data.title, 'Reminders come late'); assert.equal(s.state('idea-2'), 'build_it');
});

test('when a task is stopped, a person decides whether the others go on without it', async () => {
  const s = set(); await until(s, 'merge_it');
  await s.c.decide('idea-1/T1', 'Ivan', 'no'); await s.c.work();
  assert.equal(s.state('idea-1/T2'), 'waiting.help');
  await s.c.decide('idea-1/T2', 'Asha', 'without'); await s.c.work();
  for (const by of ['Bo', 'Ivan']) await s.c.decide('idea-1/T2', by, 'yes');
  await s.c.work(); assert.equal(s.state(), 'building.help');
  await s.c.decide('idea-1', 'Lena', 'without'); await s.c.work(); assert.equal(s.state(), 'go_live');
});

test('a team file with a mistake is refused with every reason', () => {
  const t = teamWith({day: 0}); t.roles.deputy = 'Olga'; t.modules.screens.owner = 'Zed';
  assert.throws(() => checkTeam(t), /Zed.*(deputy|day).*(deputy|day)|deputy.*Zed.*day/s);
});
