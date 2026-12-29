import assert from 'node:assert/strict';
import test from 'node:test';
import * as lib from '../index.mjs';

const sales = {
  format: 'quote-lines/1', id: 'Q-09', revision: '04', documents: ['detail', 'total'],
  positions: [{ position: '01', decision: 'accepted', lines: [
    { id: 'D1', document: 'detail', kind: 'included', slot: 'bolts', part: '002', qty: 2, group: 'kit' },
    { id: 'T1', document: 'total', kind: 'included', slot: 'bolts', part: '002', qty: 3, group: 'kit' },
    { id: 'T2', document: 'total', kind: 'discount', minor: -500 },
    { id: 'D2', document: 'detail', kind: 'offered', slot: 'clip', part: 'C', qty: 1 }
  ]}]
};
const book = {
  format: 'dealer-book/1', number: 'Q-09', version: '04', refs: ['detail','total'],
  entries: [{ key: '01', won: true, selections: [
    { line: 'X', ref: 'detail', bay: 'bolts', sku: '002', units: 5, chosen: true },
    { line: 'Y', ref: 'detail', bay: 'clip', sku: 'C', units: 1, chosen: false }
  ]}]
};
const builds = [{quote: 'Q-09', revision: '04', position: '01', items: [{ slot: 'bolts', part: '002', qty: 5 }]}];
const profile = { id: 'fasteners', revision: '1', slots: [{ slot: 'bolts', fields: [] }] };

test('two explicit source formats give the same decision and retain every contributing line', () => {
  const input = structuredClone({ source: sales, builds, profile });
  const lines = lib.reviewExport(input);
  const dealer = lib.reviewExport({ source: book, builds, profile });
  assert.equal(lines.status, 'match');
  assert.equal(dealer.status, 'match');
  assert.deepEqual(lines.comparison, dealer.comparison);
  assert.deepEqual(lines.evidence[0].lines, [
    { id: 'D1', document: 'detail', qty: 2 }, { id: 'T1', document: 'total', qty: 3 }
  ]);
  assert.deepEqual(lines.excluded, [{ id: 'T2', document: 'total', kind: 'discount' }]);
  assert.deepEqual(input, { source: sales, builds, profile });
  input.source.positions[0].lines.reverse();
  assert.deepEqual(lib.reviewExport(input), lines);
});

test('no implicit line grouping or double counting duplicated references', () => {
  for (const change of [
    line => { delete line.group; },
    line => { line.group = 'other'; },
    line => { line.id = 'D1'; },
    line => { line.part = '2'; },
    line => { line.document = 'unknown'; },
    line => { line.qty = Number.MAX_SAFE_INTEGER; }
  ]) {
    const source = structuredClone(sales);
    change(source.positions[0].lines[1]);
    assert.throws(() => lib.reviewExport({ source, builds, profile }), lib.PacketError);
  }
});

test('a missing slot definition cannot establish characteristic coverage', () => {
  const r = lib.reviewExport({ source: sales, builds, profile: { ...profile, slots: [] } });
  assert.equal(r.status, 'incomplete');
  assert.equal(r.gaps[0].code, 'unmapped_slot');
});
