// Compile this consumer against the package entry, including negative cases.
import {
  compare, explain, replay, trace, serviceRecord, PacketError, RULESET,
  snapshotFor, reviewExport, adaptQuote, parsePacket, fingerprint
} from 'quote-to-manufacturing';
import type {
  Packet, History, ExportRequest, Candidate, Acceptance, Issue, Comparison, ServiceRecord, Report
} from 'quote-to-manufacturing';
const packet: Packet = {
  quote: {
    id:'Q',revision:'01',documents:['detail'],positions:[
      {position:'01',decision:'accepted',included:[{part:'0007',slot:'A',qty:1}],offered:[]}
    ]
  },builds:[{quote:'Q',revision:'01',position:'01',items:[{part:'0007',slot:'A',qty:1}]}]
};
const result: Comparison = compare(packet);
const view: Report = explain(packet,result);
const issue: Issue = {code:'part_changed',position:'01',slot:'A'};
if (view.findings[0]?.code === issue.code) view.findings[0].proposed?.part;
declare const history: History;
declare const request: ExportRequest;
declare const acceptance: Acceptance;
declare const candidate: Candidate;
const snapshot = snapshotFor(acceptance,candidate);
const audit = await trace({snapshot,plan:candidate.plan});
const rules: typeof RULESET = audit.rules;
const mapping = adaptQuote(request.source);
const report: Report = reviewExport(request);
const service: ServiceRecord = await serviceRecord(history,{plant:'A',serial:'1'});
service.stages[0].observations[0].items[0].materials[0].qty;
const ledger = await replay(history);
if (ledger.pending) ledger.pending.allocationId;
const id = await fingerprint(snapshot);
const raw: unknown = parsePacket('{}');
const error = new PacketError('claim','missing quantity');
// @ts-expect-error identifiers preserve text
packet.quote.revision = 2;
// @ts-expect-error a position-level issue never has a slot
const mismatch: Issue = {code:'revision_mismatch',position:'01',slot:'left'};
// @ts-expect-error service identity includes the plant
await serviceRecord(history,{serial:'1'});
// @ts-expect-error parsed text requires validation before assuming a type
const unverified: Packet = raw;
