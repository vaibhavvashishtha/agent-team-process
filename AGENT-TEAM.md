# An agent team for the whole development process

**Version:** 13 · 24 Dec 2026 · **Status:** a plan, all **[proposed]** unless marked. The coordinator is built, and so are the Record keeper and the Reporter, all with stand-ins instead of an AI. Those two can also run on Claude. Both have passed a small practice there, on made-up examples
**Read with:** [TEAM-PROCESS.md](TEAM-PROCESS.md), which it automates and does not replace

## 1. The plan in short

- **Eight agents do the work of all 16 activities**, from an idea to a watched release.
- **A coordinator in plain code runs them.** It decides what happens next, checks limits and stops things. It is not an AI.
- **People decide at four points:** build it, agree the design, merge, go live. Everything between those points runs by itself.
- **Agents earn freedom.** Each starts by only reporting, and gets more to do after a set number of good runs.
- **Start with the agents that only read.** The builder comes fifth, not first.

## 2. Why this shape

| What we found | What we do about it |
|---|---|
| Most coding work has few parts that can truly run side by side, and agents still coordinate badly in real time ([Anthropic](https://www.anthropic.com/engineering/multi-agent-research-system)) | One agent per task, passing on written work. Agents don't chat with each other |
| Several agents together use about 15 times the tokens of a chat (same source) | Run several at once only for reviews and research |
| A study of 150 failed runs groups the causes as system design, agents misunderstanding each other, and weak checking ([Cemri and others](https://arxiv.org/abs/2503.13657)) | Each handover has a fixed form that code checks. The agent that builds never checks its own work |
| More change without strong tests and fast feedback leads to instability ([DORA 2025](https://cloud.google.com/blog/products/ai-machine-learning/announcing-the-2025-dora-report)) | Tests come from the specification, before the code. Tasks stay at two days or less |
| Text in an issue or pull request can trick an agent that holds keys or write access ([Aikido](https://www.aikido.dev/blog/promptpwnd-github-actions-ai-agents)) | The agent works without write access. Separate plain code checks its work and saves it |
| Start with the simplest thing that works, and add complexity only when needed ([Anthropic](https://www.anthropic.com/engineering/building-effective-agents)) | Eight agents with several jobs each, not 16 agents |

## 3. The 16 activities

| # | Activity | Agent | What it hands over | Who decides |
|---|---|---|---|---|
| 1 | Brief | Planner | One page: who it is for, why, what is left out | Sponsor, through the lead |
| 2 | User journeys | Planner | What the user does and feels, and what happens when it fails | Same decision as the brief |
| 3 | Interface draft | Planner | What each module takes and gives | The owners on both sides |
| 4 | Specification | Planner | How it is built, with good and bad examples | Lead and area owner |
| 5 | Tasks | Planner | Board rows: two days or less, owner, date, "done when" | Area owner |
| 6 | Building | Builder | One branch and one draft pull request | Nobody; it goes to review |
| 7 | Tests | Tester | Tests written from the specification, before the code | Nobody; the reviewer reads them |
| 8 | Trying the journey | Tester | The journey done in the real product, with screenshots | Nobody; it goes to review |
| 9 | Review | Reviewer | Findings, each with a file, a line and a way to make it fail | One other person |
| 10 | Nightly check | Merger | What clashes when every branch is joined. **[proposed]** One project already checks its team branch every night | Integrator |
| 11 | Evening merge | Merger | A rehearsed merge order, with every check run | Integrator |
| 12 | Release | Releaser | Release notes, deploy steps, how to go back, tests after deploying | Sponsor or integrator, for that exact release |
| 13 | Watching what is live | Releaser | A new issue when errors or delays rise | Area owner |
| 14 | Questions | Record keeper | One issue per question, with reminders and what each one holds up. **[in use]** in one project, partly | The person asked |
| 15 | Decisions and the board | Record keeper | One pull request that updates the log, ADR, board and plan | The person who answered checks the words |
| 16 | Morning page and process check | Reporter | Today's page, and which rules were missed. The page is **[in use]** in one project | Nobody; the stand-up reads it |

## 4. The eight agents

| Agent | Starts when | May read | May change | Stops and asks when |
|---|---|---|---|---|
| **Planner** | An issue is marked as an idea, or a design is sent back | Repo, plans, decisions | Draft documents | Sources disagree, or a choice isn't its to make |
| **Tester** | A specification is agreed, or a build is ready | Specification and product; **not** the builder's notes | Test files; screenshots | The specification can't be tested |
| **Builder** | A task is agreed and nothing holds it up | The task, its specification and its module | Its own module's folders | It needs another module, a new package, or the specification is wrong |
| **Reviewer** | A draft pull request passes the checks | The change, the specification, the rules | Nothing: comments only | It can't run the change |
| **Merger** | Every evening and night | Every open branch | A throwaway copy | Two changes clash in meaning, not only in text |
| **Releaser** | Work is merged and a release is asked for | Release history, health of the live system | Release notes and deploy steps | Any check after a deploy fails |
| **Record keeper** | A question, answer or merge happens | Issues, decisions, board | Draft changes to documents | An answer is unclear, or disagrees with an earlier decision |
| **Reporter** | Every morning | All of the above | The morning page | It can't read a source. It says so and never shows a gap as "nothing to report" |

**Choosing the tech stack** happens once for a new product, between "Build it?" and the interface draft. The steps are in the [team process](TEAM-PROCESS.md), section 3. The Planner suggests the options, and the Reviewer plays the adversary, so there is no ninth agent. The adversary should run on another company's model if possible, because models from one company tend to share favourites. A person decides. Not built: the coordinator has no such step yet, and nothing checks a change against the list of allowed technology.

**One person owns all the agents.** **[decided]** in the team process. That person has a deputy who can stop them.

## 5. The coordinator

A small program, not an AI. For each piece of work it knows the stage, the next allowed step, who must decide, and what has been spent.

1. **Only allowed moves.** Work can't skip a stage or a person's decision.
2. **Every handover is checked.** Missing "done when" lines, files outside the module or unfinished sections go back once, then to a person.
3. **Two tries.** A builder gets two rounds of fixes. After that a person takes over.
4. **Limits.** Time, money and size for each run, and a total for each day.
5. **A stop switch.** One setting stops every agent. Anyone on the team may use it.
6. **A diary.** Every step, decision and cost is kept, so any result can be traced.

**This works, with stand-in agents.** It is in the `coordinator` folder, runs without an AI, and [an illustrated page](page/how-it-works.html) shows it running. The Record keeper and the Reporter run in it too, and [a second page](page/records.html) shows what they do. Still missing: the GitHub connection, the Merger, a real AI behind the other agents, and proof that the first two do well on Claude. Until GitHub is joined, it takes a person's name on trust.

## 6. Where people decide

| Decision | Who | What they see | If nobody answers |
|---|---|---|---|
| **Build it?** | Sponsor, through the lead | Brief and journeys | Reminder after one day; it waits |
| **Is the design right?** | Owners on both sides, and the lead | Interface, specification and tasks together | Reminder after one day; it waits |
| **Merge it?** | One other person, then the integrator | The change, test results, findings, screenshots | It stays out of tonight's merge |
| **Go live?** | Sponsor or integrator | Release notes, steps, how to go back | Nothing is deployed |

Silence never counts as yes. The choices are yes, no, or send back with a note. Questions can come at any time, and hold up only the work that depends on them.

This changes the team process in one place: the seven stages stay in order, but people approve them in two bundles instead of one by one.

## 7. How much an agent may do alone

| Level | What it may do | To move up |
|---|---|---|
| **Watch** | Report to the agents' owner only | Catches every planted problem, and 10 real runs are read |
| **Suggest** | Draft pull requests and comments; a person sends or accepts them | 20 runs, 9 in 10 accepted with small changes at most, no limit crossed |
| **Act** | Open pull requests, post questions and move work on by itself, within its limits | The highest level for now |

One crossed limit puts an agent back to **Watch**. Merging and deploying are never included: the team process says an agent never does either. **[decided]** Letting small document changes merge by themselves would need that rule to change first.

## 8. Where it runs

| Option | Good | Not good | Use |
|---|---|---|---|
| **GitHub Actions** | Reacts to issues and pull requests; the whole team sees each run; separate rights for each job | Needs its own Claude key and careful set-up | **Main choice** for agents that react to issues and pull requests |
| Claude cloud scheduled tasks | Quick to set up; no computer to keep on | Preview feature; belongs to one person's account and acts under their name | Agents that run at a set time, such as the nightly check and the morning page. That these run in the cloud is **[decided]** |
| Claude desktop scheduled tasks | Works today, with a browser | Stops when the laptop sleeps | Backup only, until the cloud version has worked two mornings in a row. Then it is switched off **[decided]** |
| An always-on computer | Full control; can hold deploy keys | Somebody has to look after it | Deploys, later |
| Claude agent teams, or Projects | Agents share a task list without extra code | Experimental, or beta; an AI does the coordinating | Not for this |

**Each run has two parts.** First the agent works, with read access and no keys except a Claude key with a spending limit, and hands over a file. Then plain code, with no AI, checks which files changed and how large the change is, and only then saves the branch or posts the comment.

**GitHub limits to plan for:** private repos need a paid plan before GitHub can block direct pushes ([rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets)). Holding a deploy until someone approves it needs an Enterprise plan in a private repo ([environments](https://docs.github.com/en/actions/managing-workflow-runs-and-deployments/managing-deployments/managing-environments-for-deployment)). So a person starts each deploy, and it never starts by itself.

## 9. Cost

- **Known:** Claude Code averages about $13 per developer per active day, and $150 to $250 a month, across companies ([Claude Code docs](https://code.claude.com/docs/en/costs)). Agents that run by themselves may use more.
- **Not known:** what one change will cost here. The practice project measures it.
- **Starting limits, to be adjusted:** $5 a run, $10 for a build, $25 a day, $200 for the trial. At a limit, work stops and a person is told.

## 10. Building it, in order

Each step starts when the one before has met its "done when".

| Step | What we build | Done when |
|---|---|---|
| **0. Ground** (built 23 Dec 2026) | Coordinator with stand-in agents, limits, stop switch, and a small practice project | A made-up idea goes from start to finish, every "no" and time-out included, without any AI or cost |
| **1. Record keeper and Reporter** (built, and can run on Claude since 24 Dec 2026; both passed a small practice with the real Claude; real answers and real mornings are still to come) | From an answer to the decision log, and the morning page. The nightly check of branches waits for the GitHub connection | Ten real answers are written down correctly |
| **2. Reviewer and Tester** | Both, on work people wrote | They catch every planted bug, and 7 in 10 findings are worth fixing |
| **3. Planner** | The five planning activities | Three ideas get through both approvals with small changes |
| **4. Builder** | Small tasks in one module | Ten tasks merged, none taken out later |
| **5. Merger and Releaser** | Evening merge rehearsal, release steps, watching | Five evening merges and two releases in the practice project, with one planned return to the old version |
| **6. A real team** | One module of a live project, with its team's agreement | The team chooses to keep it after two weeks |

## 11. How we know it helps

| Measure | Why |
|---|---|
| Work accepted with small changes at most | Shows quality |
| Problems found after merging | Shows what the checks miss |
| Findings worth fixing, out of all findings | A noisy reviewer gets ignored |
| Time people spend for each merged change | The point of all this. If it doesn't fall, stop |
| Cost for each merged change | Decides what is worth automating |
| Time spent waiting for a person's decision | Usually the real delay |

Write down the same numbers for two weeks of normal work first, or there is nothing to compare with.

**Before a change goes live, evals show whether it helps.** An eval is a set of awkward cases with a known right answer. Built for the Record keeper and the Reporter; every agent should have one before it moves up a level. [An illustrated page](page/evals.html) shows a run.

- **Some cases stay unseen.** Instructions are improved on the practice cases only. The unseen ones show whether that helps anywhere else.
- **Plain code checks first,** then a judge compares the meaning, and a person reads what the judge is unsure about.
- **The judge is tested too,** on pairs that are marked already.
- **When an agent gets everything right, the cases are too easy.** They still show when a change makes it worse, but no longer when one makes it better. The Record keeper is there now, so it needs harder ones.
- **A model from another company** may be the attacker, who thinks of new cases, or the judge. It sees made-up cases only. Its agreement is weak proof: different models [often make the same mistake](https://arxiv.org/abs/2506.07962). It never decides about real work.

## 12. What could go wrong

| Risk | What we do |
|---|---|
| Agents make more than people can review | At most two open agent pull requests per reviewer; the coordinator holds the rest |
| Tests and code share the same mistake | Different agents write them, and the tester never sees the builder's notes |
| Hidden instructions in an issue, a page or a package | Read-only runs, no live keys, and plain code between the agent and the repo |
| People approve without reading | Short summaries that lead with the risk; now and then a planted problem in a practice change |
| People lose track of their own code | Each module keeps a named owner, who can explain every merged change |
| Claude or GitHub features change | The coordinator is our own code; each agent sits behind one small connection |

## 13. Decisions needed

| # | Question | Our suggestion |
|---|---|---|
| 1 | Do people keep the four decisions, with everything between them automatic? | Yes |
| 2 | May people approve the seven stages in two bundles? | Yes: brief with journeys, then interface with specification and tasks |
| 3 | Where do the agents that react to issues and pull requests run? | GitHub Actions, with our own coordinator. Agents that run at a set time are settled: in the cloud |
| 4 | Which project comes first? | A small practice project, not a live one |
| 5 | How is it paid for? | A separate Claude key with a $200 limit for the trial |
| 6 | Do we pay for a GitHub plan that can block direct pushes? | Yes, before the Builder starts |
| 7 | Who is the deputy who can stop the agents? | Somebody other than the agents' owner |

## Change log

| Version | Date | What changed |
|---|---|---|
| 1 | 23 Dec 2026 | First plan |
| 2 | 23 Dec 2026 | Step 0 built: coordinator, limits, stop switch and practice run, with stand-in agents |
| 3 | 23 Dec 2026 | Record keeper and Reporter built with stand-ins: ten made-up answers right. Ten real answers still to do |
| 4 | 24 Dec 2026 | Correction: no project joins every branch at night yet. One checks only its team branch |
| 5 | 24 Dec 2026 | The Record keeper and the Reporter can run on Claude, tested against a made-up one. Next: the ten made-up answers with the real one, then ten real answers |
| 6 | 24 Dec 2026 | The Record keeper wrote all ten made-up answers down correctly with the real Claude, in two runs of about $0.11 each. One instruction was made clearer in between: leave out who said it, when and how. Next: ten real answers, and the Reporter |
| 7 | 24 Dec 2026 | The Reporter summed up a made-up difficult morning with the real Claude, twice, for about $0.02 or less each time. The first run showed that the page never said which tasks a stuck or late task holds up. Now it does. Next: ten real answers, then two weeks of real mornings |
| 8 | 24 Dec 2026 | Agents that run at a set time run in the cloud, with the laptop version as a backup for the first two good mornings |
| 9 | 24 Dec 2026 | Evals for the Record keeper: thirty made-up cases, ten of them unseen, with a judge and an attacker that can be any company's model. Tried with stand-ins only. The Record keeper now sees current decisions, not replaced ones |
| 10 | 24 Dec 2026 | The Record keeper got all thirty cases right with the real Claude, in one run of $0.24. No judge from another company yet: a Claude model wrote the cases and compared the meaning. Next: harder cases, and ten real answers |
| 11 | 24 Dec 2026 | Evals for the Reporter: twenty made-up mornings, seven of them unseen. They check what it puts first, what it leaves out and what it adds. Tried with a stand-in only |
| 12 | 24 Dec 2026 | Who does what when the tech stack is chosen, with the Reviewer as the adversary. A plan, not built |
| 13 | 24 Dec 2026 | The Reporter got all its cases right with the real Claude: twenty for $0.13, then twenty-two for $0.15 after its instructions were made clearer about lateness and about what waits for what. A Claude model wrote the cases and read the sentences |
