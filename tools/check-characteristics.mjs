// Independent controlled variations, separate from the blinded classification.
// Only hand changes. Position, slot, part, price, BOM and quantity stay fixed.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fingerprint, parsePacket, replay, serviceRecord, snapshotFor } from '../index.mjs';

const source = parsePacket(readFileSync('samples/history/input.json','utf8'));
const get = id => structuredClone(source.events.find(e=>e.id===id));
const target = {plant:'P-1',serial:'S-7'};
const select = items => items.find(i=>i.slot==='brake');
const values = ['right','left',null];
function setHand(items, hand) {
  const brake = select(items);
  if (hand===null) delete brake.attributes;
  else brake.attributes = {hand};
}
const metrics = {proposals:0,exact:0,changed:0,incomplete:0,inspections:0,matched:0,different:0,missing:0};
for (const chosen of values) for (const proposed of values) for (const drawn of values) {
  const accepted = {...get('A4'),seq:1,supersedes:null};
  const candidate = {...get('P5'),seq:2};
  setHand(accepted.source.positions[0].lines,chosen);
  setHand(candidate.builds[0].items,proposed);
  setHand(candidate.engineering.occurrences,drawn);
  // These independent fictional packages have new records at creation time.
  const snapshot = snapshotFor(accepted,candidate);
  candidate.plan.snapshot = await fingerprint(snapshot);
  const packageId = await fingerprint({rules:'quote-build/1.1',snapshot,plan:candidate.plan});
  const approval = {...get('OK8'),seq:3,packageId};
  const prefix = [accepted,candidate,approval];
  const checked = await replay({format:'handoff/1',events:prefix});
  const {audit} = checked.candidates[0];
  const {review} = audit;
  const required = [chosen,proposed,drawn];
  const unavailable = required.includes(null);
  const same = !unavailable && chosen===proposed && proposed===drawn;
  metrics.proposals++;
  metrics[unavailable?'incomplete':same?'exact':'changed']++;
  assert.equal(review.comparison.status,'match');
  assert.equal(review.coverage.required,1);
  assert.equal(review.coverage.compared,Number(chosen!==null && proposed!==null));
  assert.equal(select(review.characteristics).accepted.hand??null,chosen);
  assert.equal(select(review.characteristics).proposed.hand??null,proposed);
  assert.deepEqual(review.gaps.map(g=>[g.code,g.origin,g.key]),[
    ...(chosen===null?[['missing_characteristic','accepted','hand']]:[]),
    ...(proposed===null?[['missing_characteristic','proposed','hand']]:[])
  ]);
  assert.equal(review.findings.some(f=>f.code==='characteristic_changed'),
    chosen!==null && proposed!==null && chosen!==proposed);
  assert.equal(audit.issues.some(i=>i.code==='missing_characteristic'&&i.origin==='engineering'),drawn===null);
  assert.equal(audit.status,unavailable?'incomplete':same?'match':'review');
  if (!same) {
    assert.deepEqual(checked.rejected,[{id:'OK8',code:'unresolved_package'}]);
    assert.equal(checked.decisions.length,0);
    assert.equal(checked.stages.length,0);
    continue;
  }
  assert.equal(checked.status,'reviewed');
  assert.equal(select(audit.links).attributes.hand,chosen);
  const copies = [...get('send-rails').copies,...get('send-brake').copies];
  const attempt = {...get('send-rails'),seq:4,stage:'all',packageId,copies};
  const allocationId = await fingerprint({attempt,approval,deviations:[]});
  const receipt = {...get('receive-rails'),seq:5,packageId,allocationId};
  for (const actual of values) {
    const items = [...get('inspect-rails').items,...get('inspect-brake').items];
    setHand(items,actual);
    const inspection = {...get('inspect-rails'),seq:6,items};
    const history = {format:'handoff/1',events:[...prefix,attempt,receipt,inspection]};
    const service = await serviceRecord(history,target);
    const stage = service.stages[0];
    const observed = stage.observations[0];
    assert.equal(select(stage.accepted).normalized.hand,chosen);
    assert.equal(select(stage.units).attributes.hand,drawn);
    assert.equal(select(observed.items).attributes?.hand??null,actual);
    assert.equal(service.status,chosen===actual?'recorded':'as_built_review');
    assert.equal(service.historyStatus,chosen===actual?'complete':'as_built_review');
    assert.equal(observed.status,actual===null?'incomplete':chosen===actual?'match':'review');
    if (actual===null) assert.equal(observed.gaps[0].code,'missing_characteristic');
    else if (chosen!==actual) assert.equal(observed.differences[0].code,'as_built_characteristic');
    metrics.inspections++;
    metrics[actual===null?'missing':chosen===actual?'matched':'different']++;
  }
}
assert.deepEqual(metrics,{proposals:27,exact:2,changed:6,incomplete:19,inspections:6,matched:2,different:2,missing:2});
console.log(JSON.stringify(metrics));
