import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { replay, serviceRecord, fingerprint } from '../index.mjs';
const file = name => JSON.parse(readFileSync(new URL('../samples/cabinet-service/' + name + '.json',import.meta.url)));
const want = file('decision');
const scope = {plant:want.plant,serial:want.serial};

test('revoking a deviation cannot hide a later revocation of the committed stage approval',async()=>{
  for (const order of [['VAR-C','ENG'],['ENG','VAR-C']]) {
    const p = file('input');
    p.events.length = 7;
    const [,,variance,approval,attempt,receipt,inspection] = p.events;
    attempt.copies.pop();
    inspection.items.pop();
    receipt.allocationId = await fingerprint({attempt,approval,deviations:[variance]});
    const first = await replay(p);
    assert.equal(first.status,'partially_released');
    assert.deepEqual(first.stages[0].deviations,[]);
    for (const decision of order) p.events.push({
      type:'revoked',seq:p.events.length+1,id:'revoke-'+decision,reference:'recall-'+decision,
      candidate:approval.candidate,packageId:approval.packageId,decision
    });
    const report = await replay(p);
    assert.equal(report.status,'requires_reconciliation');
    assert.deepEqual(report.rejected,[]);
    assert.deepEqual(report.conflicts,[{code:'revoked_after_release',id:'revoke-ENG'}]);
    assert.equal((await serviceRecord(p,scope)).status,'requires_reconciliation');
    p.events.push({...p.events.at(-1),seq:10,id:'second',reference:'another',decision:'ENG'});
    assert.equal((await replay(p)).rejected.at(-1).code,'unknown_decision');
  }
});

test('service reconstructs the selected door, installed hinge copies and their original variance without a catalog', async () => {
  const p = file('input');
  const r = await replay(p);
  assert.equal(r.status,want.status);
  assert.equal(r.quote,want.quote);
  assert.deepEqual(r.timeline.map(e => e.status),want.steps);
  assert.deepEqual(r.rejected,[]);
  const record = await serviceRecord(p,scope);
  assert.equal(record.status,want.service);
  const accepted = record.stages.flatMap(s=>s.accepted);
  const door = accepted.find(row => row.slot === 'door');
  assert.equal(door.attributes.width.unit,'cm');
  assert.equal(door.normalized.width.value,want.widthMm);
  const hinges = accepted.filter(row=>row.slot==='hinge');
  assert.ok(hinges.every(row => row.part === want.selectedHinge));
  assert.deepEqual(hinges.map(h=>h.copy),want.hingeCopies);
  assert.deepEqual(hinges.map(h=>h.sourceLine),['L2','L3']);
  assert.deepEqual(record.stages.flatMap(s => s.links).filter(l=>l.slot==='hinge')
    .map(l=>[l.sourceLine,l.occurrence,l.qty]), [['L2','H',1],['L2','S',3],['L3','H',1],['L3','S',3]]);
  for (const stage of record.stages) {
    assert.equal(stage.findings[0].code,want.finding);
    assert.equal(stage.deviations[0].id,want.deviation);
    assert.equal(stage.observations[0].items.find(row => row.slot === 'hinge').part,want.installedHinge);
  }
  assert.equal((await serviceRecord(p,{...scope,plant:'another'})).status,'unknown_serial');
});

test('a door cut 20 mm short remains a service discrepancy with the exact reported value', async () => {
  const p = file('input');
  p.events[6].items[0].attributes.width = {unit:'mm',value:'600'};
  // Continuing production despite that earlier discrepancy is a separate problem.
  const disputed = await replay(p);
  assert.equal(disputed.status,'requires_reconciliation');
  assert.deepEqual(disputed.rejected.map(row=>row.code),['unresolved_package','receipt_conflict','unreleased_observation']);
  p.events.length = 7;
  const r = await serviceRecord(p,scope);
  assert.equal(r.status,'as_built_review');
  assert.deepEqual(r.stages[0].observations[0].differences[0],{
    code:'as_built_characteristic',position:'01',slot:'door',copy:1,key:'width',
    expected:{unit:'mm',value:'620'}, actual:{unit:'mm',value:'600'}
  });
  delete p.events[6].items[0].attributes.width;
  assert.equal((await serviceRecord(p,scope)).stages[0].observations[0].gaps[0].code,'missing_characteristic');
});

test('a stale deviation or missing second material occurrence cannot be hidden by an approved part', async () => {
  const p = file('input');
  p.events[3].deviations = [];
  assert.equal((await replay(p)).rejected[0].code,'deviation_scope');
  const q = file('input');
  q.events.at(-1).items[0].materials.pop();
  const r = await serviceRecord(q,scope);
  assert.equal(r.status,'as_built_review');
  assert.equal(r.stages[1].observations[0].gaps[0].code,'unconfirmed_material');
});

test('unobserved committed work is incomplete and is never treated as as-built evidence', async () => {
  const p = file('input');
  p.events.pop();
  const r = await serviceRecord(p,scope);
  assert.equal(r.status,'incomplete');
  assert.equal(r.stages.at(-1).observations.length,0);
});
