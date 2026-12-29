import { readFileSync, readdirSync } from 'node:fs';
import { parsePacket, compare, explain, replay, reviewExport, trace, adaptQuote, serviceRecord } from '../index.mjs';
const read = dir => parsePacket(readFileSync(dir + '/input.json','utf8'));
function emit(schema,label,value) {
  console.log(JSON.stringify({schema,label,value}));
}
for (const name of readdirSync('examples').filter(n => /^\d\d-/.test(n)).sort()) {
  const packet = read('examples/' + name);
  emit('quote',name,packet);
  emit('result',name,compare(packet));
  emit('report',name + '-explanation',explain(packet));
}
const cabinet = read('samples/cabinet');
const rail = read('samples/rail-plan');
for (const [name,request] of [['cabinet',cabinet],['rail',rail]]) {
  emit('handoff',name,request);
  emit('report',name + '-source',adaptQuote(request.source ?? request.snapshot.source));
  emit('report',name,'snapshot' in request ? await trace(request) : reviewExport(request));
}
const shorter = structuredClone(cabinet);
shorter.builds[0].items[0].attributes.width.value = '600';
emit('report','width-changed',reviewExport(shorter));
delete shorter.builds[0].items[0].attributes.width;
emit('report','width-missing',reviewExport(shorter));
const broken = structuredClone(rail);
broken.plan.lines[0].sources[0].qty = 4;
broken.plan.lines[0].sources.pop();
emit('report','bad-line-balance',await trace(broken));
broken.snapshot.scope[0].plant = 'other';
emit('report','stale-plan',await trace(broken));
for (const name of ['history','cabinet-service']) {
  const history = read('samples/' + name);
  emit('handoff',name,history);
  emit('report',name,await replay(history));
  emit('report',name + '-service',await serviceRecord(history,name === 'history' ?
    {plant:'P-1',serial:'S-7'} : {plant:'SHOP-A',serial:'CAB-004'}));
}
const p = read('samples/history');
p.events.at(-1).items[0].serial='S-99';
emit('report','unexpected-serial',await serviceRecord(p,{plant:'P-1',serial:'S-99'}));
p.events.length = 10;
emit('report','pending',await replay(p));
p.events.push({seq:11,id:'recall',type:'revoked',candidate:'P5',packageId:p.events[9].packageId,
  decision:'OK8',reference:'review-void'});
emit('handoff','recall',p);
p.events.push({...read('samples/history').events[10],seq:12});
emit('report','needs-reconciliation',await replay(p));
emit('report','empty-ledger',await replay({format:'handoff/1',events:[]}));
