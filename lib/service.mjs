import { text, shape } from './contract.mjs';
import { unitKey } from './events.mjs';
import { slotKey } from './demand.mjs';
import { replay } from './replay.mjs';

function observation(event, ids, target) {
  const seen = new Set(ids);
  for (const row of event.items) {
    if (row.serial === target.serial && row.plant === target.plant) seen.add(unitKey(row));
  }
  const belongs = row => seen.has(unitKey(row));
  const differences = event.differences.filter(belongs);
  const gaps = event.gaps.filter(belongs);
  return {
    id:event.id, reference:event.reference, supersedes:event.supersedes,
    status:gaps.length ? 'incomplete' : differences.length ? 'review' : 'match',
    stageStatus:event.status, items:event.items.filter(belongs), differences, gaps
  };
}

function statusFor(report, stages, observedElsewhere) {
  const unexpected = observedElsewhere.some(s=>s.observations.at(-1).items.length>0);
  if (!stages.length && !unexpected) return 'unknown_serial';
  if (report.conflicts.length || report.status === 'requires_reconciliation') return 'requires_reconciliation';
  if (unexpected) return 'as_built_review';
  if (stages.some(stage => {
    const last = stage.observations.at(-1);
    return last && last.status !== 'match';
  })) return 'as_built_review';
  if (stages.some(stage => !stage.observations.length)) return 'incomplete';
  return stages.some(stage => stage.deviations.length) ? 'recorded_with_deviation' : 'recorded';
}

function stageRecord(report, stage, units) {
  // Only released copies are returned. The status of the complete history is
  // separate from the observations on this serial and the enclosing stage.
  const ids = new Set(units.map(unitKey));
  const slots = new Set(units.map(slotKey));
  const belongs = row => ids.has(unitKey(row));
  const inScope = row => slots.has(slotKey(row));
  const source = report.acceptances.find(a => a.id === stage.acceptance);
  const {audit} = report.candidates.find(c => c.id === stage.candidate);
  const links = audit.links.filter(belongs);
  const claims = new Map(links.map(row => [unitKey(row),row]));
  const selected = new Map(audit.review.evidence.filter(row => row.kind === 'included')
    .map(row => [slotKey(row), row]));
  const values = new Map(audit.review.characteristics.map(row => [slotKey(row),row.accepted]));
  const accepted = units.map(unit => {
    const {position,slot,copy} = unit;
    const {part,attributes} = selected.get(slotKey(unit));
    const {sourceLine,sourceDocument} = claims.get(unitKey(unit));
    return {position,slot,copy,part,attributes,normalized:values.get(slotKey(unit)),sourceLine,sourceDocument};
  });
  return {
    stage:stage.stage, receipt:stage.receipt.reference, acceptance:source.reference,
    revision:source.revision, documents:audit.review.documents, packageId:stage.packageId,
    allocationId:stage.allocationId,
    approval:report.decisions.find(d => d.id === stage.approval).reference,
    accepted, links, units,
    findings:audit.review.findings.filter(inScope),
    deviations:report.decisions.filter(d => stage.deviations.includes(d.id) && inScope(d)),
    observations:stage.observations.map(o => observation(o,ids,units[0]))
  };
}

/** Reconstruct a historical configuration without looking up the current catalog. */
export async function serviceRecord(history, scope) {
  shape(scope,'service',['plant','serial']);
  const plant = text(scope.plant,'plant');
  const serial = text(scope.serial,'serial');
  const report = await replay(history);
  const stages = [];
  const observedElsewhere = [];
  for (const stage of report.stages) {
    const units = stage.units.filter(u => u.plant === plant && u.serial === serial);
    if (units.length) stages.push(stageRecord(report,stage,units));
    else if (stage.observations.some(o=>o.items.some(u=>u.plant===plant && u.serial===serial))) {
      // A misdirected inspection counts for the reported serial too. Keep
      // corrections without inventing a committed copy for that serial.
      observedElsewhere.push({
        stage:stage.stage,receipt:stage.receipt.reference,packageId:stage.packageId,allocationId:stage.allocationId,
        observations:stage.observations.map(o=>observation(o,[],{plant,serial}))
      });
    }
  }
  return {
    format:'service-record/2', rules:report.rules, status:statusFor(report,stages,observedElsewhere),
    quote:report.quote, plant, serial, historyStatus:report.status, evidenceId:report.evidenceId, stages,observedElsewhere
  };
}
