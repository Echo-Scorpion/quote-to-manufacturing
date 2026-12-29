import { count, list, oneOf, requireThat, shape, text, unique, tuple, stable } from './contract.mjs';
import { digest } from './fingerprint.mjs';
import { attributes } from './characteristics.mjs';

const bound = ['candidate', 'packageId'];
const types = {
  proposal: ['source'],
  accepted: ['source','profile','scope','reference','supersedes','cancellations'],
  candidate: ['acceptance','builds','engineering','plan'],
  approval: [...bound,'reference','deviations'],
  deviation: [...bound,'reference','position','slot','from','to','qty'],
  revoked: [...bound,'decision','reference'],
  withdrawn: [...bound,'reference'],
  attempt: [...bound,'approval','stage','copies'],
  receipt: ['attempt','packageId','allocationId','outcome','reference'],
  observed: ['attempt','receipt','supersedes','reference','items']
};
const strings = new Set(['candidate','acceptance','stage','attempt','approval','receipt','reference','decision','from','to','slot','position']);
export const unitKey = row => tuple(row.position, row.slot, row.copy);

function unit(row, path, inspection) {
  shape(row, path, ['position','slot','copy', ...(inspection ? ['job','plant','serial','part','materials'] : [])],
    inspection ? ['attributes'] : []);
  text(row.position, path + '.position');
  text(row.slot, path + '.slot');
  count(row.copy, path + '.copy');
  if (inspection) {
    text(row.plant, path + '.plant');
    text(row.job, path + '.job');
    text(row.serial, path + '.serial');
    text(row.part, path + '.part');
    attributes(row, path);
    unique(list(row.materials, path + '.materials'), path + '.materials', (item, at) => {
      shape(item, at, ['occurrence','material','unit','qty']);
      count(item.qty, at + '.qty');
      text(item.unit, at + '.unit');
      text(item.material, at + '.material');
      return text(item.occurrence, at + '.occurrence');
    });
  }
  return unitKey(row);
}

export function readHistory(packet) {
  shape(packet, 'history', ['format','events']);
  oneOf(packet.format, 'history.format', ['handoff/1']);
  const seen = new Map();
  const events = [];
  for (const [i, event] of list(packet.events, 'history.events').entries()) {
    const at = 'events[' + i + ']';
    const type = oneOf(event?.type, at + '.type', Object.keys(types));
    shape(event, at, ['type','seq','id', ...types[type]]);
    text(event.id, at + '.id');
    count(event.seq, at + '.seq');
    for (const key of types[type]) if (strings.has(key)) text(event[key], at + '.' + key);
    if ('packageId' in event) digest(event.packageId, at + '.packageId');
    if ('supersedes' in event && event.supersedes !== null) text(event.supersedes, at + '.supersedes');
    if (type === 'accepted') {
      unique(list(event.cancellations, at + '.cancellations'), at + '.cancellations', (c, path) => {
        shape(c, path, ['position','reference']);
        text(c.reference, path + '.reference');
        return text(c.position, path + '.position');
      });
    }
    if (type === 'receipt') {
      digest(event.allocationId, at + '.allocationId');
      oneOf(event.outcome, at + '.outcome', ['committed','not_committed']);
    }
    if (type === 'approval') {
      unique(list(event.deviations, at + '.deviations'), at + '.deviations', text);
    }
    if (type === 'deviation') count(event.qty, at + '.qty');
    if (type === 'attempt') unique(list(event.copies, at + '.copies', 1), at + '.copies', (r,p) => unit(r,p,false));
    if (type === 'observed') unique(list(event.items, at + '.items'), at + '.items', (r,p) => unit(r,p,true));
    if (seen.has(event.id)) {
      requireThat(stable(seen.get(event.id)) === stable(event), at, 'event ID reused with different evidence');
      continue;
    }
    requireThat(event.seq === events.length + 1, at, 'missing or unordered event sequence');
    seen.set(event.id, event);
    events.push(event);
  }
  return events;
}
