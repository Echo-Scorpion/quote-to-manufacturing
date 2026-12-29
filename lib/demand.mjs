import { shape, list, text, texts, count, unique, tuple, requireThat, stable, union } from './contract.mjs';
import { attributes, normalize, profileIndex } from './characteristics.mjs';

export const MAX_CONTRIBUTIONS = 100000;
export const copyKey = row => tuple(row.occurrence, row.copy);
export const slotKey = row => tuple(row.position, row.slot);

export function scopes(rows, path) {
  const result = unique(list(rows, path), path, (row, at) => {
    const keys = ['position','job','serial','plant'];
    shape(row, at, keys);
    for (const key of keys) text(row[key], at + '.' + key);
    return row.position;
  });
  unique(rows, path, row => tuple(row.plant, row.serial));
  return result;
}

function checkApplicability(snapshot, accepted, report) {
  const target = scopes(snapshot.scope, 'scope');
  const applied = scopes(snapshot.engineering.appliesTo, 'engineering.appliesTo');
  for (const position of union(accepted, new Set([...target.keys(), ...applied.keys()]))) {
    if (!accepted.has(position)) report('unexpected_scope', { position });
    else if (!target.has(position) || !applied.has(position)) {
      report('missing_scope', { position }, true);
      target.delete(position);
    } else if (stable(target.get(position)) !== stable(applied.get(position))) {
      report('scope_changed', { position, expected: target.get(position), actual: applied.get(position) });
      target.delete(position);
    }
  }
  return target;
}

export function checkEngineering(engineering) {
  shape(engineering, 'engineering', ['id','revision','appliesTo','documents','occurrences']);
  text(engineering.id, 'engineering.id');
  text(engineering.revision, 'engineering.revision');
  unique(list(engineering.documents, 'engineering.documents', 1), 'engineering.documents', (doc, at) => {
    shape(doc, at, ['id','revision','content']);
    text(doc.content, at + '.content');
    text(doc.revision, at + '.revision');
    return text(doc.id, at + '.id');
  });
  const rows = list(engineering.occurrences, 'engineering.occurrences');
  unique(rows, 'engineering.occurrences', (row, at) => {
    const ids = ['id','position','slot','optionPart','material','unit'];
    shape(row, at, [...ids,'path','perUnit'], ['attributes','sourceLines']);
    attributes(row, at);
    if (Object.hasOwn(row,'sourceLines')) texts(row.sourceLines, at + '.sourceLines', 1);
    for (const key of ids) text(row[key], at + '.' + key);
    texts(row.path, at + '.path', 1);
    count(row.perUnit, at + '.perUnit');
    return row.id;
  });
  unique(rows, 'engineering.occurrences', row => tuple(row.position, row.path));
}

// The sales adapter knows how many copies came from each line. A split needs
// an explicit copy-to-line allocation from engineering, not an input-order guess.
function allocatedLines(part, origin, qty, where, allocations, report) {
  // The implicit single-line allocation needs exactly the same capacity proof
  // as a split. A quantity error must never establish extra sales provenance.
  if (origin.qty !== qty) {
    report('source_allocation', where, true);
    return;
  }
  if (!part.sourceLines) {
    if (origin.lines.length === 1) return () => origin.lines[0];
    report('missing_source_allocation', where, true);
    return;
  }
  const remaining = new Map(origin.lines.map(l => [l.id, l.qty]));
  const lines = new Map(origin.lines.map(l => [l.id, l]));
  for (const id of part.sourceLines) remaining.set(id, (remaining.get(id) ?? 0) - 1);
  const key = slotKey(origin);
  const identity = stable(part.sourceLines);
  if (part.sourceLines.length !== qty || [...remaining.values()].some(n => n !== 0) ||
      (allocations.has(key) && allocations.get(key) !== identity)) {
    report('source_allocation', where, true);
    return;
  }
  allocations.set(key, identity);
  return copy => lines.get(part.sourceLines[copy - 1]);
}

// Expected demand is derived before reading the material plan. Preserve paths
// and copies even when several contributions end up in one stock line.
export function expand(snapshot, review, report) {
  const { engineering, builds } = snapshot;
  checkEngineering(engineering);
  const layout = profileIndex(snapshot.profile);
  const fields = new Map(review.characteristics.map(row => [slotKey(row), row.proposed]));
  const allocations = new Map();
  const accepted = new Set(review.comparison.accepted_positions);
  const scope = checkApplicability(snapshot, accepted, report);
  const blocked = new Set(review.findings.filter(f => f.slot === null).map(f => f.position));
  const rows = new Map();
  for (const b of builds) {
    if (blocked.has(b.position)) continue;
    for (const item of b.items) rows.set(tuple(b.position, item.slot), item);
  }
  const origins = new Map(review.evidence.filter(e => e.kind === 'included' && accepted.has(e.position))
    .map(e => [slotKey(e), e]));
  const mapped = new Set();
  const demand = new Map();
  for (const part of engineering.occurrences) {
    const { id: occurrence, slot, position, path } = part;
    const key = slotKey(part);
    const origin = origins.get(key);
    const proposed = rows.get(key);
    const target = scope.get(position);
    const where = { occurrence, slot, position };
    if (!origin || !proposed || !target) {
      report('unlinked_occurrence', where, true);
      continue;
    }
    if (path[0] !== slot || part.optionPart !== proposed.part) {
      report('occurrence_changed', where);
      continue;
    }
    mapped.add(key);
    const gaps = [];
    const attrs = normalize(layout, part.attributes ?? {}, 'engineering', where, gaps);
    for (const {code,...gap} of gaps) report(code, gap, true);
    if (gaps.length) continue;
    if (stable(attrs) !== stable(fields.get(key))) {
      report('engineering_characteristic', { ...where, expected:fields.get(key), actual:attrs });
      continue;
    }
    requireThat(demand.size + proposed.qty <= MAX_CONTRIBUTIONS, 'engineering',
      'too many material contributions for one snapshot');
    const sourceFor = allocatedLines(part, origin, proposed.qty, where, allocations, report);
    if (!sourceFor) continue;
    const link = {
      quote: review.comparison.quote, revision: review.revision, ...target,
      ...where, part: origin.part, proposedPart: proposed.part,
      attributes:attrs, engineering: engineering.id,
      engineeringRevision: engineering.revision, path,
      material: part.material, unit: part.unit, qty: part.perUnit
    };
    for (let copy = 1; copy <= proposed.qty; copy++) {
      const line = sourceFor(copy);
      demand.set(tuple(occurrence, copy), {
        ...link, copy, sourceLines:[line.id], sourceLine:line.id, sourceDocument:line.document
      });
    }
  }
  for (const [key, { position, slot }] of origins) {
    if (!mapped.has(key)) report('missing_occurrence', { position, slot }, true);
  }
  return demand;
}
