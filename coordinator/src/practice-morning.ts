// A made-up difficult morning, to see what the page looks like.
// Usage: node src/practice-morning.ts [file.html]                    with the stand-in, free
//        node src/practice-morning.ts --claude [model] [file.html]   with the real Reporter, which costs money (it stops at about $1)
import {mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {askedFor, chooseAgents} from './claude.ts';
import type {Summary} from './morning.ts';
import {practise} from './practice-answers.ts';
import {standIns} from './standins.ts';

const day = (days: number) => new Date(Date.now() + days * 86_400_000).toLocaleDateString('en-CA');
const task = (id: string, title: string, module: string, owner: string, due: number, dependsOn: string[] = []) => ({id, title, module, owner, due: day(due), days: 1, doneWhen: `${title} works`, dependsOn});
const tasks = () => ({tasks: [task('T1', 'The timer', 'reminders', 'Bo', 0), task('T2', 'The reminder on screen', 'screens', 'Asha', 2, ['T1']), task('T3', 'Choosing how often', 'screens', 'Asha', 0), task('T4', 'No reminders at night', 'reminders', 'Bo', 4)]});
const broken = () => {throw Error('The agent broke down');};
const model = askedFor(process.argv), made = standIns({tasks: [tasks], tests: [broken, broken]});
const agents = model ? {...made, Reporter: (await chooseAgents({claude: ['Reporter'], model})).Reporter} : made;
const folder = mkdtempSync(join(tmpdir(), 'practice-morning-')), {c} = await practise(agents, folder);

await c.addIdea('Remind people to drink water'); await c.work();
await c.decide('idea-1', 'Sam', 'yes'); await c.work();
for (const by of ['Bo', 'Asha', 'Lena']) await c.decide('idea-1', by, 'yes');
await c.work();
await c.ask({for: 'Bo', text: 'When does the night begin?', suggestion: 'At ten in the evening', due: day(0), holdsUp: ['idea-1/T4']}, 'Asha');
const q = await c.ask({for: 'Asha', text: 'What does the first screen say?', suggestion: 'Welcome', due: day(3)}, 'Bo');
await c.decide(q, 'Asha', 'answer', 'Time for a glass of water.'); await c.work();
await c.addIdea('Count the glasses'); await c.work();

// Seen from 26 hours later, so that some things are late.
const before = c.spent().today;
if (model) Object.assign(c.team.limits, {run: 1, day: before + 1});
const {html, facts, missing} = await c.morning(Date.now() + 26 * 3_600_000), file = resolve(process.argv.slice(2).find((a) => a.endsWith('.html')) ?? join(folder, 'morning.html'));
writeFileSync(file, html);
console.log(`${facts.flags.length} things need attention:\n${facts.flags.map((f) => `  ${f.who}: ${f.what}`).join('\n')}\n${file}`);
if (model) {
  const page = c.all().filter((i) => i.data.facts).at(-1)!, points = (page.data.summary as Summary | undefined)?.points ?? [];
  console.log(missing ? `\nNo summary: ${missing}` : `\n${model} puts first:\n${points.map((p) => `  ${p.text}`).join('\n')}\nIs that what your team should hear first?`);
  for (const e of c.store.log.filter((l) => l.itemId === page.id && ['try.failed', 'handover.refused'].includes(l.type))) console.log(`  ${e.message}`);
  console.log(`Spent $${(c.spent().today - before).toFixed(2)}`);
}
