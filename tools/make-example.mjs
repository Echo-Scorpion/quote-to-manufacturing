// Recreate the offline demonstration. Expected decisions are independently authored.
import { readFileSync, writeFileSync } from 'node:fs';
import { fingerprint, snapshotFor, RULESET } from '../index.mjs';
const sample = JSON.parse(readFileSync(new URL('../samples/rail-plan/input.json', import.meta.url)));
const { snapshot: { source, scope, profile } } = sample;
const first = structuredClone(source);
first.revision = '03';
first.positions[0].lines[2].kind = 'offered';
const events = [];
const add = (type, id, data) => events.push({ seq: events.length + 1, id, type, ...data });

function accept(id, source, supersedes) {
  add('accepted', id, { source, scope, profile, reference: 'signed-' + id, supersedes, cancellations: [] });
}
async function packageFor(id, acceptance, quote, old, swap) {
  const { snapshot: { engineering, builds }, plan } = structuredClone(sample);
  builds[0].revision = quote.revision;
  if (old) {
    plan.revision = '00';
    engineering.revision = 'E7';
    engineering.documents[0] = { id: 'drawing', revision: 'E7', content: 'Four clips per rail' };
    engineering.occurrences[0].perUnit = engineering.occurrences[1].perUnit = 4;
    for (const link of plan.lines[0].sources) link.qty = 4;
  }
  if (swap) {
    builds[0].items[1].part = engineering.occurrences[1].optionPart = 'RAIL-A';
    builds[0].items.pop();
    engineering.occurrences.pop();
    plan.lines.pop();
  }
  const snapshot = snapshotFor(events.find(e => e.id === acceptance),{engineering,builds});
  plan.snapshot = await fingerprint(snapshot);
  add('candidate', id, { acceptance, engineering, builds, plan });
  return { candidate: id, packageId: await fingerprint({ rules:RULESET, snapshot, plan }) };
}

accept('A3', first, null);
add('proposal', 'D4', { source });
await packageFor('P3', 'A3', first, true, true);
accept('A4', source, 'A3');
const e7 = await packageFor('P4', 'A4', source, true, false);
add('approval', 'OK7', { ...e7, reference: 'engineering-7', deviations:[] });
const e8 = await packageFor('P5', 'A4', source, false, false);
add('approval', 'LATE', { ...e7, reference: 'delayed-7', deviations:[] });
add('approval', 'OK8', { ...e8, reference: 'engineering-8', deviations:[] });
const approval = events.at(-1);
for (const [stage, selected] of [['rails', ['left','right']], ['brake',['brake']]]) {
  const attempt = 'send-' + stage;
  const copies = selected.map(slot => ({ position: '01', slot, copy: 1 }));
  add('attempt', attempt, { ...e8, stage, copies, approval:approval.id });
  const allocationId = await fingerprint({ attempt:events.at(-1), approval, deviations:[] });
  add('receipt', 'receive-' + stage, { attempt, packageId: e8.packageId, allocationId,
    outcome: 'committed', reference: 'erp-' + stage });
  const items = copies.map(copy => {
    const { id: occurrence, material, unit, perUnit: qty, optionPart: part } =
      sample.snapshot.engineering.occurrences.find(row => row.slot === copy.slot);
    return { ...copy, plant:'P-1',job:'J-41', serial: 'S-7', part,
      ...(copy.slot === 'brake' ? {attributes:{hand:'right'}} : {}),
      materials: [{ occurrence, material, unit, qty }] };
  });
  add('observed', 'inspect-' + stage, { attempt, receipt:'erp-' + stage,
    supersedes: null, reference: 'inspection-' + stage, items });
}
const path = new URL('../samples/history/input.json', import.meta.url);
const generated = JSON.stringify({ format: 'handoff/1', events }, null, 2) + '\n';
if (process.argv.includes('--check')) {
  if (readFileSync(path, 'utf8').replaceAll('\r\n','\n') !== generated) throw new Error('History sample is outdated');
} else writeFileSync(path,generated);
