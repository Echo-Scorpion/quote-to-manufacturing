import { adaptQuote } from './sales.mjs';
import { attributes, profileIndex, normalize, compareLocation } from './characteristics.mjs';
import { explain } from './explain.mjs';
import { list, shape, tuple, stable } from './contract.mjs';

export function basicBuilds(builds) {
  return list(builds, 'builds').map((build, i) => {
    const at = 'builds[' + i + ']';
    shape(build, at, ['position','quote','revision','items']);
    const items = list(build.items, at + '.items').map((item, j) => {
      const path = at + '.items[' + j + ']';
      shape(item, path, ['slot','part','qty'], ['attributes']);
      attributes(item, path);
      return { slot: item.slot, part: item.part, qty: item.qty };
    });
    return { ...build, items };
  });
}

/** The caller supplies the required field list from an independent family definition. */
export function reviewExport(request) {
  shape(request, 'request', ['source','builds','profile']);
  const { source, builds, profile } = request;
  const layout = profileIndex(profile);
  const { quote, evidence, excluded, ...references } = adaptQuote(source);
  const base = explain({ quote, builds: basicBuilds(builds), ...references });
  const { findings, documents, revision, ...comparison } = base;
  const gaps = [];
  const characteristics = [];
  const coverage = { acceptedSlots:0, mappedSlots:0, required:0, compared:0 };
  const comparable = new Set(base.accepted_positions);
  const accepted = new Set(base.accepted_positions);
  const mandatory = [...layout.values()].filter(slot => slot.required);
  for (const pos of quote.positions) {
    if (pos.decision !== 'accepted' || !mandatory.length) continue;
    const selected = new Set(pos.included.map(item => item.slot));
    for (const definition of mandatory) {
      if (selected.has(definition.slot)) continue;
      coverage.required += definition.fields.length;
      gaps.push({code:'required_slot_absent',origin:'accepted',position:pos.position,
        slot:definition.slot,key:null});
    }
  }
  for (const issue of base.issues) if (issue.slot === null) comparable.delete(issue.position);
  const actual = new Map();
  for (const build of builds) {
    if (!comparable.has(build.position)) continue;
    for (const item of build.items) actual.set(tuple(build.position, item.slot), item);
  }
  for (const row of evidence) {
    if (!accepted.has(row.position) || row.kind !== 'included') continue;
    const { position, slot } = row;
    const at = { position, slot };
    const definition = layout.get(slot);
    coverage.acceptedSlots++;
    if (definition) {
      coverage.mappedSlots++;
      coverage.required += definition.fields.length;
    }
    const wanted = normalize(layout, row.attributes, 'accepted', at, gaps);
    const item = actual.get(tuple(position, slot));
    const supplied = item ? normalize(layout, item.attributes ?? {}, 'proposed', at, gaps) : null;
    characteristics.push({ ...at, accepted: wanted, proposed: supplied });
    if (!supplied) {
      if (definition?.fields.length) {
        gaps.push({code:'unavailable_characteristics',origin:'proposed',...at,key:null});
      }
      continue;
    }
    for (const [key, value] of Object.entries(wanted)) {
      if (!Object.hasOwn(supplied, key)) continue;
      coverage.compared++;
      if (stable(value) === stable(supplied[key])) continue;
      findings.push({ ...at, code: 'characteristic_changed', key, title: 'Characteristic changed',
        owner: 'Engineering', state: 'unresolved', accepted: value, proposed: supplied[key],
        dealer: 'Confirm the selected characteristic.', planner: 'Check units and update the proposed value.' });
    }
  }
  return {
    format: 'export-review/1', status: gaps.length ? 'incomplete' : findings.length ? 'review' : 'match',
    profile: { id: profile.id, revision: profile.revision }, revision, documents, comparison,
    findings: findings.sort(compareLocation), gaps: gaps.sort(compareLocation),
    evidence, characteristics: characteristics.sort(compareLocation), coverage, excluded
  };
}
