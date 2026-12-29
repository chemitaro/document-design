import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { assembleRuntime } from "../scripts/browser-parts.mjs";
import { checkPlantUml } from "../scripts/plant.mjs";
import { createPage, Event } from "./support/mini-dom.mjs";

const read = name => readFileSync(new URL("../assets/design-system/" + name, import.meta.url), "utf8");
const template = read("ds.js");
const manual = assembleRuntime(template, { manual: true });
const marked = read("vendor/marked.umd.js");
const drawing = "~~~plantuml\n@startuml\nA -> B\n@enduml\n~~~";
const sample = drawing + "\n\n~~~js\nlet x = 1;\n~~~";
const svg = '<svg width="120" height="40"><text>月</text></svg>';
const highlighter = { getLanguage: () => true, highlight: text => ({ value: "<span>" + text + "</span>" }) };
const source = body => '<script type="text/markdown" id="ds-source">\n---\ntitle: 観察\n---\n\n' + body + '\n</script>';

function host(body = "本文", { head = "", script = el => el.onerror(), ...options } = {}) {
  const page = createPage(`<html><head>${head}</head><body>${source(body)}</body></html>`, options);
  const append = page.document.head.append.bind(page.document.head);
  page.document.head.append = (...items) => {
    append(...items);
    for (const el of items) if (el.localName === "script") queueMicrotask(() => script(el, page));
    for (const el of items) if (el.localName === "link") setImmediate(() => {
      el.sheet = {};
      el.onload?.();
    });
  };
  vm.createContext(page.context);
  page.run = script => vm.runInContext(script, page.context);
  page.finish = () => { page.ready(); page.load(); };
  return page;
}

test("duplicate id messages and their targets count leading blank lines exactly once", async () => {
  const figure = "~~~plantuml id=moon\n@startuml\nA -> B\n@enduml\n~~~";
  for (const sourceFormat of ["v1", "specdock"]) {
    const page = host(figure + "\n\n" + figure);
    const node = page.document.getElementById("ds-source");
    node.textContent = ("\n\n" + node.textContent).replaceAll("\n", "\r\n");
    page.run(manual);
    page.run(marked);
    page.finish();
    const report = await page.context.DS.start({ sourceFormat });
    const duplicate = report.errors.find(error => error.code === "duplicate-id");
    assert.equal(duplicate.line, 13);
    assert.match(duplicate.message, /「moon」は7行目/);
  }
});

function ready(body, options) {
  const page = host(body, options);
  page.run(manual);
  page.run(marked);
  page.finish();
  return page;
}

test("without permission no script, font, preconnect or diagnostic request leaves the host", async () => {
  for (const network of [undefined, "none", "unknown", true]) {
    const requests = [];
    const { context, document } = ready(sample + "\n\n![図](moon.png)", {
      head: '<meta name="ds-vendor-base" content="https://other.test/"><meta name="network" content="cdn">',
      script(el) { requests.push(el.src); el.onerror(); },
      globals: { fetch: async url => { requests.push(url); throw new Error(); } }
    });
    document.fonts.load = async () => { requests.push("font"); };
    const pending = context.DS.start({ network, vendorBase: "/files/" });
    await new Promise(resolve => setImmediate(resolve));
    document.querySelector("img").dispatchEvent(new Event("error"));
    const report = await pending;
    assert.deepEqual(requests, []);
    assert.equal(document.head.querySelector("link"), null);
    assert.equal(report.status, "ok");
    assert.ok(report.external.some(e => e.code === "diagram-library"));
    assert.ok(report.external.some(e => e.code === "highlight"));
    assert.equal(report.errors.length, 0);
    assert.match(document.querySelector(".ds-diagram__error").textContent, /描画部品/);
    assert.equal(document.querySelector(".ds-code code").textContent, "let x = 1;");
  }
});

test("host supplied libraries work without requests", async () => {
  const requests = [];
  const { context, document } = ready(sample, {
    script(el) { requests.push(el.src); el.onerror(); },
    globals: { hljs: highlighter }
  });
  const report = await context.DS.start({ plantuml: { renderToString: (_, ok) => ok(svg) } });
  assert.deepEqual(requests, []);
  assert.equal(report.status, "ok");
  assert.equal(report.external.length, 0);
  assert.equal(context.__dsState.vendor.plantuml, "embedded");
  assert.equal(context.__dsState.vendor.hljs, "embedded");
  assert.equal(document.querySelector(".ds-diagram svg").textContent, "月");
  assert.equal(document.querySelector(".ds-code code span span").textContent, "let x = 1;");
});

