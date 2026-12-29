import { shape, record, text, list, unique, requireThat, oneOf, byText } from './contract.mjs';

export function attributes(item, path) {
  if (!Object.hasOwn(item, 'attributes')) return {};
  const values = record(item.attributes, path + '.attributes');
  for (const [key, value] of Object.entries(values)) {
    const at = path + '.attributes.' + text(key, path + '.attributes');
    if (typeof value === 'string') text(value, at);
    else {
      shape(value, at, ['value', 'unit']);
      text(value.unit, at + '.unit');
      decimal(value.value, at + '.value');
    }
  }
  return structuredClone(values);
}

// Decimal strings are never rounded through IEEE 754. Alignment and exact
// base-10 scaling support unit conversion without product-specific tolerances.
function decimal(value, path) {
  requireThat(typeof value === 'string' && /^-?\d{1,40}(?:\.\d{1,24})?$/.test(value),
    path, 'expected decimal text, up to 40 whole and 24 fractional digits');
  const [whole, fraction = ''] = value.split('.');
  return { n: BigInt(whole + fraction), digits: fraction.length };
}

function scale(amount, factor) {
  const product = amount.n * factor.n;
  const places = amount.digits + factor.digits;
  const digits = (product < 0n ? -product : product).toString().padStart(places + 1, '0');
  const sign = product < 0n ? '-' : '';
  if (!places) return sign + digits;
  const tail = digits.slice(-places).replace(/0+$/, '');
  return sign + digits.slice(0, -places) + (tail ? '.' + tail : '');
}

function fieldId(field, path) {
  if (field?.type === 'text') shape(field, path, ['key','type']);
  else {
    shape(field, path, ['key','type','unit','factors']);
    oneOf(field.type, path + '.type', ['measure']);
    text(field.unit, path + '.unit');
    record(field.factors, path + '.factors');
    for (const [unit, amount] of Object.entries(field.factors)) {
      text(unit, path + '.factors');
      const factor = decimal(amount, path + '.factors.' + unit);
      requireThat(factor.n > 0n, path, 'expected a positive conversion factor');
    }
    requireThat(Object.hasOwn(field.factors, field.unit) && field.factors[field.unit] === '1',
      path, 'the canonical unit must have factor "1"');
  }
  return text(field.key, path + '.key');
}

export function profileIndex(profile) {
  shape(profile, 'profile', ['id','revision','slots']);
  text(profile.id, 'profile.id');
  text(profile.revision, 'profile.revision');
  return unique(list(profile.slots, 'profile.slots'), 'profile.slots', (slot, path) => {
    shape(slot, path, ['slot','fields'], ['required']);
    if (Object.hasOwn(slot,'required')) requireThat(typeof slot.required === 'boolean',
      path + '.required','expected a Boolean');
    unique(list(slot.fields, path + '.fields'), path + '.fields', fieldId);
    return text(slot.slot, path + '.slot');
  });
}

export function normalize(profile, values, origin, location, gaps) {
  const gap = (code, key) => gaps.push({ code, origin, ...location, key });
  const definition = profile.get(location.slot);
  if (!definition) {
    gap('unmapped_slot', null);
    return {};
  }
  const fields = new Map(definition.fields.map(field => [field.key, field]));
  const result = [];
  for (const key of [...new Set([...fields.keys(), ...Object.keys(values)])].sort()) {
    const field = fields.get(key);
    if (!field) { gap('unmapped_characteristic', key); continue; }
    if (!Object.hasOwn(values, key)) { gap('missing_characteristic', key); continue; }
    const v = values[key];
    if (field.type === 'text') {
      if (typeof v !== 'string') gap('characteristic_type', key);
      else result.push([key, v]);
    } else if (typeof v === 'string') {
      gap('characteristic_type', key);
    } else if (!Object.hasOwn(field.factors, v.unit)) {
      gap('unknown_unit', key);
    } else {
      result.push([key, { unit: field.unit, value: scale(decimal(v.value, key), decimal(field.factors[v.unit], key)) }]);
    }
  }
  return Object.fromEntries(result);
}

export const compareLocation = (a, b) => byText(a.position, b.position) ||
  byText(a.slot ?? '', b.slot ?? '') || byText(a.key ?? '', b.key ?? '') ||
  byText(a.origin ?? '', b.origin ?? '');
