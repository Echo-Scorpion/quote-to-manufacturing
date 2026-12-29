import { list, shape, text, count, requireThat, unique, byText, items } from './contract.mjs';
import { digest, fingerprint, requireJson } from './fingerprint.mjs';
import { expand, copyKey, checkEngineering, slotKey } from './demand.mjs';
import { reviewExport, basicBuilds } from './export.mjs';

// Bump this value when rules change. An approval for old rules cannot be
// applied to an apparently identical package under a different comparison.
export const RULESET = 'quote-build/1.1';

function binding(value) {
  shape(value, 'snapshot.acceptance', ['id','reference','supersedes','cancellations']);
  text(value.id, 'snapshot.acceptance.id');
  text(value.reference, 'snapshot.acceptance.reference');
  if (value.supersedes !== null) text(value.supersedes, 'snapshot.acceptance.supersedes');
  unique(list(value.cancellations, 'cancellations'), 'cancellations', (row, at) => {
    shape(row, at, ['position','reference']);
    text(row.reference, at + '.reference');
    return text(row.position, at + '.position');
  });
  return value;
}

/** Prepare a snapshot bound to an explicit acceptance and its change history. */
export function snapshotFor(accepted, candidate) {
  requireThat(accepted?.type === 'accepted', 'accepted', 'expected an acceptance event');
  const {id, reference, supersedes, cancellations, source, profile, scope} = accepted;
  const acceptance = binding({id,reference,supersedes,cancellations});
  if (candidate?.acceptance !== undefined) {
    requireThat(candidate.acceptance === id, 'candidate.acceptance', 'different acceptance');
  }
  const {builds, engineering} = candidate ?? {};
  return structuredClone({acceptance,source,profile,scope,builds,engineering});
}

function checkClaim(row, at) {
  const keys = ['occurrence','position','slot','job','serial'];
  shape(row, at, [...keys,'qty','copy'], ['sourceLine','plant']);
  for (const key of ['sourceLine','plant']) if (Object.hasOwn(row,key)) text(row[key],at + '.' + key);
  for (const key of keys) text(row[key], at + '.' + key);
  count(row.copy, at + '.copy');
  count(row.qty, at + '.qty');
}

function checkPlan(plan) {
  shape(plan, 'plan', ['id','revision','snapshot','lines']);
  text(plan.id, 'plan.id');
  text(plan.revision, 'plan.revision');
  digest(plan.snapshot, 'plan.snapshot');
  const totals = new Map();
  unique(list(plan.lines, 'plan.lines'), 'plan.lines', (line, path) => {
    shape(line, path, ['id','material','unit','qty','sources']);
    for (const key of ['id','material','unit']) text(line[key], path + '.' + key);
    count(line.qty, path + '.qty');
    let total = 0;
    for (const [i, claim] of list(line.sources, path + '.sources').entries()) {
      checkClaim(claim, path + '.sources[' + i + ']');
      total = count(total + claim.qty, path);
    }
    totals.set(line.id,total);
    return line.id;
  });
  return totals;
}

// Even when its acceptance is unavailable, validate a rejected package's
// structure before incorporating the event into the evidence stream.
export function checkDetached({builds,engineering,plan}) {
  for (const [i,build] of basicBuilds(builds).entries()) {
    const path = 'builds[' + i + ']';
    for (const key of ['position','quote','revision']) text(build[key],path + '.' + key);
    items(build.items,path + '.items');
  }
  checkEngineering(engineering);
  checkPlan(plan);
}

function reconcile(plan, totals, demand, evidence, report) {
  const seen = new Set();
  const multiplePlants = new Set([...demand.values()].map(row => row.plant)).size > 1;
  const splits = new Set(evidence.filter(e => e.kind === 'included' && e.lines.length > 1).map(slotKey));
  const links = new Map();
  for (const line of plan.lines) {
    const total = totals.get(line.id);
    for (const claim of line.sources) {
      const key = copyKey(claim);
      const expected = demand.get(key);
      const where = { line: line.id, occurrence: claim.occurrence, copy: claim.copy };
      if (seen.has(key)) {
        links.delete(key);
        report('duplicate_copy', where);
        continue;
      }
      seen.add(key);
      if (!expected) { report('unexpected_copy', where); continue; }
      if (splits.has(slotKey(expected)) && !claim.sourceLine) {
        report('missing_source_line',where,true);
        continue;
      }
      if (multiplePlants && !claim.plant) {
        report('missing_plant',where,true);
        continue;
      }
      const actual = { ...claim, material: line.material, unit: line.unit };
      const fields = Object.keys(actual).filter(k => expected[k] !== actual[k]).sort();
      if (fields.length) {
        report(fields.length === 1 && fields[0] === 'qty' ? 'requirement_quantity' : 'reassigned_copy',
          { ...where, fields, expected, actual });
      } else {
        links.set(key,{ ...expected, plan: plan.id, planRevision: plan.revision, line: line.id });
      }
    }
    if (total !== line.qty) report('line_balance', { line: line.id, qty: line.qty, contributions: total });
  }
  for (const [key, row] of demand) if (!seen.has(key)) report('missing_copy', row, true);
  return [...links.values()].sort((a, b) => byText(a.position,b.position) || byText(a.slot,b.slot) ||
    byText(a.occurrence,b.occurrence) || a.copy - b.copy);
}

/** Check a proposed package and material plan without reserving or releasing anything. */
export async function trace(request) {
  // Take ownership before the first asynchronous digest. Mutating the caller's
  // object while the digest is pending must never mix two different versions.
  requireJson(request);
  shape(request, 'trace', ['snapshot','plan']);
  const { snapshot, plan } = structuredClone(request);
  shape(snapshot, 'snapshot', ['source','builds','profile','scope','engineering'], ['acceptance']);
  if (Object.hasOwn(snapshot,'acceptance')) binding(snapshot.acceptance);
  const totals = checkPlan(plan);
  const { source, builds, profile } = snapshot;
  const review = reviewExport({ source, builds, profile });
  const issues = [];
  let incomplete = review.gaps.length > 0;
  const report = (code, detail, missing = false) => {
    issues.push({ code, ...detail });
    if (missing) incomplete = true;
  };
  const demand = expand(snapshot, review, report);
  const links = reconcile(plan, totals, demand, review.evidence, report);
  const snapshotId = await fingerprint(snapshot);
  const packageId = await fingerprint({ rules:RULESET, snapshot, plan });
  if (plan.snapshot !== snapshotId) {
    return { rules:RULESET, status: 'stale', snapshotId, packageId, review, links: [],
      issues: [{ code: 'stale_snapshot', referenced: plan.snapshot, current: snapshotId }] };
  }
  const status = incomplete ? 'incomplete' : issues.length || review.findings.length ? 'review' : 'match';
  return { rules:RULESET, status, snapshotId, packageId, review, issues, links };
}