test("host checks references and commands on the same rows as the CLI before loading the engine", async () => {
  const lines = [
    "!include file.puml", "!inc\\\n  lude file.puml", "!includeurl https://example.invalid/part",
    "A -> B : %load_json('data.json')", "A -> B : <img:icon.png>", "A -> B : [[file:///sample]]",
    "!define border dark", "!theme basic", "skinparam backgroundImage local.png", "node [image='local.png']"
  ];
  const bodies = lines.map(line => "\n@startuml\ntitle 月\n" + line + "\n@enduml");
  const blocks = bodies.map(text => "~~~plantuml\n" + text + "\n~~~");
  let start = 6;
  const inputs = bodies.map(source => {
    const line = start;
    start += source.split("\n").length + 3;
    return { source, line, stripTitle: true };
  });
  const cli = await checkPlantUml(inputs);
  assert.equal(cli.length, lines.length);
  assert.ok(cli.every(issue => issue.code === "plantuml-unsafe"));
  for (const sourceFormat of ["v1", "specdock"]) {
    let draws = 0;
    const page = ready(blocks.join("\n\n"));
    const report = await page.context.DS.start({
      sourceFormat, plantuml: { renderToString(_, ok) { ++draws; ok(svg); } }
    });
    assert.equal(draws, 0);
    assert.equal(report.external.length, 0);
    assert.deepEqual(Array.from(report.errors, e => [e.code, e.line]), cli.map(e => ["diagram-error", e.line]));
    assert.equal(page.context.__plantumlDocumentState.completed, true);
    assert.ok(report.errors.every(e => !e.message.includes("example.invalid")));
  }
});

test("host keeps drawing valid diagrams and restores line numbers after title and styling", async () => {
  const bad = "~~~plantuml\n\n@startuml\ntitle 月\nA -> B\nB ->\n@enduml\n~~~";
  const page = ready(bad + "\n\n" + drawing.replace("A ->", "!pragma teoz true\nA ->"));
  const rendered = [];
  const report = await page.context.DS.start({ plantuml: { renderToString(lines, ok) {
    rendered.push(lines);
    const row = lines.indexOf("B ->") + 1;
    ok(row ? '<svg data-diagram-type="ERROR"><text>[From string (line ' + row + ')]</text></svg>' : svg);
  } } });
  assert.equal(rendered.length, 2);
  assert.ok(!rendered[0].includes("title 月") && rendered[0].indexOf("B ->") > 4);
  assert.deepEqual(Array.from(report.errors, e => [e.code, e.line]), [["diagram-error", 10]]);
  assert.equal(page.context.__plantumlDocumentState.rendered, 1);
});


// fetch と blob URL の受け渡しだけを模擬し、外部の JS は実行しない。
function libraryPage({ body = sample, failure, url, ...globals } = {}) {
  const requests = [], executed = [], blobs = new Map();
  class LocalURL extends URL {
    static createObjectURL(blob) {
      const url = "blob:fixture-" + (executed.length + 1);
      blobs.set(url, blob);
      return url;
    }
    static revokeObjectURL(url) { blobs.delete(url); }
  }
  async function run(url) {
    const name = await blobs.get(url).text();
    executed.push(name);
    if (name === "highlight.min.js") page.context.hljs = highlighter;
    if (name === "viz-global.js") page.context.Viz = { instance() {} };
    if (name === "emoji.js") Object.assign(page.context, { PLANTUML_EMOJI: {}, PLANTUML_EMOJI_SHORTCUT: {} });
    if (name === "openiconic.js") page.context.PLANTUML_OPENICONIC = {};
    if (name === "plantuml.js") return { renderToString: (_, ok) => ok(svg) };
  }
  const page = host(body, {
    head: '<base href="https://other.test/"><meta name="ds-vendor-base" content="https://other.test/">',
    url, script(el) { run(el.src).then(el.onload, el.onerror); },
    globals: {
      Blob, Request, URL: LocalURL, crypto: undefined, loadModule: run,
      async fetch(input, init) {
        const request = input instanceof Request && init === undefined ? input : new Request(input, init);
        requests.push(request);
        const file = new URL(request.url).pathname.split("/").at(-1);
        const response = { ok: true, url: request.url, redirected: false, arrayBuffer: () => new Blob([file]).arrayBuffer() };
        return failure?.(request, response) ?? response;
      },
      ...globals
    }
  });
  page.run(manual.replace("import(url)", "window.loadModule(url)"));
  page.run(marked);
  page.finish();
  return { ...page, requests, executed, blobs };
}

