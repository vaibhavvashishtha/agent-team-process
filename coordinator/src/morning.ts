// The morning page. Plain code gathers the facts and draws the page; the Reporter only chooses what to say first.
// The page may be opened by anyone, so it shows titles, names and dates: never an answer, a note or an error text.
import {AGENT_STEPS} from './route.ts';
import type {Coordinator} from './coordinator.ts';
import type {Task} from './checks.ts';
import type {Asked} from './team.ts';
import type {Decision} from './records.ts';

export interface Flag {id: string; who: string; what: string}
export interface Facts {
  date: string; stopped: boolean; money: {today: number; day: number};
  flags: Flag[];
  needs: {who: string[]; name: string; key: string; title: string; label: string; hours: number}[];
  tasks: {key: string; title: string; owner: string; due: string; state: string; late: boolean; waits: string; done: number}[];
  questions: {key: string; title: string; who: string; due: string; state: string; holds: string[]}[];
  decisions: {id: string; date: string; title: string; by: string; status: string}[];
  /** What could not be read. A gap is always shown as a gap. */
  gaps: string[];
}
export interface Summary {points: {flag: string; text: string}[]}

const when = (d: string, o: Intl.DateTimeFormatOptions = {day: 'numeric', month: 'short'}) => {const t = new Date(d + 'T12:00:00'); return Number.isNaN(+t) ? d : t.toLocaleDateString('en-GB', o);};
const HOUR = 3_600_000, TASK_STEPS = ['waiting', 'tests', 'build', 'journey', 'review', 'merge_it', 'merged'];
const day = (t: number) => new Date(t).toLocaleDateString('en-CA');
/** What people read instead of the program's own names. */
export function plain(state: string): string {
  const [step, more] = state.split('.');
  if (more === 'help') return 'a person has to take over';
  if (more === 'question') return 'waits for an answer';
  return ({start: 'new', waiting: 'not started', fix: 'being fixed', merge_it: 'waits for a merge', merged: 'merged', stopped: 'stopped', to_answer: 'waits for an answer', write_up: 'being written down', check_words: 'words to be checked', save_record: 'being saved', recorded: 'written down'} as Record<string, string>)[step] ?? AGENT_STEPS[step]?.label.toLowerCase() ?? step;
}

