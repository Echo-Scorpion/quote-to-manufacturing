import { requireThat, PacketError } from './contract.mjs';

// JSON.parse verifies syntax but silently replaces duplicate members and can
// round numeric literals. Audit the original tokens before using the result.
export function parsePacket(source) {
  requireThat(typeof source === 'string', 'input', 'expected JSON text');
  const raw = source.replace(/^\uFEFF/, '');
  let value;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new PacketError('input', 'invalid JSON syntax');
  }
  const stack = [];
  const tokens = /"(?:\\.|[^"\\])*"|[{}\[\]]|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;
  for (const match of raw.matchAll(tokens)) {
    const token = match[0];
    if (token === '{' || token === '[') {
      requireThat(stack.length < 96, 'input', 'JSON nesting limit exceeded');
      stack.push(token === '{' ? new Set() : null);
    } else if (token === '}' || token === ']') {
      stack.pop();
    } else if (token.startsWith('"')) {
      let at = match.index + token.length;
      while (/\s/.test(raw[at] ?? '')) at++;
      if (raw[at] !== ':') continue;
      const key = JSON.parse(token);
      const keys = stack.at(-1);
      requireThat(!keys.has(key), 'input', 'duplicate JSON key ' + JSON.stringify(key));
      keys.add(key);
    } else {
      requireThat(/^-?\d+$/.test(token) && Number.isSafeInteger(Number(token)), 'input',
        'expected a safe integer literal, use text for decimal measurements');
    }
  }
  return value;
}
