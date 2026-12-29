import { bySlot, decide } from './compare.mjs';
import { byText, inspect, requireThat, stable } from './contract.mjs';

const actions = {
  duplicate_build: ['Duplicate build', 'Planning', 'Confirm how many positions were accepted.', 'Reconcile the duplicate build references before planning.'],
  unknown_position: ['Unrecognized position', 'Integration', 'Find the source of this position.', 'Check the position mapping against the accepted quote.'],
  deferred_position: ['Deferred position scheduled', 'Sales', 'Check whether a later acceptance exists.', 'Remove this position from the proposed build or obtain its accepted revision.'],
  missing_build: ['Accepted position missing', 'Planning', 'Confirm that this position is still required.', 'Locate the missing build or correct the export.'],
  quote_mismatch: ['Different quote', 'Integration', 'Confirm the accepted quote reference.', 'Correct the link to the quote before comparing equipment.'],
  revision_mismatch: ['Different revision', 'Engineering', 'Confirm the accepted revision.', 'Regenerate the package from the accepted revision.'],
  offered_only: ['Offered only', 'Sales', 'Find a later acceptance or remove the option.', 'Exclude this option until an accepted revision includes it.'],
  extra_slot: ['Unexpected equipment', 'Engineering', 'Check whether this addition was requested.', 'Reconcile the extra slot with its source.'],
  missing_slot: ['Equipment missing', 'Engineering', 'Confirm the accepted equipment.', 'Restore the missing slot and recheck.'],
  part_changed: ['Part changed', 'Engineering', 'Confirm the selected part or request a change.', 'Restore the accepted part or refer the substitution for review.'],
  quantity_changed: ['Quantity changed', 'Engineering', 'Check the agreed quantity.', 'Correct the quantity and check the units.']
};

export function guidance(code) {
  const [title, owner, dealer, planner] = actions[code];
  return { title, owner, dealer, planner, state: 'unresolved' };
}

/** Rebuild evidence from the packet. A cached result is only a consistency check. */
export function explain(packet, result) {
  const index = inspect(packet);
  const current = decide(packet.quote, index);
  requireThat(result === undefined || stable(result) === stable(current), 'result',
    'packet and result disagree, compare the current packet again');
  const { id, revision, documents } = packet.quote;
  const rows = new Map();
  const findings = current.issues.map(issue => {
    const { position, slot } = issue;
    const pos = index.quoted.get(position);
    const builds = index.builds.get(position) ?? [];
    const detail = { ...issue, ...guidance(issue.code) };
    if (slot === null) {
      const proposed = builds.map(({ quote, revision, position, items }) => ({
        quote, revision, position, items: [...items].sort((a,b) => byText(a.slot, b.slot))
      })).sort((a,b) => byText(stable(a), stable(b)));
      return { ...detail,
        accepted: pos?.decision === 'accepted' ? { quote: id, revision, position } : null,
        decision: pos?.decision ?? null, proposed };
    }
    if (!rows.has(position)) rows.set(position, {
      accepted: bySlot(pos.included), proposed: bySlot(builds[0].items), offered: bySlot(pos.offered)
    });
    const entry = rows.get(position);
    const prices = packet.reference_prices_minor;
    if (issue.code === 'part_changed' && prices) {
      const before = entry.accepted.get(slot).part;
      const after = entry.proposed.get(slot).part;
      if (Object.hasOwn(prices,before) && Object.hasOwn(prices,after)) {
        detail.sameReferencePrice = prices[before] === prices[after];
      }
    }
    return { ...detail, accepted: entry.accepted.get(slot) ?? null,
      proposed: entry.proposed.get(slot) ?? null, offered: entry.offered.get(slot) ?? null };
  });
  return structuredClone({ ...current, revision, documents: [...documents].sort(), findings });
}
