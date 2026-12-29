import { stable, byText } from './contract.mjs';
import { adaptQuote } from './sales.mjs';
import { profileIndex } from './characteristics.mjs';
import { scopes, slotKey } from './demand.mjs';
import { readHistory, unitKey } from './events.mjs';
import { physicalKey, unitsFor, inspectStage } from './observe.mjs';
import { trace, snapshotFor, RULESET, checkDetached } from './trace.mjs';
import { fingerprint, requireJson } from './fingerprint.mjs';

function acceptedPositions(quote) {
  return quote.positions.filter(row => row.decision === 'accepted').map(row => row.position).sort();
}

function candidateState(candidate) {
  const { audit } = candidate;
  if (candidate.withdrawn) return 'withdrawn';
  if (audit.status === 'stale' || audit.status === 'incomplete') return audit.status;
  if (candidate.conflicts.length) return 'requires_reconciliation';
  if (audit.issues.length || audit.review.findings.some(f => f.code !== 'part_changed' ||
      !candidate.deviations.has(slotKey(f)))) return 'review';
  if (!candidate.units.size) return 'no_requirements';
  return candidate.approval ? 'reviewed' : 'awaiting_approval';
}

// The ledger consumes observations of downstream actions. No method authorizes,
// sends, retries or commits an ERP command.
class Ledger {
  quote = null;
  acceptance = null;
  current = null;
  pending = null;
  pendingDisputes = [];
  accepted = [];
  proposals = [];
  candidates = [];
  packages = new Map();
  decisions = [];
  attempts = new Map();
  stages = [];
  committed = new Map();
  receipts = new Map();
  inspections = new Set();
  conflicts = [];
  rejected = [];
  timeline = [];

  get status() {
    if (this.pending) return 'pending_reconciliation';
    if (this.conflicts.length) return 'requires_reconciliation';
    if (!this.acceptance) return this.proposals.length ? 'proposed' : 'empty';
    if (!this.current) return !this.acceptance.positions.length && this.acceptance.cancellations.length
      ? 'cancelled' : 'accepted';
    const state = candidateState(this.current);
    if (state !== 'reviewed') return state;
    const observations = this.stages.map(s => s.observations.at(-1));
    if (observations.some(o => o && o.status !== 'match')) return 'as_built_review';
    if (!this.stages.length) return 'reviewed';
    if (this.committed.size < this.current.units.size) return 'partially_released';
    if (observations.some(o => !o)) return 'awaiting_observation';
    return this.stages.some(s => s.deviations.length) ? 'complete_with_deviation' : 'complete';
  }

  accept(event) {
    const { quote } = adaptQuote(event.source);
    profileIndex(event.profile);
    const targets = scopes(event.scope, 'accepted.scope');
    const positions = acceptedPositions(quote);
    if (this.quote && this.quote !== quote.id) return 'quote_mismatch';
    if (event.supersedes !== (this.acceptance?.id ?? null)) return 'wrong_predecessor';
    if (this.accepted.some(a => a.revision === quote.revision || a.reference === event.reference)) {
      return 'reused_acceptance';
    }
    // Check for a dispute over a committed unit even if the successor is
    // rejected for incomplete cancellation or contradictory scope evidence.
    const included = new Set(positions);
    const disputes = row => {
      const target = targets.get(row.position);
      return !included.has(row.position) || !target || target.plant !== row.plant ||
        target.serial !== row.serial || target.job !== row.job;
    };
    const disputed = [...this.committed.values()].some(disputes);
    if (disputed) this.conflicts.push({code:'released_scope_changed',id:event.id});
    const removed = (this.acceptance?.positions ?? []).filter(p => !targets.has(p));
    const wrongScope = stable([...targets.keys()].sort()) !== stable(positions);
    const wrongCancellations = stable(removed) !== stable(event.cancellations.map(c => c.position).sort());
    if (wrongScope || wrongCancellations) {
      // A missing receipt does not tell us whether the challenged copy was
      // committed. Keep the dispute with this attempt until its outcome arrives.
      if (!disputed && this.pending?.units.some(disputes)) this.pendingDisputes.push(event.id);
      return wrongScope?'acceptance_scope':'cancellation_evidence';
    }
    if (disputed) return 'released_scope_changed';
    this.quote = quote.id;
    this.current = null;
    this.acceptance = { ...event, revision: quote.revision, positions };
    this.accepted.push(this.acceptance);
  }

