# The coordinator

A plain program, not an AI, that takes an idea to a watched release. Agents do the steps, people make four decisions, and this
program decides what may happen next. For now the agents are stand-ins: no AI, no keys, no cost.

**See it move:** [a recorded run](https://vaibhavvashishtha.github.io/agent-team-process/page/how-it-works.html), or
[an answer on its way to the decision log](https://vaibhavvashishtha.github.io/agent-team-process/page/records.html).

## Try it

You need Node 24. Nothing else: it uses no other packages when it runs.

```bash
npm install
npm run demo      # one made-up idea, from start to finish
npm run answers   # ten awkward answers, from the question to the decision log
npm run morning   # a made-up difficult morning, as a page
npm test          # every no, return, question, time-out, limit, stop and crash
npm run check     # types
node src/cli.ts   # the list of commands
```

## The route

```mermaid
flowchart LR
  brief[Brief] --> journeys[Journeys] --> build_it{Build it?}
  build_it -->|yes| interface[Interface] --> specification[Specification] --> tasks[Tasks] --> design_right{Design right?}
  build_it -.->|change| brief
  design_right -.->|change| interface
  design_right -->|yes| T
  subgraph T[Each task, once nothing holds it up]
    tests[Tests] --> build[Build] --> journey[Try it] --> review[Review] --> merge_it{Merge it?}
    journey -.->|problem| build
    review -.->|problem| build
    merge_it -.->|change| build
  end
  T -->|all merged| release_plan[Release plan] --> go_live{Go live?}
  go_live -.->|change| release_plan
  go_live -->|yes| after_deploy[Checks after] --> watching[Watching]
  after_deploy -->|a check fails| went_wrong{What now?}
  went_wrong -.->|went back| release_plan
  went_wrong -->|keep| watching
```

Every decision also has a "no", which stops the work. Every step can also stop at `<step>.question` (one person answers) or
`<step>.help` (a person takes over).

## One step, from the inside

```mermaid
sequenceDiagram
  participant C as Coordinator
  participant A as Agent
  participant P as Person
  C->>C: Is there money left today and in the trial?
  C->>A: Only the inputs this step may see
  A-->>C: Costs, as they happen
  Note over C,A: Cut off at the time limit, the money limit or the stop switch
  A->>C: A finished form, or a question
  C->>C: Is the form complete and inside its limits?
  C->>A: First failure: a list of what is wrong
  C->>P: Second failure: please take over
  C->>C: Save, write the diary, move on
```

## From an answer to a decision

```mermaid
flowchart LR
  asked[Somebody asks] --> to_answer{The person asked answers} --> write_up[Record keeper writes one sentence] --> check_words{Right words?}
  write_up -.->|too vague| to_answer
  check_words -.->|change| write_up
  check_words -->|yes| save[Plain code saves it] --> free[Waiting work goes on]
```

If the decision replaces somebody else's, that person has to say yes as well. What comes out is three plain files: `decisions.md`,
`adr/` with a page for each big decision, and `board.md`. Lines added to the log by hand stay as they are.

## The morning page

Plain code finds every problem and draws the page. The Reporter only chooses up to three to say first, and may use no name or
number that isn't in the facts. If it fails, is stopped or has no money left, the page still comes out and says so. The page shows
titles, names and dates, never answers.

## What is kept

```mermaid
flowchart LR
  C[Coordinator] -->|swapped in whole| S[(state.json<br/>where everything is)]
  C -->|only added to| D[(diary.jsonl<br/>every step, decision and cost)]
  P[Anyone on the team] -->|stop| X[STOPPED]
  X -->|read ten times a second while an agent works| C
  D -->|money spent is counted from here| C
```

These files are in `.state/`, which is not saved in git.

## Which file does what

| File | What it holds |
|---|---|
| `src/route.ts` | Every step, decision and allowed move, and what each agent may see |
| `src/checks.ts` | The form of every handover, and what makes it complete |
| `src/team.ts` | People, modules, limits, and who may make which decision |
| `src/coordinator.ts` | Runs a step, takes a decision, holds work back, reminds people |
| `src/store.ts` | Saved state, diary, stop switch, and one program at a time |
| `src/engine.ts` | Moves work, and only along the route's allowed moves. Knows nothing about teams or agents |
| `src/records.ts` | The decision log, its pages and the board |
| `src/morning.ts` | Finds the problems and draws the morning page |
| `src/standins.ts` | Stand-in agents, and ways to make them misbehave |
| `src/demo.ts`, `src/practice-*.ts` | The three practice runs |
| `practice/answers.json` | Ten awkward answers that every Record keeper has to get right |
| `agents/` | One page for each agent we have described: its job, its limits, and instructions for a model |
| `team.example.json` | Made-up people and the proposed limits. Copy it to `team.json` for a real team |

The engine supplies the allowed moves, the reminders and the diary's form. The coordinator adds who may decide, checked handovers,
limits for a day and a trial, time limits, saved state, and a stop switch that fails safe.

## Put in your own agents

An agent is one function. It gets a job, and hands over the form for that step. It can't save, merge or decide anything.

```ts
import {Coordinator} from './src/coordinator.ts';
import {standIns} from './src/standins.ts';

const agents = {
  ...standIns(),                       // keep stand-ins for the rest
  'Record keeper': async (job) => {
    // job.given is all it may see; job.wrong says what was wrong with the last try.
    const {result, usd} = await askYourModel(job.given, job.notes, job.wrong, {signal: job.signal});
    await job.spend(usd);              // counts towards the limits, and throws when one is passed
    return result;                     // checked by src/checks.ts before anything happens
  },
};
```

Start with `practise(agents)` from `src/practice-answers.ts`. Each step's form is in `src/checks.ts`.

## Not here yet

- **Real agents.** No AI has worked here yet, so nothing is really written, tested or released.
- **GitHub.** A name given with `--by` is taken on trust until then, so don't use this for real approvals.
- **More than one computer, or two steps at once.** State is in one folder, and steps run one after another.
- **The Merger**, and every check of branches and pull requests. The morning page says that these were not checked.
- **The four big decisions** are in the diary, but not yet in the decision log.
- **Work done by hand** goes through the Tester and Reviewer, but its size and folders are not checked.
