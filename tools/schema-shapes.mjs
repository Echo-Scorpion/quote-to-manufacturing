// The generated validators are structural. Cross-record semantics live in lib/.
export const ref = name => ({ $ref:'#/$defs/' + name });
export const constant = value => ({const:value});
export const choices = (...values) => ({enum:values});
export const either = (...variants) => ({oneOf:variants});
export const maybe = shape => either(shape,constant(null));
export const array = (items, minItems = 0, unique = false) => ({
  type:'array', items, ...(minItems ? {minItems} : {}), ...(unique ? {uniqueItems:true} : {})
});
export const obj = (fields, optional = {}) => ({
  type:'object', required:Object.keys(fields), properties:{...fields,...optional}, additionalProperties:false
});
export const dict = value => ({type:'object',propertyNames:ref('Text'),additionalProperties:value});
export const text = ref('Text');
export const count = ref('Count');
export const nonnegative = {type:'integer',minimum:0,maximum:Number.MAX_SAFE_INTEGER};
export const digest = ref('ContentId');
export const bool = {type:'boolean'};
export const location = {position:text,slot:text};
export const unit = {...location,copy:count};
export const scope = {position:text,plant:text,job:text,serial:text};
export const binding = {candidate:text,packageId:digest};
export const positionCodes = ['duplicate_build','unknown_position','deferred_position','missing_build','quote_mismatch','revision_mismatch'];
export const slotCodes = ['offered_only','extra_slot','missing_slot','part_changed','quantity_changed'];
export const identity = {id:text,revision:text};
export const item = {slot:text,part:text,qty:count};
const decision = choices('accepted','deferred');
const lineKind = choices('included','offered');
const line = {id:text,document:text};
const build = {position:text,quote:text,revision:text};
const priced = {reference_prices_minor:ref('Prices')};
const owned = {reference:text,supersedes:maybe(text),cancellations:array(ref('Cancellation'))};
const attributed = {attributes:ref('Attributes')};
const physical = {plant:text,job:text,serial:text};
const event = (type,fields) => obj({type:constant(type),id:text,seq:count,...fields});

