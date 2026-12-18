// Minimal DOM helpers. No framework: screens are plain classes that build DOM with h().

type Child = Node | string | number | null | undefined | false | Child[];
type Props = Record<string, any> & { class?: string; style?: Partial<CSSStyleDeclaration> | string };

/** h('div.panel#id', { onclick }, 'text', h('span', ...)) */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K | string, props?: Props | Child, ...children: Child[]): HTMLElement {
  let t = tag as string;
  let id: string | undefined;
  const classes: string[] = [];
  t = t.replace(/#([\w-]+)/, (_, i) => ((id = i), ''));
  t = t.replace(/\.([\w-]+)/g, (_, c) => (classes.push(c), ''));
  const el = document.createElement(t || 'div');
  if (id) el.id = id;
  if (classes.length) el.className = classes.join(' ');
  if (props && (typeof props !== 'object' || props instanceof Node || Array.isArray(props))) {
    children.unshift(props as Child);
    props = undefined;
  }
  if (props) {
    for (const [k, v] of Object.entries(props as Props)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = [el.className, v].filter(Boolean).join(' ');
      else if (k === 'style') typeof v === 'string' ? (el.style.cssText = v) : Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'html') el.innerHTML = v;
      else if (k in el && typeof v !== 'string') (el as any)[k] = v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  append(el, children);
  return el;
}

function append(el: HTMLElement, children: Child[]) {
  for (const c of children) {
    if (c == null || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T | null;
export const $$ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => Array.from(root.querySelectorAll(sel)) as T[];

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Escape user text before putting it in innerHTML. */
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** The root UI layer (#ui). Screens mount here. */
export function uiRoot(): HTMLElement {
  let el = document.getElementById('ui');
  if (!el) {
    el = h('div#ui');
    (document.getElementById('app') ?? document.body).appendChild(el);
  }
  return el;
}
