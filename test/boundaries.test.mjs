import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fingerprint, parsePacket, PacketError, reviewExport, trace } from '../index.mjs';

const read = name => parsePacket(readFileSync(new URL('../samples/' + name + '/input.json',import.meta.url),'utf8'));

test('content identity preserves array order and rejects values lossy JSON would collapse', async () => {
  assert.equal(await fingerprint({a:7,b:'b'}),await fingerprint({b:'b',a:7}));
  assert.notEqual(await fingerprint(['a','b']),await fingerprint(['b','a']));
  assert.notEqual(await fingerprint('7'),await fingerprint('0007'));
  for (const bad of [
    undefined,NaN,Infinity,1.5,new Date(0),{x:undefined},{y:Symbol('Y')},['bad',,1],{f(){return null;}},
    {get value(){return 'generated';}}, {id:'\uD800'}, Number.MAX_SAFE_INTEGER+1
  ]) await assert.rejects(fingerprint(bad),PacketError);
  const cyclic = {x:1};
  cyclic.ref = cyclic;
  await assert.rejects(fingerprint(cyclic),PacketError);
});

test('a huge contribution fan-out is rejected before materializing the repeated copies',async()=>{
  const p = read('rail-plan');
  p.snapshot.source.positions[0].lines[0].qty = 100001;
  p.snapshot.builds[0].items[0].qty = 100001;
  p.plan.snapshot = await fingerprint(p.snapshot);
  await assert.rejects(trace(p),/too many material contributions/);
});

test('a mandatory door profile detects omission by either adapter without making the brake compulsory',()=>{
  const cabinet = read('cabinet');
  cabinet.profile.slots[0].required = true;
  assert.equal(reviewExport(cabinet).status,'match');
  cabinet.profile.slots[0].required = 'yes';
  assert.throws(()=>reviewExport(cabinet),PacketError);
  const p = read('rail-plan').snapshot;
  const {source,builds,profile} = p;
  source.positions[0].lines[2].kind = 'offered';
  builds[0].items.pop();
  assert.equal(reviewExport({source,builds,profile}).status,'match');
  profile.slots[2].required = true;
  assert.equal(reviewExport({source,builds,profile}).status,'incomplete');
});

test('one occurrence cannot claim the copies of a second occurrence at equal totals',async()=>{
  const p = read('rail-plan');
  const claims = p.plan.lines[0].sources;
  [claims[0].occurrence,claims[1].occurrence] = [claims[1].occurrence,claims[0].occurrence];
  const report = await trace(p);
  assert.equal(report.status,'review');
  assert.deepEqual(report.issues.map(i => i.code),['reassigned_copy','reassigned_copy']);
  assert.deepEqual(report.links.map(l=>l.occurrence),['O3']);
});

function manyContributors(n) {
  const p = read('rail-plan');
  const selected = p.snapshot.source.positions[0].lines;
  const unit = selected[0];
  const rows = Array.from({length:n},(_,i) => ({...unit,id:'line-' + i,group:'parallel'}));
  selected.splice(0,1,...rows);
  p.snapshot.builds[0].items[0].qty = n;
  p.snapshot.engineering.occurrences[0].sourceLines = rows.map(r => r.id);
  const clips = p.plan.lines[0];
  const claim = clips.sources[0];
  clips.sources.splice(0,1,...rows.map((r,i) => ({...claim,sourceLine:r.id,copy:i+1})));
  clips.qty = 2*n+6;
  return p;
}

test('reporting a large commercial split keeps one source per copy and the complete group once',async()=>{
  const sizes = [];
  for (const n of [80,160]) {
    const p = manyContributors(n);
    p.plan.snapshot = await fingerprint(p.snapshot);
    const r = await trace(p);
    assert.equal(r.status,'match');
    assert.equal(r.review.evidence.find(e=>e.slot==='left').lines.length,n);
    const row = r.links.find(l=>l.slot==='left' && l.copy===n);
    assert.deepEqual(row.sourceLines,[row.sourceLine]);
    sizes.push(JSON.stringify(r).length);
  }
  assert(sizes[1] < sizes[0] * 2.2);
});

test('duplicate claims invalidate both links for the disputed copy even when the first was accurate',async()=>{
  const p = read('rail-plan');
  const clips = p.plan.lines[0];
  clips.sources.push({...clips.sources[0]});
  clips.qty += 2;
  const r = await trace(p);
  assert.equal(r.status,'review');
  assert.equal(r.issues[0].code,'duplicate_copy');
  assert.deepEqual(r.links.map(l=>l.occurrence),['O3','O2']);
});

test('reordering JSON members preserves the same discrepancy and content IDs',async()=>{
  const p = read('rail-plan');
  const line = p.plan.lines[0];
  Object.assign(line.sources[0], {slot:'right',job:'another',qty:4});
  const q = structuredClone(p);
  const claim = q.plan.lines[0].sources[0];
  q.plan.lines[0].sources[0] = Object.fromEntries(Object.entries(claim).reverse());
  assert.deepEqual(await trace(p),await trace(q));
});
