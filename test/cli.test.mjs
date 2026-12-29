import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../cli.mjs', import.meta.url));
const original = readFileSync(new URL('../examples/02-same-price-swap/input.json', import.meta.url), 'utf8');
function invoke(t, source, ...options) {
  const dir = mkdtempSync(join(tmpdir(), 'fictional handoff '));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const input = join(dir, 'input.json');
  writeFileSync(input, source);
  const run = spawnSync(process.execPath, [cli, ...options, dir], { encoding: 'utf8', cwd: dir });
  assert.deepEqual(readFileSync(input), Buffer.from(source));
  return run;
}

test('an unnamed folder, spaces, UTF-8 BOM, one JSON result and a zero exit on review', t => {
  const run = invoke(t, '\uFEFF' + original);
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stderr, '');
  assert.deepEqual(JSON.parse(run.stdout), {
    status: 'review', quote: 'Q-08', accepted_positions: ['01'],
    issues: [{ position: '01', slot: 'right', code: 'part_changed' }]
  });
});

test('CLI invalid packets never issue a successful business answer', t => {
  for (const [source, reason] of [
    [original.replace('"id":', '"\\u0069d":"hidden","id":'), /duplicate.*id/i],
    [original.replace('"qty": 1', '"qty": 1.000000000000000000001'), /integer|number/i],
    [Buffer.from([0xff, 0xfe]), /encoded|utf-8/i],
    ['{"bad":true}', /quote/],
    ['{', /JSON/],
  ]) {
    const run = invoke(t, source);
    assert.equal(run.status, 1);
    assert.equal(run.stdout, '');
    assert.match(run.stderr, reason);
  }
});
