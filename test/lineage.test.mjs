import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { replay, trace, serviceRecord, fingerprint, snapshotFor, reviewExport } from '../index.mjs';

const packet = name => JSON.parse(readFileSync(new URL('../samples/' + name + '/input.json',import.meta.url)));
const read = () => packet('history');
const find = (p,id) => p.events.find(e => e.id === id);
function add(p,event) { p.events.push({...event,seq:p.events.length + 1}); }
async function refresh(p) { p.plan.snapshot = await fingerprint(p.snapshot); return trace(p); }

test('excess proposed copies cannot be attributed to a single accepted line without capacity',async()=>{
  for (const explicit of [false,true]) {
    const p = packet('rail-plan');
    p.snapshot.builds[0].items[0].qty = 2;
    const occurrence = p.snapshot.engineering.occurrences[0];
    if (explicit) occurrence.sourceLines = ['D1','D1'];
    const line = p.plan.lines[0];
    line.sources.push({...line.sources[0],copy:2});
    line.qty += 2;
    const r = await refresh(p);
    assert.ok(r.review.findings.some(f=>f.code==='quantity_changed'));
    assert.equal(r.status,'incomplete');
    assert.ok(r.issues.some(i=>i.code==='source_allocation'));
    assert.ok(!r.links.some(l=>l.occurrence===occurrence.id));
    assert.equal(r.links.length,2);
  }
});

test('do not present a demand link as verified for an inapplicable serial', async () => {
  const p = packet('rail-plan');
  p.snapshot.engineering.appliesTo[0].serial = 'S-8';
  const r = await refresh(p);
  assert.ok(r.issues.some(i=>i.code==='scope_changed'));
  assert.equal(r.links.length,0);
  p.snapshot.engineering.appliesTo = [];
  const missing = await refresh(p);
  assert.equal(missing.status,'incomplete');
  assert.equal(missing.links.length,0);
});

test('a released BOM occurrence cannot move behind the same part and printed labels', async () => {
  const p = read();
  p.events.length = 12;
  const replacement = structuredClone(find(p,'P5'));
  replacement.id = 'P6';
  replacement.engineering.occurrences[0].path = ['left','different-mount'];
  replacement.plan.snapshot = await fingerprint(snapshotFor(find(p,'A4'),replacement));
  add(p,replacement);
  const result = await replay(p);
  assert.equal(result.status,'requires_reconciliation');
  assert.equal(result.candidates.at(-1).conflicts[0].code,'changed_after_release');
});

test('committed copies cannot inherit a new engineering identity or changed drawing at equal BOM totals', async () => {
  for (const change of [
    e=>e.id='other',e=>e.revision='E9',e=>e.documents[0].revision='E9',
    e=>e.documents[0].id='other',e=>e.documents[0].content='Mount vertically at revised spacing'
  ]) {
    const p = read();
    const updated = structuredClone(find(p,'P5'));
    updated.id = 'P6';
    change(updated.engineering);
    const snapshot = snapshotFor(find(p,'A4'),updated);
    updated.plan.snapshot = await fingerprint(snapshot);
    const audit = await trace({snapshot,plan:updated.plan});
    assert.equal(audit.status,'match');
    add(p,updated);
    add(p,{...find(p,'OK8'),candidate:'P6',id:'OK9',reference:'engineering-9',packageId:audit.packageId});
    const r = await replay(p);
    assert.equal(r.status,'requires_reconciliation');
    assert.equal(r.candidates.at(-1).conflicts.length,3);
    assert.equal(r.rejected.at(-1).code,'unresolved_package');
    const service = await serviceRecord(p,{plant:'P-1',serial:'S-7'});
    assert.equal(service.status,'requires_reconciliation');
    assert.ok(service.stages.every(s=>s.units.every(u=>u.engineeringRevision==='E8')));
  }
});

test('a new acceptance that attempts to move a committed serial cannot leave old stages actionable', async () => {
  const p = read();
  const old = structuredClone(find(p,'send-brake'));
  p.events.length = 12;
  const change = structuredClone(find(p,'A4'));
  Object.assign(change,{id:'A5',reference:'signed5',supersedes:'A4'});
  change.source.revision = '05';
  change.scope[0].serial = 'S-200';
  add(p,change);
  add(p,old);
  const r = await replay(p);
  assert.equal(r.status,'requires_reconciliation');
  assert.equal(r.pending,null);
  assert.equal(r.conflicts.at(-1).code,'released_scope_changed');
  assert.equal(r.rejected.at(-1).code,'unresolved_package');
});

test('a correction must cite a distinct inspection reference', async () => {
  const p = read();
  const repeated = structuredClone(find(p,'inspect-brake'));
  Object.assign(repeated,{id:'corrected',supersedes:'inspect-brake'});
  add(p,repeated);
  const report = await replay(p);
  assert.equal(report.rejected.at(-1).code,'reused_observation');
  assert.equal(report.stages.at(-1).observations.length,1);
});

test('unexpected observed copies are visible to service on the affected serial', async () => {
  const p = read();
  const observation = find(p,'inspect-brake');
  observation.items.push({...observation.items[0],copy:2});
  const service = await serviceRecord(p,{plant:'P-1',serial:'S-7'});
  assert.equal(service.status,'as_built_review');
  assert.equal(service.stages.at(-1).observations[0].differences[0].code,'unexpected_observation');
  assert.equal(service.stages.at(-1).observations[0].items.length,2);
});

test('a required slot can be detected when it disappears in both exports', () => {
  const p = packet('cabinet');
  p.profile.slots[0].required = true;
  p.source.entries[0].selections = [];
  p.builds[0].items = [];
  const report = reviewExport(p);
  assert.equal(report.status,'incomplete');
  assert.equal(report.gaps[0].code,'required_slot_absent');
  assert.equal(report.gaps[0].slot,'door');
});

test('malformed stale events must not slip through by failing only the transition check', async () => {
  const p = read();
  const event = structuredClone(find(p,'P3'));
  event.id = 'unreadable';
  event.plan = {};
  add(p,event);
  await assert.rejects(replay(p),/plan/);
});

test('a new observation cannot replace a correction without citing its current predecessor',async()=>{
  const p = read();
  const e = structuredClone(find(p,'inspect-brake'));
  add(p,{...e,id:'correction',reference:'new',supersedes:e.id});
  add(p,{...e,id:'late',reference:'late',supersedes:e.id});
  const r = await replay(p);
  assert.equal(r.stages[1].observations.length,2);
  assert.equal(r.rejected.at(-1).code,'stale_observation');
});

test('caller changes during asynchronous digest work cannot alter a snapshot or historical replay',async()=>{
  const p = read();
  const result = replay(p);
  p.events.splice(1);
  assert.equal((await result).status,'complete');
  const plan = packet('rail-plan');
  const before = trace(plan);
  plan.plan.lines[0].sources.pop();
  assert.equal((await before).status,'match');
  assert.equal((await trace(plan)).status,'incomplete');
});
