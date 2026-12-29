import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { replay, serviceRecord, PacketError } from '../index.mjs';

const input = () => JSON.parse(readFileSync(new URL('../samples/history/input.json', import.meta.url)));
function prefix(n) {
  const p = input();
  p.events.length = n;
  return p;
}
function append(p, event) {
  p.events.push({ ...event, seq: p.events.length + 1 });
}
const at = id => input().events.find(e => e.id === id);
const target = { plant: 'P-1', serial: 'S-7' };
const bound = () => ({ candidate: 'P5', packageId: at('OK8').packageId });

test('every prefix reopens in its expected state and exact retransmissions are idempotent', async () => {
  const expected = JSON.parse(readFileSync(new URL('../samples/history/decision.json', import.meta.url)));
  for (const [i, state] of ['empty', ...expected.decisions].entries()) {
    const p = prefix(i);
    const r = await replay(p);
    assert.equal(r.status, state, 'prefix ' + i);
    p.events.push(...structuredClone(p.events));
    assert.deepEqual(await replay(p), r);
  }
});

test('a lost reply prevents overlap until a verified negative receipt permits another attempt', async () => {
  const p = prefix(10);
  append(p, { ...at('send-rails'), id: 'retry' });
  append(p, { ...at('P5'), id: 'replacement' });
  const r = await replay(p);
  assert.equal(r.pending.id, 'send-rails');
  assert.deepEqual(r.rejected.slice(-2).map(e => e.code), ['pending_reconciliation','pending_reconciliation']);
  append(p, { ...at('receive-rails'), outcome: 'not_committed' });
  append(p, { ...at('send-rails'), id: 'retry2' });
  const {allocationId} = (await replay(p)).pending;
  append(p, { ...at('receive-rails'), allocationId, attempt: 'retry2', id: 'final', reference: 'rc2' });
  const saved = await replay(p);
  assert.equal(saved.stages.length, 1);
  assert.equal(saved.uncommitted[0].id, 'send-rails');
  assert.equal(saved.stages[0].id, 'retry2');
});

test('over-allocation, conflicting IDs and a missing event cannot double supply', async () => {
  const p = prefix(12);
  append(p, { ...at('send-rails'), id: 'again', stage: 'third' });
  append(p, { ...at('send-brake'), id: 'phantom', copies: [{position:'01',slot:'brake',copy:2}] });
  const r = await replay(p);
  assert.deepEqual(r.rejected.slice(-2).map(e => e.code), ['overlapping_release','unknown_copy']);
  assert.equal(r.stages.length, 1);
  assert.equal(r.pending, null);
  p.events.push({ ...at('send-rails'), stage: 'renamed' });
  await assert.rejects(replay(p), /reused/);
  const q = input();
  q.events.splice(4,1);
  await assert.rejects(replay(q), /sequence/);
});

test('customer revision and external cancellation must be explicit and ordered', async () => {
  const p = prefix(2);
  const change = at('A4');
  change.source.positions[0].decision = 'deferred';
  change.scope = [];
  append(p, { ...change, id: 'bad' });
  append(p, { ...change, cancellations: [{ position:'01', reference:'cancel-request' }] });
  append(p, at('P3'));
  const r = await replay(p);
  assert.equal(r.status, 'cancelled');
  assert.deepEqual(r.rejected.map(e => e.code), ['cancellation_evidence', 'stale_acceptance']);
  assert.equal(r.acceptances[0].source.revision, '03');
  assert.equal(r.acceptances[1].revision, '04');
});

