import { inspect, union } from './contract.mjs';

function positionIssue(quote, pos, rows) {
  if (rows.length > 1) return 'duplicate_build';
  if (!pos) return 'unknown_position';
  if (pos.decision === 'deferred') return rows.length ? 'deferred_position' : null;
  if (!rows.length) return 'missing_build';
  if (rows[0].quote !== quote.id) return 'quote_mismatch';
  if (rows[0].revision !== quote.revision) return 'revision_mismatch';
  return null;
}

function slotIssue(wanted, actual, offer) {
  if (!wanted) {
    return offer && actual.part === offer.part && actual.qty === offer.qty
      ? 'offered_only' : 'extra_slot';
  }
  if (!actual) return 'missing_slot';
  if (wanted.part !== actual.part) return 'part_changed';
  return wanted.qty !== actual.qty ? 'quantity_changed' : null;
}

export const bySlot = rows => new Map(rows.map(item => [item.slot, item]));

export function decide(quote, { quoted, builds }) {
  const accepted_positions = [];
  const issues = [];
  for (const position of union(quoted, builds)) {
    const pos = quoted.get(position);
    if (pos?.decision === 'accepted') accepted_positions.push(position);
    const rows = builds.get(position) ?? [];
    const blocker = positionIssue(quote, pos, rows);
    if (blocker) {
      issues.push({ position, slot: null, code: blocker });
      continue;
    }
    if (!rows.length) continue; // Deferred without a build.
    const included = bySlot(pos.included);
    const offered = bySlot(pos.offered);
    const actual = bySlot(rows[0].items);
    for (const slot of union(included, actual)) {
      const code = slotIssue(included.get(slot), actual.get(slot), offered.get(slot));
      if (code) issues.push({ position, slot, code });
    }
  }
  return { status: issues.length ? 'review' : 'match', quote: quote.id, accepted_positions, issues };
}

/** Compare a complete, single-revision quote packet without modifying either side. */
export function compare(packet) {
  const index = inspect(packet);
  return decide(packet.quote, index);
}
