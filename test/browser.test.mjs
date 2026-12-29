import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import vm from "node:vm";
import { buildBrowser, writePages } from "../scripts/build-browser.mjs";
import * as parts from "../scripts/browser-parts.mjs";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const { code, version } = await buildBrowser();
const MARKDOWN = "---\ntitle: 観察\n---\n\n## 手順\n\n:::tip 記録\n`</script>` と `<!-- <script>` を書きます。\n:::\n";

// 読み込み順と後始末を確かめるための、ごく小さな偽 DOM。レイアウトや実際の描画は扱わない。
class FakeElement {
  constructor(tag, attributes = {}, text = "") {
    Object.assign(this, { tag, attributes, textContent: text, children: [], parent: null, dataset: {}, style: { setProperty() {} } });
  }
  get id() { return this.attributes.id; }
  setAttribute(name, value) { this.attributes[name] = value; }
  append(...items) { for (const el of items) { el.remove(); el.parent = this; this.children.push(el); } }
  prepend(el) { el.remove(); el.parent = this; this.children.unshift(el); }
  remove() {
    if (this.parent) this.parent.children = this.parent.children.filter(el => el !== this);
    this.parent = null;
  }
  after(el) { el.remove(); el.parent = this.parent; this.parent.children.splice(this.parent.children.indexOf(this) + 1, 0, el); }
  insertAdjacentHTML(position, html) {
    const [, tag, id] = /^<(\w+) id="([^"]+)"/.exec(html);
    this[position === "afterbegin" ? "prepend" : "append"](new FakeElement(tag, { id }));
  }
  find(id) {
    if (this.id === id) return this;
    for (const el of this.children) { const hit = el.find(id); if (hit) return hit; }
    return null;
  }
}

function page({ readyState = "loading", source = MARKDOWN, fallback = true, globals = {} } = {}) {
  const html = new FakeElement("html");
  const head = new FakeElement("head");
  const body = new FakeElement("body");
  html.append(head, body);
  const addSource = (text = MARKDOWN) => body.append(new FakeElement("script", { id: "ds-source" }, "\n" + parts.encodeSource(text) + "\n"));
  if (fallback) {
    head.append(new FakeElement("style", { id: "ds-fallback-style" }));
    body.append(new FakeElement("p", { id: "ds-fallback" }));
  }
  if (source !== null) addSource(source);
  const listeners = [];
  const errors = [];
  const parsed = [];
  const document = {
    documentElement: html, head, body, readyState,
    getElementById: id => html.find(id),
    querySelectorAll: () => [],
    addEventListener(type, fn) { if (type === "DOMContentLoaded") listeners.push(fn); },
    createElement(tag) {
      const el = new FakeElement(tag);
      if (tag === "article") Object.defineProperty(el, "innerHTML", { set(value) { parsed.push(value); } });
      return el;
    }
  };
  const context = vm.createContext({
    document, URLSearchParams, URL, location: { search: "?theme=dark", hash: "" },
    localStorage: { getItem: () => null, setItem() {} },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener() {}, console: { error: e => errors.push(String(e)) }, ...globals
  });
  context.window = context;
  return {
    context, html, head, body, errors, parsed, addSource,
    run: script => vm.runInContext(script, context),
    ready() {
      document.readyState = "interactive";
      for (const fn of listeners.splice(0)) { try { fn(); } catch (e) { errors.push(String(e)); } }
    }
  };
}

// 本物の読み込み処理に、必ず描画に成功する代役の ds.js を渡す
const bootstrap = code.slice(code.indexOf("\n(function start(") + 1, code.indexOf("\nfontUrl: ")) +
  `fontUrl: "font", fallbackStyle: '<style id="ds-fallback-style">', fallbackNotice: '<p id="ds-fallback">', css: "css",
  preflight() { window.log = ["preflight"]; },
  marked() { window.log.push("marked"); },
  runtime() {
    window.log.push("runtime");
    window.DS = {};
    const state = window.__dsState = { ready: false };
    const boot = () => {
      window.log.push("boot");
      window.seen = document.getElementById("ds-source").textContent;
      if (window.breakBoot) throw new Error("boot");
      state.ready = true;
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
  }
});`;

