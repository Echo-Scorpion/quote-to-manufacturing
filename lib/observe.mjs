import { tuple, stable, union } from './contract.mjs';
import { profileIndex, normalize } from './characteristics.mjs';
import { unitKey } from './events.mjs';
import { slotKey } from './demand.mjs';

export const physicalKey = row => tuple(row.plant, row.serial, row.slot, row.copy);

// An option copy may require many BOM occurrences. All must be observed.
export function unitsFor(audit, drawingSetId) {
  const attributes = new Map(audit.review.characteristics.map(row => [slotKey(row), row.proposed]));
  const units = new Map();
  for (const row of audit.links) {
    const key = unitKey(row);
    const { position, slot, copy, plant, serial, job, proposedPart, occurrence, material, unit, qty } = row;
    if (!units.has(key)) units.set(key, {
      position, slot, copy, plant, serial, job, part: proposedPart,
      engineering:row.engineering, engineeringRevision:row.engineeringRevision, drawingSetId,
      attributes: attributes.get(slotKey(row)), materials: [],
      selectedPart:row.part, sourceLine:row.sourceLine, sourceDocument:row.sourceDocument, paths:[]
    });
    units.get(key).materials.push({ occurrence, material, unit, qty });
    units.get(key).paths.push({occurrence, path:row.path});
  }
  return units;
}

export function inspectStage(stage, event, profile) {
  const layout = profileIndex(profile);
  const expected = new Map(stage.units.map(row => [unitKey(row), row]));
  const actual = new Map(event.items.map(row => [unitKey(row), row]));
  const differences = [];
  const gaps = [];
  for (const key of union(expected, actual)) {
    const target = expected.get(key);
    const observed = actual.get(key);
    const { position, slot, copy } = target ?? observed;
    const at = { position, slot, copy };
    if (!target) { differences.push({ code: 'unexpected_observation', ...at }); continue; }
    if (!observed) { gaps.push({ code: 'missing_observation', ...at }); continue; }
    const attrs = normalize(layout, observed.attributes ?? {}, 'as_built', at, gaps);
    for (const name of ['plant','job','serial','part']) {
      if (target[name] !== observed[name]) differences.push({
        code: 'as_built_' + name, ...at, expected: target[name], actual: observed[name]
      });
    }
    for (const [name, value] of Object.entries(attrs)) {
      if (stable(value) !== stable(target.attributes[name])) differences.push({
        code: 'as_built_characteristic', ...at, key: name, expected: target.attributes[name], actual: value
      });
    }
    const materials = new Map(target.materials.map(row => [row.occurrence, row]));
    const consumed = new Map(observed.materials.map(row => [row.occurrence, row]));
    for (const occurrence of union(materials, consumed)) {
      if (!consumed.has(occurrence)) gaps.push({ code: 'unconfirmed_material', ...at, occurrence });
      else if (stable(materials.get(occurrence)) !== stable(consumed.get(occurrence))) {
        differences.push({ code: 'as_built_material', ...at, occurrence,
          expected: materials.get(occurrence) ?? null, actual: consumed.get(occurrence) });
      }
    }
  }
  return { ...event, status: gaps.length ? 'incomplete' : differences.length ? 'review' : 'match', differences, gaps };
}
