// The Record keeper's practice: ten awkward made-up answers, from the question to the decision log.
// Usage: node src/practice-answers.ts [--json]          with the stand-in, free
//        node src/practice-answers.ts --claude [model]  with the real Record keeper, which costs money (it stops at about LIMITS.day)
import {mkdtempSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Coordinator, type Agents} from './coordinator.ts';
import {askedFor, chooseAgents} from './claude.ts';
import type {WriteUp} from './records.ts';
import {standIns} from './standins.ts';
import {FileStore} from './store.ts';
import type {Records} from './records.ts';
import {readTeam} from './team.ts';

type Step = [who: string, choice: string, note?: string, refused?: 'refused'];
interface Case {tests: string; by: string; for: string; question: string; suggestion: string; steps: Step[]; expect: {decision: string; by: string; replaces?: string[]; page?: boolean}}
export interface Result {tests: string; question: string; for: string; suggestion: string; told: {who: string; choice: string; note: string; reply: string; refused: boolean}[]; draft: WriteUp | null; meant: string; saved: {id: string; decision: string; by: string} | null; wrong: string[]}

/** Dollars for a practice run with a real agent. */
const LIMITS = {run: 1, day: 3, trial: 3};
const file = (f: string) => fileURLToPath(new URL('../' + f, import.meta.url));

/** With sameWords, the log has to match letter for letter. A real agent chooses its own words, so a person compares the meaning. */
export async function practise(agents: Agents = standIns(), folder = mkdtempSync(join(tmpdir(), 'practice-answers-')), sameWords = true): Promise<{results: Result[]; c: Coordinator}> {
  const {cases} = JSON.parse(readFileSync(file('practice/answers.json'), 'utf8')) as {cases: Case[]};
  const example = readTeam(file('team.example.json')), team = sameWords ? example : {...example, limits: {...example.limits, ...LIMITS}};
  const c = new Coordinator(new FileStore(folder), team, agents), results: Result[] = [];
  for (const k of cases) {
    const key = await c.ask({for: k.for, text: k.question, suggestion: k.suggestion, due: '2027-01-15'}, k.by), told: Result['told'] = [], wrong: string[] = [];
    await c.work();
    for (const [who, choice, note = '', refused] of k.steps) {
      const before = c.find(key).state;
      let reply: string, no = false;
      try {reply = await c.decide(key, who, choice, note);} catch (e) {reply = (e as Error).message; no = true;}
      told.push({who, choice, note, reply, refused: no});
      if (no !== (refused === 'refused')) wrong.push(`${who} "${choice}" while it was at ${before}: ${reply}`);
      await c.work();
    }
    const saved = c.records.decisions().find((d) => d.askedIn === key), draft = (c.find(key).data.write_up as WriteUp | undefined) ?? null, e = k.expect;
    // Why the agent failed comes first: the rest usually follows from it.
    if (!saved) wrong.unshift(...new Set(c.store.log.filter((l) => l.itemId === c.find(key).id && ['try.failed', 'handover.refused'].includes(l.type)).map((l) => l.message.replace(/^Try.*?: /, ''))), `nothing was saved; it stands at ${c.find(key).state}`);
    else {
      if (sameWords && saved.decision !== e.decision) wrong.push(`the log says "${saved.decision}"`);
      if (saved.by !== e.by) wrong.push(`the log says it was decided by ${saved.by}`);
      if (saved.page !== !!e.page) wrong.push(saved.page ? 'it has a page and needs none' : 'it has no page');
      for (const id of e.replaces ?? []) if (c.records.decisions().find((d) => d.id === id)?.status !== `Replaced by ${saved.id}`) wrong.push(`${id} is not marked as replaced`);
    }
    results.push({tests: k.tests, question: k.question, for: k.for, suggestion: k.suggestion, told, draft, meant: e.decision, saved: saved ? {id: saved.id, decision: saved.decision, by: saved.by} : null, wrong});
  }
  return {results, c};
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const model = askedFor(process.argv), real = !!model;
  const {results, c} = await practise(real ? await chooseAgents({claude: ['Record keeper'], model}) : standIns(), undefined, !real);
  if (process.argv.includes('--json')) console.log(JSON.stringify({results, log: c.records.decisions()}));
  else {
    for (const r of results) console.log(`${r.wrong.length ? 'WRONG' : 'right'}  ${r.tests}\n       ${r.saved ? `${r.saved.id}: ${r.saved.decision} (${r.saved.by})` : 'nothing saved'}${real ? `\n       meant: ${r.meant}` : ''}${r.wrong.map((w) => '\n       ' + w).join('')}`);
    console.log(`\n${results.filter((r) => !r.wrong.length).length} of ${results.length} right${real ? `, by the rules that code can check. Read each pair above: does it mean the same? Spent $${c.spent().today.toFixed(2)} with ${model}` : ''}. The documents: ${(c.records as Records).folder}`);
  }
  if (results.some((r) => r.wrong.length)) process.exitCode = 1;
}
