import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { compare } from '../index.mjs';

const json = path => JSON.parse(readFileSync(new URL('../' + path, import.meta.url), 'utf8'));
const names = readdirSync(new URL('../examples/', import.meta.url)).sort();
const packet = name => json('examples/' + name + '/input.json');

for (const name of names) {
  test(name + ' agrees with the independent reference and leaves input untouched', () => {
    const input = packet(name);
    const original = structuredClone(input);
    assert.deepEqual(compare(input), json('expected/' + name + '.json'));
    assert.deepEqual(input, original);
  });
}
