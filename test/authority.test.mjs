import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as lib from '../index.mjs';

const all = () => JSON.parse(readFileSync(new URL('../samples/history/input.json', import.meta.url)));
function until(id) {
  const p = all();
  p.events.length = p.events.findIndex(e => e.id === id) + 1;
  return p;
}
const at = id => all().events.find(e => e.id === id);
function append(p, event) {
  p.events.push({...event,seq:p.events.length + 1});
}
const current = () => ({candidate:'P5',packageId:at('OK8').packageId});

test('acceptance evidence and the version of the comparison rules are part of the reviewed package', async () => {
  const approval = at('OK8');
  const p = until('OK8');
  const before = await lib.replay(p);
  const audit = before.candidates.at(-1).audit;
  assert.equal(audit.rules, 'quote-build/1.1');
  const next = at('P5');
  const snapshot = lib.snapshotFor(at('A4'),next);
  assert.equal(approval.packageId, await lib.fingerprint({ rules:audit.rules, snapshot, plan:next.plan }));
  p.events.find(e => e.id === 'A4').reference = 'another-acceptance';
  const r = await lib.replay(p);
  assert.equal(r.status,'stale');
  assert.equal(r.rejected.at(-1).id,'OK8');
  assert.notEqual(r.candidates.at(-1).audit.packageId,approval.packageId);
});

test('an old ruleset approval cannot carry across a rules change', async () => {
  const p = until('OK8');
  const snapshot = lib.snapshotFor(at('A4'),at('P5'));
  p.events.at(-1).packageId = await lib.fingerprint({rules:'quote-build/1.0',snapshot,plan:at('P5').plan});
  const r = await lib.replay(p);
  assert.equal(r.status,'awaiting_approval');
  assert.deepEqual(r.rejected.at(-1),{id:'OK8',code:'stale_candidate'});
});

test('incomplete cancellation evidence cannot leave the old package active for a released serial',async()=>{
  for (const scope of [[],at('A4').scope]) {
    const p = until('inspect-rails');
    const next = {...at('A4'),id:'A5',supersedes:'A4',reference:'next',scope};
    next.source.revision = '05';
    next.source.positions[0].decision = 'deferred';
    append(p,next);
    append(p,at('send-brake'));
    const report = await lib.replay(p);
    assert.equal(report.acceptance,'A4');
    assert.equal(report.status,'requires_reconciliation');
    assert.equal(report.pending,null);
    assert.deepEqual(report.conflicts,[{id:'A5',code:'released_scope_changed'}]);
    assert.deepEqual(report.rejected.slice(-2).map(e=>e.code),
      [scope.length?'acceptance_scope':'cancellation_evidence','unresolved_package']);
  }
});

test('a scope dispute during an open attempt follows its receipt and cannot spill into a retry',async()=>{
  for (const outcome of ['committed','not_committed']) {
    const p = until('send-rails');
    const successor = {...at('A4'),id:'A5',supersedes:'A4',reference:'next',scope:[]};
    successor.source.revision = '05';
    successor.source.positions[0].decision = 'deferred';
    append(p,successor);
    const waiting = await lib.replay(p);
    assert.equal(waiting.status,'pending_reconciliation');
    assert.equal(waiting.rejected.at(-1).code,'cancellation_evidence');
    append(p,{...at('receive-rails'),outcome});
    if (outcome==='committed') {
      append(p,at('inspect-rails'));
      append(p,at('send-brake'));
      const report = await lib.replay(p);
      assert.equal(report.status,'requires_reconciliation');
      assert.deepEqual(report.conflicts,[{id:'A5',code:'released_scope_changed'}]);
      assert.equal(report.pending,null);
      assert.equal(report.rejected.at(-1).code,'unresolved_package');
      assert.equal(report.stages.length,1);
    } else {
      assert.equal((await lib.replay(p)).status,'reviewed');
      append(p,{...at('send-rails'),id:'retry'});
      const {allocationId} = (await lib.replay(p)).pending;
      append(p,{...at('receive-rails'),id:'retry-receipt',attempt:'retry',reference:'confirmed',allocationId});
      const report = await lib.replay(p);
      assert.deepEqual(report.conflicts,[]);
      assert.equal(report.status,'partially_released');
    }
  }
});

