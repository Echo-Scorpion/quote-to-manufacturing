import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as lib from '../index.mjs';

const sample = name => JSON.parse(readFileSync(new URL('../samples/' + name + '/input.json', import.meta.url)));
const check = async p => {
  p.plan.snapshot = await lib.fingerprint(p.snapshot);
  return lib.trace(p);
};
const has = (r, code) => assert.ok(r.issues.some(i => i.code === code), JSON.stringify(r.issues));

function rightHand() {
  const p = sample('rail-plan');
  const s = p.snapshot;
  s.profile.slots.find(d => d.slot === 'brake').fields = [{key:'hand',type:'text'}];
  s.source.positions[0].lines.find(row => row.slot === 'brake').attributes = {hand:'right'};
  s.builds[0].items.find(row => row.slot === 'brake').attributes = {hand:'right'};
  s.engineering.occurrences.find(row => row.slot === 'brake').attributes = {hand:'right'};
  return p;
}

test('a correct part with missing or wrong engineering handedness cannot pass', async () => {
  const p = rightHand();
  const occurrence = p.snapshot.engineering.occurrences[2];
  const ok = await check(p);
  assert.equal(ok.status, 'match');
  const link = ok.links.find(l => l.slot === 'brake');
  assert.deepEqual(link.attributes,{hand:'right'});
  assert.equal(link.sourceLine,'D3');
  assert.equal(link.sourceDocument,'detail');
  occurrence.attributes.hand = 'left';
  const wrong = await check(p);
  assert.equal(wrong.status,'review');
  has(wrong,'engineering_characteristic');
  delete occurrence.attributes;
  const missing = await check(p);
  assert.equal(missing.status,'incomplete');
  has(missing,'missing_characteristic');
});

test('coverage distinguishes compared fields from a slot lost before comparison', () => {
  const input = sample('cabinet');
  const r = lib.reviewExport(input);
  assert.deepEqual(r.coverage,{acceptedSlots:1,mappedSlots:1,required:2,compared:2});
  input.builds[0].items = [];
  const absent = lib.reviewExport(input);
  assert.equal(absent.status,'incomplete');
  assert.equal(absent.comparison.issues[0].code,'missing_slot');
  assert.equal(absent.coverage.compared,0);
  assert.equal(absent.gaps[0].code,'unavailable_characteristics');
});

test('duplicate document evidence fails closed and discounts cannot become equipment', () => {
  const source = sample('rail-plan').snapshot.source;
  source.documents.push(source.documents[0]);
  assert.throws(() => lib.adaptQuote(source), /duplicate/);
  source.documents.pop();
  source.positions[0].lines.at(-1).slot = 'bolt';
  assert.throws(() => lib.adaptQuote(source), /unmapped/);
});

function combined() {
  const p = sample('rail-plan');
  const s = p.snapshot;
  const line = s.source.positions[0].lines[0];
  line.group = 'left-pair';
  s.source.positions[0].lines.push({ ...line, id:'T1', document:'total' });
  s.builds[0].items[0].qty = 2;
  const occurrence = s.engineering.occurrences[0];
  occurrence.sourceLines = ['T1','D1'];
  const clips = p.plan.lines[0];
  const claim = clips.sources[0];
  claim.sourceLine = 'T1';
  clips.sources.push({...claim,copy:2,sourceLine:'D1'});
  clips.qty += 2;
  const scope = {position:'02',job:'J-42',plant:'P-1',serial:'S-8'};
  s.scope.push(scope);
  s.engineering.appliesTo.push({...scope});
  s.source.positions[1] = {position:'02',decision:'accepted',lines:[
    {id:'D4',kind:'included',part:'RAIL-A',slot:'left',qty:1,document:'detail'}
  ]};
  s.builds.push({position:'02',quote:'Q-12',revision:'04',items:[{slot:'left',part:'RAIL-A',qty:1}]});
  s.engineering.occurrences.push({...occurrence,position:'02',id:'O4',sourceLines:['D4']});
  clips.sources.push({...claim,position:'02',occurrence:'O4',serial:'S-8',job:'J-42',sourceLine:'D4'});
  clips.qty += 2;
  return p;
}

test('a consolidated line retains two jobs, three identical rail copies and explicit commercial split allocations', async () => {
  const p = combined();
  const r = await check(p);
  assert.equal(r.status,'match');
  assert.deepEqual(r.links.filter(l => l.slot === 'left').map(l =>
    [l.job,l.serial,l.occurrence,l.copy,l.sourceLine,l.sourceDocument,l.qty]), [
    ['J-41','S-7','O1',1,'T1','total',2],
    ['J-41','S-7','O1',2,'D1','detail',2],
    ['J-42','S-8','O4',1,'D4','detail',2]
  ]);
  const [left,,other,secondJob] = p.plan.lines[0].sources;
  [left.sourceLine,other.sourceLine] = [other.sourceLine,left.sourceLine];
  const swapped = await check(p);
  assert.equal(swapped.status,'review');
  has(swapped,'reassigned_copy');
  [left.sourceLine,other.sourceLine] = [other.sourceLine,left.sourceLine];
  [left.job,secondJob.job] = [secondJob.job,left.job];
  assert.equal((await check(p)).issues.filter(i => i.code === 'reassigned_copy').length,2);
});

test('never invent the origin of a split, even if the totals agree', async () => {
  const p = combined();
  const occurrence = p.snapshot.engineering.occurrences[0];
  delete occurrence.sourceLines;
  const r = await check(p);
  assert.equal(r.status,'incomplete');
  has(r,'missing_source_allocation');
  occurrence.sourceLines = ['D1','D1'];
  has(await check(p),'source_allocation');
  occurrence.sourceLines = ['T1','D1'];
  delete p.plan.lines[0].sources[0].sourceLine;
  has(await check(p),'missing_source_line');
});

test('same-price reference may explain a difference but cannot erase it or set the approval status', () => {
  const {source,profile,builds} = sample('rail-plan').snapshot;
  source.reference_prices_minor = { 'RAIL-A':1500, 'RAIL-B':1500 };
  builds[0].items[1].part = 'RAIL-A';
  const r = lib.reviewExport({ source,profile,builds });
  assert.equal(r.status,'review');
  assert.equal(r.findings[0].sameReferencePrice,true);
  assert.equal(r.findings[0].code,'part_changed');
});