export function gather(c: Coordinator, now = Date.now()): Facts {
  const today = day(now), {roles, limits} = c.team, flags: Flag[] = [], gaps: string[] = [];
  const flag = (who: string, what: string) => flags.push({id: 'F' + (flags.length + 1), who, what});
  const hours = (at: string) => Math.floor((now - Date.parse(at)) / HOUR), items = c.all().filter((i) => !i.data.facts);
  const asked = items.filter((i) => i.data.asked), open = asked.filter((i) => !['recorded', 'stopped'].includes(i.state));
  const over = (i: {state: string}) => ['merged', 'stopped'].includes(i.state), holdsUp = (keys: string[]) => keys.length ? `. It holds up ${keys.join(', ')}` : '';
  /** The tasks of the same idea that cannot start before this one is merged. */
  const after = (key: string) => {
    const i = c.find(key), t = i.data.task as Task | undefined;
    return holdsUp(t ? items.filter((o) => o.runId === i.runId && (o.data.task as Task | undefined)?.dependsOn.includes(t.id)).map((o) => o.key) : []);
  };
  if (c.store.isStopped()) flag(roles.agentsOwner, 'The stop switch is on, so no agent works');

  const needs = c.waiting().map(({item, missing, label}) => {
    // Several people may take over, but the first of them, the owner, is the one we name.
    const all = [...new Set(missing.flatMap((n) => n.who))], who = item.state.endsWith('.help') ? all.slice(0, 1) : all;
    return {who, name: missing[0].who.length > 1 && who.length > 1 ? 'Any colleague' : '', key: item.key, title: String(item.data.title), label: item.state === 'to_answer' ? 'Answer the question' : label, hours: hours(item.enteredAt)};
  });
  for (const n of needs) {
    const state = c.find(n.key).state, who = n.who.length === 1 ? n.who[0] : roles.integrator;
    if (state.endsWith('.help')) flag(who, `"${n.title}" (${n.key}) is stuck and needs a person${after(n.key)}`);
    else if (state !== 'to_answer' && state !== 'check_words' && n.hours >= (state === 'merge_it' ? 4 : 24)) flag(who, `"${n.title}" (${n.key}) has waited ${n.hours} hours for an answer to "${n.label}"${after(n.key)}`);
  }
  const tasks = items.filter((i) => i.data.task).map((i) => {
    const t = i.data.task as Task, late = !over(i) && t.due < today, at = TASK_STEPS.indexOf(i.state.split('.')[0].replace('fix', 'build'));
    if (late) flag(t.owner, `"${t.title}" (${i.key}) was due on ${when(t.due)}${after(i.key)}`);
    return {key: i.key, title: t.title, owner: t.owner, due: t.due, state: plain(i.state), late, waits: over(i) ? '' : c.heldUp(i), done: i.state === 'stopped' ? 0 : Math.max(0, at) / (TASK_STEPS.length - 1)};
  });
  for (const i of open) {
    const a = i.data.asked as Asked, holds = holdsUp(a.holdsUp), said = (i.data.answer as {at: string} | undefined)?.at;
    if (!said && a.due < today) flag(a.for, `"${a.text}" (${i.key}) should have been answered by ${when(a.due)}${holds}`);
    if (said && hours(said) >= 24) flag(a.for, `"${a.text}" (${i.key}) was answered ${hours(said)} hours ago and is not written down${holds}`);
  }

  let log: Decision[] = [];
  try {
    log = c.records.decisions();
    const pages = c.records.pages();
    for (const i of asked) if (i.state === 'recorded' && !log.some((d) => d.askedIn === i.key)) flag(roles.lead, `${i.key} was written down, but it is no longer in the decision log`);
    for (const d of log) if (d.page && !pages.includes(d.id)) flag(roles.lead, `${d.id} has no page, although the log says so`);
    for (const p of pages) if (!log.some((d) => d.id === p)) flag(roles.lead, `The page ${p} is not in the decision log`);
  } catch (e) {gaps.push(`The decision log could not be read (${(e as Error).message}), so decisions and their pages were not checked`);}
  gaps.push('Branches and pull requests were not checked: the coordinator is not joined to GitHub yet');

  return {
    date: today, stopped: c.store.isStopped(), money: {today: c.spent(now).today, day: limits.day}, flags, needs, tasks, gaps,
    questions: open.map((i) => {const a = i.data.asked as Asked; return {key: i.key, title: a.text, who: a.for, due: a.due, state: plain(i.state), holds: a.holdsUp};}),
    decisions: log.slice(-6).reverse().map((d) => ({id: d.id, date: d.date, by: d.by, status: d.status, title: String(items.find((i) => i.key === d.askedIn)?.data.title ?? 'Written by hand')})),
  };
}

const esc = (v: unknown) => String(v).replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