test("local libraries use the page origin, pinned bytes and revocable URLs, with no font or CDN request", async () => {
  const page = libraryPage({ url: "http://example.test:8080/guide/page" });
  const report = await page.context.DS.start({ network: "local", vendorBase: "static/" });
  assert.equal(report.external.length, 0);
  assert.equal(report.status, "ok");
  const pins = {
    "highlightjs/11.11.1/highlight.min.js": "xKOZ3W9Ii8l6NUbjR2dHs+cUyZxXuUcxVMb7jSWbk4E=",
    "plantuml/1.2026.6/viz-global.js": "/Gyi3oPdTj/Kln1SFBInd4kKXNGrEBEVofcW/ITm3F4=",
    "plantuml/1.2026.6/plantuml.js": "h7jHTBuVIO5ln00sjeFq4ZyfITZYVqU9B2ao+mArJNg="
  };
  const base = "http://example.test:8080/guide/static/";
  assert.deepEqual(page.requests.map(r => r.url).sort(), Object.keys(pins).map(file => base + file).sort());
  for (const request of page.requests) {
    assert.equal(request.mode, "same-origin");
    assert.equal(request.redirect, "error");
    assert.equal(request.credentials, "omit");
    assert.equal(request.integrity, "sha256-" + pins[request.url.slice(base.length)]);
  }
  assert.equal(page.document.head.querySelector("link"), null);
  assert.deepEqual(page.executed.filter(name => name !== "highlight.min.js"), ["viz-global.js", "plantuml.js"]);
  assert.equal(page.blobs.size, 0);
  assert.equal(page.context.__dsState.vendor.hljs, "local");
  assert.equal(page.context.__dsState.vendor.plantuml, "local");
  assert.equal(page.document.querySelector(".ds-diagram svg").textContent, "月");
});

test("an opaque frame can load all five checked assets from its own page URL using CORS", async () => {
  const url = "http://example.test:8080/guide/page";
  const page = libraryPage({
    url, origin: "null", body: sample.replace("A -> B", "A -> B : <:smile:> <&home>"),
    failure(request) { if (request.mode !== "cors") throw new TypeError("opaque origin"); }
  });
  const result = await page.context.DS.start({ network: "local", vendorBase: "../vendor/" });
  assert.equal(result.external.length, 0);
  assert.equal(result.status, "ok");
  assert.equal(page.requests.length, 5);
  for (const request of page.requests) {
    assert.ok(request.url.startsWith("http://example.test:8080/vendor/"));
    assert.equal(request.mode, "cors");
    assert.equal(request.redirect, "error");
    assert.equal(request.credentials, "omit");
    assert.equal(request.referrerPolicy, "no-referrer");
    assert.match(request.integrity, /^sha256-[A-Za-z0-9+/]{43}=$/);
  }
  assert.deepEqual(page.executed.sort(), ["emoji.js", "highlight.min.js", "openiconic.js", "plantuml.js", "viz-global.js"]);
  assert.equal(page.context.__dsState.vendor.hljs, "local");
  assert.equal(page.context.__dsState.vendor.plantuml, "local");
  assert.equal(page.document.head.querySelector("link"), null);
  assert.equal(page.blobs.size, 0);
});

test("an opaque frame cannot bypass local URL checks or fall back to the CDN without permission", async () => {
  for (const { network = "local", vendorBase = "/vendor/", failure, url, count = 0 } of [
    { failure() { throw new TypeError("CORS denied"); }, count: 2 },
    { failure: (_, response) => ({ ...response, redirected: true }), count: 2 },
    { failure: (_, response) => ({ ...response, url: "https://other.test/file.js" }), count: 2 },
    { vendorBase: "https://other.test/" }, { vendorBase: "https://example.test:8000/" },
    { url: "file:///guide/page.html" }, { network: "none" }, { network: "unknown" }
  ]) {
    const page = libraryPage({ origin: "null", failure, url });
    const result = await page.context.DS.start({ network, vendorBase });
    assert.equal(result.errors.length, 0);
    assert.equal(result.external.length, 2);
    assert.equal(page.requests.length, count);
    assert.ok(page.requests.every(r => r.mode === "cors" && r.url.startsWith("https://example.test/vendor/")));
    assert.equal(page.document.head.querySelector("link"), null);
    assert.equal(page.executed.length, 0);
    assert.equal(page.blobs.size, 0);
  }
});

