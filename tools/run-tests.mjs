// Run exactly the tests shipped to consumers, even in a working directory
// containing additional local files. Preserve Node's per-file isolation.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const { files } = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));
const tests = files.filter(path => path.startsWith('test/') && path.endsWith('.test.mjs'));
if (!tests.length) throw new Error('No package tests listed');
const result = spawnSync(process.execPath, ['--test', '--test-concurrency=1', ...tests], {
  cwd: root, stdio: 'inherit'
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