/** Draws the page. "missing" says why there is no summary, when there is none. */
export function draw(f: Facts, summary: Summary | null, missing = ''): string {
  const by = new Map<string, Facts['needs']>();
  for (const n of f.needs) for (const w of n.name ? [n.name] : n.who) by.set(w, [...(by.get(w) ?? []), n]);
  const first = summary?.points.map((p) => ({...f.flags.find((x) => x.id === p.flag)!, text: p.text})) ?? [], realGap = f.gaps.length > 1;
  const title = f.flags.length ? `${f.flags.length} ${f.flags.length === 1 ? 'thing needs' : 'things need'} attention` : realGap ? 'No problems found in what could be read' : 'Nothing needs attention';
  const none = (t: string) => `<p class="soft">${t}</p>`;
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Morning page, ${esc(when(f.date))}</title>
<style>
:root{color-scheme:light dark;--sea:light-dark(#bfe3ee,#0d1c24);--land:light-dark(#fbfbf2,#152a35);--ink:light-dark(#13242e,#e9f1ee);--soft:light-dark(#46606d,#a5bcc6);--line:light-dark(#c9cfc0,#2c4552);--route:light-dark(#d6127e,#ff5fb0)}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box;min-width:0}body{margin:0;background:var(--land);color:var(--ink);font:16px/1.5 Overpass,"Avenir Next",system-ui,sans-serif;overflow-wrap:anywhere}
.band{padding:clamp(24px,4vw,48px) max(16px,calc((100vw - 1160px)/2))}.sea{background:var(--sea)}
h1,h2,h3{margin:0;line-height:1.1;font-weight:800}h1{font-size:clamp(32px,5vw,48px)}h2{font-size:26px}h3{font-size:18px}p{margin:8px 0 0}.soft{color:var(--soft)}
ul{list-style:none;margin:16px 0 0;padding:0}li{border-top:1px solid color-mix(in srgb,var(--ink) 25%,transparent);padding:10px 0;display:grid;grid-template-columns:110px minmax(0,1fr);gap:16px}li b{font-weight:800}
.first li{display:block;font-size:20px;border-width:2px;border-color:var(--route)}
.gap{border:2px solid var(--route);padding:12px 16px;margin-top:20px}
.two{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:32px 56px}.people{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr));gap:24px 40px;margin-top:20px}
.task{display:grid;grid-template-columns:minmax(0,5fr) minmax(0,4fr) 170px;gap:8px 24px;align-items:center;border-top:1px solid var(--line);padding:12px 0}
.way{height:8px;background:var(--line);position:relative}.way i{position:absolute;inset:0 auto 0 0;background:var(--ink)}.late .way i{background:var(--route)}.late .due{color:var(--route);font-weight:800}
@media(max-width:760px){.two,.task{grid-template-columns:minmax(0,1fr)}li{grid-template-columns:84px minmax(0,1fr);gap:12px}.first li{font-size:18px}}
</style></head><body>
<header class="band sea"><p class="soft" style="margin:0 0 8px">${esc(when(f.date, {weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'}))}</p><h1>${title}</h1>
${first.length ? `<ul class="first">${first.map((p) => `<li>${esc(p.text)}</li>`).join('')}</ul>` : ''}
${missing ? `<p class="gap">There is no summary today: ${esc(missing)}. Everything below is complete without it.</p>` : ''}
${realGap ? `<p class="gap">${esc(f.gaps.slice(0, -1).join('. '))}.</p>` : ''}</header>
<main>
<section class="band"><h2>Who is needed</h2>${by.size ? `<div class="people">${[...by].map(([w, ns]) => `<div><h3>${esc(w)}</h3>${ns.map((n) => `<p>${esc(n.title)}<br><span class="soft">${esc(n.label)} (${esc(n.key)}), waiting ${n.hours < 1 ? 'less than an hour' : `${n.hours} h`}</span></p>`).join('')}</div>`).join('')}</div>` : none('Nobody has to decide or answer anything.')}</section>
<section class="band sea"><h2>Everything to sort out</h2>${f.flags.length ? `<ul>${f.flags.map((x) => `<li><b>${esc(x.who)}</b><span>${esc(x.what)}</span></li>`).join('')}</ul>` : none(realGap ? 'Nothing in the parts that could be read.' : 'Nothing today.')}</section>
<section class="band"><h2>Tasks</h2><div style="margin-top:16px">${f.tasks.map((t) => `<div class="task${t.late ? ' late' : ''}"><div><b>${esc(t.title)}</b><br><span class="soft">${esc(t.owner)}, ${esc(t.key)}</span></div><div><div class="way"><i style="width:${Math.round(t.done * 100)}%"></i></div><span class="soft">${esc(t.state)}${t.waits ? `; ${esc(t.waits)}` : ''}</span></div><div class="due">${t.late ? 'late, ' : ''}due ${esc(when(t.due))}</div></div>`).join('') || none('No tasks yet.')}</div></section>
<section class="band sea"><div class="two"><div><h2>Open questions</h2>${f.questions.length ? `<ul>${f.questions.map((q) => `<li><b>${esc(q.who)}</b><span>${esc(q.title)}<br><span class="soft">${esc(q.key)}, due ${esc(when(q.due))}, ${esc(q.state)}${q.holds.length ? `. Holds up ${esc(q.holds.join(', '))}` : ''}</span></span></li>`).join('')}</ul>` : none('None.')}</div>
<div><h2>Latest decisions</h2>${f.decisions.length ? `<ul>${f.decisions.map((d) => `<li><b>${esc(d.id)}</b><span>${esc(d.title)}<br><span class="soft">${esc(d.by)}, ${esc(when(d.date))}${d.status === 'Current' ? '' : `. ${esc(d.status)}`}</span></span></li>`).join('')}</ul>` : none(realGap ? 'The log could not be read.' : 'None yet.')}</div></div></section>
<footer class="band"><p class="soft" style="margin:0">Agents used $${f.money.today.toFixed(2)} of $${f.money.day.toFixed(2)} today. ${esc(f.gaps.at(-1))}.</p></footer>
</main></body></html>
`;
}
