import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import * as lib from '../index.mjs';

const read = name => JSON.parse(readFileSync(new URL('../samples/rail-plan/' + name + '.json', import.meta.url)));
const expected = read('decision');
const sample = () => read('input');
async function refresh(input) { input.plan.snapshot = await lib.fingerprint(input.snapshot); return input; }

test('trace each accepted option to consolidated demand without losing its occurrence', async () => {
  const input = sample();
  const before = structuredClone(input);
  const r = await lib.trace(input);
  assert.equal(r.status, expected.status);
  assert.equal(r.links.length, expected.links);
  const brake = r.links.find(link => link.slot === 'brake');
  for (const [key,value] of Object.entries(expected.brake)) assert.equal(brake[key], value);
  assert.deepEqual(brake.sourceLines, ['D3']);
  assert.equal(brake.quote, 'Q-12');
  assert.equal(brake.revision, '04');
  assert.equal(brake.engineeringRevision, 'E8');
  assert.deepEqual(brake.path, ['brake', 'module']);
  assert.equal(r.links.filter(l => l.material === 'CLIP').reduce((s,l) => s+l.qty,0), expected.clipTotal);
  assert.deepEqual(input, before);
});

test('same eight clips in a different engineering revision require different allocations', async () => {
  const p = sample();
  p.snapshot.engineering.revision = 'E7';
  for (const row of p.snapshot.engineering.occurrences.slice(0,2)) row.perUnit = 4;
  for (const row of p.plan.lines[0].sources) row.qty = 4;
  assert.equal((await lib.trace(await refresh(p))).status, 'match');
  p.plan.lines[0].sources[0].qty = 2;
  p.plan.lines[0].sources[1].qty = 6;
  const r = await lib.trace(p);
  assert.equal(r.status, 'review');
  assert.deepEqual(r.issues.map(i => i.code), ['requirement_quantity','requirement_quantity']);
});

test('same labels cannot preserve a stale drawing, scope, mapping or build', async () => {
  for (const change of [
    s => { s.engineering.documents[0].content += ' edited'; },
    s => { s.scope[0].serial = 'S-9'; },
    s => { s.profile.revision = '2'; },
    s => { s.builds[0].items[0].part = 'OTHER'; }
  ]) {
    const p = sample();
    change(p.snapshot);
    assert.equal((await lib.trace(p)).status, expected.sameLabelChange);
  }
});

test('reject missing or duplicated copies and reassignments even at balanced totals', async () => {
  const p = sample();
  const sources = p.plan.lines[0].sources;
  [sources[0].slot,sources[1].slot] = ['right','left'];
  assert.equal((await lib.trace(p)).status, expected.swapped);
  sources[0].slot = 'left';
  sources.pop();
  sources.push({ ...sources[0], qty: 6 });
  const r = await lib.trace(p);
  assert.equal(r.status, expected.missing);
  assert.deepEqual(new Set(r.issues.map(i => i.code)), new Set(['duplicate_copy','missing_copy']));
});

test('a proposal is incomplete if the accepted brake disappears before the material plan', async () => {
  const p = sample();
  p.snapshot.engineering.occurrences.pop();
  p.plan.lines.pop();
  const r = await lib.trace(await refresh(p));
  assert.equal(r.status, 'incomplete');
  assert.equal(r.issues[0].slot, 'brake');
  assert.equal(r.issues[0].code, 'missing_occurrence');
});
