#!/usr/bin/env node
import { readFileSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { compare, explain, parsePacket, reviewExport, trace, replay } from './index.mjs';

const actions = new Map([
  ['--compare', compare], ['--explain', explain], ['--export', reviewExport],
  ['--trace', trace], ['--replay', replay]
]);
try {
  const args = process.argv.slice(2);
  const mode = args.length === 1 ? '--compare' : args.shift();
  if (args.length !== 1 || !actions.has(mode) || args[0].startsWith('--')) {
    throw new Error('Usage: quote-check [' + [...actions.keys()].join('|') + '] DIRECTORY');
  }
  const file = join(args[0], 'input.json');
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.size > 16 * 1024 * 1024) {
    throw new Error('input.json must be a regular file of at most 16 MiB');
  }
  const raw = new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(file));
  const result = await actions.get(mode)(parsePacket(raw));
  process.stdout.write(JSON.stringify(result) + '\n');
} catch (error) {
  const reason = error.syscall ? 'Cannot read input.json (' + error.code + ')' : error.message;
  process.stderr.write('quote-check: ' + reason + '\n');
  process.exitCode = 1;
}
