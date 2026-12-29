import { el, box, title, para } from './ui.mjs';
import { badge, grid, raw, readable, details, materialTable, reviewFindings, comparisonTable } from './findings.mjs';
import { adaptQuote } from '../lib/sales.mjs';
import { serviceRecord } from '../lib/service.mjs';

function measured(part, values) {
  const details = Object.entries(values ?? {}).map(([name, value]) => {
    const measure = typeof value === 'string' ? value : value.value + ' ' + value.unit;
    return para(name + ' · ' + measure, 'muted');
  });
  return details.length ? box('',part,details) : part;
}

function decisionHistory(report, candidate) {
  const decisions = report.decisions.filter(d => d.candidate === candidate.id);
  if (!decisions.length) return null;
  const revoked = new Set(decisions.filter(d => d.type === 'revoked').map(d => d.decision));
  const events = decisions.map(d => {
    const name = d.type === 'deviation' ? 'Substitution' : readable(d.type);
    const subject = d.type === 'deviation' ? [d.position,d.slot,d.from + ' → ' + d.to,'Qty ' + d.qty].join(' · ') :
      d.type === 'revoked' ? 'Decision ' + d.decision : 'Package ' + candidate.id;
    return [name,d.reference,subject,revoked.has(d.id) ? badge('revoked') : 'Recorded'];
  });
  return box('record stack',title('External decision history',3),
    grid(['Event','Reference','Scope','Record'],events,'Decision history ' + candidate.id),
    para('The original comparison stays visible. Consult the recorded decisions and current history status before acting.',
      'muted evidence'));
}

function servicePanel(packet, history) {
  const units = history.stages.flatMap(stage =>
    [...stage.units,...stage.observations.flatMap(o=>o.items)]);
  const choices = [...new Map(units.map(u => [JSON.stringify([u.plant,u.serial]),u])).values()];
  const result = box('stack');
  const select = el('select',{'aria-label':'Service record'},el('option',{value:''},'Select plant and serial'),
    choices.map((u,i) => el('option',{value:i}, u.plant + '  /  ' + u.serial)));
  let current = 0;
  select.addEventListener('change', async () => {
    const load = ++current;
    result.replaceChildren();
    if (!select.value) return;
    const {plant,serial} = choices[Number(select.value)];
    try {
      const record = await serviceRecord(packet,{plant,serial});
      if (load !== current) return;
      result.replaceChildren(badge(record.status),...record.observedElsewhere.map(other => {
        const last = other.observations.at(-1);
        const active = last.items.length>0;
        return box('record stack',title('Inspection outside the release · ' + other.stage,3),
          para(active ? 'This serial was observed in a stage with no committed copy for it. Check the inspection and receipt.' :
            'A later inspection removed this serial from the stage. The earlier observation is retained.',
            active?'note bad':'note'),
          raw('Inspection evidence for ' + other.stage,other));
      }),...record.stages.map(stage => box('record stack',
        title(stage.stage + ' · ' + stage.receipt,3),
        para('Acceptance ' + stage.acceptance + ' · Rev ' + stage.revision + ' · Approval ' + stage.approval,'muted evidence'),
        para('Engineering ' + stage.units[0].engineering + ' · Rev ' + stage.units[0].engineeringRevision,'muted evidence'),
        grid(['Position','Slot','Copy','Accepted','Planned','Observed'], stage.units.map(u => {
          const accepted = stage.accepted.find(r => r.position === u.position && r.slot === u.slot && r.copy === u.copy);
          const observation = stage.observations.at(-1);
          const row = observation?.items.find(r => r.position === u.position && r.slot === u.slot && r.copy === u.copy);
          return [u.position,u.slot,u.copy,measured(accepted.part,accepted.attributes),
            measured(u.part,u.attributes),row ? measured(row.part + ' · ' + row.serial,row.attributes) : 'Unconfirmed'];
        }),'Service record ' + stage.stage),
        stage.deviations.map(d => para('Recorded deviation ' + d.reference + ' · ' + d.from + ' to ' + d.to, 'note review')),
        raw('Evidence for ' + stage.stage,stage))));
    } catch (error) {
      if (load === current) result.replaceChildren(para(error.message,'note bad'));
    }
  });
  return box('panel stack',box('row',title('Service lookup'),select),result);
}

export function historyView(packet, history, role) {
  const timeline = history.timeline.map(t => {
    const event = packet.events.find(e => e.id === t.id);
    return el('li',{},el('span',{class:'sequence'},String(t.seq).padStart(2,'0')),
      details(box('row',box('',el('strong',{},readable(t.type) + ' · ' + t.id),
        t.rejected ? para('Rejected · ' + readable(t.rejected),'problem') : null),badge(t.status)),
      el('pre',{},JSON.stringify(event,null,2))));
  });
  const candidates = history.candidates.map(c => {
    const accepted = history.acceptances.find(a => a.id === c.acceptance);
    const {quote} = adaptQuote(accepted.source);
    const {builds,engineering} = packet.events.find(e => e.id === c.id);
    const label = history.candidate === c.id ? 'Current package ' : 'Earlier package ';
    const body = details(box('row',box('',el('strong',{},label + c.id + ' · Engineering ' + engineering.revision),
        para('Accepted revision ' + quote.revision + ' · ' + accepted.reference, 'muted evidence')),
        badge(c.conflicts.length ? 'requires_reconciliation' : c.audit.status)),
      box('stack',c.conflicts.map(conflict => raw(readable(conflict.code),conflict)),decisionHistory(history,c),
        reviewFindings(c.audit.review,role),comparisonTable(quote,builds,c.audit.review),materialTable(c.audit)));
    body.open = history.candidate === c.id;
    return body;
  });
  return [
    history.pending ? box('note review',title('Awaiting a receipt',3),
      para('Check attempt ' + history.pending.id + ' in the owning system before any retry.')) : null,
    history.conflicts.map(c => box('note bad',raw(readable(c.code),c))),
    history.rejected.length ? box('note review',el('strong',{},'Rejected events retained'),
      para(history.rejected.map(r => r.id + ' · ' + readable(r.code)).join('   /   '))) : null,
    box('panel stack',title('Revision history'),el('ol',{class:'timeline'},timeline),
      raw('History identifier',{evidenceId:history.evidenceId})),
    candidates.length ? box('panel stack',title('Package comparisons'),candidates.reverse()) : null,
    history.stages.length ? box('panel stack',title('Committed stages'),
      history.stages.map(s => box('record stack',box('row',title(s.stage + ' · ' + s.receipt.reference,3),
        badge(s.observations.at(-1)?.status ?? 'awaiting_observation')),
        para('Package ' + s.candidate + ' · Approval ' + s.approval + ' · ' + s.units.length + ' copies','muted evidence'),
        raw('Stage and observation evidence',s)))) : null,
    history.stages.length ? servicePanel(packet,history) : null
  ];
}