test("the browser and Node run the same checker, with exactly one insertion", () => {
  const marker = "/* document-design:manuscript */";
  for (const template of ["", marker + marker]) assert.throws(() => parts.assembleRuntime(template), /manuscript/);
  const p = page();
  p.run(read("assets/design-system/vendor/marked.umd.js"));
  p.run(parts.assembleRuntime("const assembly = {};\n" + marker + "\nwindow.verify = assembly.createManuscript(window.marked).validateManuscript;"));
  const checked = p.context.verify("---\ntitle: 観察\n---\n\n:::unknown\n例\n:::\n\n:other[x]\n");
  assert.deepEqual(Array.from(checked.errors, e => e.line), [5, 9]);
  assert.ok(checked.errors.every(e => e.message && e.fix));
  assert.equal(p.context.verify("---\ntitle: 観察\n---\n\n:::note\n例\n:::\n").errors.length, 0);
});

test("the build is deterministic and contains the assembled runtime, vendor and notices", async () => {
  assert.equal((await buildBrowser()).code, code);
  assert.equal(code.charCodeAt(0), 0xFEFF);
  assert.doesNotThrow(() => new vm.Script(code));
  assert.ok(code.includes(`document-design ${version}`));
  assert.ok(code.includes(parts.assembleRuntime(read("assets/design-system/ds.js")).trimEnd()));
  assert.ok(!code.includes("/* document-design:manuscript */"));
  for (const path of ["assets/design-system/vendor/marked.umd.js",
    "LICENSE", "THIRD_PARTY_NOTICES.md", "assets/design-system/vendor/marked.LICENSE.md"]) {
    assert.ok(code.includes(read(path).trimEnd()), path);
  }
  assert.ok(code.includes(JSON.stringify(read("assets/design-system/ds.css").trimEnd())));
});

test("source encoding keeps the script element closed and round-trips", () => {
  for (const text of [MARKDOWN, "<!-- <script>", "</SCRIPT >", "<\\/script>", "<\\!--", "<\\\\/script <\\\\!--", "$& $1", "a < b"]) {
    const encoded = parts.encodeSource(text);
    assert.doesNotMatch(encoded, /<\/script|<!--/i);
    assert.equal(parts.decodeSource(encoded), text);
  }
});

test("a script after the source renders once at DOMContentLoaded and clears the fallback", () => {
  const p = page();
  p.run(bootstrap);
  assert.ok(p.context.DS, "拡張が続けて登録できる");
  assert.deepEqual([...p.context.log], ["preflight", "marked", "runtime"]);
  assert.deepEqual(p.head.children.map(el => el.id ?? el.attributes.rel), ["ds-fallback-style", "preconnect", "preconnect", "stylesheet", "ds-style"]);
  p.run(bootstrap);
  p.ready();
  assert.deepEqual([...p.context.log], ["preflight", "marked", "runtime", "boot"]);
  assert.equal(p.context.seen.trim(), parts.encodeSource(MARKDOWN).trim());
  assert.equal(p.html.find("ds-source").textContent.trim(), parts.encodeSource(MARKDOWN).trim());
  for (const id of ["ds-fallback", "ds-fallback-style"]) assert.equal(p.html.find(id), null);
});

test("late scripts and scripts placed before the source also render once", () => {
  const late = page({ readyState: "complete" });
  late.run(bootstrap);
  late.run(bootstrap);
  assert.equal(late.context.log.filter(x => x === "boot").length, 1);
  assert.equal(late.html.find("ds-fallback"), null);

  const early = page({ source: null });
  early.run(bootstrap);
  assert.equal(early.html.find("ds-style"), null);
  early.addSource();
  early.ready();
  assert.equal(early.context.log.filter(x => x === "boot").length, 1);
});

test("pages without a source and self-contained documents are left alone", () => {
  const none = page({ source: null, fallback: false });
  none.run(bootstrap);
  none.ready();
  assert.equal(none.head.children.length + none.body.children.length, 0);
  assert.equal(none.errors.length, 1);
  const embedded = page({ globals: { __dsState: { ready: true } } });
  embedded.run(bootstrap);
  assert.equal(embedded.html.find("ds-style"), null);
});

test("a rendering failure shows the source, with or without fallback markup", () => {
  for (const fallback of [true, false]) for (const readyState of ["loading", "complete"]) {
    const p = page({ fallback, readyState, globals: { breakBoot: true } });
    p.run(bootstrap);
    p.ready();
    assert.equal(p.html.find("ds-style"), null);
    assert.deepEqual(p.body.children.map(el => el.id), ["ds-fallback", "ds-source"]);
    for (const el of p.body.children) assert.equal(el.style.visibility, "visible");
    assert.ok(p.errors.length);
  }
});

