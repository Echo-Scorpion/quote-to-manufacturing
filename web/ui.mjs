// Create text nodes for all input and evidence. No packet content enters HTML.
export function el(name, attrs = {}, ...children) {
  const node = document.createElement(name);
  for (const [key,value] of Object.entries(attrs)) {
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (value !== undefined && value !== null) node.setAttribute(key, value);
  }
  for (const part of children.flat(Infinity)) {
    if (part !== undefined && part !== null && part !== false) node.append(part);
  }
  return node;
}
export const box = (css, ...nodes) => el('div', { class: css }, ...nodes);
export const action = (label, onclick, css = '') => el('button', { type:'button', class:css, onclick }, label);
export const para = (value, css = '') => el('p', { class:css }, value);
export const title = (value, level = 2) => el('h' + level, {}, value);
export function table(headers, rows, description) {
  return el('table', { 'aria-label': description },
    el('thead', {}, el('tr', {}, headers.map(h => el('th', { scope:'col' }, h)))),
    el('tbody', {}, rows.map(row => el('tr', {}, row.map((cell, i) =>
      el('td', { 'data-label':headers[i] },cell))))));
}
export function save(name, value) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2) + '\n'], { type:'application/json' }));
  const anchor = el('a', { href:url, download:name });
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
export function screen(...nodes) {
  const region = document.querySelector('main');
  region.replaceChildren(...nodes);
  const heading = region.querySelector('h1');
  if (heading) { heading.tabIndex = -1; heading.focus({ preventScroll:true }); }
  scrollTo(0, 0);
}
