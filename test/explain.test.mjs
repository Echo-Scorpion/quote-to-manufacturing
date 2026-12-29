import test from 'node:test';
import assert from 'node:assert/strict';
import * as library from '../index.mjs';
import { readFileSync } from 'node:fs';
const read = name => JSON.parse(readFileSync(new URL('../examples/' + name + '/input.json', import.meta.url)));
test('dealer and planner can see both values and the evidence without changing v1 output', () => {
  const packet = read('02-same-price-swap');
  const result = library.compare(packet);
  const report = library.explain(packet, result);
  assert.equal(report.status, 'review');
  assert.deepEqual(report.documents, ['Q-08-detail', 'Q-08-total']);
  const [issue] = report.findings;
  assert.equal(issue.accepted.part, 'RAIL-B');
  assert.equal(issue.proposed.part, 'RAIL-A');
  assert.equal(issue.state, 'unresolved');
  assert.ok(issue.dealer && issue.planner && issue.owner);
  assert.deepEqual(Object.keys(result.issues[0]).sort(), ['code','position','slot']);
  packet.builds[0].items[1].part = 'RAIL-B';
  assert.throws(() => library.explain(packet, result), /disagree/);
});

test('an offer remains separate from acceptance', () => {
  const [issue] = library.explain(read('03-option-not-accepted')).findings;
  assert.equal(issue.accepted, null);
  assert.equal(issue.offered.part, 'STOP-1');
  assert.equal(issue.proposed.part, 'STOP-1');
});

test('duplicate evidence retains both proposals and stale evidence stops at position', () => {
  const [duplicate] = library.explain(read('05-duplicate-position')).findings;
  assert.equal(duplicate.proposed.length, 2);
  const [old] = library.explain(read('04-old-revision')).findings;
  assert.equal(old.accepted.revision, '03');
  assert.equal(old.proposed[0].revision, '02');
});