test('a receipt cannot travel between stages, copies or authorization records in the same package', async () => {
  for (const edit of [
    p => { p.events.find(e => e.id === 'send-rails').copies.pop(); },
    p => { p.events.find(e => e.id === 'send-rails').stage = 'other'; },
    p => { p.events.find(e => e.id === 'OK8').reference = 'another-approval'; },
    p => { p.events.at(-1).allocationId = at('receive-brake').allocationId; }
  ]) {
    const p = until('receive-rails');
    edit(p);
    const r = await lib.replay(p);
    assert.equal(r.status,'pending_reconciliation');
    assert.equal(r.stages.length,0);
    assert.equal(r.rejected.at(-1).code,'receipt_conflict');
    assert.equal(r.conflicts.at(-1).code,'unreconciled_receipt');
  }
});

test('a different approval cannot rebind an old release attempt', async () => {
  const p = until('OK8');
  append(p,{...current(),type:'revoked',id:'recall',decision:'OK8',reference:'recall-1'});
  append(p,{...at('OK8'),id:'fresh',reference:'fresh-review'});
  append(p,at('send-rails'));
  const r = await lib.replay(p);
  assert.equal(r.pending,null);
  assert.equal(r.rejected.at(-1).code,'stale_approval');
});

test('a remembered approval reference cannot sign a different package or different set of deviations', async () => {
  const p = until('LATE');
  append(p,{...at('OK8'),reference:at('OK7').reference});
  append(p,{...at('OK8'),id:'unknown',reference:'r9',deviations:['fake']});
  const report = await lib.replay(p);
  assert.equal(report.status,'awaiting_approval');
  assert.deepEqual(report.rejected.slice(-2).map(r => r.code),['reused_decision','deviation_scope']);
});

test('late revocation on a historical release remains a conflict after the next package arrives', async () => {
  const p = until('inspect-rails');
  append(p,{...at('P5'),id:'next'});
  append(p,{...current(),type:'revoked',id:'recall',reference:'rev-1',decision:'OK8'});
  const r = await lib.replay(p);
  assert.equal(r.status,'requires_reconciliation');
  assert.equal(r.conflicts[0].code,'revoked_after_release');
  assert.equal(r.stages[0].approval,'OK8');
  assert.equal(r.decisions.at(-1).id,'recall');
});

test('a replacement acceptance during an unanswered attempt stays current for either eventual outcome', async () => {
  for (const outcome of ['committed','not_committed']) {
    const p = until('send-rails');
    const change = {...at('A4'), id:'A5',reference:'signed-5',supersedes:'A4'};
    change.source.revision = '05';
    append(p,change);
    append(p,{...at('receive-rails'),outcome});
    const r = await lib.replay(p);
    assert.equal(r.acceptance,'A5');
    assert.equal(r.candidate,null);
    assert.equal(r.status,outcome === 'committed' ? 'requires_reconciliation' : 'accepted');
    assert.equal(r.stages.length,Number(outcome === 'committed'));
  }
});

test('observation must name the committed receipt and the actual plant and job', async () => {
  const p = all();
  p.events.at(-1).receipt = 'unrelated';
  let r = await lib.replay(p);
  assert.equal(r.status,'awaiting_observation');
  assert.equal(r.rejected.at(-1).code,'observation_receipt');
  p.events.at(-1).receipt = at('receive-brake').reference;
  Object.assign(p.events.at(-1).items[0],{job:'other',plant:'elsewhere'});
  r = await lib.replay(p);
  assert.equal(r.status,'as_built_review');
  assert.deepEqual(r.stages.at(-1).observations[0].differences.map(d=>d.code).sort(),['as_built_job','as_built_plant']);
});
