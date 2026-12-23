// The practice run: one made-up idea from start to finish, with made-up people and stand-in agents. No AI, no cost.
// On the way: a "no, change it", a question, a bug found in review, and a check that fails after the deploy.
// It keeps its folder, so you can read the diary afterwards. Usage: node src/demo.ts [--json]
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Coordinator, type Job} from './coordinator.ts';
import {ask, finds, standIns} from './standins.ts';
import {FileStore} from './store.ts';
import {readTeam} from './team.ts';

const folder = mkdtempSync(join(tmpdir(), 'practice-')), team = readTeam(fileURLToPath(new URL('../team.example.json', import.meta.url)));
const secondCheckFails = ({given}: Job) => ({results: (given.release_plan as {checksAfter: string[]}).checksAfter.map((check, i) => ({check, ok: i !== 1}))});
const c = new Coordinator(new FileStore(folder), team, standIns({
  specification: [ask('Bo', 'May people choose any time between reminders?', 'Between 15 minutes and 4 hours')],
  review: [finds('Every 0 minutes is accepted')], after_deploy: [secondCheckFails],
}));

const json = process.argv.includes('--json'), say = (line: string) => {if (!json) console.log(line);};
let shown = 0;
function story() {
  for (const e of c.store.log.slice(shown)) if (!['step.start', 'gate.vote', 'gate.waiting', 'gate.decided'].includes(e.type)) {
    say(`  ${(c.all().find((i) => i.id === e.itemId)?.key ?? '').padEnd(10)} ${(e.agent ?? '').padEnd(9)} ${e.message}`);
  }
  shown = c.store.log.length;
}
async function person(key: string, by: string, choice: string, note?: string) {
  const label = c.waiting().find((w) => w.item.key === key)?.label, answer = await c.decide(key, by, choice, note);
  say(`\n${by}, on ${key}. ${label}\n  "${choice}"${note ? `: ${note}` : ''}\n  ${answer}\n`);
  await c.work(); story();
}

const key = await c.addIdea('Remind people to drink water');
await c.work(); story();
await person(key, 'Sam', 'change', 'Leave out weekends');
await person(key, 'Lena', 'yes', 'Sam on the phone, 23 Dec: "Good, build it"');
await person(key, 'Bo', 'answer', 'Yes, between 15 minutes and 4 hours');
await person('q-1', 'Bo', 'yes');
for (const who of ['Bo', 'Asha', 'Lena']) await person(key, who, 'yes');
for (const who of ['Asha', 'Ivan']) await person(key + '/T1', who, 'yes');
for (const who of ['Bo', 'Ivan']) await person(key + '/T2', who, 'yes');
await person(key, 'Ivan', 'yes');
await person(key, 'Ivan', 'went-back', 'The old version is live again');
await person(key, 'Ivan', 'yes');

const right = c.find(key).state === 'done' && c.all().filter((i) => i.data.task).every((i) => i.state === 'merged');
say(`\n${right ? 'FINISHED' : 'NOT FINISHED'}: ${c.all().map((i) => `${i.key} ${i.state}`).join(', ')}. Spent $${c.spent().trial.toFixed(2)}. ${c.store.gate.length} decisions, ${c.store.log.length} lines in the diary: ${folder}/diary.jsonl`);
if (json) console.log(JSON.stringify(c.store.log.map((e) => ({key: c.all().find((i) => i.id === e.itemId)?.key, step: e.at_state, type: e.type, agent: e.agent, text: e.message, by: e.data?.by, choice: e.data?.choice, note: e.data?.note}))));
if (!right) process.exitCode = 1;
