import { el, box, para, title, table } from './ui.mjs';

export function readable(code) {
  return code.replaceAll('_',' ').replace(/^./, c => c.toUpperCase());
}
export function badge(status) {
  const good = ['match','complete','committed','recorded'];
  const caution = ['stale','incomplete','revoked','withdrawn','rejected','requires_reconciliation'];
  const css = good.includes(status) ? 'ok' : caution.includes(status) ? 'bad' : 'review';
  return el('span', { class:'pill ' + css }, readable(status));
}
export function details(label, ...children) {
  return el('details', {}, el('summary', {}, label), ...children);
}
export function raw(label, obj) {
  return details(label,el('pre',{}, JSON.stringify(obj,null,2)));
}
export function grid(headers,rows,caption) {
  return box('sheet', table(headers, rows, caption));
}
function value(v) {
  if (v === null || v === undefined) return 'None';
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return v.length ? v.map(value).join('  /  ') : 'None';
  if ('part' in v) return v.part + '  ×  ' + v.qty;
  if ('quote' in v) return v.quote + '  ·  Rev ' + v.revision + '  ·  Pos ' + v.position;
  if ('unit' in v) return v.value + ' ' + v.unit;
  return JSON.stringify(v);
}
function location(row) {
  return [row.position && 'Position ' + row.position, row.slot && 'Slot ' + row.slot,
    row.key, row.occurrence && 'Occurrence ' + row.occurrence, row.copy && 'Copy ' + row.copy,
    row.line && 'Line ' + row.line].filter(Boolean).join('   /   ');
}
function finding(f, report, role) {
  const lines = report.evidence?.filter(e => e.position === f.position && e.slot === f.slot)
    .flatMap(e => e.lines.map(l => l.document + ' · ' + l.id));
  const source = lines?.length ? lines : report.documents;
  const instruction = role === 'dealer' ? f.dealer : f.planner;
  const expected = f.offered && !f.accepted ? 'Offered only · ' + value(f.offered)
    : f.decision === 'deferred' ? 'Deferred' : value(f.accepted);
  return el('article',{class:'finding stack'},
    box('row',box('',para(location(f),'eyebrow'), title(f.title,3)),el('span',{class:'owner'},f.owner + ' review')),
    box('pair',box('value',para('Accepted'),el('strong',{class:'mono'}, expected)),
      el('span',{class:'arrow','aria-hidden':'true'},'→'),
      box('value changed',para('Proposed'), el('strong',{class:'mono'}, value(f.proposed)))),
    f.sameReferencePrice ? para('Both reference prices are equal. The selected part changed.','muted evidence') : null,
    box('instruction', el('strong', {}, role === 'dealer' ? 'Dealer' : 'Production planner'), para(instruction)),
    para('Evidence · ' + (source?.length ? source.join('   /   ') : 'No supporting documents listed'), 'muted evidence'));
}

export function reviewFindings(report, role) {
  const findings = report.findings;
  const gaps = report.gaps ?? [];
  const count = findings.length;
  return box('panel stack',box('row',title('Configuration check'),badge(report.status)),
    count === 0 && gaps.length === 0 ? para('All accepted positions and supplied options agree.','muted') : null,
    report.coverage ? para(report.coverage.mappedSlots + ' of ' + report.coverage.acceptedSlots +
      ' accepted slots mapped · ' + report.coverage.compared + ' of ' + report.coverage.required +
      ' required characteristics compared.', 'muted evidence') : null,
    gaps.map(g => box('note bad',el('strong',{},readable(g.code)),para(location(g) + ' · ' + readable(g.origin)))),
    findings.map(f => finding(f, report, role)),
    report.excluded?.length ? para('Excluded from configuration · ' +
      report.excluded.map(line => line.kind + ' ' + line.id + ' in ' + line.document).join(', '),'muted evidence') : null);
}

export function comparisonTable(quote, builds, report) {
  const rows = [];
  for (const p of quote.positions) {
    const refs = builds.filter(b => b.position === p.position);
    const comparable = p.decision === 'accepted' && refs.length === 1 &&
      refs[0].quote === quote.id && refs[0].revision === quote.revision;
    if (!comparable) {
      rows.push([p.position, '—', readable(p.decision), refs.length + (refs.length === 1 ? ' build' : ' builds'),
        p.decision === 'deferred' && !refs.length ? 'Skipped' : badge('review')]);
      continue;
    }
    const wanted = new Map(p.included.map(i => [i.slot,i]));
    const actual = new Map(refs[0].items.map(i => [i.slot,i]));
    for (const slot of [...new Set([...wanted.keys(),...actual.keys()])].sort()) {
      const marked = [...report.findings, ...(report.gaps ?? [])].some(r => r.position === p.position && r.slot === slot);
      rows.push([p.position,slot,value(wanted.get(slot)),value(actual.get(slot)),badge(marked ? 'review' : 'match')]);
    }
    if (!wanted.size && !actual.size) rows.push([p.position,'—','None','None',badge('match')]);
  }
  for (const item of builds) if (!quote.positions.some(p => p.position === item.position)) {
    rows.push([item.position,'—','Unknown',item.quote + ' · ' + item.revision,badge('review')]);
  }
  const attrs = (report.characteristics ?? []).flatMap(item =>
    [...new Set([...Object.keys(item.accepted),...Object.keys(item.proposed ?? {})])].sort()
      .map(key => [item.position,item.slot,key,value(item.accepted[key]),value(item.proposed?.[key])]));
  return box('panel stack',title('Position details'),
    grid(['Position','Slot','Accepted','Proposed','Check'],rows,'Position details'),
    attrs.length ? [title('Characteristics',3),grid(['Position','Slot','Field','Accepted','Proposed'],attrs,'Characteristics')] : null,
    report.evidence?.length ? raw('Source lines',report.evidence) : null,
    para('Quote documents · ' + (report.documents.join('   /   ') || 'None'), 'muted evidence'));
}

export function materialTable(audit) {
  return box('panel stack',box('row',title('Material trace'),badge(audit.status)),
    audit.status === 'stale' ? para('This plan refers to a different snapshot. Regenerate the plan before relying on its links.','note bad') : null,
    audit.issues.map(i => raw(readable(i.code) + '   ' + location(i),i)),
    audit.links.length ? grid(['Position / slot','Source','Plant / serial / job','Engineering / path','Copy','Demand','Plan line'],
      audit.links.map(r => [
        r.position + ' · ' + r.slot, r.sourceDocument + ' · ' + r.sourceLine,
        [r.plant,r.serial,r.job].join(' / '),
        box('',r.engineeringRevision + ' · ' + r.occurrence,para(r.path.join(' / '),'muted')),
        r.copy, r.material + ' × ' + r.qty + ' ' + r.unit,r.line
      ]),'Material contributions') : para('No material links to show.','muted'),
    raw('Package and snapshot identifiers',{packageId:audit.packageId,snapshotId:audit.snapshotId}));
}
