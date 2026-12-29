import { parsePacket } from '../lib/json.mjs';
import { explain } from '../lib/explain.mjs';
import { reviewExport } from '../lib/export.mjs';
import { adaptQuote } from '../lib/sales.mjs';
import { trace } from '../lib/trace.mjs';
import { replay } from '../lib/replay.mjs';
import { el, box, para, title, action, save, screen } from './ui.mjs';
import { reviewFindings, comparisonTable, materialTable, badge, raw } from './findings.mjs';
import { historyView } from './history.mjs';

const samples = [
  'Same-price swap','One order, two documents','Offered option','Earlier revision',
  'Duplicate build','Deferred position','Multiple differences','Two accepted positions',
  'Cabinet dimensions','Consolidated materials','Full release history','Cabinet service history'
];
let role = 'planner';
let generation = 0;
let selection = '0';
let filename = '';
let data;

function controls() {
  const select = el('select', { 'aria-label':'Example', onchange:() => {
    selection = select.value;
    filename = '';
    load(() => builtinPackets[Number(selection)]);
  }}, samples.map((name,index) => el('option',{value:index},name)));
  if (selection === '') select.prepend(el('option',{value:'', disabled:''},'Choose an example'));
  select.value = selection;
  const file = el('input',{ type:'file',accept:'.json,application/json',hidden:'',onchange:() => {
    const chosen = file.files[0];
    if (!chosen) return;
    selection = '';
    filename = chosen.name;
    load(async () => {
      if (chosen.size > 16 * 1024 * 1024) throw new Error('Choose a JSON file of at most 16 MiB.');
      return new TextDecoder('utf-8',{fatal:true}).decode(await chosen.arrayBuffer());
    });
  }});
  const toolbar = box('row toolbar',
    box('actions',el('label',{},'Example ',select),file,action('Open JSON',() => file.click(),'primary')),
    data ? action('Save report',() => save('handoff-report.json',data.result)) : null);
  return box('',toolbar,filename ? para('Local file · ' + filename,'evidence muted') : null);
}
function roles() {
  return box('roles',...['dealer','planner'].map(key => el('button',{
    type:'button','aria-pressed':String(role === key),
    onclick:() => {
      if (role === key) return;
      role = key;
      draw();
      document.querySelector('button[aria-pressed="true"]').focus({preventScroll:true});
    }
  },key === 'dealer' ? 'Dealer' : 'Production planner')));
}
function draw() {
  const { packet, result, history, audit, report, quote, builds } = data;
  const id = history ? history.quote : quote.id;
  const rev = history ? history.acceptances.find(a => a.id === history.acceptance)?.revision : quote.revision;
  const positions = report?.comparison?.accepted_positions ?? report?.accepted_positions;
  const context = history ? history.timeline.length + ' events · ' + history.stages.length + ' committed stages' :
    (positions.length ? 'Accepted positions · ' + positions.join(', ') : 'No accepted positions') +
      '   /   ' + quote.documents.length + ' source documents';
  const heading = box('row overview',box('',para(history ? 'Cross-system history' : audit ? 'Engineering and material plan' : 'Quote and build','kicker'),
    box('actions',title(id ? 'Quote ' + id : 'Handoff history',1),rev ? el('span',{class:'rev'},'Rev ' + rev) : null, badge(result.status)),
    para(context,'muted subhead')),roles());
  const body = history ? historyView(packet,history,role) :
    [reviewFindings(report,role),comparisonTable(quote,builds,report),audit ? materialTable(audit) : null];
  screen(box('stack content',controls(),heading,body,raw('Input evidence',packet),
    el('footer',{},'Advisory review only. The owning systems record acceptance, approve changes and release work.')));
}
async function load(read) {
  const token = ++generation;
  data = null;
  screen(box('stack',controls(),para('Reading evidence…','note')));
  try {
    const packet = parsePacket(await read());
    let next;
    if (packet?.format === 'handoff/1') {
      const history = await replay(packet);
      next = { packet, result:history, history };
    } else {
      const audit = packet?.snapshot ? await trace(packet) : null;
      const request = audit ? packet.snapshot : packet;
      const report = audit ? audit.review : request?.source ? reviewExport(request) : explain(request);
      const quote = request.source ? adaptQuote(request.source).quote : request.quote;
      next = { packet, result:audit ?? report, audit, report, quote, builds:request.builds };
    }
    if (token !== generation) return;
    data = next;
    draw();
  } catch (error) {
    if (token !== generation) return;
    data = null;
    screen(box('stack',controls(),box('panel stack',title('Unable to compare',1),
      el('p',{class:'note bad',role:'alert'},error.message),
      para('Check the source file and open it again, or select a fictional example. The previous report has been cleared.'))));
  }
}
load(() => builtinPackets[0]);
