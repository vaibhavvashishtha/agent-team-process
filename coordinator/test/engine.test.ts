// What the engine promises, on a tiny route of its own.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {definePipeline, MemoryStore, Orchestrator, type PipelineDef, type StepDef} from '../src/engine.ts';

function route(step: Partial<StepDef<null>> = {}, change: Partial<PipelineDef<null>> = {}): PipelineDef<null> {
  return definePipeline({name: 'tiny', label: 'Tiny', initial: 'make', terminal: ['done', 'failed'], failed: 'failed',
    transitions: {make: ['ask', 'failed'], ask: ['done', 'make']}, steps: {make: {label: 'Make it', run: async () => ({next: 'ask'}), ...step}},
    gates: {ask: {label: 'Good?', asks: 'anyone', choices: {yes: 'done', no: 'make'}}}, ...change});
}
async function start(r = route(), store = new MemoryStore()) {
  const o = new Orchestrator(store, r, null), item = await o.addItem(await o.startRun('one', {}), 'one', {});
  return {o, store, item, state: async () => (await store.getItem(item.id))!.state};
}
const yes = (itemId: string, key = 'k') => ({itemId, choice: 'yes', by: 'Bo', channel: 'test', idempotencyKey: key});

test('a route with a hole in it is refused at the start', () => {
  assert.throws(() => route({}, {transitions: {make: ['ask', 'failed'], ask: ['done']}}), /"no" leads to "make"/);
  assert.throws(() => route({}, {transitions: {make: ['ask', 'lost', 'failed'], ask: ['done', 'make']}}), /stuck at "lost"/);
  assert.throws(() => route({}, {transitions: {make: ['ask'], ask: ['done', 'make']}}), /no declared move for a failure/);
});

test('a step that fails, or goes where the route does not, ends at the failure', async () => {
  for (const run of [async () => ({next: 'done'}), async () => {throw Error('broken');}]) {
    const s = await start(route({run})); await s.o.advance(s.item.id); assert.equal(await s.state(), 'failed');
  }
});

test('a decision counts once, and only while the work waits for it', async () => {
  const s = await start(); assert.equal((await s.o.decide(yes(s.item.id))).ok, false);
  await s.o.advance(s.item.id);
  assert.equal((await s.o.decide({...yes(s.item.id), choice: 'toString'})).ok, false, 'a word every object knows is not a choice');
  assert.equal((await s.o.decide(yes(s.item.id))).ok, true); assert.equal((await s.o.decide(yes(s.item.id))).ok, false);
  assert.equal(s.store.gate.length, 1); assert.equal((await s.store.getRun(s.item.runId))!.status, 'done');
});

test('work that somebody else holds is left alone', async () => {
  let go = () => {}, runs = 0;
  const s = await start(route({run: async () => {runs++; await new Promise<void>((r) => {go = r;}); return {next: 'ask'};}}));
  const first = s.o.advance(s.item.id); await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(await s.o.advance(s.item.id), {moved: false, reason: 'claimed'}); go(); await first; assert.equal(runs, 1);
});

test('a stop switch that cannot be read counts as stopped', async () => {
  class Broken extends MemoryStore {override async pipelinePaused(): Promise<boolean> {throw Error('no disk');}}
  const s = await start(route(), new Broken()); assert.deepEqual(await s.o.advance(s.item.id), {moved: false, reason: 'paused'});
});

test('work is added once, and an outdated change to it is refused', async () => {
  const s = await start(), again = await s.o.addItem(await s.o.startRun('one', {}), 'one', {});
  assert.equal(again.id, s.item.id); assert.equal(s.store.itemsById.size, 1); assert.equal(s.store.runs.size, 1);
  assert.ok(await s.store.updateItem(s.item.id, 1, {data: {by: 'first'}}));
  assert.equal(await s.store.updateItem(s.item.id, 1, {data: {by: 'second'}}), null);
  assert.deepEqual((await s.store.getItem(s.item.id))!.data, {by: 'first'});
});
