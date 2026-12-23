// A made-up difficult morning, to see what the page looks like. Usage: node src/practice-morning.ts [file.html]
import {mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {practise} from './practice-answers.ts';
import {standIns} from './standins.ts';

const day = (days: number) => new Date(Date.now() + days * 86_400_000).toLocaleDateString('en-CA');
const task = (id: string, title: string, module: string, owner: string, due: number, dependsOn: string[] = []) => ({id, title, module, owner, due: day(due), days: 1, doneWhen: `${title} works`, dependsOn});
const tasks = () => ({tasks: [task('T1', 'The timer', 'reminders', 'Bo', 0), task('T2', 'The reminder on screen', 'screens', 'Asha', 2, ['T1']), task('T3', 'Choosing how often', 'screens', 'Asha', 0), task('T4', 'No reminders at night', 'reminders', 'Bo', 4)]});
const broken = () => {throw Error('The agent broke down');};
const {c} = await practise(standIns({tasks: [tasks], tests: [broken, broken]}), mkdtempSync(join(tmpdir(), 'practice-morning-')));

await c.addIdea('Remind people to drink water'); await c.work();
await c.decide('idea-1', 'Sam', 'yes'); await c.work();
for (const by of ['Bo', 'Asha', 'Lena']) await c.decide('idea-1', by, 'yes');
await c.work();
await c.ask({for: 'Bo', text: 'When does the night begin?', suggestion: 'At ten in the evening', due: day(0), holdsUp: ['idea-1/T4']}, 'Asha');
const q = await c.ask({for: 'Asha', text: 'What does the first screen say?', suggestion: 'Welcome', due: day(3)}, 'Bo');
await c.decide(q, 'Asha', 'answer', 'Time for a glass of water.'); await c.work();
await c.addIdea('Count the glasses'); await c.work();

// Seen from 26 hours later, so that some things are late.
const {html, facts} = await c.morning(Date.now() + 26 * 3_600_000), file = resolve(process.argv[2] ?? join(c.store.folder, 'morning.html'));
writeFileSync(file, html);
console.log(`${facts.flags.length} things need attention:\n${facts.flags.map((f) => `  ${f.who}: ${f.what}`).join('\n')}\n${file}`);
