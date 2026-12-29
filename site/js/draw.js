// Redrawing without rebuilding: compares the new HTML with what's on screen and changes only the differences,
// so scroll positions, typing, focus and animations survive. Rows with a data-key are followed when they move.
import { $, $$ } from './util.js';

const calm = matchMedia('(prefers-reduced-motion: reduce)');
export const still = () => calm.matches || document.hidden;
const keyOf = (n) => (n.nodeType === 1 ? n.id || n.getAttribute('data-key') : null) || null;

export function morph(el, html) {
  const t = document.createElement('template');
  t.innerHTML = html;
  children(el, t.content);
  // What the page says wins over a switch someone flicked (it may not have saved), but never over text being typed.
  for (const x of $$('input[type=checkbox], input[type=radio]', el)) x.checked = x.defaultChecked;
  for (const x of $$('input[type=time]', el)) if (x.value !== x.defaultValue && (x !== document.activeElement || !x.value)) x.value = x.defaultValue;
}
function children(from, to) {
  const keyed = new Map([...from.childNodes].filter(keyOf).map((n) => [keyOf(n), n]));
  let at = from.firstChild;
  for (const want of [...to.childNodes]) {
    const key = keyOf(want);
    let have = key ? keyed.get(key) : at;
    if (key) keyed.delete(key); else while (have && keyOf(have)) have = have.nextSibling;
    if (have && have.nodeName === want.nodeName) {
      if (have === at) at = at.nextSibling; else from.insertBefore(have, at);
      match(have, want);
    } else from.insertBefore(want, at);
  }
  while (at) { const next = at.nextSibling; at.remove(); at = next; }
}
function match(have, want) {
  if (have.nodeType !== 1) { if (have.data !== want.data) have.data = want.data; return; }
  if (have.isEqualNode(want)) return;
  for (const { name } of [...have.attributes]) if (!want.hasAttribute(name) && !(name === 'open' && have.nodeName === 'DETAILS')) have.removeAttribute(name);
  for (const { name, value } of want.attributes) if (have.getAttribute(name) !== value) have.setAttribute(name, value);
  children(have, want);
}

/** Remembers where everything is, then `after()` glides it to its new place. For changes someone made themselves. */
export function glide(view) {
  if (still()) return () => {};
  const seen = (r) => r.height && r.bottom > 0 && r.top < innerHeight;
  const rows = $$('[data-key]', view), was = new Map([...view.children, ...rows].map((el) => [el, el.getBoundingClientRect()]));
  return () => {
    const moved = new Map(), shift = (el) => (el.isConnected && was.has(el) ? was.get(el).top - el.getBoundingClientRect().top : 0);
    for (const el of view.children) moved.set(el, shift(el));
    for (const [el, r] of was) {
      if (!el.isConnected) {
        if (!rows.includes(el) || !seen(r)) continue;
        const ghost = document.body.appendChild(el.cloneNode(true)); // slides out while the rest closes the gap
        ghost.removeAttribute('data-key'); ghost.removeAttribute('data-swipe'); ghost.inert = true;
        Object.assign(ghost.style, { position: 'fixed', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, margin: 0, zIndex: 5, pointerEvents: 'none' });
        ghost.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateX(40px)' }], { duration: 220, easing: 'ease-in' }).onfinish = () => ghost.remove();
        continue;
      }
      const top = rows.includes(el) ? [...moved.keys()].find((x) => x !== el && x.contains(el)) : null;
      const y = top ? shift(el) - moved.get(top) : moved.get(el);
      if (y && Math.abs(y) < 700) el.animate([{ transform: `translateY(${y}px)` }, { transform: 'none' }], { duration: 240, easing: 'cubic-bezier(.2,.8,.3,1)' });
    }
    for (const el of $$('[data-key]', view)) if (!was.has(el)) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260 });
  };
}
export const fadeIn = (el) => { if (!still()) el.animate([{ opacity: 0.25 }, { opacity: 1 }], { duration: 150, easing: 'ease-out' }); };

/** Moves a closed sheet aside so it can slide away, while the app carries on without it. */
export function slideAway(scrim) {
  if (!scrim || still()) return scrim?.remove();
  const sheet = $('.sheet', scrim), from = getComputedStyle(sheet).transform;
  sheet.style.animation = 'none'; scrim.style.animation = 'none'; scrim.inert = true; scrim.style.pointerEvents = 'none';
  $('#sheet-gone').append(scrim);
  sheet.animate([{ transform: from }, { transform: `translateY(${sheet.offsetHeight + 20}px)` }], { duration: 200, easing: 'ease-in', fill: 'forwards' });
  scrim.animate([{ background: getComputedStyle(scrim).backgroundColor }, { background: 'transparent' }], { duration: 200, fill: 'forwards' }).onfinish = () => scrim.remove();
}
