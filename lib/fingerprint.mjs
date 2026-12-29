import { stable, requireThat } from './contract.mjs';

// Prevent lossy JSON conversions such as a missing property becoming absent,
// a sparse cell becoming null or an accessor changing between two reads.
export function requireJson(value, ancestors = new Set()) {
  if (value === null || typeof value === 'boolean' || Number.isSafeInteger(value)) return;
  if (typeof value === 'string') {
    requireThat(value.isWellFormed(), 'evidence', 'invalid Unicode text');
    return;
  }
  const array = Array.isArray(value);
  requireThat(typeof value === 'object' && (array ? Object.getPrototypeOf(value) === Array.prototype :
    [Object.prototype,null].includes(Object.getPrototypeOf(value))),
    'evidence', 'expected JSON data with safe whole numbers');
  requireThat(!ancestors.has(value) && ancestors.size < 96, 'evidence', 'cyclic or excessively nested data');
  const keys = Object.keys(value);
  requireThat(Reflect.ownKeys(value).length === keys.length + Number(array) &&
    (!array || value.length === keys.length), 'evidence', 'hidden properties or sparse entries');
  ancestors.add(value);
  for (const [i,key] of keys.entries()) {
    const info = Object.getOwnPropertyDescriptor(value,key);
    requireThat(key.isWellFormed() && Object.hasOwn(info,'value') && (!array || key === String(i)),
      'evidence', 'expected plain JSON properties');
    requireJson(info.value,ancestors);
  }
  ancestors.delete(value);
}

/** Content identity for JSON snapshots. This does not authenticate their source. */
export async function fingerprint(value) {
  requireJson(value);
  const bytes = new TextEncoder().encode(stable(value));
  const hash = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(hash)].map(n => n.toString(16).padStart(2, '0')).join('');
}

export function digest(value, path) {
  requireThat(typeof value === 'string' && /^[0-9a-f]{64}$/.test(value), path, 'expected a SHA-256 content reference');
  return value;
}
