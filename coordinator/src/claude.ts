// Real agents: the Record keeper and the Reporter on Claude. Each makes one call and hands over a form. It gets no tools, so it
// can't read, save or send anything itself. Its instructions are in agents/, and checks.ts judges what comes back.
import type Anthropic from '@anthropic-ai/sdk';
import {readFileSync} from 'node:fs';
import type {Agent, Agents, Job} from './coordinator.ts';
import type {AgentName} from './route.ts';
import {standIns} from './standins.ts';
import type {Asked, Team} from './team.ts';

export const MODEL = 'claude-opus-5-6';
const MOST_WORDS = 16_000;
/** Dollars for a million tokens, in and out, checked on 24 Dec 2026: https://platform.claude.com/docs/en/about-claude/pricing */
const PRICES: Record<string, [number, number]> = {'claude-opus-5-6': [4, 20], 'claude-opus-5-5': [4, 20], 'claude-sonnet-5-6': [2, 10], 'claude-sonnet-5-5': [2, 10], 'claude-sonnet-5': [2, 10], 'claude-opus-5': [5, 25], 'claude-opus-4-8': [5, 25]};
/** The models an agent may run on. The others above only step in when one of these declines. */
export const MODELS = ['claude-opus-5-6', 'claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-6', 'claude-sonnet-5-5'];
/** How often the SDK sends a call again by itself. */
const AGAIN = 2;
/** For a model we have no price for: better to count too much than too little. */
const DEAREST: [number, number] = [10, 50];

const words = {type: 'string'}, listOf = (items: object) => ({type: 'array', items}), orNull = (s: object) => ({anyOf: [s, {type: 'null'}]});
const form = (properties: Record<string, object>) => ({type: 'object', properties, required: Object.keys(properties), additionalProperties: false});

interface Hands {file: string; schema: Record<string, unknown>; handOver(out: any, job: Job): unknown}
/** The agents that exist, with the form each must fill in. */
const HANDS: Partial<Record<AgentName, Hands>> = {
  'Record keeper': {
    file: 'record-keeper.md',
    schema: form({
      record: orNull(form({decision: words, sure: {type: 'string', enum: ['known', 'inferred', 'heard']}, replaces: listOf(words), page: orNull(form({why: words, options: listOf(words), result: words}))})),
      question: orNull(form({text: words, suggestion: words})),
    }),
    // Plain code decides who is asked: the person whose answer this is.
    handOver: (out, {given}) => out?.question ? {question: {...out.question, for: (given.asked as Asked).for}} : out?.record,
  },
  Reporter: {file: 'reporter.md', schema: form({points: listOf(form({flag: words, text: words}))}), handOver: (out) => out},
};

/** The part of an agent's page that is meant for the model. */
export function instructions(file: string): string {
  const part = readFileSync(new URL('../agents/' + file, import.meta.url), 'utf8').split('\n## Instructions for the model\n')[1]?.split('\n## ')[0].trim();
  if (!part) throw Error(`agents/${file} has no "Instructions for the model"`);
  return part;
}

type Usage = Pick<Anthropic.Beta.BetaUsage, 'input_tokens' | 'output_tokens' | 'cache_creation_input_tokens' | 'cache_read_input_tokens'>;
/** What one answer cost. When a second model had to step in, every try counts. */
export function costOf(model: string, usage: Anthropic.Beta.BetaUsage): number {
  const one = (m: string | null | undefined, u: Usage) => {
    const [i, o] = PRICES[m ?? model] ?? DEAREST;
    return (((u.input_tokens ?? 0) + 1.25 * (u.cache_creation_input_tokens ?? 0) + 0.1 * (u.cache_read_input_tokens ?? 0)) * i + (u.output_tokens ?? 0) * o) / 1e6;
  };
  return usage.iterations?.length ? usage.iterations.reduce((sum, u) => sum + one('model' in u ? u.model : null, u), 0) : one(model, usage);
}

