// Bundle the small, local named-export modules for browsers opening a file URL.
// No server, remote fonts, framework or runtime module loader is required.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { strict as assert } from 'node:assert';
const read = path => readFileSync(path, 'utf8').replaceAll('\r\n', '\n');
function bundle(entry) {
  const seen = new Map();
  const modules = [];
  function add(file) {
    if (seen.has(file)) return seen.get(file);
    let code = read(file);
    const exported = [];
    code = code.replace(/^import \{ ([^}]+) \} from '([^']+)';$/gm, (_, names, path) => {
      assert(path.startsWith('.'), 'Only local modules are supported');
      return 'const { ' + names + ' } = ' + add(resolve(dirname(file), path)) + ';';
    }).replace(/^export ((?:async )?(?:function|class|const)) (\w+)/gm, (_, type, name) => {
      exported.push(name);
      return type + ' ' + name;
    });
    assert(!/^(?:export|import) /m.test(code), 'Unsupported module syntax in ' + file);
    const key = 'file' + modules.length;
    seen.set(file, key);
    modules.push('const ' + key + ' = (() => {\n' + code + '\nreturn { ' + exported.join(', ') + ' };\n})();');
    return key;
  }
  add(resolve(entry));
  return modules.join('\n');
}
const files = [
  'examples/02-same-price-swap', 'examples/01-one-order-two-documents',
  'examples/03-option-not-accepted', 'examples/04-old-revision',
  'examples/05-duplicate-position', 'examples/06-deferred-build',
  'examples/07-multiple-differences', 'examples/08-two-accepted-positions',
  'samples/cabinet', 'samples/rail-plan', 'samples/history', 'samples/cabinet-service'
];
function buildReview(check) {
  const embedded = 'const builtinPackets = ' +
    JSON.stringify(files.map(dir => read(dir + '/input.json'))).replaceAll('<', '\\u003c') + ';\n';
  const script = "(() => {\n'use strict';\n" + embedded +
    bundle('web/review.mjs').replace(/<\/script/gi, '<\\/script') + '\n})();';
  const css = [read('web/base.css'), read('web/review.css')].join('\n');
  const html = [
    '<!doctype html>',
    '<html lang="en"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">',
    '<title>Handoff review · Quote to manufacturing</title>',
    '<style>', css, '</style></head><body>',
    '<header><div class="top"><div class="brand">',
    '<svg viewBox="0 0 36 36" aria-hidden="true" fill="none" stroke-linejoin="round" stroke-linecap="round" stroke-width="2.5">',
    '<rect x="1" y="1" width="34" height="34" rx="9" fill="#122b3b"/>',
    '<path stroke="#fff" d="M8 12l10-5 10 5-10 5zM8 18l10 5 10-5"/>',
    '<path stroke="#70dcc4" d="M8 24l10 5 10-5"/></svg>', 'Handoff review', '</div>',
    '<span class="offline">Local only</span></div></header>',
    '<main class="wrap"><noscript>Enable JavaScript to use this offline page.</noscript></main>',
    '<script>', script, '</script></body></html>', ''
  ].join('\n');
  if (check) assert.equal(read('review.html') === html, true, 'review.html is outdated');
  else writeFileSync('review.html', html);
  console.log('review.html ' + (check ? 'verified' : 'built'));
}
const args = process.argv.slice(2);
assert(args.every(arg => ['review','--check'].includes(arg)), 'Usage: node tools/build-viewer.mjs [--check]');
buildReview(args.includes('--check'));
