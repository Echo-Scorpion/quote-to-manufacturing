import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fingerprint, replay, snapshotFor, trace, serviceRecord } from '../index.mjs';
const history = () => JSON.parse(readFileSync(new URL('../samples/history/input.json',import.meta.url)));
const take = id => history().events.find(e => e.id === id);
function append(p, event) {
  const row = { ...event, seq:p.events.length + 1 };
  p.events.push(row);
  return row;
}

// Every ordered partition of three physical units, with no empty stages.
function* partitions(rest) {
  if (!rest.length) { yield []; return; }
  for (let mask = 1; mask < 2 ** rest.length; mask++) {
    const group = rest.filter((_,i) => mask & (1 << i));
    const next = rest.filter((_,i) => !(mask & (1 << i)));
    for (const tail of partitions(next)) yield [group,...tail];
  }
}
const observed = [...take('inspect-rails').items,...take('inspect-brake').items];
async function release(p, approval, stage, items) {
  const copies = items.map(({position,slot,copy})=>({position,slot,copy}));
  const {candidate,packageId} = approval;
  const event = append(p,{type:'attempt',id:'send-' + stage,stage,approval:approval.id,candidate,packageId,copies});
  const allocationId = await fingerprint({attempt:event,approval,deviations:[]});
  const receipt = append(p,{type:'receipt',id:'receipt-' + stage,attempt:event.id,allocationId,packageId,
    reference:'committed-' + stage,outcome:'committed'});
  append(p,{type:'observed',id:'record-' + stage,attempt:event.id,receipt:receipt.reference,
    reference:'observation-' + stage,supersedes:null,items});
}

test('all 13 ordered allocations of three copies reconcile exactly once and survive delivery replay',async()=>{
  let schedules = 0;
  for (const groups of partitions(observed)) {
    const p = history();
    p.events.length = 9;
    const approval = p.events.at(-1);
    for (const [idx,group] of groups.entries()) await release(p,approval,String(idx + 1),group);
    const r = await replay(p);
    assert.equal(r.status,'complete');
    assert.deepEqual(r.stages.flatMap(s=>s.units.map(u=>u.slot)).sort(),['brake','left','right']);
    for (const [i,row] of r.timeline.slice(9).entries()) {
      const finalStage = i >= (groups.length-1)*3;
      const afterReceipt = finalStage ? 'awaiting_observation' : 'partially_released';
      const afterInspection = finalStage ? 'complete' : 'partially_released';
      assert.equal(row.status,['pending_reconciliation',afterReceipt,afterInspection][i%3]);
    }
    const duplicate = {format:p.format,events:p.events.flatMap(e => [e,structuredClone(e)])};
    assert.deepEqual(await replay(duplicate),r);
    schedules++;
  }
  assert.equal(schedules,13);
});

async function submit(p, accepted, old, suffix) {
  append(p,accepted);
  const candidate = {...old, id:'build-' + suffix, acceptance:accepted.id};
  const snapshot = snapshotFor(accepted,candidate);
  candidate.plan.snapshot = await fingerprint(snapshot);
  append(p,candidate);
  const {packageId} = await trace({snapshot,plan:candidate.plan});
  return append(p,{type:'approval',id:'review-' + suffix,reference:'sign-' + suffix,
    deviations:[],candidate:candidate.id,packageId});
}

async function firstOfTwo() {
  const p = {format:'handoff/1',events:[]};
  const accepted = take('A4');
  accepted.supersedes = null;
  accepted.source.positions[1] = {position:'02',decision:'accepted',lines:[
    {id:'D4',document:'detail',kind:'included',slot:'left',part:'RAIL-A',qty:1}
  ]};
  const extra = {position:'02',job:'J-42',serial:'S-8',plant:'P-1'};
  accepted.scope.push(extra);
  const candidate = take('P5');
  candidate.builds.push({quote:'Q-12',revision:'04',position:'02',items:[{slot:'left',part:'RAIL-A',qty:1}]});
  candidate.engineering.appliesTo.push({...extra});
  candidate.engineering.occurrences.push({...candidate.engineering.occurrences[0],id:'O4',position:'02'});
  const clips = candidate.plan.lines[0];
  clips.qty += 2;
  clips.sources.push({...extra,slot:'left',copy:1,qty:2,occurrence:'O4'});
  const approval = await submit(p,accepted,candidate,'before');
  await release(p,approval,'one',observed);
  return {p,approval,extra};
}