test("invalid local bases and unverified or redirected responses cannot select another source", async () => {
  const values = [undefined, null, {}, "https://other.test/", "https://example.test:8000/",
    "//other.test/", "/unsafe\\dir/", "file:///mock/", "data:,/", "https://example.test/?dir=/",
    "no-slash", "http://example.test/", "https:missing-slashes/", "/bad%zz/"];
  await Promise.all(values.map(async vendorBase => {
    const page = libraryPage({ body: drawing });
    const result = await page.context.DS.start({ network: "local", vendorBase });
    assert.equal(page.requests.length, 0);
    assert.equal(page.executed.length, 0);
    assert.equal(result.external[0].code, "diagram-library");
  }));
  for (const options of [
    { url: "file:///guide/page.html" }, { Request: undefined },
    { Request: class { integrity = ""; } },
    { failure() { throw new TypeError("integrity"); } },
    { failure: () => ({ ok: false }) },
    { failure: (_, response) => ({ ...response, redirected: true }) },
    { failure: (_, response) => ({ ...response, url: "https://other.test/file.js" }) }
  ]) {
    const page = libraryPage(options);
    const result = await page.context.DS.start({ network: "local", vendorBase: "/files/" });
    assert.equal(result.errors.length, 0);
    assert.equal(result.external.length, 2);
    assert.equal(page.executed.length, 0);
    assert.ok(page.requests.every(r => r.url.startsWith("https://example.test/files/")));
    assert.equal(page.blobs.size, 0);
  }
});

test("only explicit CDN permission allows fixed fallbacks and the web font", async () => {
  for (const scenario of ["local", "partial", "origin", "unavailable"]) {
    const page = libraryPage({ failure(request) {
      if (scenario === "unavailable" || (scenario === "partial" && request.url.endsWith("/files/plantuml/1.2026.6/plantuml.js"))) {
        throw new TypeError("integrity");
      }
    } });
    const result = await page.context.DS.start({ network: "cdn", vendorBase: scenario === "origin" ? undefined : "/files/" });
    const from = page.context.__dsState.vendor;
    assert.equal(from.hljs, scenario === "origin" ? "cdn" : scenario === "unavailable" ? null : "local");
    assert.equal(from.plantuml, scenario === "local" ? "local" : scenario === "unavailable" ? null : "cdn");
    assert.equal(result.errors.length, 0);
    assert.equal(result.external.length, scenario === "unavailable" ? 2 : 0);
    assert.equal(page.blobs.size, 0);
    const link = page.document.querySelector('link[rel="stylesheet"]');
    assert.equal(link.getAttribute("href"), "https://fonts.googleapis.com/css2?family=BIZ+UDPGothic:wght@400;700&display=swap");
    const cdn = page.requests.filter(r => r.mode === "cors");
    assert.deepEqual(cdn.map(r => r.url).sort(), [
      ...(["origin", "unavailable"].includes(scenario) ? ["https://unpkg.com/@highlightjs/cdn-assets@11.11.1/highlight.min.js"] : []),
      ...(scenario !== "local" ? ["https://unpkg.com/@plantuml/core@1.2026.6/viz-global.js"] : []),
      ...(["origin", "partial"].includes(scenario) ? ["https://unpkg.com/@plantuml/core@1.2026.6/plantuml.js"] : [])
    ].sort());
    assert.ok(cdn.every(r => r.redirect === "error" && r.credentials === "omit" && r.integrity.startsWith("sha256-")));
    if (scenario === "partial") {
      assert.equal(page.executed.length, 3);
      const sequence = page.requests.filter(r => r.url.includes("plantuml")).map(r => r.mode);
      assert.deepEqual(sequence, ["same-origin", "same-origin", "cors", "cors"]);
    }
  }
});

