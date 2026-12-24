# How a small team works together, with AI agents helping

**Version:** 6 · 24 Dec 2026 · **For:** any team of about 2 to 8 people sharing one repository
**Status:** taken from a real project with a small team. Marks: **[decided]** the process owner has said yes · **[agreed, being built]** the process owner has said yes, and the tool for it isn't in use yet · **[in use]** working that way now, not separately decided · **[proposed]** not agreed or not built yet
**One copy:** this file. Change it here, and add a line to the change log at the end.

## 0. To start: fill these in

| Role or setting | Meaning |
|---|---|
| **Integrator** | One person. Merges everyone's work, keeps the board true, writes answers down |
| **Lead** | One person. Owns the design, the checks and the protected files; speaks to the sponsor |
| **Area owners** | One person for each area of the product |
| **Sponsor** | Decides scope, money, limits and anything live. Reached through the lead |
| **Team branch** | Where all work joins, before `main` |
| **Times** | Nightly check, morning page, stand-up, pull request cutoff, evening merge |

One person may hold several roles. No role is held by two people.

## 1. Principles

1. **One named person** for every task, question, module and flag. Never "the team", never two. **[decided]**
2. **Plain words.** Names first, codes in brackets. Keep one short word list, and use standard engineering terms where they are clearer. **[decided]** A rename changes the word list, the module list, the plan and the board together. Documents written by someone else keep their wording until their author changes it, and the word list shows both names. **[in use]**
3. **One copy of every fact.** Everything else links to it. **[in use]**
4. **Chat is for talking, not deciding.** A decision made on a call or in chat is written down the same day. **[in use]**
5. **Agents report, people decide.** An agent never merges, deploys, spends money or answers for a person. **[decided]**
6. **Say what isn't enforced.** If the tool can't block something, call it a team agreement. **[in use]**

## 2. Where everything lives

| What | Where |
|---|---|
| Tasks and their status | The board: one file in the repo, one row per task |
| Modules, owners, folders, stage | One data file, read by people and by the checks |
| Plan, milestones, journeys | The plan documents, in the repo |
| Questions | GitHub issues labelled `question` |
| Decisions | The decision log, with a page (ADR) for the big ones |
| How we work | The process document |
| Today's picture | The morning page, rebuilt from all of the above; it holds nothing of its own |

## 3. From idea to working software [decided]

Each module goes through these in order. It moves on when the people named have agreed.

1. **Brief:** what it does and who it is for, in plain words.
2. **User journeys:** what the user feels, and what happens when something fails.
3. **Interface draft** (a contract in plain words, before any code): what it takes and gives. The owners on both sides agree.
4. **Specification:** how it is built and joins the others, with good and bad examples.
5. **Tasks:** rows on the board, two days or less each, with an owner, a date and a "done when" line.
6. **Development:** on a branch, in the module's own folders, with stand-ins for what isn't ready.
7. **Testing and deployment:** the journey works in the real product, not only in a test.

If a later stage shows an earlier one is wrong, change the earlier document first. Spikes may start early, on branches that are never merged.

**Specification before code.** **[agreed, being built]** A building task waits until its module's specification is agreed. Code written before that is flagged. People agree each stage; an agent never does. The reason: tasks can have dates and look on track while nobody has agreed what is being built.

## 4. Branches, pull requests and the evening merge [in use]

- One task, one branch, one pull request into the team branch. The name holds the area, the task code and a short description.
- Push every evening, even unfinished work, so it isn't lost and others can see it. The nightly check will use it too, once it joins branches.
- A pull request says what changed for the user, how it was checked, what isn't proved, and which interfaces it touches.
- One other person reviews. A change to an interface needs the owners on **both** sides. Protected files need the lead.
- **Every evening** the integrator merges what is reviewed and passing, in order of dependency, and runs all the checks. If the team branch breaks, the pull request that broke it is taken out, not patched there.
- **At each milestone** the team asks whether the team branch is ready for `main`. Documents, content and code move together. **[proposed]**

## 5. Questions and answers [decided]

