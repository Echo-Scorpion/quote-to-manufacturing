import {
  shapes, ref, constant, choices, either, maybe, array, obj, dict, text, count, nonnegative, digest,
  bool, location, unit, scope, identity, item
} from './schema-shapes.mjs';

const guidance = {title:text,owner:text,dealer:text,planner:text,state:constant('unresolved')};
const configuration = {quote:text,revision:text,position:text};
const rules = constant('quote-build/1.1');
const id = {id:text,code:text};
const states = choices('empty','proposed','accepted','cancelled','withdrawn','stale','incomplete','requires_reconciliation',
  'review','no_requirements','awaiting_approval','reviewed','partially_released','pending_reconciliation',
  'awaiting_observation','as_built_review','complete','complete_with_deviation');
const result = choices('match','review','incomplete');
const common = {quote:text,accepted_positions:array(text,0,true),issues:array(ref('Issue'))};
const countCoverage = {acceptedSlots:nonnegative,mappedSlots:nonnegative,required:nonnegative,compared:nonnegative};
const material = {material:text,unit:text,qty:count};
const value = either(text,obj({value:text,unit:text}));
const inspection = {status:result,gaps:array(ref('Gap')),differences:array(ref('Difference'))};
const record = {stage:text,receipt:text,acceptance:text,revision:text,documents:array(text,1),
  packageId:digest,allocationId:digest,approval:text,links:array(ref('Link')),units:array(ref('ReleasedUnit')),
  deviations:array(ref('Deviation')),findings:array(ref('Finding'))};

export const reports = {
  Normalized:dict(value),
  PositionFinding:obj({...shapes.PositionIssue.properties,...guidance,accepted:maybe(obj(configuration)),
    decision:maybe(choices('accepted','deferred')),proposed:array(ref('Build'))}),
  SlotFinding:obj({...shapes.SlotIssue.properties,...guidance,accepted:maybe(ref('Item')),
    proposed:maybe(ref('Item')),offered:maybe(ref('Item'))},{sameReferencePrice:bool}),
  FieldFinding:obj({...location,...guidance,code:constant('characteristic_changed'),key:text,accepted:value,proposed:value}),
  Finding:either(ref('PositionFinding'),ref('SlotFinding'),ref('FieldFinding')),
  Explanation:obj({...common,revision:text,documents:array(text),status:choices('match','review'),
    findings:array(either(ref('PositionFinding'),ref('SlotFinding')))}),
  OriginLine:obj({id:text,document:text,qty:count}),
  Evidence:obj({position:text,...item,kind:choices('included','offered'),group:maybe(text),
    attributes:ref('Attributes'),lines:array(ref('OriginLine'),1)}),
  Exclusion:obj({id:text,document:text,kind:constant('discount')}),
  AdaptedQuote:obj({quote:ref('Quote'),evidence:array(ref('Evidence')),excluded:array(ref('Exclusion'))},
    {reference_prices_minor:ref('Prices')}),
  Gap:obj({...location,code:text},{origin:text,key:maybe(text),occurrence:text,copy:count}),
  Characteristics:obj({...location,accepted:ref('Normalized'),proposed:maybe(ref('Normalized'))}),
  ExportReview:obj({format:constant('export-review/1'),status:result,profile:obj(identity),revision:text,
    documents:array(text,1),comparison:ref('Comparison'),findings:array(ref('Finding')),gaps:array(ref('Gap')),
    evidence:array(ref('Evidence')),characteristics:array(ref('Characteristics')),coverage:obj(countCoverage),
    excluded:array(ref('Exclusion'))}),
  Link:obj({quote:text,revision:text,...scope,...unit,occurrence:text,part:text,proposedPart:text,
    sourceLines:array(text,1),sourceLine:text,sourceDocument:text,attributes:ref('Normalized'),engineering:text,
    engineeringRevision:text,path:array(text,1),...material,plan:text,planRevision:text,line:text}),
  TraceIssue:obj({code:text},{...shapes.Scope.properties,slot:text,line:text,occurrence:text,copy:count,
    quote:text,revision:text,part:text,proposedPart:text,sourceLines:array(text),sourceLine:text,sourceDocument:text,
    attributes:ref('Normalized'),engineering:text,engineeringRevision:text,path:array(text),...material,
    fields:array(text),origin:text,key:maybe(text),expected:{},actual:{},contributions:nonnegative,referenced:digest,current:digest}),
  TraceReport:obj({rules,status:choices('match','review','incomplete','stale'),snapshotId:digest,packageId:digest,
    review:ref('ExportReview'),issues:array(ref('TraceIssue')),links:array(ref('Link'))}),
  ReleasedUnit:obj({...unit,plant:text,job:text,serial:text,part:text,attributes:ref('Normalized'),materials:array(ref('Material'),1),
    engineering:text,engineeringRevision:text,drawingSetId:digest,
    selectedPart:text,sourceLine:text,sourceDocument:text,paths:array(obj({occurrence:text,path:array(text,1)}),1)}),
  Difference:obj({...unit,code:text},{key:text,occurrence:text,expected:{},actual:{}}),
  ObservationReview:obj({...shapes.Observation.properties,...inspection}),
  Stage:obj({...shapes.Attempt.properties,acceptance:text,allocationId:digest,deviations:array(text,0,true),
    units:array(ref('ReleasedUnit'),1),receipt:maybe(ref('Receipt')),observations:array(ref('ObservationReview'))}),
  TimelineStep:obj({id:text,type:text,seq:count,status:states,acceptance:maybe(text),candidate:maybe(text),rejected:maybe(text)}),
  AcceptanceRecord:obj({...shapes.Acceptance.properties,revision:text,positions:array(text,0,true)}),
  CandidateReport:obj({id:text,acceptance:text,audit:ref('TraceReport'),
    conflicts:array(obj({code:constant('changed_after_release'),unit:ref('ReleasedUnit')}))}),
  HandoffReview:obj({format:constant('handoff-review/2'),rules,status:states,quote:maybe(text),evidenceId:digest,
    acceptance:maybe(text),candidate:maybe(text),pending:maybe(ref('Stage')),conflicts:array(obj(id,{attempt:text})),
    rejected:array(obj(id)),timeline:array(ref('TimelineStep')),acceptances:array(ref('AcceptanceRecord')),
    proposals:array(ref('Proposal')),candidates:array(ref('CandidateReport')),decisions:array(ref('Decision')),
    stages:array(ref('Stage')),uncommitted:array(ref('Stage'))}),
  SelectedUnit:obj({...unit,part:text,attributes:ref('Attributes'),normalized:ref('Normalized'),sourceLine:text,sourceDocument:text}),
  ServiceObservation:obj({id:text,reference:text,supersedes:maybe(text),stageStatus:result,
    items:array(ref('ObservedItem')),...inspection}),
  ServiceStage:obj({...record,accepted:array(ref('SelectedUnit'),1),observations:array(ref('ServiceObservation'))}),
  ServiceRecord:obj({format:constant('service-record/2'),rules,
    status:choices('unknown_serial','requires_reconciliation','as_built_review','incomplete','recorded_with_deviation','recorded'),
    observedElsewhere:array(obj({stage:text,receipt:text,packageId:digest,allocationId:digest,
      observations:array(ref('ServiceObservation'),1)})),
    quote:maybe(text),plant:text,serial:text,historyStatus:states,evidenceId:digest,stages:array(ref('ServiceStage'))}),
  Report:either(...['Explanation','AdaptedQuote','ExportReview','TraceReport','HandoffReview','ServiceRecord'].map(ref))
};
