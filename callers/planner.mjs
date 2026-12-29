// Independent ESM consumer of the installed package. Run from the project root
// or pass an absolute path to an installed copy of the fictional history.
import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parsePacket, replay, serviceRecord } from 'quote-to-manufacturing';

const folder = process.argv[2] ?? 'samples/history';
const history = parsePacket(await readFile(join(folder,'input.json'),'utf8'));
const report = await replay(history);
const [before, initial, revised] = report.candidates;
assert.equal(before.acceptance, 'A3');
assert.deepEqual(before.audit.review.excluded,[{id:'C1',document:'total',kind:'discount'}]);
assert.equal(before.audit.review.findings[0].sameReferencePrice,true);
assert.deepEqual(before.audit.review.comparison.issues,[{position:'01',slot:'right',code:'part_changed'}]);
assert.equal(initial.acceptance,'A4');
assert.equal(initial.audit.review.status,'match');
assert.equal(revised.audit.review.status,'match');
assert.notEqual(initial.audit.packageId,revised.audit.packageId);
const count = c => c.audit.links.filter(link => link.material === 'CLIP').map(link => link.qty);
assert.deepEqual(count(initial),[4,4]);
assert.deepEqual(count(revised),[2,6]);
assert.deepEqual(report.rejected,[{id:'LATE',code:'stale_candidate'}]);
assert.deepEqual(report.stages.map(s => s.receipt.reference),['erp-rails','erp-brake']);
assert.equal(report.status,'complete');
const record = await serviceRecord(history,{plant:'P-1',serial:'S-7'});
const brake = record.stages[1];
assert.equal(brake.accepted[0].normalized.hand,'right');
assert.equal(brake.links[0].sourceLine,'D3');
assert.equal(brake.links[0].engineeringRevision,'E8');
assert.equal(brake.observations[0].items[0].materials[0].material,'MODULE');
assert.equal(record.status,'recorded');
assert.equal(record.evidenceId,report.evidenceId);
process.stdout.write(JSON.stringify(report) + '\n');
