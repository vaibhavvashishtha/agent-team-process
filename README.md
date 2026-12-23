# Team process and agent team

How a small team takes an idea to a live release, and a team of agents that does most of the steps while people keep the decisions.
It is a reference: read it, run it, and copy what is useful to you. All names and examples are made up.

**The idea in four lines**

- Agents do the steps. People make four decisions: build it, is the design right, merge it, go live.
- A plain program, not an AI, decides what happens next, who may decide, and what may be spent.
- Every handover is a fixed form that code checks. An agent never saves, merges or deploys anything itself.
- Silence never counts as yes.

**What works today:** the whole route, a Record keeper and a Reporter, all with stand-ins: no AI, no keys, no cost.
**What doesn't yet:** a real AI behind any agent, and the connection to GitHub.

**See it without installing anything:** [the plan and process](https://vaibhavvashishtha.github.io/agent-team-process/page/) · [a recorded run](https://vaibhavvashishtha.github.io/agent-team-process/page/how-it-works.html) ·
[an answer on its way to the decision log](https://vaibhavvashishtha.github.io/agent-team-process/page/records.html) · [a sample morning page](https://vaibhavvashishtha.github.io/agent-team-process/page/morning.html)

## Where to begin

| You want to | Go to |
|---|---|
| See it work | [A recorded run](https://vaibhavvashishtha.github.io/agent-team-process/page/how-it-works.html), then [an answer on its way to the log](https://vaibhavvashishtha.github.io/agent-team-process/page/records.html) |
| Run it | [coordinator/](coordinator/README.md): `npm install`, then `npm run demo` |
| Put in your own agents | [The coordinator's guide](coordinator/README.md#put-in-your-own-agents) |
| Use the way of working without agents | [TEAM-PROCESS.md](TEAM-PROCESS.md), section 10 |
| Read the whole plan and its reasons | [AGENT-TEAM.md](AGENT-TEAM.md) |

## Changing it

The documents and the program are the only copies. `node page/build.mjs` makes every page in `page/` again from them and from fresh
practice runs, so change those and never the built pages. Run `npm run check` and `npm test` in `coordinator/` first.

## Licence

[MIT](LICENSE): use, change and share it, and keep the copyright notice.