test("literal labels, comments and escaped icons do not need optional assets", async () => {
  const plain = [
    "A -> B : left <: right <&", "A -> B : <:smile <&home", "A -> B : ~<&home> ~<:smile:>",
    "A -> B : <&home;> <:smile: >", "A -> B : ~~~<&home>", "' <:smile:>", "  ' <&home>",
    "A -> B : label /' <&home> '/", "/'", "<:smile:>", "'/"
  ].join("\n");
  const tagged = ["~~<&home>", "~~~~<:smile:>", "label ' <&home>", "<#green:smile:{scale=1.5}>", "<:SMILE:>"];
  const body = [drawing.replace("A -> B", plain),
    ...tagged.map(text => drawing.replace("A -> B", "A -> B : " + text))].join("\n\n");
  const page = libraryPage({ body });
  const result = await page.context.DS.start({ plantuml: { renderToString(_, ok) { ok(svg); } } });
  assert.deepEqual(page.requests, []);
  assert.equal(result.errors.length, 0);
  assert.equal(result.external.length, tagged.length);
  assert.deepEqual(page.document.querySelectorAll(".ds-diagram").map(el => el.dataset.status),
    ["success", ...tagged.map(() => "error")]);
});

test("only diagrams using optional icons fetch the pinned assets, once and before rendering", async () => {
  const icons = drawing.replace("A -> B", "A -> B : <#blue:smile:> <&home>");
  const page = libraryPage({ body: [drawing, icons, icons].join("\n\n") });
  const states = [];
  const engine = { renderToString(_, ok) {
    const state = page.context.__pl_script_state ?? {};
    states.push([state["emoji.js"]?.state, state["openiconic.js"]?.state]);
    ok(svg);
  } };
  const report = await page.context.DS.start({ network: "local", vendorBase: "/files/", plantuml: engine });
  assert.deepEqual(states, [[undefined, undefined], ["loaded", "loaded"], ["loaded", "loaded"]]);
  assert.deepEqual(page.executed, ["emoji.js", "openiconic.js"]);
  assert.equal(report.external.length, 0);
  assert.equal(page.context.__dsState.vendor.plantuml, "embedded");
  assert.equal(page.blobs.size, 0);
  const prefix = "https://example.test/files/plantuml/1.2026.6/";
  assert.deepEqual(page.requests.map(r => [r.url, r.integrity]), [
    [prefix + "emoji.js", "sha256-47l6EDtIuwCm13zwZn86D9oKN5nPvF4iSU/N4CShjkk="],
    [prefix + "openiconic.js", "sha256-s0ptfAMVrUwdeAvP6S57+omrvU+iCuQZ40CfHMT1bFI="]
  ]);
});

test("missing optional icons are external, not manuscript errors, and preloaded icons need no request", async () => {
  const icons = drawing.replace("A -> B", "A -> B : <:smile:> <#green&home>");
  const body = icons + "\n\n" + drawing;
  for (const scenario of ["none", "missing", "preloaded", "fallback"]) {
    const preloaded = scenario === "preloaded", fallback = scenario === "fallback";
    const page = libraryPage({
      body, failure(r) { if (r.mode === "same-origin") throw new TypeError("unavailable"); },
      ...(preloaded ? { PLANTUML_EMOJI: {}, PLANTUML_EMOJI_SHORTCUT: {}, PLANTUML_OPENICONIC: {} } : {})
    });
    let draws = 0;
    const report = await page.context.DS.start({
      network: fallback ? "cdn" : scenario === "missing" ? "local" : "none", vendorBase: "/files/",
      plantuml: { renderToString(_, ok) { draws++; ok(svg); } }
    });
    assert.equal(report.errors.length, 0);
    assert.equal(draws, preloaded || fallback ? 2 : 1);
    assert.equal(page.requests.length, fallback ? 4 : scenario === "missing" ? 1 : 0);
    assert.equal(page.context.__dsState.vendor.plantuml, "embedded");
    if (preloaded || fallback) {
      assert.equal(report.external.length, 0);
      assert.equal(page.context.__pl_script_state["emoji.js"].state, "loaded");
      assert.equal(page.context.__pl_script_state["openiconic.js"].state, "loaded");
    } else {
      assert.equal(report.external[0].code, "diagram-library");
      assert.match(page.document.querySelector(".ds-diagram__error").textContent, /絵文字/);
    }
  }
});