export const shapes = {
  Text:{type:'string',pattern:'\\S',minLength:1},
  Count:{type:'integer',minimum:1,maximum:Number.MAX_SAFE_INTEGER},
  ContentId:{type:'string',pattern:'^[0-9a-f]{64}$',minLength:64,maxLength:64},
  Decimal:{type:'string',pattern:'^-?[0-9]{1,40}(?:\\.[0-9]{1,24})?$'},
  Prices:dict({type:'integer',minimum:Number.MIN_SAFE_INTEGER,maximum:Number.MAX_SAFE_INTEGER}),
  Item:obj(item),
  Position:obj({position:text,decision,included:array(ref('Item')),offered:array(ref('Item'))}),
  Quote:obj({...identity,documents:array(text),positions:array(ref('Position'),1)}),
  Build:obj({...build,items:array(ref('Item'))}),
  Packet:obj({quote:ref('Quote'),builds:array(ref('Build'))},priced),
  PositionIssue:obj({position:text,slot:constant(null),code:choices(...positionCodes)}),
  SlotIssue:obj({...location,code:choices(...slotCodes)}),
  Issue:either(ref('PositionIssue'),ref('SlotIssue')),
  Comparison:{
    ...obj({quote:text,status:choices('review','match'),accepted_positions:array(text,0,true),issues:array(ref('Issue'))}),
    if:{properties:{status:constant('match')}},
    then:{properties:{issues:{maxItems:0}}},
    else:{properties:{issues:{minItems:1}}}
  },
  Measurement:obj({value:ref('Decimal'),unit:text}),
  Attributes:dict(either(text,ref('Measurement'))),
  Field:either(obj({key:text,type:constant('text')}),
    obj({key:text,type:constant('measure'),unit:text,factors:dict(ref('Decimal'))})),
  Profile:obj({...identity,slots:array(obj({slot:text,fields:array(ref('Field'))},{required:bool}))}),
  SalesLine:either(obj({...line,kind:constant('discount'),minor:{type:'integer',minimum:Number.MIN_SAFE_INTEGER,maximum:Number.MAX_SAFE_INTEGER}}),
    obj({...line,kind:lineKind,...item},{group:text,...attributed})),
  QuoteLines:obj({format:constant('quote-lines/1'), ...identity,documents:array(text,1,true),
    positions:array(obj({position:text,decision,lines:array(ref('SalesLine'))}),1)},priced),
  Selection:obj({line:text,ref:text,bay:text,sku:text,units:count,chosen:bool},{measurements:ref('Attributes')}),
  DealerBook:obj({format:constant('dealer-book/1'),number:text,version:text,refs:array(text,1,true),
    entries:array(obj({key:text,won:bool,selections:array(ref('Selection'))}),1)}),
  Source:either(ref('QuoteLines'),ref('DealerBook')),
  ProposedItem:obj(item,attributed),
  ProposedBuild:obj({...build,items:array(ref('ProposedItem'))}),
  ExportRequest:obj({source:ref('Source'),builds:array(ref('ProposedBuild')),profile:ref('Profile')}),
  Scope:obj(scope),
  Drawing:obj({...identity,content:text}),
  Occurrence:obj({...location,id:text,optionPart:text,path:array(text,1),material:text,unit:text,perUnit:count},
    {...attributed,sourceLines:array(text,1)}),
  Engineering:obj({...identity,appliesTo:array(ref('Scope')),documents:array(ref('Drawing'),1),occurrences:array(ref('Occurrence'))}),
  Cancellation:obj({position:text,reference:text}),
  AcceptanceBinding:obj({id:text,...owned}),
  Snapshot:obj({source:ref('Source'),builds:array(ref('ProposedBuild')),profile:ref('Profile'),
    scope:array(ref('Scope')),engineering:ref('Engineering')},{acceptance:ref('AcceptanceBinding')}),
  Claim:obj({...unit,job:text,serial:text,occurrence:text,qty:count},{sourceLine:text,plant:text}),
  MaterialLine:obj({id:text,material:text,unit:text,qty:count,sources:array(ref('Claim'))}),
  MaterialPlan:obj({...identity,snapshot:digest,lines:array(ref('MaterialLine'))}),
  TraceRequest:obj({snapshot:ref('Snapshot'),plan:ref('MaterialPlan')}),
  Copy:obj(unit),
  Material:obj({occurrence:text,material:text,unit:text,qty:count}),
  ObservedItem:obj({...unit,...physical,part:text,materials:array(ref('Material'))},attributed),
  Proposal:event('proposal',{source:ref('Source')}),
  Acceptance:event('accepted',{source:ref('Source'),profile:ref('Profile'),scope:array(ref('Scope')),...owned}),
  Candidate:event('candidate',{acceptance:text,builds:array(ref('ProposedBuild')),engineering:ref('Engineering'),plan:ref('MaterialPlan')}),
  Approval:event('approval',{...binding,reference:text,deviations:array(text,0,true)}),
  Deviation:event('deviation',{...binding,reference:text,...location,from:text,to:text,qty:count}),
  Revocation:event('revoked',{...binding,reference:text,decision:text}),
  Withdrawal:event('withdrawn',{...binding,reference:text}),
  Attempt:event('attempt',{...binding,approval:text,stage:text,copies:array(ref('Copy'),1,true)}),
  Receipt:event('receipt',{attempt:text,packageId:digest,allocationId:digest,outcome:choices('committed','not_committed'),reference:text}),
  Observation:event('observed',{attempt:text,receipt:text,supersedes:maybe(text),reference:text,items:array(ref('ObservedItem'))}),
  Decision:either(...['Approval','Deviation','Revocation','Withdrawal'].map(ref)),
  Event:either(...['Proposal','Acceptance','Candidate','Decision','Attempt','Receipt','Observation'].map(ref)),
  History:obj({format:constant('handoff/1'),events:array(ref('Event'))}),
  ServiceScope:obj({plant:text,serial:text}),
  Handoff:either(ref('ExportRequest'),ref('TraceRequest'),ref('History'))
};
