import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as lib from '../index.mjs';
const read = name => JSON.parse(readFileSync(new URL('../samples/history/' + name + '.json', import.meta.url)));
const expected = read('decision');
const history = () => read('input');

test('replay the discounted split quote, supersession, engineering change, stale approval and staged completion', async () => {
  const p = history();
  const old = structuredClone(p);
  const r = await lib.replay(p);
  assert.equal(r.status, expected.status);
  assert.equal(r.acceptance, expected.acceptance);
  assert.equal(r.candidate, expected.candidate);
  assert.deepEqual(r.rejected, expected.rejected);
  assert.deepEqual(r.timeline.map(e => e.status), expected.decisions);
  assert.deepEqual(r.stages.map(s => s.stage), expected.stages);
  assert.deepEqual(r.candidates[0].audit.review.comparison.issues, [expected.oldFinding]);
  assert.equal(r.candidates[0].acceptance, 'A3');
  assert.equal(r.candidates.at(-1).audit.links.length, expected.links);
  assert.deepEqual(p, old);
  assert.deepEqual(await lib.replay(JSON.parse(JSON.stringify(p))), r);
});
