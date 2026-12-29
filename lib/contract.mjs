// The runtime contract is deliberately stricter than structural JSON Schema for
// cross-row identity. No coercion, defaults, trimming or last-write-wins joins.
export class PacketError extends TypeError {
  constructor(path, reason) {
    super(path + ': ' + reason);
    this.name = 'PacketError';
    this.path = path;
  }
}

export function requireThat(condition, path, reason) {
  if (!condition) throw new PacketError(path, reason);
}

export function record(value, path) {
  requireThat(value !== null && typeof value === 'object' &&
    [Object.prototype, null].includes(Object.getPrototypeOf(value)), path, 'expected an object');
  return value;
}

export function shape(value, path, required, optional = []) {
  record(value, path);
  for (const key of required) {
    requireThat(Object.hasOwn(value, key), path + '.' + key, 'required field missing');
  }
  for (const key of Object.keys(value)) {
    requireThat(required.includes(key) || optional.includes(key), path + '.' + key, 'unmapped field');
  }
  return value;
}

export function text(value, path) {
  requireThat(typeof value === 'string' && value.trim().length > 0 && value.isWellFormed(),
    path, 'expected nonblank text');
  return value;
}

export function oneOf(value, path, choices) {
  requireThat(choices.includes(value), path, 'expected ' + choices.join(' or '));
  return value;
}

export function count(value, path) {
  requireThat(Number.isSafeInteger(value) && value > 0, path, 'expected a positive safe integer');
  return value;
}

export function list(value, path, min = 0) {
  requireThat(Array.isArray(value) && value.length >= min, path,
    min ? 'expected a nonempty array' : 'expected an array');
  for (let i = 0; i < value.length; i++) {
    requireThat(Object.hasOwn(value, i), path + '[' + i + ']', 'missing array element');
  }
  return value;
}

export function unique(rows, path, key) {
  const result = new Map();
  for (const [i, row] of rows.entries()) {
    const id = key(row, path + '[' + i + ']');
    requireThat(!result.has(id), path + '[' + i + ']', 'duplicate identity ' + JSON.stringify(id));
    result.set(id, row);
  }
  return result;
}

export function texts(values, path, min = 0) {
  return list(values, path, min).map((value, i) => text(value, path + '[' + i + ']'));
}

export function union(a, b) {
  return [...new Set([...a.keys(), ...b.keys()])].sort();
}

export function byText(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

// Tuple keys preserve component boundaries, even for punctuation in identifiers.
export const tuple = (...parts) => JSON.stringify(parts);

export function stable(value) {
  return JSON.stringify(value, (_key, entry) =>
    entry && typeof entry === 'object' && !Array.isArray(entry)
      ? Object.fromEntries(Object.keys(entry).sort().map(key => [key, entry[key]]))
      : entry);
}

export function items(rows, path) {
  return unique(list(rows, path), path, (item, at) => {
    shape(item, at, ['slot', 'part', 'qty']);
    text(item.part, at + '.part');
    count(item.qty, at + '.qty');
    return text(item.slot, at + '.slot');
  });
}

export function positions(quote, path = 'quote') {
  shape(quote, path, ['id', 'revision', 'documents', 'positions']);
  text(quote.id, path + '.id');
  text(quote.revision, path + '.revision');
  texts(quote.documents, path + '.documents');
  const key = path + '.positions';
  return unique(list(quote.positions, key, 1), key, (pos, at) => {
    shape(pos, at, ['position', 'decision', 'included', 'offered']);
    oneOf(pos.decision, at + '.decision', ['accepted', 'deferred']);
    items(pos.included, at + '.included');
    items(pos.offered, at + '.offered');
    return text(pos.position, at + '.position');
  });
}

export function inspect(packet) {
  shape(packet, 'packet', ['quote', 'builds'], ['reference_prices_minor']);
  const quoted = positions(packet.quote);
  const builds = new Map();
  for (const [i, build] of list(packet.builds, 'builds').entries()) {
    const at = 'builds[' + i + ']';
    shape(build, at, ['position', 'quote', 'revision', 'items']);
    for (const key of ['quote', 'revision', 'position']) text(build[key], at + '.' + key);
    items(build.items, at + '.items');
    if (!builds.has(build.position)) builds.set(build.position, []);
    builds.get(build.position).push(build);
  }
  if (Object.hasOwn(packet, 'reference_prices_minor')) {
    const prices = record(packet.reference_prices_minor, 'reference_prices_minor');
    for (const [key, n] of Object.entries(prices)) {
      text(key, 'reference_prices_minor key');
      requireThat(Number.isSafeInteger(n), 'reference_prices_minor.' + key, 'expected integer minor units');
    }
  }
  return { quoted, builds };
}
