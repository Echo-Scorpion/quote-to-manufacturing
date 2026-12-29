// Run source and package checks serially, using the current Node binary.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { delimiter, dirname, resolve } from 'node:path';
import { existsSync } from 'node:fs';

const root = fileURLToPath(new URL('../',import.meta.url));
const node = process.execPath;
const python = process.env.PYTHON || 'python';
const flags = new Set(process.argv.slice(2));
for (const flag of flags) {
  if (!['--browser','--types','--archive','--full'].includes(flag)) {
    throw new Error('Unknown check option ' + flag);
  }
}
const env = {...process.env, NODE:node, npm_config_offline:'true', npm_config_update_notifier:'false'};
const path = Object.keys(env).find(k=>k.toLowerCase()==='path') ?? 'PATH';
env[path] = dirname(node) + delimiter + env[path];
function run(binary,...args) {
  console.log('\n> ' + [binary === node ? 'node' : 'python',...args].join(' '));
  const child = spawnSync(binary,args,{cwd:root,env,stdio:'inherit',timeout:1200000});
  if (child.error) throw child.error;
  if (child.status !== 0) process.exit(child.status ?? 1);
}
console.log('Verifying ' + process.version + ' on ' + process.platform + ' ' + process.arch);
run(python,'-B','verify.py');
run(node,'tools/schema.mjs','--check');
run(node,'tools/make-example.mjs','--check');
run(python,'-B','tools/cabinet_case.py','--check');
run(node,'tools/build-viewer.mjs','--check');
run(node,'tools/run-tests.mjs');
run(python,'-B','verify.py','--run','node','cli.mjs');
run(python,'-B','tools/check_schemas.py');
run(python,'-B','tools/check_comparisons.py');
run(python,'-B','tools/split_trials.py');
run(node,'tools/check-characteristics.mjs');
run(node,'tools/check-docs.mjs');
if (flags.has('--types') || flags.has('--full')) {
  const compiler = process.env.TSC_JS ?? resolve(root,'node_modules/typescript/bin/tsc');
  if (!existsSync(compiler)) throw new Error('Set TSC_JS to a local TypeScript tsc entry file');
  run(node,compiler,'--noEmit','--strict','--target','ES2022','--module','NodeNext','--moduleResolution','NodeNext',
    '--lib','es2022','tools/typecheck.mts');
}
if (flags.has('--browser') || flags.has('--full')) run(node,'tools/browser.mjs');
const verify = ['-B','tools/check_package.py'];
if (flags.has('--full') || flags.has('--archive')) verify.push('--full');
if (flags.has('--archive')) verify.push('--archive');
run(python,...verify);
console.log('\nChecks passed for ' + process.version + '.');
