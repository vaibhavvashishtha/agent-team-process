// The people, modules and limits of one team, read from a file, and who may make which decision.
import {readFileSync} from 'node:fs';
import type {Item} from './engine.ts';
import type {AgentName} from './route.ts';

export interface Module {owner: string; folders: string[]; tests: string[]}
export interface Limits {
  /** Dollars: one agent run, one build, one day, the whole trial. */
  run: number; build: number; day: number; trial: number;
  minutes: number; changedLines: number; openPerReviewer: number; reviewers: number;
}
export interface Team {
  roles: {sponsor: string; lead: string; integrator: string; agentsOwner: string; deputy: string};
  people: string[]; modules: Record<string, Module>; limits: Limits;
  /** The agents that run on Claude and cost money. Without this, every agent is a stand-in. */
  claude?: AgentName[];
  /** Which Claude model they use. */
  model?: string;
}

export function checkTeam(team: Team): Team {
  const wrong: string[] = [];
  const known = (who: string, what: string) => {if (!team.people.includes(who)) wrong.push(`${what} is "${who}", who is not in the list of people`);};
  for (const [role, who] of Object.entries(team.roles)) known(who, `the ${role}`);
  for (const role of ['sponsor', 'lead', 'integrator', 'agentsOwner', 'deputy'] as const) if (!team.roles[role]) wrong.push(`there is no ${role}`);
  if (team.roles.agentsOwner === team.roles.deputy) wrong.push('the deputy must be somebody other than the agents\' owner');
  for (const [name, m] of Object.entries(team.modules)) {
    known(m.owner, `the owner of ${name}`);
    if (!m.folders.length || !m.tests.length || [...m.folders, ...m.tests].some((f) => !f.endsWith('/') || f.startsWith('/') || f.includes('..'))) wrong.push(`${name} needs folders and test folders inside the repo, each ending in "/"`);
  }
  for (const key of ['run', 'build', 'day', 'trial', 'minutes', 'changedLines', 'openPerReviewer', 'reviewers'] as const) if (!(team.limits?.[key] > 0)) wrong.push(`the limit "${key}" is missing or not above zero`);
  if (team.claude !== undefined && !(Array.isArray(team.claude) && team.claude.every((n) => typeof n === 'string'))) wrong.push('"claude" must be a list of agents');
  if (wrong.length) throw Error('The team file is wrong: ' + wrong.join('; '));
  return team;
}
export const readTeam = (file: string): Team => checkTeam(JSON.parse(readFileSync(file, 'utf8')) as Team);

/** A question that somebody put to one person. */
export interface Asked {for: string; text: string; suggestion: string; due: string; holdsUp: string[]; askedBy: string; sponsor: boolean}

/** One yes that a decision needs. With inOrder, only the first yes still missing can be given. */
export interface Need {as: string; who: string[]}
export interface Rule {needs: Need[]; inOrder?: boolean; differentPeople?: boolean; leadMayQuoteSponsor?: boolean}

/** Who has to agree before the work at this decision moves on. */
export function ruleFor(item: Item, team: Team): Rule {
  const {sponsor, lead, integrator, agentsOwner} = team.roles, state = item.state;
  const data = item.data as {task?: {owner: string}; interface?: {modules: {name: string}[]}; question?: {for: string}; asked?: Asked; answer?: {by: string}; mustAgree?: {id: string; who: string}[]};
  if (state.endsWith('.question')) return {needs: [{as: 'the person asked', who: [data.question!.for]}]};
  if (state.endsWith('.help')) return {needs: [{as: 'a person to take over', who: [...new Set([data.task?.owner ?? data.asked?.for ?? lead, integrator, agentsOwner])]}]};
  switch (state) {
    case 'to_answer': return {needs: [{as: 'the person asked', who: [data.asked!.for]}]};
    case 'check_words': return {needs: [{as: 'the person who answered', who: [data.answer!.by]}, ...(data.mustAgree ?? []).map((m) => ({as: `the person who decided ${m.id}`, who: [m.who]}))]};
    case 'build_it': return {needs: [{as: 'the sponsor', who: [sponsor]}], leadMayQuoteSponsor: true};
    case 'design_right': {
      const owners = (data.interface?.modules ?? []).map((m) => ({as: `the owner of ${m.name}`, who: [team.modules[m.name].owner]}));
      return {needs: [...owners, {as: 'the lead', who: [lead]}]};
    }
    case 'merge_it': return {needs: [{as: 'a colleague of the task\'s owner', who: team.people.filter((p) => p !== data.task!.owner && p !== integrator)}, {as: 'the integrator', who: [integrator]}], inOrder: true, differentPeople: true};
    case 'go_live': return {needs: [{as: 'the sponsor or the integrator', who: [sponsor, integrator]}], leadMayQuoteSponsor: true};
    case 'went_wrong': return {needs: [{as: 'the sponsor or the integrator', who: [sponsor, integrator]}]};
    default: throw Error(`No rule says who decides at "${state}"`);
  }
}