  async candidate(event) {
    if (!this.acceptance || event.acceptance !== this.acceptance.id) {
      checkDetached(event);
      return 'stale_acceptance';
    }
    const audit = await trace({snapshot:snapshotFor(this.acceptance,event),plan:event.plan});
    // All supplied drawings apply to the package. Ignore only their list order.
    // Committed copies retain this identity across later positions or plans.
    const drawingSetId = await fingerprint([...event.engineering.documents].sort((a,b)=>byText(a.id,b.id)));
    const units = unitsFor(audit,drawingSetId);
    const physical = new Map([...units.values()].map(row => [physicalKey(row), row]));
    const conflicts = [];
    for (const [key, row] of this.committed) {
      if (stable(physical.get(key)) !== stable(row)) conflicts.push({ code: 'changed_after_release', unit: row });
    }
    const report = { id: event.id, acceptance: event.acceptance, audit, conflicts };
    this.candidates.push(report);
    this.current = { ...report, units, approval: null, unrevokedApprovals:new Set(),
      deviations: new Map(), withdrawn: false };
    this.packages.set(event.id, this.current);
  }

  decision(event, c) {
    if (this.decisions.some(d => d.reference === event.reference)) return 'reused_decision';
    if (event.type === 'withdrawn') {
      c.withdrawn = true;
      if (this.stages.some(s => s.candidate === c.id)) {
        this.conflicts.push({ code:'withdrawn_after_release', id:event.id });
      }
    } else if (event.type === 'revoked') {
      // Losing applicability to a new stage does not erase the authority
      // cited on a committed stage. It can still be recalled independently.
      if (c.unrevokedApprovals.delete(event.decision)) {
        if (c.approval?.id === event.decision) c.approval = null;
      } else {
        const entry = [...c.deviations.entries()].find(([, value]) => value.id === event.decision);
        if (!entry) return 'unknown_decision';
        c.deviations.delete(entry[0]);
        c.approval = null;
      }
      if (this.stages.some(s => s.approval === event.decision || s.deviations.includes(event.decision))) {
        this.conflicts.push({ code: 'revoked_after_release', id: event.id });
      }
    } else if (event.type === 'deviation') {
      const f = c.audit.review.findings.find(row => row.code === 'part_changed' && slotKey(row) === slotKey(event));
      if (!f || f.accepted.part !== event.from || f.proposed.part !== event.to ||
          f.accepted.qty !== event.qty || f.proposed.qty !== event.qty ||
          c.audit.status !== 'review' || c.deviations.has(slotKey(event))) return 'deviation_scope';
      c.deviations.set(slotKey(event), event);
    } else {
      if (candidateState(c) !== 'awaiting_approval') return 'unresolved_package';
      const applicable = [...c.deviations.values()].map(d => d.id).sort();
      if (stable(applicable) !== stable([...event.deviations].sort())) return 'deviation_scope';
      c.approval = event;
      c.unrevokedApprovals.add(event.id);
    }
    this.decisions.push(event);
  }

  async attempt(event) {
    const c = this.current;
    if (candidateState(c) !== 'reviewed' || this.conflicts.length ||
        this.status === 'as_built_review') return 'unresolved_package';
    if (event.approval !== c.approval.id) return 'stale_approval';
    if (this.stages.some(s => s.stage === event.stage)) return 'duplicate_stage';
    const units = [];
    for (const copy of event.copies) {
      const unit = c.units.get(unitKey(copy));
      if (!unit) return 'unknown_copy';
      if (this.committed.has(physicalKey(unit))) return 'overlapping_release';
      units.push(unit);
    }
    const deviations = [...new Set(units.map(u => c.deviations.get(slotKey(u))?.id).filter(Boolean))];
    // A package can be released in disjoint stages. Bind the exact attempted
    // allocation and decision records, including references to the authority.
    const allocationId = await fingerprint({
      attempt:event, approval:c.approval, deviations:[...c.deviations.values()]
    });
    this.pending = {
      ...event, acceptance: this.acceptance.id, allocationId,
      deviations, units, receipt: null, observations: []
    };
    this.attempts.set(event.id, this.pending);
  }

