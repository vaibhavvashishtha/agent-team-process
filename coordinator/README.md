# The coordinator

A plain program, not an AI, that takes an idea to a watched release. Agents do the steps, people make four decisions, and this
program decides what may happen next. Every agent starts as a stand-in: no AI, no keys, no cost. Two of them can also run on
Claude: the Record keeper and the Reporter.

**See it move:** [a recorded run](https://vaibhavvashishtha.github.io/agent-team-process/page/how-it-works.html), or
[an answer on its way to the decision log](https://vaibhavvashishtha.github.io/agent-team-process/page/records.html).

## Try it

You need Node 24. The only package it uses when it runs is Anthropic's own, and only once you give an agent to Claude.

```bash
npm install
npm run demo      # one made-up idea, from start to finish
npm run answers   # ten awkward answers, from the question to the decision log
npm run morning   # a made-up difficult morning, as a page
npm run evals     # thirty more answers, and a score (add -- --agent reporter for the Reporter)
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
| `src/claude.ts` | The Record keeper and the Reporter on Claude, and what each call costs |
| `src/standins.ts` | Stand-in agents, and ways to make them misbehave |
| `src/demo.ts`, `src/practice-*.ts` | The three practice runs |
| `practice/answers.json` | Ten awkward answers that every Record keeper has to get right |
| `src/evals.ts`, `src/exam.ts` | Runs the evals of any agent, asks the judge, compares two runs, takes new cases from an attacker |
| `src/eval-record-keeper.ts`, `src/eval-reporter.ts` | What is right for that agent |
| `evals/` | Thirty cases for the Record keeper, twenty-two for the Reporter, marked pairs to test a judge with, and an empty judge to copy |
| `agents/` | One page for each agent we have described: its job, its limits, and instructions for a model |
| `team.example.json` | Made-up people and the proposed limits. Copy it to `team.json` for a real team |

The engine supplies the allowed moves, the reminders and the diary's form. The coordinator adds who may decide, checked handovers,
limits for a day and a trial, time limits, saved state, and a stop switch that fails safe.

## Let Claude do two of the jobs

**This costs money.** On 24 December 2026 the Record keeper was tried with the real Claude Opus 5.6 on the ten made-up answers. It
got all ten right, twice, for about $0.11 a run. That is a small test on made-up answers, and Claude can word things differently
each time. So try the ten yourself first:

```bash
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
npm run answers -- --claude
npm run morning -- --claude   # the Reporter, on a made-up difficult morning
```

It prints what each decision should mean next to what Claude wrote, and what it cost. Code checks the names, the numbers and the
order of things; whether the words mean the same is for you to read. It stops at about $3; the last call can take it
slightly over.

The Reporter summed up its made-up morning correctly in two runs on the same day, for about $0.02 or less each. It stops at about
$1. Whether it puts the right things first is for your team to judge.

If you are happy with both, copy `team.example.json` to `team.json`, put in your own team, and add:

```json
"claude": ["Record keeper", "Reporter"]
```

Every other agent stays a stand-in. Take the line out, and nothing uses Claude any more.

```mermaid
flowchart LR
  code[Coordinator] -->|only what this step may see| claude[Claude, without any tools] -->|a filled-in form| check{Checks in plain code}
  check -->|wrong, once| claude
  check -->|right| person[A person, or the morning page]
```

- **What Claude sees:** the Record keeper sends the question, the answer and the current decisions. The Reporter sends the facts of the
  morning page. Both go to Anthropic, so check that your team may do that. The usual model, Claude Opus 5.6, keeps data for 30 days.
- **What it can do:** nothing but fill in a form. It has no tools, no files and no keys.
- **Money:** each call is counted at the prices in `src/claude.ts`, so check those now and then. A call that is cut off counts as the
  most it can have cost. Set a spending limit in the Claude Console too: this program can only count what it knows about.
- **If the model declines by mistake,** Anthropic's recommended second model may answer instead, at its own price.
- **Another model:** add `"model": "claude-sonnet-5-6"`, for example. Only models with a known price are accepted.

## Find out whether an agent is any good

`npm run answers` shows that ten answers travel the whole way into the log. The evals ask something else: how good is an
agent's judgement, and did your last change make it better or worse? [See a recorded run](https://vaibhavvashishtha.github.io/agent-team-process/page/evals.html).

```mermaid
flowchart LR
  case[A case] --> agent[Agent] --> code{Plain code: words, numbers, order} -->|nothing wrong| judge{Judge: right meaning?} -->|unsure| person[A person reads it]
  code -->|wrong| no[Counts as wrong]
  judge -->|no| no
  judge -->|yes| yes[Counts as right]
```

```bash
npm run evals                               # the Record keeper; free, with stand-ins
npm run evals -- --agent reporter           # the Reporter; add this to any line below
npm run evals -- --save before.json         # keep a run, then change agents/record-keeper.md
npm run evals -- --against before.json      # what got better, and what got worse
npm run evals -- --claude --judge judge.ts  # real models: this costs money, and stops at about $2
```

- **What is right:** the Record keeper has to write what was meant, or ask back. The Reporter has to put the problem that holds up the
  most work first, leave out nothing important, and add no cause, blame or advice.
- **Most cases are for practice, a third stay unseen.** Reports only count the unseen ones. If you study one to improve the
  instructions, move it to the practice cases and write a new one. Nothing can stop you from opening the file: this is an agreement.
- **"Right" can still need reading.** The report says how many results the judge was unsure about. With the stand-in judge, that is
  every result in other words than expected.
- **Thirty and twenty-two are few.** One case more or less is often luck. Run it again before you believe a small change.
- **First run with the real Claude:** on 24 December 2026 Claude Opus 5.6 got all thirty of the Record keeper right, for $0.24 and without a judge. The
  stand-in gets 12. Thirteen results were in other words than expected and had to be read. Another Claude model wrote the cases and
  read those, so have a person or another company's model look too.
- **These cases are now too easy for that model.** They still show when a change makes it worse, but no longer when one makes it
  better. Add harder ones, from an attacker or from real answers.
- **First runs of the Reporter with the real Claude:** on the same day it got all twenty right, for $0.13. Reading the sentences still
  showed two weak spots: "due by" where something was late already, and work that "waits for Asha" where it waits for Asha's task.
  Code now checks two cases for the first. The instructions got a line for each, the two unseen cases that showed them became practice
  cases, and two new unseen ones took their place. The second run got all twenty-two right, for $0.15, without either weak spot.
- **The Reporter's cases are too easy as well.** They hold only the problems, not the rest of a real page.

**A judge or an attacker from any company** is one file with one function. Copy `evals/judge-yes.mjs`, call your model in it, and
report the cost. No company is built in. What a judge reads can hold hidden orders too, so give it no tools. Send it made-up cases only,
unless your team agrees that the other company may see more.

```bash
npm run evals -- --check-judge --judge judge.ts   # first: is the judge itself any good?
npm run evals -- --attack --attacker attacker.ts  # proposes new cases in evals/proposed.json
```

An attacker gets the practice cases and hands back a list of cases in the same form. They count for nothing until a person has
read them, copied them over and taken out `"proposed"`.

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

- **Proof with a real AI.** The Record keeper has passed on made-up answers only, and the Reporter on one made-up morning.
  The other agents are stand-ins, so nothing is really built, tested or released.
- **GitHub.** A name given with `--by` is taken on trust until then, so don't use this for real approvals.
- **More than one computer, or two steps at once.** State is in one folder, and steps run one after another.
- **The Merger**, and every check of branches and pull requests. The morning page says that these were not checked.
- **The four big decisions** are in the diary, but not yet in the decision log.
- **Work done by hand** goes through the Tester and Reviewer, but its size and folders are not checked.