test('observations compare actual materials, not only a matching part label, and keep corrections', async () => {
  const p = input();
  p.events.at(-1).items[0].materials[0].qty = 2;
  const r = await replay(p);
  assert.equal(r.status, 'as_built_review');
  assert.equal(r.stages[1].observations[0].differences[0].code, 'as_built_material');
  append(p, { ...at('inspect-brake'), id: 'missing', supersedes:'inspect-brake', reference:'empty-inspection', items: [] });
  assert.equal((await replay(p)).stages[1].observations.at(-1).status, 'incomplete');
  append(p, { ...at('inspect-brake'), id: 'corrected', supersedes:'missing', reference:'second-look' });
  assert.equal((await replay(p)).status, 'complete');
  const view = await serviceRecord(p, target);
  assert.equal(view.stages[1].observations.length, 3);
  assert.equal(view.stages[1].links[0].occurrence, 'O3');
  assert.equal(view.stages[1].approval, 'engineering-8');
  assert.deepEqual((await serviceRecord(p, { ...target, serial:'S-8' })).stages, []);
});

test('reviewed substitution is directional, scoped and never erases the original finding', async () => {
  const p = prefix(3);
  const key = { candidate: 'P3', packageId: (await replay(p)).candidates[0].audit.packageId };
  const change = { ...key, type:'deviation', id:'variance', reference:'var-1',
    position:'01', slot:'right', from:'RAIL-B', to:'RAIL-A', qty:1 };
  const approve = { ...key, type:'approval', id:'signoff', reference:'review-1', deviations:['variance'] };
  append(p, { ...change, id:'reverse', from:'RAIL-A', to:'RAIL-B' });
  append(p, { ...approve, id:'too-early' });
  append(p, change);
  append(p, approve);
  append(p, { ...at('send-rails'), ...key, approval:'signoff' });
  const {allocationId} = (await replay(p)).pending;
  append(p, { ...at('receive-rails'), packageId:key.packageId, allocationId });
  const observed = at('inspect-rails');
  observed.items[1].part = 'RAIL-A';
  for (const row of observed.items) row.materials[0].qty = 4;
  append(p, observed);
  const r = await replay(p);
  assert.equal(r.status, 'complete_with_deviation');
  assert.equal(r.candidates[0].audit.status, 'review');
  assert.deepEqual(r.rejected.map(e => e.code), ['deviation_scope','unresolved_package']);
  const view = await serviceRecord(p, target);
  assert.equal(view.stages[0].deviations[0].from, 'RAIL-B');
  assert.equal(view.stages[0].links.find(l => l.slot === 'right').proposedPart,'RAIL-A');
});

test('revocation while an ERP response is outstanding preserves the receipt for reconciliation', async () => {
  const p = prefix(10);
  append(p, { type:'revoked', id:'recall', decision:'OK8', reference:'revoke-18', ...bound() });
  append(p, at('receive-rails'));
  const r = await replay(p);
  assert.equal(r.status, 'requires_reconciliation');
  assert.equal(r.stages.length, 1);
  assert.equal(r.conflicts[0].code, 'authority_changed_during_release');
});

test('withdrawn candidates and unknown confirmations fail closed', async () => {
  const p = prefix(9);
  append(p, { type:'withdrawn', id:'void', reference:'void-9', ...bound() });
  append(p, at('send-rails'));
  assert.equal((await replay(p)).status, 'withdrawn');
  append(p, at('receive-rails'));
  const r = await replay(p);
  assert.equal(r.status, 'requires_reconciliation');
  assert.equal(r.stages.length, 0);
  const q = input();
  q.events[0].type = 'permit_anything';
  await assert.rejects(replay(q), PacketError);
});

test('a successor cannot silently rebind parts already released under the same serial', async () => {
  const p = prefix(12);
  append(p, { ...at('P4'), id:'P6' });
  const result = await replay(p);
  assert.equal(result.status, 'requires_reconciliation');
  assert.equal(result.candidates.at(-1).conflicts[0].code, 'changed_after_release');
});

test('a mismatched package ID never inherits approval even with identical labels', async () => {
  const p = prefix(7);
  append(p,{ ...at('OK8'), packageId: at('OK7').packageId });
  append(p,at('send-rails'));
  const r = await replay(p);
  assert.deepEqual(r.rejected.map(e => e.code), ['stale_candidate','unresolved_package']);
  assert.equal(r.status, 'awaiting_approval');
});