test('cancel only the uncommitted second position after a partial release and retain the old serial history',async()=>{
  const {p,approval} = await firstOfTwo();
  assert.equal((await replay(p)).status,'partially_released');
  const next = take('A4');
  Object.assign(next,{id:'A5',reference:'new',supersedes:'A4',
    cancellations:[{position:'02',reference:'cancel-02'}]});
  next.source.revision = '05';
  const remaining = take('P5');
  remaining.builds[0].revision = '05';
  await submit(p,next,remaining,'after');
  const r = await replay(p);
  assert.equal(r.status,'complete');
  assert.equal(r.acceptance,'A5');
  assert.equal(r.stages.length,1);
  assert.equal(r.stages[0].acceptance,'A4');
  assert.equal(r.stages[0].approval,approval.id);
  assert.equal(r.acceptances[1].cancellations[0].reference,'cancel-02');
  assert.deepEqual(r.rejected,[]);
});

test('a serial retains conflicting observations in another stage without claiming extra releases',async()=>{
  for (const mode of ['extra','reassigned','unplanned']) {
    const {p,approval,extra} = await firstOfTwo();
    const item = {...observed[0],...extra,materials:[{...observed[0].materials[0],occurrence:'O4'}]};
    await release(p,approval,'two',[structuredClone(item)]);
    const observation = p.events.at(-1);
    const target = {plant:'P-1',serial:mode==='unplanned'?'S-99':'S-7'};
    if (mode==='extra') observation.items.push({...observed[0],copy:2});
    else observation.items[0].serial = target.serial;
    assert.equal((await replay(p)).status,'as_built_review');
    const service = await serviceRecord(p,target);
    assert.equal(service.status,'as_built_review');
    assert.equal(service.stages.length,mode==='unplanned'?0:1);
    assert.equal(service.observedElsewhere.length,1);
    const [evidence] = service.observedElsewhere;
    assert.equal(evidence.stage,'two');
    assert.equal(evidence.observations[0].items.length,1);
    assert.equal(evidence.observations[0].differences[0].code,
      mode==='extra'?'unexpected_observation':'as_built_serial');
    const intended = await serviceRecord(p,{plant:'P-1',serial:'S-8'});
    assert.equal(intended.status,mode==='extra'?'recorded':'as_built_review');
    append(p,{...observation,id:'recheck',reference:'inspection-3',supersedes:observation.id,items:[item]});
    const cleared = await serviceRecord(p,target);
    assert.equal(cleared.status,mode==='unplanned'?'unknown_serial':'recorded');
    assert.equal(cleared.historyStatus,'complete');
    assert.deepEqual(cleared.observedElsewhere[0].observations.map(o=>o.items.length),[1,0]);
  }
});

test('a confirmed negative receipt allows cancellation, with no manufactured items claimed',async()=>{
  const p = history();
  p.events.length = 10;
  append(p,{...take('receive-rails'),outcome:'not_committed'});
  const change = take('A4');
  change.source.positions[0].decision = 'deferred';
  change.source.revision = '05';
  append(p,{...change,id:'cancel',reference:'cancel-all',scope:[],supersedes:'A4',
    cancellations:[{position:'01',reference:'cancel-01'}]});
  const report = await replay(p);
  assert.equal(report.status,'cancelled');
  assert.equal(report.stages.length,0);
  assert.equal(report.uncommitted.length,1);
});
