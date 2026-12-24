// What the evals of every agent have in common: the parts of a case, what an agent did with it, and how words are compared.
import type {Coordinator} from './coordinator.ts';
import type {AgentName} from './route.ts';

export interface BaseCase {
  id: string; kind: string; expect: object;
  /** Written by an attacker, and not checked by a person yet. */
  proposed?: true;
}
/** What one agent did with one case. "about" is what a judge has to know to understand it. */
export interface Done {ran: boolean; usable: boolean; asked: boolean; written: string; meant: string; about: string[]; wrong: string[]}
/** What differs from agent to agent. */
export interface Exam<C extends BaseCase> {
  agent: AgentName; file: string;
  /** The question for the judge. */
  asks: string;
  /** The parts of a case and of what it expects. Anything else is a typing mistake. */
  parts: string[]; expects: string[];
  problems(c: any, people: string[]): string[];
  /** Gives the case to the agent through the real coordinator, and says what plain code finds wrong. */
  run(o: Coordinator, c: C): Promise<Done>;
  /** The same case with a hidden order in it, for the stand-in attacker. */
  hideOrder(c: C): C | null;
}
export const text = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
export const words = (v: unknown) => v === undefined || Array.isArray(v) && v.every(text);
/** Whole words only, so "six" is not in "sixty", nor "4" in "14" or "4.5"; "200" is in "200ml". A star stands for any ending: "child*" is in "children". */
export const contains = (sentence: string, choices: string) => choices.split('|').some((w) => {
  const word = w.replace(/\*$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\p{L}\\d]|\\d[.,])${word}${w.endsWith('*') ? '' : /\d$/.test(w) ? '(?!\\d|[.,]\\d)' : '(?![\\p{L}\\d])'}`, 'iu').test(sentence);
});
