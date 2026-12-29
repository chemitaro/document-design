// ds.js を最後まで動かすための小さな DOM。レイアウトは計算せず、テストが要素の寸法を渡す。
// HTML の解釈は、閉じタグのそろった合成の資料に必要な範囲に限る。
const VOID = new Set("area base br col embed hr img input link meta param source track wbr".split(" "));
const RAW = new Set(["script", "style", "textarea", "title"]);
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', nbsp: "\u00a0" };
const decode = text => text.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec, hex, name) =>
  dec ? String.fromCodePoint(dec) : hex ? String.fromCodePoint(parseInt(hex, 16)) : ENTITIES[name] ?? all);
const camel = name => name.replace(/-(\w)/g, (_, c) => c.toUpperCase());
const kebab = name => name.replace(/[A-Z]/g, c => "-" + c.toLowerCase());

class Target {
  listeners = [];
  addEventListener(type, fn, options) {
    this.listeners.push({ type, fn, capture: options === true || options?.capture === true, once: options?.once });
  }
  invoke(event, capture) {
    for (const item of [...this.listeners]) {
      if (item.type !== event.type || (capture !== null && item.capture !== capture)) continue;
      if (item.once) this.listeners.splice(this.listeners.indexOf(item), 1);
      event.currentTarget = this;
      item.fn.call(this, event);
    }
  }
}

export class Event {
  constructor(type, init = {}) {
    Object.assign(this, { type, bubbles: false, defaultPrevented: false, target: null }, init);
  }
  preventDefault() { this.defaultPrevented = true; }
  stopPropagation() { this.stopped = true; }
}