const WHY: Record<string, string> = {refusal: 'Claude declined to answer', max_tokens: 'Claude ran out of room before it finished', schema_enforcement_failed: 'Claude did not fill in the form'};

function agentFor(name: AgentName, client: Anthropic, model: string, sdk: typeof Anthropic): Agent {
  const hands = HANDS[name]!, system = instructions(hands.file);
  return async (job) => {
    // People's words travel as data inside one JSON message, apart from the instructions.
    const content = JSON.stringify({given: job.given, notes: job.notes, wrongLastTime: job.wrong});
    // A call that is cut off never says what it cost, so the most it can have cost is counted.
    const most = ((content.length + system.length) / 2 * PRICES[model][0] + MOST_WORDS * PRICES[model][1]) / 1e6;
    const cutOff = () => {void job.spend(most).catch(() => {});};
    job.signal.throwIfAborted();
    job.signal.addEventListener('abort', cutOff, {once: true});
    let answer: Anthropic.Beta.BetaMessage;
    try {
      answer = await client.beta.messages.create({
        model, max_tokens: MOST_WORDS, system, messages: [{role: 'user', content}],
        output_config: {effort: 'medium', format: {type: 'json_schema', schema: hands.schema}},
        // If the model's safety check declines by mistake, Anthropic's recommended second model answers instead.
        betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
      }, {signal: job.signal});
    } catch (e) {
      if (e instanceof sdk.AuthenticationError || e instanceof sdk.PermissionDeniedError) throw Error('Claude did not accept the sign-in. Check the key');
      if (e instanceof sdk.RateLimitError) throw Error('Claude is getting too many requests. Try again later');
      if (e instanceof sdk.APIConnectionTimeoutError) {await job.spend(most * (AGAIN + 1)); throw Error('Claude took too long to answer');}
      if (e instanceof sdk.APIConnectionError) throw Error('Claude could not be reached');
      if (e instanceof sdk.APIError) throw Error(`Claude answered with an error (${e.status ?? 'no number'})`);
      if (e instanceof sdk.AnthropicError && !job.signal.aborted) throw Error('There is no sign-in for Claude. Run "ant auth login" or set ANTHROPIC_API_KEY');
      throw e;
    } finally {job.signal.removeEventListener('abort', cutOff);}
    await job.spend(costOf(model, answer.usage));
    if (answer.stop_reason !== 'end_turn') throw Error(WHY[answer.stop_reason ?? ''] ?? `Claude stopped early (${answer.stop_reason})`);
    let out: unknown;
    try {out = JSON.parse(answer.content.map((b) => b.type === 'text' ? b.text : '').join(''));} catch {throw Error('Claude did not fill in the form');}
    return hands.handOver(out, job);
  };
}

/** Stand-ins for everyone, except the agents that the team file gives to Claude. The SDK is only loaded when it is needed. */
export async function chooseAgents(team: Pick<Team, 'claude' | 'model'>, options: ConstructorParameters<typeof Anthropic>[0] = {}): Promise<Agents> {
  const names = team.claude ?? [], model = team.model ?? MODEL, agents = standIns();
  if (!names.length) return agents;
  for (const n of names) if (!Object.hasOwn(HANDS, n)) throw Error(`There is no real "${n}" yet, only ${Object.keys(HANDS).join(' and ')}`);
  if (!MODELS.includes(model)) throw Error(`"${model}" is not a model we know the price of, so its spending can't be limited. Choose ${MODELS.join(', ')}`);
  const {default: sdk} = await import('@anthropic-ai/sdk'), client = new sdk({maxRetries: AGAIN, ...options});
  for (const n of names) agents[n] = agentFor(n, client, model, sdk);
  return agents;
}

/** The model after "--claude" on the command line, the usual one when none is named, or nothing without "--claude". */
export function askedFor(argv: string[]): string | undefined {
  const at = argv.indexOf('--claude'), next = argv[at + 1];
  return at < 0 ? undefined : next?.startsWith('claude-') ? next : MODEL;
}