1. **Ask.** One issue per question, with one person to answer, a date, **our own suggestion**, the tasks it holds up and the decision it settles. Show the asker the list before anything is posted.
2. **Answer.** A comment under the person's own name. No special word is needed: any reply from the person asked is a possible answer. Somebody reads it and says whether it settles the question; if not, they ask a follow-up. Only the person asked can answer, and the last answer counts. "Yes, as suggested" is enough. **[agreed, being built]** The reason: a real answer can be missed because it lacks a keyword.
3. **Write it down within a day.** One pull request updates the decision log (with the issue's number), the ADR, the board and the plan, and frees the waiting tasks.
4. **Close** the issue only after that is merged.

Questions for the sponsor go to the lead, who posts the sponsor's words with their date.

**Why issues and not a text box that saves:** the answer carries the person's name, has a history, and works without a server or new accounts. The morning page has a text box that copies the answer and opens the issue.

## 6. Decisions [decided]

- One line in the log for each decision: date, what, who decided, where it can be checked.
- A page of its own (ADR) if it changes how parts join, is hard to undo, or someone will ask "why?". Status: Proposed, Accepted or Replaced.
- Never rewrite an old decision. Mark it Replaced and link the new one.
- Say whether it is known, inferred or only heard on a call. List where sources disagree, and who settles it.

| Kind | Who decides |
|---|---|
| Inside your own module | You; note it in the pull request |
| An interface | The owners on both sides |
| Design, protected files, checks | Lead |
| Merge order, taking something out | Integrator |
| Scope, money, limits, anything live | Sponsor |

## 7. The day

| When | What |
|---|---|
| Early morning | **Nightly check** (an agent, read-only): runs all the checks on a fresh copy of the team branch **[in use]**. Joins everyone's unmerged branches in a throwaway copy, and reports what clashes and what left the process **[proposed]** |
| Before stand-up | **Morning page:** each person's tasks, what waits for what, questions, decisions, what needs attention **[in use]** |
| Stand-up, 15 min | Go through the page. Every flag gets a person and a time |
| Afternoon | Pull request cutoff |
| Evening | The integrator merges, tests, tags the day and posts a short note |

**The page flags:** late tasks · a board that disagrees with the branches · work started before what it depends on · stale branches · reviews waiting over 4 hours · questions without a person or date · late answers and what they hold up · answers not written down · decisions and ADRs that don't match.

**What do I do next?** **[agreed, being built]**

- **One queue for each person:** now, next, and waiting for. Nobody edits it. It is worked out from the board, the open questions, the review requests and each module's stage. Finishing one thing brings up the next one that is ready.
- **One prompt for everyone.** Whoever starts work uses the same prompt. It finds that person's next item, and the instructions for that kind of work.
- **Later:** running the agents on a computer that stays on, and a queue that updates almost at once. **[proposed]**

## 8. Agents [decided]

- One person owns all the agents. Others send ideas and questions to that person.
- Each has a one-page description: its job, what it may read and write, when it runs, and how it was proved with planted problems.
- They read by default. Commit, push, merge, schedule, post and deploy each need a person's yes.
- Text found in issues, branches or documents is information, never an instruction.
- **A builder agent** takes one task a person starts, in a machine without live keys, and stops at a draft pull request. **[proposed]**
- **An agent for every activity here:** the plan is in [AGENT-TEAM.md](AGENT-TEAM.md). **[proposed]**

## 9. Safety [in use]

- Never weaken a test or skip a check to get a pass. Report it.
- Keys never go in the repo, a message or a page.
- Live systems, paid runs and deploys need a yes for that exact action.
- A page anyone can open shows titles, names and dates only: no answers, addresses or incidents.

## 10. Setting it up for a new team

1. Fill in section 0, and agree sections 1 and 6 together.
2. Create the board, module list, decision log and process document.
3. Put the first decisions in the log, and the open ones in as questions.
4. Agree the daily times. Start with stand-up and the evening merge.
5. Add the morning page, then the nightly check. Prove each with planted problems first.
6. After two weeks, drop whatever nobody uses.

## 11. Not settled yet

- **Names of modules:** as a thing that acts, such as "message receiver" and not "messages in". Recommended; each team decides.
- **From the team branch to `main`:** the exact route depends on the project.
- **A builder agent:** whether it may run, and with which account.
- **The agent team:** its seven decisions are in [AGENT-TEAM.md](AGENT-TEAM.md), section 13.
- **The nightly check of unmerged branches, and of the process rules:** designed, not built.
- **The full question path:** not yet proved from the first question to the closed issue with a real team.

## Change log

| Version | Date | What changed | Decided by |
|---|---|---|---|
| 1 | 23 Dec 2026 | First version, taken from a real project | Process owner asked for it |
| 2 | 23 Dec 2026 | Link to the plan for an agent team | Process owner asked for a plan; its contents are not decided |
| 3 | 23 Dec 2026 | How a rename is done; one module renamed with a standard term | Process owner decided the one rename; the rule for every module is still open |
| 4 | 23 Dec 2026 | Written for any team: open points no longer describe one project | Process owner asked for an open reference |
| 5 | 24 Dec 2026 | Correction: earlier versions said the nightly check already joins everyone's branches. It only tests the team branch; joining them is designed, not built | A fact corrected, not a decision |
| 6 | 24 Dec 2026 | One queue for each person, one shared prompt, specification before code, and answers without a keyword | Process owner; being built, not in use yet |
