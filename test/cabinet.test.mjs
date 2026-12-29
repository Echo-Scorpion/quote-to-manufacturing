import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { reviewExport } from '../index.mjs';
const read = file => JSON.parse(readFileSync(new URL('../samples/cabinet/' + file + '.json', import.meta.url)));
const expected = read('decision');
const request = read('input');
const pair = p => [p.source.entries[0].selections[0].measurements, p.builds[0].items[0].attributes];

test('onboard a second family by data alone and keep original dimensional evidence', () => {
  const r = reviewExport(request);
  assert.equal(r.status, expected.status);
  assert.equal(r.characteristics[0].accepted.width.value, expected.expectedWidthMm);
  assert.equal(r.characteristics[0].proposed.finish, expected.expectedFinish);
  assert.equal(r.evidence[0].attributes.width.unit, 'cm');
  assert.deepEqual(r.findings, []);
});

test('all nine cut-width pairs, three equivalent and six mismatched', () => {
  const centimetres = ['60','62','64'];
  const cuts = ['600','620','640'];
  for (const [a, value] of centimetres.entries()) {
    for (const [b, cut] of cuts.entries()) {
      const p = structuredClone(request);
      const [source, job] = pair(p);
      source.width.value = value;
      job.width.value = cut;
      const r = reviewExport(p);
      assert.equal(r.status, a === b ? 'match' : 'review');
      assert.equal(r.comparison.status, 'match');
      if (a !== b) {
        assert.equal(r.findings[0].code, 'characteristic_changed');
        assert.equal(r.findings[0].key, 'width');
        assert.equal(r.findings[0].accepted.value, cuts[a]);
        assert.equal(r.findings[0].proposed.value, cut);
      }
    }
  }
});

test('do not use binary rounding or implicit unit aliases', () => {
  const p = structuredClone(request);
  const [source, job] = pair(p);
  source.width = { unit: 'in', value: '1.5' };
  job.width.value = '38.100';
  assert.equal(reviewExport(p).status, 'match');
  job.width.value = '38.10000000000000000001';
  assert.equal(reviewExport(p).status, 'review');
  job.width.unit = 'MM';
  assert.equal(reviewExport(p).status, expected.missingUnit);
});

test('dropped attributes on both sides, undeclared values and changed finishes are visible', () => {
  const p = structuredClone(request);
  const [source, job] = pair(p);
  job.finish = 'maple';
  assert.equal(reviewExport(p).findings[0].key, 'finish');
  delete job.width;
  delete source.width;
  const r = reviewExport(p);
  assert.equal(r.status, 'incomplete');
  assert.deepEqual(r.gaps.map(g => g.origin), ['accepted', 'proposed']);
  assert.equal(r.findings[0].code, 'characteristic_changed');
  job.edge = 'bevel';
  assert.ok(reviewExport(p).gaps.some(g => g.code === 'unmapped_characteristic'));
});