test("manual startup registers synchronously, waits for dependencies and renders once", async () => {
  const page = host(":::leaf\n本文\n:::", { url: "https://example.test/doc?theme=dark" });
  const { document, context } = page;
  context.localStorage.setItem("ds:fontsize", "large");
  page.run(manual);
  const ds = context.DS;
  assert.equal(document.documentElement.dataset.theme, "dark");
  assert.equal(document.documentElement.style["--ds-body-size"], "18px");
  assert.equal(typeof ds.component, "function");
  page.run(manual);
  assert.equal(context.DS, ds);
  const wait = Promise.withResolvers();
  const started = ds.start({ waitFor: wait.promise });
  assert.equal(ds.start(), started);
  page.finish();
  assert.equal(context.__dsState.ready, false);
  assert.equal(document.querySelector("article"), null);
  page.run(marked);
  ds.component("leaf", () => "<p>登録済み</p>");
  wait.resolve();
  const result = await started;
  assert.equal(result, ds.issues);
  assert.deepEqual([result.status, result.completed, result.manuscript], ["ok", true, "checked"]);
  assert.equal(context.__dsState.ready, true);
  assert.equal(context.__dsState.completed, true);
  assert.equal(ds.start(), started);
  assert.equal(document.querySelectorAll("article").length, 1);
  assert.match(document.querySelector("article").textContent, /登録済み/);
});

test("dependency failure and timeout release the pending attempt without a late second render", async () => {
  const page = host();
  page.run(manual);
  const { DS, __dsState: state } = page.context;
  const abandoned = Promise.withResolvers();
  assert.equal(state.phase, "idle");
  const pending = DS.start({ waitFor: abandoned.promise, timeoutMs: 10 });
  assert.equal(state.phase, "waiting");
  await assert.rejects(pending, /timeout/);
  assert.equal(state.phase, "failed");
  assert.match(state.error, /timeout/);
  assert.equal(state.completed, false);
  await assert.rejects(DS.start({ waitFor: Promise.reject(new Error("extension")) }), /extension/);
  page.finish();
  await assert.rejects(DS.start(), /marked/);
  assert.equal(state.ready, false);
  page.run(marked);
  await assert.rejects(DS.start({timeoutMs: 0}), /timeoutMs/);
  const next = DS.start();
  abandoned.resolve();
  assert.equal((await next).status, "ok");
  assert.deepEqual([state.phase, state.error, state.completed], ["complete", null, true]);
  assert.equal(page.document.querySelectorAll("article").length, 1);
});

test("an early host waits for the DOM even with Marked already loaded", async () => {
  const page = host();
  page.run(marked);
  page.run(manual);
  const result = page.context.DS.start();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(page.context.__dsState.phase, "waiting");
  assert.equal(page.document.querySelector("article"), null);
  page.finish();
  assert.equal((await result).manuscript, "checked");
});

test("code copy confirms the clicked button after async success, then restores its label", async () => {
  for (const runtime of [manual, assembleRuntime(template)]) {
    const page = host("~~~text\n月 < 星\n次の行\n~~~\n\n~~~text\n別の欄\n~~~");
    const { context, document } = page;
    page.run(marked);
    page.run(runtime);
    page.finish();
    if (runtime === manual) await context.DS.start();

    const copied = [];
    const pending = Promise.withResolvers();
    context.navigator.clipboard = { writeText(text) { copied.push(text); return pending.promise; } };
    const timers = [];
    context.setTimeout = fn => timers.push(fn);
    const [button, other] = document.querySelectorAll("figure.ds-code .ds-code__copy");
    const label = button.querySelector("span");
    const clickLabel = () => {
      const event = new Event("click", { bubbles: true });
      label.dispatchEvent(event);
      event.currentTarget = null; // ブラウザではイベントの配送後に参照が消える。
    };
    clickLabel();
    assert.deepEqual(copied, ["月 < 星\n次の行"]);
    assert.equal(label.textContent, "コピー");
    pending.resolve();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(button.dataset.copied, "true");
    assert.equal(label.textContent, "コピーしました");
    assert.equal(other.querySelector("span").textContent, "コピー");
    clickLabel();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(copied, ["月 < 星\n次の行", "月 < 星\n次の行"]);
    assert.equal(label.textContent, "コピーしました");
    for (const restore of timers) restore();
    assert.equal(button.dataset.copied, "false");
    assert.equal(label.textContent, "コピー");
  }
});

