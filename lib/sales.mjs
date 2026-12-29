import { shape, list, text, texts, count, oneOf, inspect, tuple, stable, byText, requireThat } from './contract.mjs';
import { attributes } from './characteristics.mjs';

function dealerBook(source) {
  shape(source, 'source', ['format', 'number', 'version', 'refs', 'entries']);
  return {
    id: source.number, revision: source.version, documents: source.refs,
    positions: list(source.entries, 'source.entries', 1).map((entry, i) => {
      const at = 'source.entries[' + i + ']';
      shape(entry, at, ['key', 'won', 'selections']);
      requireThat(typeof entry.won === 'boolean', at + '.won', 'expected a Boolean');
      return {
        position: entry.key, decision: entry.won ? 'accepted' : 'deferred',
        lines: list(entry.selections, at + '.selections').map((row, j) => {
          const name = at + '.selections[' + j + ']';
          shape(row, name, ['line','ref','bay','sku','units','chosen'], ['measurements']);
          requireThat(typeof row.chosen === 'boolean', name + '.chosen', 'expected a Boolean');
          return { id: row.line, document: row.ref, slot: row.bay, part: row.sku, qty: row.units,
            kind: row.chosen ? 'included' : 'offered',
            ...(Object.hasOwn(row, 'measurements') ? { attributes: row.measurements } : {}) };
        })
      };
    })
  };
}

const kinds = ['included', 'offered'];
const byId = (a, b) => byText(a.id, b.id);

/** Normalize sales evidence without reading totals or inferring decisions. */
export function adaptQuote(source) {
  const format = oneOf(source?.format, 'source.format', ['quote-lines/1', 'dealer-book/1']);
  const raw = format === 'dealer-book/1' ? dealerBook(source) :
    shape(source, 'source', ['format','id','revision','documents','positions'], ['reference_prices_minor']);
  const documents = texts(raw.documents, 'source.documents', 1).sort();
  const known = new Set(documents);
  requireThat(known.size === documents.length, 'source.documents', 'duplicate supporting document');
  const lineIds = new Set();
  const groups = new Map();
  const excluded = [];
  const evidence = [];
  const result = list(raw.positions, 'source.positions', 1).map((row, index) => {
    const at = 'source.positions[' + index + ']';
    shape(row, at, ['position','decision','lines']);
    const position = text(row.position, at + '.position');
    const entries = new Map();
    for (const [i, line] of list(row.lines, at + '.lines').entries()) {
      const path = at + '.lines[' + i + ']';
      const commercial = line?.kind === 'discount';
      shape(line, path, commercial ? ['id','document','kind','minor'] :
        ['id','document','kind','slot','part','qty'], commercial ? [] : ['group','attributes']);
      const id = text(line.id, path + '.id');
      const document = text(line.document, path + '.document');
      requireThat(known.has(document), path, 'unknown supporting document');
      requireThat(!lineIds.has(id), path, 'duplicate sales line');
      lineIds.add(id);
      if (commercial) {
        requireThat(Number.isSafeInteger(line.minor), path, 'expected integer minor units');
        excluded.push({ id, document, kind: line.kind });
        continue;
      }
      const kind = oneOf(line.kind, path + '.kind', kinds);
      const slot = text(line.slot, path + '.slot');
      const part = text(line.part, path + '.part');
      const qty = count(line.qty, path + '.qty');
      const values = attributes(line, path);
      const key = tuple(kind, slot);
      const group = Object.hasOwn(line, 'group') ? text(line.group, path + '.group') : null;
      if (group) {
        const anchor = tuple(position, kind, slot);
        requireThat(!groups.has(group) || groups.get(group) === anchor, path, 'split group spans different targets');
        groups.set(group, anchor);
      }
      if (entries.has(key)) {
        const first = entries.get(key);
        requireThat(group && group === first.group && first.part === part &&
          stable(values) === stable(first.attributes), path, 'ambiguous or inconsistent split line');
      } else {
        entries.set(key, { position, kind, slot, part, group, qty: 0, attributes: values, lines: [] });
      }
      const entry = entries.get(key);
      entry.qty = count(entry.qty + qty, path);
      entry.lines.push({ id, document, qty });
    }
    const pos = { position, decision: row.decision, included: [], offered: [] };
    for (const entry of [...entries.values()].sort((a,b) =>
      byText(a.kind,b.kind) || byText(a.slot,b.slot))) {
      const { slot, part, qty, kind } = entry;
      pos[kind].push({ slot, part, qty });
      entry.lines.sort(byId);
      evidence.push(entry);
    }
    return pos;
  });
  const quote = { id: raw.id, revision: raw.revision, documents,
    positions: result.sort((a,b) => byText(a.position,b.position)) };
  const references = Object.hasOwn(raw,'reference_prices_minor')
    ? { reference_prices_minor: structuredClone(raw.reference_prices_minor) } : {};
  inspect({quote,builds:[],...references});
  evidence.sort((a,b) => byText(a.position,b.position));
  return { quote, evidence, excluded: excluded.sort(byId), ...references };
}