test("the shipped Marked and ds.js parse the same as the originals, even beside AMD", () => {
  const define = Object.assign(() => assert.fail("define が呼ばれた"), { amd: true });
  const bundled = page({ globals: { define } });
  bundled.run(code);
  bundled.ready();
  const original = page();
  original.html.find("ds-source").textContent = "\n" + MARKDOWN;
  original.run(read("assets/design-system/vendor/marked.umd.js"));
  original.run(read("assets/design-system/ds.js"));
  original.ready();
  assert.equal(bundled.parsed.length, 1, bundled.errors.join());
  assert.deepEqual(bundled.parsed, original.parsed);
  assert.match(bundled.parsed[0], /class="ds-callout" data-tone="tip"/);
  assert.ok(bundled.parsed[0].includes("&lt;!-- &lt;script&gt;"));
  // 偽 DOM では描画を最後まで進められないので、原稿の表示に戻る
  assert.equal(bundled.body.children[0].id, "ds-fallback");
});

test("the example uses the shared markup in the supported order", () => {
  const html = read("examples/browser.html");
  const source = /<script type="text\/markdown" id="ds-source">\n([\s\S]*?)\n<\/script>/.exec(html)[1];
  const order = [parts.FALLBACK_STYLE, parts.FALLBACK_NOTICE, parts.renderSource(parts.decodeSource(source)), `<script src="${parts.SCRIPT_URL}"></script>`].map(x => html.indexOf(x));
  assert.ok(order.every((at, i) => at > (order[i - 1] ?? 0)), String(order));
});

test("the release digest is bound to the versioned browser script", () => {
  const actual = "sha384-" + createHash("sha384").update(code).digest("base64");
  assert.equal(parts.PIN, actual);
  const readme = read("README.md");
  assert.ok(readme.includes(read("examples/browser.html").trim()));
  assert.ok(readme.includes(parts.pinnedTag(parts.FIXED_URL)));
  assert.ok(readme.includes(parts.pinnedTag(parts.MIRROR_URL)));
  assert.ok(parts.MIRROR_URL.endsWith(`@v${version}/docs/v${version}/document-design.js`));
});

test("each published URL requires its own release digest", () => {
  const pins = {
    "1.0.0": "sha384-tV7+eshSv2AKo2KpmXa452ApUJ0KdtoEmtI94uTOUYjCpDMbJN4I1JoVRe+nx68H",
    "1.1.0": "sha384-+6RWPgnx2HyXcZX+zg+LyiZCkBfQzQHNEtEiNrl7UHvPeVCyVDbOvrgUoaxjlKSI",
    "1.1.1": "sha384-eHSwFHHgIvGf9Ri/FFEMztEsoRxK/fuZ0Yo92BoCujVC1FZskfmI5I6GG5HorPJV",
    [version]: parts.PIN
  };
  assert.equal(new Set(Object.values(pins)).size, 4);
  for (const [tag, pin] of Object.entries(pins)) {
    const published = tag === version ? code : read(`docs/v${tag}/document-design.js`);
    assert.equal("sha384-" + createHash("sha384").update(published).digest("base64"), pin);
    for (const current of [parts.FIXED_URL, parts.MIRROR_URL]) {
      const url = current.replaceAll("v" + version, "v" + tag);
      const script = `<script src="${url}" integrity="${pin}" crossorigin="anonymous"></script>`;
      assert.equal(parts.renderer(script).loader, script);
      for (const other of Object.values(pins)) {
        if (pin !== other) assert.match(parts.renderer(script.replace(pin, other)).error, /integrity/);
      }
      assert.match(parts.renderer(script.replace("v" + tag, "v1.9.9")).error, /URL/);
    }
  }
});

test("a release cannot overwrite an existing fixed script or accept a changed source", async t => {
  const root = mkdtempSync(join(tmpdir(), "pages-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const fixed = join(root, "v" + version, "document-design.js");
  const current = join(root, "v1", "document-design.js");
  await writePages(root, { version, code });
  assert.equal(readFileSync(fixed, "utf8"), code);
  assert.equal(readFileSync(current, "utf8"), code);
  await assert.rejects(writePages(root, { version, code: code + " " }), /integrity/);
  writeFileSync(fixed, "old");
  await assert.rejects(writePages(root, { version, code }), /fixed/);
  assert.equal(readFileSync(fixed, "utf8"), "old");
  assert.equal(readFileSync(current, "utf8"), code);
});