test("code copy leaves the label alone if both clipboard methods fail", async () => {
  const page = host("~~~text\n月\n~~~");
  const { context, document } = page;
  page.run(manual);
  page.run(marked);
  page.finish();
  await context.DS.start();
  const attempts = [];
  context.navigator.clipboard = { async writeText(text) { attempts.push(text); throw new Error("denied"); } };
  document.execCommand = command => { attempts.push(command); return false; };
  const button = document.querySelector("figure.ds-code .ds-code__copy");
  button.click();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(attempts, ["月", "copy"]);
  assert.notEqual(button.dataset.copied, "true");
  assert.equal(button.querySelector("span").textContent, "コピー");
  assert.equal(document.querySelector("textarea"), null);
});

test("only a host asking for DSCode uses its code frame, hydration and copy tools", async () => {
  const page = host("~~~js ln hl=1\nlet n = 1;\n~~~\n\n:::example\nleaf\n:::");
  const { context, document } = page;
  page.run(manual);
  page.run(marked);
  page.finish();
  await assert.rejects(context.DS.start({ code: true }), /DSCode/);
  context.DSCode = { html() {} };
  await assert.rejects(context.DS.start({ code: true }), /DSCode/);
  const copied = [];
  context.DSCode = {
    html(text, info) {
      return `<figure class="ds-code" data-lang="${info.language}" data-ds-hydrate="code"><code></code><template class="ds-code__raw">${text}</template></figure>`;
    },
    lineSpans(lines) { return "<b>" + lines.join("") + "</b>"; },
    hydrate(element) { element.dataset.ready = "yes"; },
    async copyText(text) { copied.push(text); return true; },
    flashCopied(button) { button.dataset.copied = "yes"; }
  };
  context.hljs = { getLanguage: () => true, highlight: raw => ({value: raw}) };
  const result = await context.DS.start({ code: true });
  assert.equal(result.status, "ok");
  const frame = document.querySelector("figure.ds-code");
  assert.equal(frame.dataset.ready, "yes");
  assert.equal(frame.querySelector("code b").textContent, "let n = 1;");
  document.querySelector("[data-copy-source]").click();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(copied, ["leaf"]);
  assert.equal(document.querySelector("[data-copy-source]").dataset.copied, "yes");
});

test("ordinary runtime starts at the existing time and ignores host-specific globals", async () => {
  const page = host(":::leaf\n本文\n:::\n\n~~~text\n葉\n~~~");
  const { context, document } = page;
  context.DSCode = { html() { throw new Error("unexpected code handler"); } };
  page.run(marked);
  page.run(assembleRuntime(template));
  const ds = context.DS;
  assert.equal(ds.start, undefined);
  ds.component("leaf", () => "<p>拡張</p>");
  page.run(manual);
  page.run(assembleRuntime(template));
  assert.equal(context.DS, ds);
  page.finish();
  assert.equal(context.__dsState.ready, true);
  assert.equal(document.querySelectorAll("article").length, 1);
  assert.match(document.querySelector("article").textContent, /拡張/);
  assert.equal(document.querySelector("figure.ds-code code").textContent, "葉");
  assert.equal(ds.issues.manuscript, "checked");
  assert.equal(ds.issues.errors.length, 0);
});

test("only explicit legacy input uses the older escaping rules and keeps the original lines", async () => {
  const encoded = "<\\/ScRiPt> <\\\\/script> <\\!-- <!\\--";
  const article = ["::::details open '月 の 色'の見方", ":::note", "内側", ":::", "",
    "~~~text", "::::", encoded, "~~~", "::::", "", ":::bad", "後ろ", ":::"].join("\n");
  for (const format of [undefined, "v1", "specdock"]) {
    const page = host(article, { head: '<meta name="sourceFormat" content="specdock">' });
    const node = page.document.getElementById("ds-source");
    node.textContent = "\n\n" + node.textContent;
    page.run(manual);
    page.run(marked);
    page.finish();
    const report = await page.context.DS.start({ sourceFormat: format });
    assert.deepEqual(Array.from(report.errors, e => [e.code, e.line]), [["unknown-block", 18]]);
    const expected = format === "specdock" ? "</script> <\\\\/script> <\\!-- <!\\--" : "</ScRiPt> <\\/script> <!-- <!\\--";
    const details = page.document.querySelector("details");
    assert.ok(details.hasAttribute("open"));
    assert.match(details.textContent, /月 の 色 の見方/);
    assert.equal(details.querySelector(".ds-code__raw").content.textContent, "::::\n" + expected);
    assert.equal(page.document.title, "観察");
  }
});
