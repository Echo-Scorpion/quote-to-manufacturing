import test from 'node:test';
import assert from 'node:assert/strict';
import { compare, parsePacket, PacketError } from '../index.mjs';

const part = (slot = 'A', part = '0007', qty = 2) => ({ slot, part, qty });
const pos = (position, decision = 'accepted') => ({
  position, decision, included: [part()], offered: [part('B', 'OPT', 1)]
});
const build = (position, items = [part()]) => ({ quote: 'Q', revision: '07', position, items });
const example = () => ({
  quote: { id: 'Q', revision: '07', documents: ['detail', 'summary'], positions: [pos('01')] },
  builds: [build('01')]
});
const finding = (position, code, slot = null) => ({ position, slot, code });

test('stale quotes suppress slot cascades, including a different quote at the same revision', () => {
  const p = example();
  p.builds[0] = { ...build('01', []), quote: 'Q2' };
  assert.deepEqual(compare(p).issues, [finding('01', 'quote_mismatch')]);
  p.builds[0].revision = '7';
  assert.deepEqual(compare(p).issues, [finding('01', 'quote_mismatch')]);
  p.builds[0].quote = 'Q';
  assert.deepEqual(compare(p).issues, [finding('01', 'revision_mismatch')]);
});

test('one position-level finding per blocked position, sorted as identifiers', () => {
  const p = example();
  p.quote.positions.push(pos('1'), pos('02', 'deferred'), pos('3', 'deferred'));
  p.builds = [build('3'), build('02'), build('02'), build('10'), build('001'), build('001'), build('1')];
  assert.deepEqual(compare(p), { status: 'review', quote: 'Q', accepted_positions: ['01', '1'],
    issues: [finding('001', 'duplicate_build'), finding('01', 'missing_build'),
      finding('02', 'duplicate_build'), finding('10', 'unknown_position'), finding('3', 'deferred_position')] });
});

test('changing an offered quantity is an extra, replacing a part takes precedence over quantity', () => {
  const p = example();
  p.builds[0].items = [part('B', 'OPT', 2), part('A', '7', 1)];
  assert.deepEqual(compare(p).issues, [finding('01', 'part_changed', 'A'), finding('01', 'extra_slot', 'B')]);
});

test('one optional brake becomes required only in its accepted revision', () => {
  const p = example();
  p.builds[0].items.push(part('B', 'OPT', 1));
  assert.deepEqual(compare(p).issues, [finding('01', 'offered_only', 'B')]);
  const next = structuredClone(p);
  next.quote.revision = next.builds[0].revision = '08';
  const accepted = next.quote.positions[0];
  accepted.included.push(accepted.offered.pop());
  assert.equal(compare(next).status, 'match');
  next.builds[0].items.pop();
  assert.deepEqual(compare(next).issues, [finding('01', 'missing_slot', 'B')]);
  assert.equal(compare(p).status, 'review');
});

test('slot reassignment is visible when part totals, prices and quantities are unchanged', () => {
  const p = example();
  p.reference_prices_minor = { X: 99, Y: 99 };
  p.quote.positions[0].included = [part('left','X'), part('right','Y')];
  p.builds[0].items = [part('right','X'), part('left','Y')];
  assert.deepEqual(compare(p).issues, [finding('01', 'part_changed', 'left'), finding('01', 'part_changed', 'right')]);
});

test('ambiguity and unsupported inputs fail before position filtering', () => {
  for (const mutate of [
    p => p.quote.positions.push(pos('01', 'deferred')),
    p => p.quote.positions[0].included.push(part('A', 'X')),
    p => p.quote.positions[0].offered.push(part('B', 'X')),
    p => { p.builds[0].revision = '06'; p.builds[0].items.push(part()); },
    p => { p.quote.positions[0].decision = 'pending'; },
    p => { p.quote.positions = []; },
    p => { p.builds[0].position = 1; },
    p => { p.builds[0].items[0].width = 20; },
    p => { p.builds[0].items[0].part = ' '; },
    p => { delete p.quote.documents; },
    ...[0, -1, 1.2, '2', true, null, Number.MAX_SAFE_INTEGER + 1].map(n => p => { p.builds[0].items[0].qty = n; })
  ]) {
    const p = example();
    mutate(p);
    assert.throws(() => compare(p), PacketError);
  }
});

test('identifiers are opaque text, including punctuation, prototype names and wide numeric strings', () => {
  for (const id of ['__proto__', 'constructor', 'a|b.0', '9007199254740993', '左']) {
    const p = example();
    p.builds[0].position = p.quote.positions[0].position = id;
    assert.deepEqual(compare(p).accepted_positions, [id]);
  }
  assert.deepEqual(parsePacket('{"k":"{\\\"n\\\":2}","a":[{"k":1},{"k":2}]}').a, [{ k: 1 }, { k: 2 }]);
  assert.throws(() => parsePacket('{"a":1,"a":1}'), /duplicate/);
});

test('deterministic permutations leave the complete ordered output unchanged', () => {
  const p = example();
  p.quote.positions.push(pos('03'), pos('1', 'deferred'), pos('10'));
  p.quote.positions[0].included.push(part('C'), part('D'));
  p.quote.positions[0].offered.push(part('X'));
  p.builds.push(build('10'), build('03', [part('A','0007',1)]));
  p.builds[0].items.push(part('D'), part('C'), part('B', 'OPT', 1));
  const expected = { status: 'review', quote: 'Q', accepted_positions: ['01','03','10'],
    issues: [finding('01','offered_only','B'), finding('03','quantity_changed','A')] };
  let seed = 4127;
  function shuffle(rows) {
    for (let i = rows.length - 1; i > 0; i--) {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      const j = seed % (i + 1);
      [rows[i], rows[j]] = [rows[j], rows[i]];
    }
  }
  for (let round = 0; round < 100; round++) {
    for (const rows of [p.quote.documents, p.quote.positions, p.builds,
      ...p.quote.positions.flatMap(row => [row.included, row.offered]), ...p.builds.map(row => row.items)]) shuffle(rows);
    assert.deepEqual(compare(p), expected);
  }
});
