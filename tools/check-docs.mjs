import { strict as assert } from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const read = path => readFileSync(path,'utf8').replaceAll('\r\n','\n');
let links = 0;
let examples = 0;
const docs = [
  'README.md', 'SPEC.md', 'CONTRIBUTING.md', 'CODE_OF_CONDUCT.md', 'SECURITY.md', 'THIRD_PARTY.md',
  'docs/contract.md', 'docs/history.md', 'docs/troubleshooting.md',
  '.github/ISSUE_TEMPLATE/bug_report.md', '.github/ISSUE_TEMPLATE/feature_request.md',
  '.github/PULL_REQUEST_TEMPLATE.md'
];
for (const path of docs) {
  const doc = read(path);
  for (const [,link] of doc.matchAll(/\[[^\]\n]*\]\(([^)\n]+)\)/g)) {
    if (link.startsWith('https://')) {
      assert.equal(new URL(link).protocol, 'https:');
      continue;
    }
    const [url,fragment] = link.split('#');
    const target = resolve(dirname(path),url);
    assert(existsSync(target),path + ' missing ' + link);
    if (fragment) {
      const headings = [...read(target).matchAll(/^#+ (.+)$/gm)].map(m => m[1].toLowerCase().replaceAll(' ','-'));
      assert(headings.includes(fragment),path + ' missing ' + fragment);
    }
    links++;
  }
  if (path !== 'README.md' && path !== 'docs/history.md') continue;
  // These two guides contain the checked JavaScript snippets. Feed only the
  // example source to Node, never pass prose or a command string to a shell.
  for (const [,script] of doc.matchAll(/\x60{3}js\n([\s\S]*?)\n\x60{3}/g)) {
    const run = spawnSync(process.execPath,['--input-type=module'],{input:script,encoding:'utf8',timeout:60000});
    assert.equal(run.status,0,run.stderr);
    if (path === 'README.md') {
      assert.match(run.stdout,/Restore the accepted part/);
    } else {
      assert.match(run.stdout,/match/);
      assert.match(run.stdout,/stale_candidate/);
      assert.match(run.stdout,/recorded/);
    }
    examples++;
  }
}
assert.equal(examples,2);
const result = read('README.md').match(/\x60{3}json\n([\s\S]*?)\n\x60{3}/)[1];
assert.deepEqual(JSON.parse(result),JSON.parse(read('expected/02-same-price-swap.json')));
const demo = 'node cli.mjs examples/02-same-price-swap';
assert(read('README.md').split('\n').includes(demo));
const cli = spawnSync(process.execPath, demo.split(' ').slice(1), { encoding: 'utf8', timeout: 30000 });
assert.equal(cli.status, 0, cli.stderr);
assert.equal(cli.stderr, '');
assert.equal(cli.stdout, result + '\n');
console.log(links + ' local links, ' + examples + ' runnable modules and the exact README output verified.');
