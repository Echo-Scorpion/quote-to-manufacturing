import { createInterface } from 'node:readline';
import { fingerprint, parsePacket, replay } from '../index.mjs';
import { once } from 'node:events';
import { strict as assert } from 'node:assert';

for await (const line of createInterface({input:process.stdin,crlfDelay:Infinity})) {
  const input = parsePacket(line);
  const result = await replay(input);
  // An exact redelivery must not change any decision or committed evidence.
  const delivered = {...input,events:input.events.flatMap(e=>[e,structuredClone(e)])};
  assert.deepEqual(await replay(delivered),result,'Redelivery changed the report');
  const { audit } = result.candidates[0];
  const contributions = audit.links.map(r => [
    r.quote,r.revision,r.position,r.slot,r.part,r.sourceLine,r.job,r.serial,r.plant,
    r.engineeringRevision,r.occurrence,r.path,r.copy,r.material,r.unit,r.qty,r.line,
    r.sourceDocument,r.plan,r.planRevision,r.engineering,r.attributes,r.proposedPart,r.sourceLines
  ]);
  const fields = audit.review.characteristics.map(r=>[r.position,r.slot,r.accepted,r.proposed]);
  const gaps = audit.review.gaps.map(r=>[r.position,r.slot,r.code,r.origin,r.key]);
  const blocked = audit.issues.filter(i=>['unlinked_occurrence','occurrence_changed','source_allocation'].includes(i.code))
    .map(i=>[i.position,i.slot,i.occurrence,i.code]).sort();
  const withheld = audit.issues.filter(i=>i.code==='unexpected_copy').map(i=>[i.occurrence,i.copy])
    .sort(([a,i],[b,j])=>a===b?i-j:a<b?-1:1);
  const summary = {
    decision:audit.review.comparison.status, state:result.status,
    signed:result.decisions.some(d=>d.type==='approval'), stages:result.stages.length,
    historyId:result.evidenceId, timeline:result.timeline.map(e=>[e.seq,e.id,e.status,e.rejected]),
    coverage:audit.review.coverage, fields:await fingerprint([fields,gaps]),
    stageEvidence:await fingerprint(result.stages),
    material:{links:await fingerprint(contributions),count:contributions.length,blocked,withheld}
  };
  if (!process.stdout.write(JSON.stringify(summary) + '\n')) await once(process.stdout,'drain');
}
