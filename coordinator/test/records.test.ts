// What the Record keeper promises: the right words, from the right person, saved once, after a yes.
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {Coordinator, type Job} from '../src/coordinator.ts';
import {practise} from '../src/practice-answers.ts';
import {ask, standIns, type Script} from '../src/standins.ts';
import {FileStore} from '../src/store.ts';
import {readTeam} from '../src/team.ts';

const team = readTeam(fileURLToPath(new URL('../team.example.json', import.meta.url)));
function set(script: Script = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'records-test-')), seen: Job[] = [], c = new Coordinator(new FileStore(folder), team, standIns(script, seen));
  return {c, seen, state: (key: string) => c.find(key).state, log: () => c.records.decisions(), file: join(folder, 'records', 'decisions.md')};
}
type Set = ReturnType<typeof set>;
const Q = {for: 'Bo', text: 'How often?', suggestion: 'Every hour', due: '2027-01-15'};
async function answered(s: Set, note = 'Every two hours.', q = Q) {const key = await s.c.ask(q, 'Asha'); await s.c.decide(key, q.for, 'answer', note); await s.c.work(); return key;}
async function saved(s: Set, note?: string, q = Q) {const key = await answered(s, note, q); await s.c.decide(key, q.for, 'yes'); await s.c.work(); return key;}
const draft = (o: object) => () => ({decision: 'Every two hours.', sure: 'known', replaces: [], page: null, ...o});

test('ten awkward answers all end up right in the decision log', async () => {
  const {results} = await practise();
  assert.equal(results.length, 10); assert.deepEqual(results.filter((r) => r.wrong.length), []);
});

test('nothing is saved before the person who answered agrees with the words', async () => {
  const s = set(), key = await answered(s);
  assert.equal(s.state(key), 'check_words'); assert.equal(s.log().length, 0);
  await assert.rejects(s.c.decide(key, 'Asha', 'yes'), /the person who answered/);
  await s.c.decide(key, 'Bo', 'yes'); await s.c.work(); assert.equal(s.log().length, 1);
});

test('replacing a decision needs a yes from the person who made it', async () => {
  const s = set(); await saved(s, 'At the top.', {...Q, for: 'Asha'});
  const key = await answered(s, 'At the bottom, instead of D1.');
  await s.c.decide(key, 'Bo', 'yes'); await s.c.work();
  assert.equal(s.log()[0].status, 'Current'); assert.equal(s.c.waiting()[0].missing[0].as, 'the person who decided D1');
  await s.c.decide(key, 'Asha', 'yes'); await s.c.work(); assert.equal(s.log()[0].status, 'Replaced by D2');
});

test('a Record keeper that was tricked cannot hand over anything but a decision', async () => {
  for (const [bad, why] of [[{merge: true}, /merge, which has no place/], [{decision: 'Yes, as suggested'}, /without the question/], [{replaces: ['D9']}, /not a current decision/], [{sure: 'very'}, /known, inferred or heard/], [{page: {why: 'x', result: 'y', options: []}}, /options on the page/]] as const) {
    const s = set({write_up: [draft(bad)]}), key = await answered(s);
    assert.equal(s.state(key), 'check_words'); assert.match(s.seen[1].wrong.join(), why);
  }
});

test('work that a question holds up starts only once the answer is written down', async () => {
  const s = set(); await s.c.addIdea('Water'); await s.c.work();
  const key = await s.c.ask({...Q, holdsUp: ['idea-1']}, 'Asha');
  await s.c.decide('idea-1', 'Sam', 'yes'); assert.match((await s.c.work()).held[0].why, new RegExp(`waits for the answer to ${key}`));
  await s.c.decide(key, 'Bo', 'answer', 'Every hour.'); await s.c.work(); assert.equal(s.state('idea-1'), 'interface');
  await s.c.decide(key, 'Bo', 'yes'); await s.c.work(); assert.equal(s.state('idea-1'), 'design_right');
});

test('a question nobody needs any more holds nothing up and leaves no decision', async () => {
  const s = set(); await s.c.addIdea('Water'); const key = await s.c.ask({...Q, holdsUp: ['idea-1']}, 'Asha');
  await s.c.work(); assert.equal(s.state('idea-1'), 'start');
  await s.c.decide(key, 'Bo', 'not-needed'); await s.c.work();
  assert.equal(s.state('idea-1'), 'build_it'); assert.equal(s.log().length, 0);
});

test('an answer to an agent goes in the log as well', async () => {
  const s = set({brief: [ask('Bo', 'For children too?', 'No')]}); await s.c.addIdea('Water'); await s.c.work();
  await s.c.decide('idea-1', 'Bo', 'answer', 'Only for adults.'); await s.c.work();
  assert.equal(s.state('idea-1'), 'build_it'); await s.c.decide('q-1', 'Bo', 'yes'); await s.c.work();
  assert.equal(s.log()[0].decision, 'Only for adults.');
});

test('saving the same answer again changes nothing, and lines written by hand stay', async () => {
  const s = set(), key = await saved(s);
  writeFileSync(s.file, readFileSync(s.file, 'utf8') + '| D7 | 2026-12-01 | Written by hand | Lena | a call | heard | – | Current |\n\nA note under the table.\n');
  const save = {decision: 'x', sure: 'known' as const, replaces: [], page: null, by: 'Bo', askedIn: key, question: 'q', said: [], date: '2026-12-23'};
  assert.equal(s.c.records.save(save), 'D1'); assert.equal(s.log().length, 2);
  await saved(s, 'Never at night.');
  assert.deepEqual(s.log().map((d) => d.id), ['D1', 'D7', 'D8']);
  const text = readFileSync(s.file, 'utf8'); assert.match(text, /Written by hand/); assert.ok(text.trimEnd().endsWith('A note under the table.'));
});

test('when a decision was replaced in the meantime, or the log is broken, a person takes over', async () => {
  const s = set(); await saved(s);
  const a = await answered(s, 'Every three hours, instead of D1.'), b = await answered(s, 'Every four hours, instead of D1.');
  for (const key of [a, b]) await s.c.decide(key, 'Bo', 'yes');
  await s.c.work(); assert.equal(s.state(a), 'recorded'); assert.equal(s.state(b), 'save_record.help'); assert.match(s.c.why(s.c.find(b)), /D1 was replaced/);
  writeFileSync(s.file, readFileSync(s.file, 'utf8').replace('| D2 |', '| D2 '));
  assert.equal(s.state(await answered(s)), 'write_up.help');
});

test('a question needs a person, a suggestion, a real date and work that exists', async () => {
  const s = set();
  for (const [bad, why] of [[{for: 'Zed'}, /not on the team/], [{suggestion: ' '}, /suggestion/], [{due: '2027-02-30'}, /date/], [{holdsUp: ['idea-9']}, /There is no "idea-9"/]] as const) await assert.rejects(s.c.ask({...Q, ...bad, holdsUp: 'holdsUp' in bad ? [...bad.holdsUp] : []}, 'Asha'), why);
});