class Node extends Target {
  childNodes = [];
  parentNode = null;
  constructor(ownerDocument) { super(); this.ownerDocument = ownerDocument; }
  get parentElement() { return this.parentNode?.nodeType === 1 ? this.parentNode : null; }
  get children() { return this.childNodes.filter(n => n.nodeType === 1); }
  get firstElementChild() { return this.children[0] ?? null; }
  get siblings() { return this.parentNode?.childNodes ?? []; }
  get nextSibling() { return this.siblings[this.siblings.indexOf(this) + 1] ?? null; }
  get nextElementSibling() { return this.siblings.slice(this.siblings.indexOf(this) + 1).find(n => n.nodeType === 1) ?? null; }
  get isConnected() { let n = this; while (n.parentNode) n = n.parentNode; return n.nodeType === 9; }
  get textContent() { return this.childNodes.filter(n => n.nodeType !== 8).map(n => n.textContent).join(""); }
  set textContent(value) { this.replaceChildren(...(String(value) ? [String(value)] : [])); }
  insert(items, index) {
    const nodes = items.flatMap(item => typeof item === "string" ? [new Text(this.ownerDocument, item)]
      : item.nodeType === 11 ? [...item.childNodes] : [item]);
    const before = this.childNodes[index] ?? null;
    for (const node of nodes) { if (node === before) throw new Error("自分の前には移せません"); node.remove(); }
    const at = before ? this.childNodes.indexOf(before) : this.childNodes.length;
    this.childNodes.splice(at, 0, ...nodes);
    for (const node of nodes) node.parentNode = this;
  }
  append(...items) { this.insert(items, this.childNodes.length); }
  prepend(...items) { this.insert(items, 0); }
  insertBefore(node, before) { this.insert([node], before ? this.childNodes.indexOf(before) : this.childNodes.length); return node; }
  replaceChildren(...items) { for (const n of [...this.childNodes]) n.remove(); this.append(...items); }
  replaceWith(...items) {
    const parent = this.parentNode, index = this.siblings.indexOf(this);
    this.remove();
    parent.insert(items, index);
  }
  remove() {
    if (this.parentNode) this.siblings.splice(this.siblings.indexOf(this), 1);
    this.parentNode = null;
  }
  contains(node) { for (let n = node; n; n = n.parentNode) if (n === this) return true; return false; }
  *descendants() { for (const n of [...this.childNodes]) { yield n; yield* n.descendants(); } }
  querySelectorAll(selector) {
    const list = parseSelector(selector);
    return [...this.descendants()].filter(n => n.nodeType === 1 && list.some(s => matches(n, s, this)));
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
  dispatchEvent(event) {
    event.target = this;
    const path = [];
    for (let n = this.parentNode; n; n = n.parentNode) path.push(n);
    if (path.at(-1)?.nodeType === 9) path.push(path.at(-1).defaultView);
    for (const n of [...path].reverse()) n.invoke(event, true);
    this.invoke(event, null);
    if (event.bubbles) for (const n of path) { if (event.stopped) break; n.invoke(event, false); }
    return !event.defaultPrevented;
  }
}

class Text extends Node {
  nodeType = 3;
  constructor(doc, data) { super(doc); this.data = data; }
  get nodeValue() { return this.data; }
  get textContent() { return this.data; }
}
class Comment extends Text { nodeType = 8; }
class Fragment extends Node { nodeType = 11; }

class Element extends Node {
  nodeType = 1;
  attributes = new Map();
  style = { setProperty(name, value) { this[name] = value; }, removeProperty(name) { delete this[name]; } };
  constructor(doc, name) {
    super(doc);
    this.localName = name;
    if (name === "template") this.content = new Fragment(doc);
    this.dataset = new Proxy(this, {
      get: (el, key) => typeof key === "string" ? el.getAttribute("data-" + kebab(key)) ?? undefined : undefined,
      set: (el, key, value) => { el.setAttribute("data-" + kebab(key), value); return true; }
    });
    const el = this;
    this.classList = {
      contains: c => el.className.split(/\s+/).includes(c),
      add(...names) { el.className = [...new Set([...el.className.split(/\s+/).filter(Boolean), ...names])].join(" "); },
      remove(...names) { el.className = el.className.split(/\s+/).filter(c => !names.includes(c)).join(" "); }
    };
  }
  get tagName() { return this.localName.toUpperCase(); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  removeAttribute(name) { this.attributes.delete(name); }
  hasAttribute(name) { return this.attributes.has(name); }
  matches(selector) { return parseSelector(selector).some(s => matches(this, s, this)); }
  closest(selector) { for (let n = this; n?.nodeType === 1; n = n.parentNode) if (n.matches(selector)) return n; return null; }
  get rows() { return this.querySelectorAll("tr"); }
  get cells() { return this.children; }
  set innerHTML(html) {
    const target = this.content ?? this;
    target.replaceChildren();
    parseInto(this.ownerDocument, target, String(html));
  }
  get innerHTML() { return (this.content ?? this).childNodes.map(serialize).join(""); }
  cloneNode() { const box = new Fragment(this.ownerDocument); parseInto(this.ownerDocument, box, serialize(this)); return box.firstElementChild; }
  // 寸法。テストが el.box = { left, right, scrollWidth, overflowX } を置いた要素だけが値を持つ
  getBoundingClientRect() { const { left = 0, right = 0 } = this.box ?? {}; return { left, right, width: right - left, top: 0, bottom: 0, height: 0 }; }
  get clientWidth() { return this.box ? this.box.right - (this.box.left ?? 0) : 0; }
  get scrollWidth() { return this.box?.scrollWidth ?? this.clientWidth; }
  get offsetWidth() { return this.clientWidth; }
  focus() { this.ownerDocument.activeElement = this; }
  click() { this.dispatchEvent(new Event("click", { bubbles: true })); }
  scrollIntoView() {}
  select() {}
  showModal() { this.open = true; }
  close() { this.open = false; this.dispatchEvent(new Event("close")); }
}
for (const name of ["id", "src", "title", "type", "rel", "target", "className"]) {
  const attr = name === "className" ? "class" : name;
  Object.defineProperty(Element.prototype, name, {
    get() { return this.getAttribute(attr) ?? ""; }, set(value) { this.setAttribute(attr, value); }
  });
}
for (const name of ["hidden", "disabled", "checked", "open"]) {
  Object.defineProperty(Element.prototype, name, {
    get() { return this.hasAttribute(name); }, set(on) { if (on) this.setAttribute(name, ""); else this.removeAttribute(name); }
  });
}
Object.defineProperty(Element.prototype, "href", {
  get() { const v = this.getAttribute("href"); return v === null ? "" : new URL(v, this.ownerDocument.baseURI).href; },
  set(value) { this.setAttribute("href", value); }
});

function serialize(n) {
  if (n.nodeType === 8) return `<!--${n.data}-->`;
  if (n.nodeType === 3) return RAW.has(n.parentNode?.localName) ? n.data : n.data.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const attrs = [...n.attributes].map(([k, v]) => ` ${k}="${v.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}"`).join("");
  return `<${n.localName}${attrs}>${VOID.has(n.localName) ? "" : n.innerHTML + `</${n.localName}>`}`;
}

export function parseInto(doc, root, html) {
  const stack = [root];
  const token = /<!--([\s\S]*?)-->|<\/([\w:-]+)\s*>|<([a-zA-Z][\w:-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|<![^>]*>/g;
  let at = 0;
  const add = node => { const top = stack.at(-1); (top.content ?? top).append(node); };
  for (let m = token.exec(html); m; m = token.exec(html)) {
    if (m.index > at) add(new Text(doc, decode(html.slice(at, m.index))));
    at = token.lastIndex;
    if (m[1] !== undefined) add(new Comment(doc, m[1]));
    else if (m[2]) {
      const i = stack.findLastIndex(n => n.localName === m[2].toLowerCase());
      if (i > 0) stack.length = i;
    } else if (m[3]) {
      const el = new Element(doc, m[3].toLowerCase());
      for (const a of m[4].matchAll(/([^\s=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|(\S+)))?/g)) el.setAttribute(a[1], decode(a[2] ?? a[3] ?? a[4] ?? ""));
      add(el);
      if (m[5] || VOID.has(el.localName)) continue;
      if (RAW.has(el.localName)) {
        const end = html.slice(at).search(new RegExp(`</${el.localName}`, "i"));
        const text = html.slice(at, end < 0 ? undefined : at + end);
        if (text) el.append(new Text(doc, text));
        at = token.lastIndex = html.indexOf(">", at + text.length) + 1 || html.length;
      } else stack.push(el);
    }
  }
  if (at < html.length) add(new Text(doc, decode(html.slice(at))));
}

const cache = new Map();
function parseSelector(source) {
  if (cache.has(source)) return cache.get(source);
  const list = [];
  let rest = source.trim(), steps = [], step = { tests: [], link: null };
  const push = () => { steps.push(step); };
  while (rest) {
    let m;
    if ((m = /^\s*,\s*/.exec(rest))) { push(); list.push(steps); steps = []; step = { tests: [], link: null }; }
    else if ((m = /^\s*>\s*|^\s+/.exec(rest))) { if (step.tests.length) push(); step = { tests: [], link: m[0].trim() || " " }; }
    else if ((m = /^\*/.exec(rest))) step.tests.push(() => true);
    else if ((m = /^[\w-]+/.exec(rest))) { const name = m[0].toLowerCase(); step.tests.push(el => el.localName === name); }
    else if ((m = /^\.([\w-]+)/.exec(rest))) { const name = m[1]; step.tests.push(el => el.classList.contains(name)); }
    else if ((m = /^#([\w-]+)/.exec(rest))) { const id = m[1]; step.tests.push(el => el.id === id); }
    else if ((m = /^\[([\w-]+)(?:([~^]?=)(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/.exec(rest))) {
      const [, name, op] = m, value = m[3] ?? m[4] ?? m[5];
      step.tests.push(el => {
        const v = el.getAttribute(name);
        return v !== null && (!op || (op === "=" ? v === value : op === "^=" ? v.startsWith(value) : v.split(/\s+/).includes(value)));
      });
    } else if ((m = /^:scope/.exec(rest))) step.tests.push((el, scope) => el === scope);
    else if ((m = /^:only-child/.exec(rest))) step.tests.push(el => el.parentNode.children.length === 1);
    else if ((m = /^:not\(([^()]*)\)/.exec(rest))) { const inner = parseSelector(m[1]); step.tests.push((el, scope) => !inner.some(s => matches(el, s, scope))); }
    else throw new Error("未対応のセレクタ " + source);
    rest = rest.slice(m[0].length);
  }
  push();
  list.push(steps);
  cache.set(source, list);
  return list;
}
function matches(el, steps, scope, i = steps.length - 1) {
  if (el?.nodeType !== 1 || !steps[i].tests.every(t => t(el, scope))) return false;
  if (!i) return true;
  if (steps[i].link === ">") return matches(el.parentNode, steps, scope, i - 1);
  for (let n = el.parentNode; n; n = n.parentNode) if (matches(n, steps, scope, i - 1)) return true;
  return false;
}

class Document extends Node {
  nodeType = 9;
  fonts = { ready: Promise.resolve(), load: async () => [], addEventListener() {} };
  constructor(url) { super(null); this.ownerDocument = this; this.baseURI = url; }
  get documentElement() { return this.firstElementChild; }
  get head() { return this.querySelector("head"); }
  get body() { return this.querySelector("body"); }
  createElement(name) { return new Element(this, name.toLowerCase()); }
  createDocumentFragment() { return new Fragment(this); }
  importNode(node) { return node.cloneNode(true); }
  getElementById(id) { for (const n of this.descendants()) if (n.nodeType === 1 && n.id === id) return n; return null; }
  getElementsByName(name) { return this.querySelectorAll("[name]").filter(el => el.getAttribute("name") === name); }
  createTreeWalker(root, show, filter) {
    const nodes = [...root.descendants()].filter(n => show & (1 << (n.nodeType - 1)) && (filter?.acceptNode(n) ?? 1) === 1);
    let i = -1;
    return { get currentNode() { return nodes[i]; }, nextNode: () => (i + 1 < nodes.length ? nodes[++i] : null) };
  }
}

// html を読み込んだ画面を返す。globals で通信やライブラリを差し替える
export function createPage(html, { url = "https://example.test/doc/page.html", online = true, globals = {} } = {}) {
  const document = new Document(url);
  parseInto(document, document, html);
  document.readyState = "loading";
  const store = new Map();
  const observers = [];
  const view = new Target();
  const queries = {};
  const context = {
    document, URL, URLSearchParams, AbortSignal, setTimeout, clearTimeout, performance,
    location: new URL(url), navigator: { onLine: online, platform: "Test", userAgent: "Test" },
    localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => { store.set(k, String(v)); } },
    matchMedia: query => queries[query] ??= Object.assign(new Target(), { matches: false }),
    addEventListener: (...args) => view.addEventListener(...args),
    requestAnimationFrame: fn => setTimeout(fn, 0), cancelAnimationFrame: clearTimeout,
    getComputedStyle: el => ({ display: el.box?.display ?? "block", position: el.box?.position ?? "static", overflowX: el.box?.overflowX ?? "visible", getPropertyValue: () => "" }),
    ResizeObserver: class { constructor(fn) { this.fn = fn; observers.push(this); } observe(el) { this.el = el; } },
    NodeFilter: { SHOW_TEXT: 4, SHOW_COMMENT: 128, FILTER_ACCEPT: 1, FILTER_REJECT: 2 },
    DOMParser: class { parseFromString(text) { const doc = new Document(url); parseInto(doc, doc, text); return doc; } },
    Event, innerWidth: 1280, innerHeight: 800, scrollX: 0, scrollY: 0,
    fetch: async () => { throw new TypeError("network"); },
    console: { log() {}, warn() {}, error() {} },
    ...globals
  };
  context.window = context;
  document.defaultView = view;
  return {
    context, document, queries, observers, view,
    ready() { document.readyState = "interactive"; document.invoke(new Event("DOMContentLoaded"), null); },
    load() { document.readyState = "complete"; view.invoke(new Event("load"), null); },
    resize() { view.invoke(new Event("resize"), null); }
  };
}