  receipt(event) {
    const a = this.attempts.get(event.attempt);
    if (!a || a.packageId !== event.packageId || a.allocationId !== event.allocationId ||
        a.receipt || this.receipts.has(event.reference)) {
      if (event.outcome === 'committed' || a?.receipt?.outcome === 'committed') {
        this.conflicts.push({ code: 'unreconciled_receipt', id: event.id, attempt: event.attempt });
      }
      return 'receipt_conflict';
    }
    a.receipt = event;
    this.receipts.set(event.reference, event.attempt);
    if (event.outcome === 'committed') {
      for (const id of this.pendingDisputes) this.conflicts.push({code:'released_scope_changed',id});
      for (const unit of a.units) this.committed.set(physicalKey(unit), unit);
      this.stages.push(a);
      if (this.current?.id !== a.candidate || this.current.withdrawn || this.current.approval?.id !== a.approval) {
        this.conflicts.push({ code: 'authority_changed_during_release', id: event.id });
      }
    }
    this.pendingDisputes = [];
    this.pending = null;
  }

  observe(event) {
    const stage = this.attempts.get(event.attempt);
    if (stage?.receipt?.outcome !== 'committed') return 'unreleased_observation';
    if (event.receipt !== stage.receipt.reference) return 'observation_receipt';
    if ((stage.observations.at(-1)?.id ?? null) !== event.supersedes) return 'stale_observation';
    if (this.inspections.has(event.reference)) return 'reused_observation';
    const profile = this.accepted.find(a => a.id === stage.acceptance).profile;
    stage.observations.push(inspectStage(stage, event, profile));
    this.inspections.add(event.reference);
  }

  async apply(event) {
    if (event.type === 'proposal') {
      const { quote } = adaptQuote(event.source);
      if (this.quote && this.quote !== quote.id) return 'quote_mismatch';
      this.quote = quote.id;
      this.proposals.push(event);
      return;
    }
    if (event.type === 'receipt') return this.receipt(event);
    if (event.type === 'observed') return this.observe(event);
    // A customer change must not be forgotten just because an ERP reply is late.
    if (event.type === 'accepted') return this.accept(event);
    const recall = ['revoked','withdrawn'].includes(event.type);
    if (this.pending && !recall) {
      if (event.type === 'candidate') checkDetached(event);
      return 'pending_reconciliation';
    }
    if (event.type === 'candidate') return this.candidate(event);
    const c = this.packages.get(event.candidate);
    if (!c || c.audit.packageId !== event.packageId || (!recall && c !== this.current) ||
        (c.withdrawn && event.type !== 'revoked')) return 'stale_candidate';
    if (event.type === 'attempt') return this.attempt(event);
    return this.decision(event,c);
  }

  async result(events) {
    for (const event of events) {
      const code = await this.apply(event);
      if (code) this.rejected.push({ id: event.id, code });
      this.timeline.push({ id: event.id, type: event.type, seq: event.seq, status: this.status,
        acceptance: this.acceptance?.id ?? null, candidate: this.current?.id ?? null, rejected: code ?? null });
    }
    return {
      format: 'handoff-review/2', rules:RULESET, status: this.status, quote: this.quote,
      evidenceId: await fingerprint({rules:RULESET,events}),
      acceptance: this.acceptance?.id ?? null, candidate: this.current?.id ?? null,
      pending: this.pending, conflicts: this.conflicts, rejected: this.rejected,
      timeline: this.timeline, acceptances: this.accepted, proposals: this.proposals,
      candidates: this.candidates, decisions: this.decisions, stages: this.stages,
      uncommitted: [...this.attempts.values()].filter(a => a.receipt?.outcome === 'not_committed')
    };
  }
}

/** Deterministic replay, from a complete, ordered, single-quote evidence stream. */
export async function replay(history) {
  requireJson(history);
  return new Ledger().result(readHistory(structuredClone(history)));
}
