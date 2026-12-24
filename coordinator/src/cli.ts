// The coordinator from the command line. Until it is joined to GitHub, a name given with --by is taken on trust.
import {existsSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {Coordinator} from './coordinator.ts';
import {chooseAgents} from './claude.ts';
import {Records} from './records.ts';
import {FileStore} from './store.ts';
import {readTeam} from './team.ts';

const HELP = `usage: node src/cli.ts <command>          (stand-in agents, unless the team file has "claude")
  idea "<words>"                              take in a new idea
  work                                        do every step that needs no person
  status                                      where everything is, and who has to decide
  show <key>                                  everything made so far for one piece of work
  decide <key> <choice> --by <name> [--note "<words>"]
  ask "<question>" --for <name> --suggest "<words>" --due <date> --by <name> [--holds <key>]
  page                                        make the morning page
  decisions                                   the decision log
  remind                                      name the people who have kept something waiting for a day
  diary [key]                                 every step, decision and cost
  stop --by <name>  |  start --by <name>      the stop switch: anyone may stop, the agents' owner or the deputy may start
options: --state <folder> (default .state)   --team <file> (default team.json, then team.example.json)
         --records <folder>, for the decision log, its pages and the board (default records/ inside the state folder)`;
const usd = (n: number) => '$' + n.toFixed(2);

async function main() {
  const {values, positionals: [command, ...rest]} = parseArgs({allowPositionals: true,
    options: {for: {type: 'string'}, suggest: {type: 'string'}, due: {type: 'string'}, holds: {type: 'string', multiple: true}, by: {type: 'string'}, note: {type: 'string'}, state: {type: 'string'}, records: {type: 'string'}, team: {type: 'string'}}});
  const here = (f: string) => fileURLToPath(new URL('../' + f, import.meta.url)), say = console.log;
  if (!command) return say(HELP);
  const team = readTeam(values.team ?? here(existsSync(here('team.json')) ? 'team.json' : 'team.example.json'));
  const store = new FileStore(values.state ?? here('.state')), c = new Coordinator(store, team, await chooseAgents(team), new Records(values.records ?? join(store.folder, 'records')));
  const by = () => {if (!values.by) throw Error('Say who you are with --by <name>'); return values.by;};
  const status = () => {
    if (c.store.isStopped()) say(`STOPPED by ${c.store.whoStopped()}\n`);
    for (const i of c.all().filter((x) => !x.data.facts)) say(`${i.key.padEnd(12)} ${i.state.padEnd(20)} ${String(i.data.title)}`);
    for (const w of c.waiting()) say(`\n${w.item.key}: ${w.label}${c.why(w.item)}\n  ${w.missing.map((n) => `${n.as}: ${n.who.join(' or ')}`).join('\n  ')}\n  choices: ${c.choices(w.item).join(', ')}`);
    say(`\nOn Claude: ${team.claude?.join(', ') || 'nobody. Every agent is a stand-in'}`);
    const s = c.spent();
    say(`Spent today ${usd(s.today)} of ${usd(team.limits.day)}, in the trial ${usd(s.trial)} of ${usd(team.limits.trial)}`);
  };
  switch (command) {
    case 'idea': return say(`Added ${await c.addIdea(rest.join(' '))}`);
    case 'work': {
      const {steps, held} = await c.work();
      say(`${steps} steps done`);
      for (const h of held) say(`  ${h.key}: ${h.why}`);
      return;
    }
    case 'status': return status();
    case 'ask': return say(`Asked ${await c.ask({for: values.for ?? '', text: rest.join(' '), suggestion: values.suggest ?? '', due: values.due ?? '', holdsUp: values.holds}, by())}`);
    case 'page': {
      const {html, facts, missing} = await c.morning(), file = join(c.store.folder, `morning-${facts.date}.html`);
      writeFileSync(file, html);
      return say(`${facts.flags.length} things need attention${missing ? `. No summary: ${missing}` : ''}\n${file}`);
    }
    case 'decisions': for (const d of c.records.decisions()) say(`${d.id.padEnd(4)} ${d.date} ${d.by.padEnd(20)} ${d.decision}${d.status === 'Current' ? '' : ` (${d.status})`}`); return;
    case 'show': return say(JSON.stringify(c.find(rest[0]).data, null, 2));
    case 'decide': return say(await c.decide(rest[0], by(), rest[1], values.note));
    case 'remind': return say(`${await c.remind((who, what) => say(`${who.join(' or ')}: ${what}`))} reminders`);
    case 'diary': {
      const id = rest[0] && c.find(rest[0]).id;
      for (const e of c.store.log) if (!id || e.itemId === id) say(`${e.at.slice(0, 16)} ${(c.all().find((i) => i.id === e.itemId)?.key ?? '').padEnd(10)} ${(e.agent ?? '').padEnd(9)} ${e.message}`);
      return;
    }
    case 'stop': c.stop(by()); return say('Every agent is stopped');
    case 'start': c.start(by()); return say('The agents may work again');
    default: throw Error(`There is no command "${command}"\n\n${HELP}`);
  }
}
main().catch((e: Error) => {console.error(e.message); process.exitCode = 1;});
