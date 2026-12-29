import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import vm from "node:vm";
import { assembleRuntime, encodeSource } from "../scripts/browser-parts.mjs";
import { createPage, Event } from "./support/mini-dom.mjs";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const MARK = "/* document-design:manuscript */";
const plain = read("assets/design-system/ds.js");
const marked = read("assets/design-system/vendor/marked.umd.js");
assert.equal(plain.split(MARK).length, 2, "原稿検査を差し込む印");
const PLANTUML_IMPORT = "import(`${PLANTUML_URL}/plantuml.js`)";
assert.equal(plain.split(PLANTUML_IMPORT).length, 2);
const checked = assembleRuntime(plain);

const SVG = '<svg viewBox="0 0 10 10"><text>図</text></svg>';
const wrap = source => `<html><head></head><body><script type="text/markdown" id="ds-source">\n${encodeSource(source)}\n</script></body></html>`;
const doc = body => `---\ntitle: 観察\n---\n\n${body}\n`;

// 描画を終えた画面を返す。scripts は外部ライブラリの読み込み結果、draw は PlantUML の代役
async function open(source, { extend = "", runtime = checked, scripts = "ok", draw = () => SVG, settle = true, html, ...options } = {}) {
  const page = createPage(html ?? wrap(source), options);
  const { document, context } = page;
  context.plantuml = { renderToString: (lines, ok) => ok(draw([...lines])) };
  context.hljs = { getLanguage: () => false };
  const append = document.head.append.bind(document.head);
  document.head.append = (...items) => {
    append(...items);
    for (const el of items) if (el.localName === "script") setTimeout(() => scripts === "ok" ? el.onload() : el.onerror(), 0);
  };
  vm.createContext(context);
  vm.runInContext(marked, context);
  vm.runInContext(runtime.replace(PLANTUML_IMPORT, "Promise.resolve(window.plantuml)"), context);
  if (extend) vm.runInContext(extend, context);
  page.ready();
  page.load();
  page.issues = () => JSON.parse(JSON.stringify(context.DS.issues));
  page.codes = () => page.issues().errors.map(e => [e.code, e.line]);
  page.panel = () => document.querySelector(".ds-issues");
  page.until = async done => {
    for (let i = 0; i < 400 && !done(); i += 1) await sleep(10);
    assert.ok(done(), JSON.stringify(page.issues()));
  };
  if (settle) await page.until(() => page.issues().completed);
  return page;
}
const article = page => page.document.querySelector(".ds-content");

test("正しい原稿では一覧を作らず、機械向けの結果だけを残す", async () => {
  const page = await open(doc("## 手順\n\n:::steps\n1. **数える** — 葉を数えます。\n:::\n\n[戻る](#手順)"));
  assert.deepEqual(page.issues(), { schema: 1, status: "ok", completed: true, manuscript: "checked", errors: [], external: [] });
  assert.equal(page.panel(), null);
  const { dsCheck, dsErrors, dsExternal } = page.document.documentElement.dataset;
  assert.deepEqual([dsCheck, dsErrors, dsExternal], ["ok", "0", "0"]);
  assert.doesNotMatch(article(page).innerHTML, /<!--/, "行番号の目印を残さない");
});

test("公開している見本と例はエラー0件になる", async () => {
  const pages = ["docs/examples.html", "examples/browser.html"].map(file => ({ html: read(file) }));
  pages.push(...["examples/minimal.md", "assets/document-skeleton.md"].map(file => ({ html: wrap(read(file)) })));
  for (const { html } of pages) {
    const page = await open("", { html });
    assert.deepEqual(page.issues().errors, []);
    assert.equal(page.issues().completed, true);
    assert.equal(page.panel(), null);
  }
});

test("部品の書き方にあるコピー用の例も、それぞれエラー0件になる", async () => {
  const context = vm.createContext({});
  vm.runInContext(marked, context);
  const examples = context.marked.lexer(read("docs/components.md"))
    .filter(t => t.type === "code" && /^(md|markdown)$/.test(t.lang)).map(t => t.text);
  assert.ok(examples.length > 40);
  await Promise.all(examples.map(async text => {
    const page = await open(/^---\n/.test(text) ? text : doc(text));
    assert.deepEqual(page.issues().errors, [], text);
  }));
});

test("原稿のエラーを行番号、直し方、位置へのリンクとともに先頭へ出し、残りも描画する", async () => {
  const page = await open(doc("## 観察\n\n:::unknown-box\n本文\n:::\n\n:::note 名札 size=3\n補足\n:::\n\n最後の段落"));
  assert.deepEqual(page.codes(), [["unknown-block", 7], ["unknown-attribute", 11]]);
  const panel = page.panel();
  assert.equal(page.document.querySelector(".ds-main").firstElementChild, panel);
  assert.equal(panel.querySelector("[role=alert]").textContent, "資料のエラー 2件");
  const rows = panel.querySelectorAll("li");
  assert.deepEqual(rows.map(r => r.dataset.line), ["7", "11"]);
  for (const [i, row] of rows.entries()) {
    const { message, fix, target } = page.issues().errors[i];
    assert.ok(row.textContent.includes(message) && row.textContent.includes(`直し方：${fix}`));
    assert.equal(decodeURIComponent(row.querySelector("a").getAttribute("href")), "#" + target);
    assert.ok(article(page).contains(page.document.getElementById(target)));
  }
  assert.match(article(page).textContent, /最後の段落/);
  assert.ok(article(page).querySelector(".ds-callout"));
  assert.equal(page.document.documentElement.dataset.dsErrors, "2");
});

test("空行で始まる原稿と、保護した閉じタグでも行番号がずれない", async () => {
  const page = await open("\n\n---\ntitle: 観察\n---\n\n`</script>`\n\n:icon[nope]");
  assert.deepEqual(page.codes(), [["unknown-icon", 9]]);
});

test("部品の例外は、その部品だけに留めて一度だけ数える", async () => {
  const page = await open(doc(":::boom\nx\n:::\n\n文 :bang[a] です\n\n:::tabs\n### 甲\n一\n\n:::\n\n:::late\nx\n:::\n\n終わり"), {
    extend: `DS.component("boom", () => { throw new Error("<img src=x onerror=alert(1)>"); });
      DS.inline("bang", () => { throw new Error("行内"); });
      DS.component("late", () => '<div data-ds-hydrate="late">後</div>');
      DS.hydrate("late", () => { throw new Error("後処理"); });`
  });
  assert.deepEqual(page.codes(), [["component-error", 5], ["component-error", 9], ["component-error", 17]]);
  assert.equal(page.panel().querySelector("img"), null, "原稿や例外の文字を HTML にしない");
  assert.match(page.panel().textContent, /<img src=x/);
  assert.match(article(page).textContent, /終わり/);
});

test("入れ子の部品で起きた例外も、内側の行を示す", async () => {
  const page = await open(doc("::::columns\n### 甲\n同じ文\n\n:::boom\nx\n:::\n\n### 乙\n同じ文\n\n:::boom\nx\n:::\n::::"), {
    extend: 'DS.component("boom", () => { throw new Error("失敗"); });'
  });
  assert.deepEqual(page.codes(), [["component-error", 9], ["component-error", 16]]);
});

test("原稿検査を差し込まない ds.js でも、描画で分かるエラーを出す", async () => {
  const page = await open(doc(":::nope\nx\n:::\n\n:icon[bad] と :ref[none] と [先](#none)"), { runtime: plain });
  assert.equal(page.issues().manuscript, "unavailable");
  assert.deepEqual(page.codes(), [["component-error", 5], ["unknown-icon", 9], ["missing-ref", 9], ["missing-link", 9]]);
});

test("原稿検査が例外を出しても、資料のエラーにせず描画する", async () => {
  const page = await open(doc("本文"), { runtime: plain.replace(MARK, 'assembly.createManuscript = () => ({ validateManuscript() { throw new Error("検査"); } });') });
  assert.equal(page.issues().manuscript, "failed");
  assert.deepEqual(page.issues().errors, []);
  assert.match(article(page).textContent, /本文/);
});

const FENCE = "```plantuml id=leaf\n@startuml\ntitle 葉\nA -> B\nB -> \n@enduml\n```";

test("図の誤りは、足した配色の行を除いた原稿の行を示す", async () => {
  const draw = lines => {
    const row = lines.findIndex(l => l.trim() === "B ->") + 1;
    return `<svg data-diagram-type="ERROR"><text>PlantUML version 1</text><text>[From string (line ${row}) ]</text><text>@startuml</text><text fill="#FF0000">Syntax Error?</text></svg>`;
  };
  for (const runtime of [checked, plain]) {
    const page = await open(doc(FENCE + "\n\n残り"), { draw, runtime });
    assert.deepEqual(page.codes(), [["diagram-error", 9]]);
    assert.deepEqual(page.issues().external, []);
    assert.equal(page.issues().errors[0].target, "fig-leaf");
    assert.match(article(page).textContent, /残り/);
  }
});

test("通常版は従来の図を描画し、従来禁止していた外部読み込みは拒む", async () => {
  const block = row => "\n\n~~~plantuml\n@startuml\n" + row + "\n@enduml\n~~~";
  const calls = [];
  const page = await open(doc("本文" + block("A -> B : [[https://example.test/ 月]]") +
    block("!includeurl https://example.invalid/part")), { draw(lines) { calls.push(lines); return SVG; } });
  assert.equal(calls.length, 1);
  assert.ok(calls[0].includes("A -> B : [[https://example.test/ 月]]"));
  assert.deepEqual(page.codes(), [["diagram-error", 15]]);
});

test("図の描画部品と色分けを取得できないときは、資料のエラーに数えない", async () => {
  const page = await open(doc(FENCE.replace("B -> ", "B -> A") + "\n\n```js\n1\n```"), { scripts: "fail", online: false, globals: { hljs: undefined } });
  const { errors, external, status } = page.issues();
  assert.deepEqual([errors, status], [[], "ok"]);
  assert.ok(external.some(e => e.code === "diagram-library" && e.reason === "offline"));
  assert.equal(page.panel(), null);
  assert.equal(page.document.querySelector(".ds-status").textContent, "図を取得できません");
  assert.equal(page.context.__plantumlDocumentState.errors.length, 1);
});

test("CSP で止まった資源には、その理由を付ける", async () => {
  const page = await open(doc(FENCE), { scripts: "fail", settle: false });
  page.document.dispatchEvent(new Event("securitypolicyviolation", { disposition: "enforce", blockedURI: "https://unpkg.com/@plantuml/core@1.2026.6/viz-global.js" }));
  await page.until(() => page.issues().completed);
  assert.deepEqual(page.issues().external.map(e => [e.code, e.reason]), [["diagram-library", "csp"]]);
  assert.deepEqual(page.issues().errors, []);
});

const reply = (status, type) => async () => ({ status, ok: status < 300, headers: { get: () => type } });
const imageCase = async (src, fetch, options = {}) => {
  const page = await open(doc(`文\n\n![葉](${src})`), { settle: false, globals: { fetch }, ...options });
  const img = page.document.querySelector("img");
  img.dispatchEvent(new Event("error"));
  await page.until(() => page.issues().completed);
  return { page, img };
};

test("画像は、参照先の誤りと確かめられたときだけエラーにする", async () => {
  const cases = [
    ["leaf.png", reply(404, ""), {}, "media-missing"],
    ["leaf.png", reply(200, "text/html"), {}, "media-invalid"],
    ["leaf.png", reply(200, "image/png"), {}, null],
    ["leaf.png", reply(503, ""), {}, null],
    ["leaf.png", async () => { throw new TypeError("network"); }, {}, null],
    ["leaf.png", reply(404, ""), { online: false }, null],
    ["https://other.test/leaf.png", reply(404, ""), {}, null],
    ["leaf.png", reply(404, ""), { url: "file:///tmp/page.html" }, "media-unreadable"]
  ];
  for (const [src, fetch, options, code] of cases) {
    const { page } = await imageCase(src, fetch, options);
    const { errors, external } = page.issues();
    assert.deepEqual([errors.map(e => e.code), errors[0]?.line ?? external[0].line, external.length], [code ? [code] : [], 7, code ? 0 : 1], src);
  }
});

test("後から読み込めた画像のエラーは消え、失敗の繰り返しは重複しない", async () => {
  const { page, img } = await imageCase("leaf.png", reply(404, ""));
  img.dispatchEvent(new Event("error"));
  await page.until(() => page.issues().completed && page.issues().errors.length === 1);
  assert.equal(page.panel().querySelectorAll("li").length, 1);
  img.dispatchEvent(new Event("load"));
  await page.until(() => !page.panel());
  assert.equal(page.issues().status, "ok");
  assert.deepEqual(page.issues().errors, []);
});

test("横のはみ出しは原因の行を示し、幅が直ると消える", async () => {
  const page = await open(doc("段落\n\n広い段落\n\n:::note\n長い内容\n:::"));
  const { document } = page;
  const [, wide] = article(page).querySelectorAll("p");
  const root = document.documentElement;
  const clip = article(page).querySelector(".ds-callout");
  const inside = clip.querySelector(".ds-callout__body");
  const measure = async width => {
    root.box = { right: 400, scrollWidth: width };
    wide.box = { left: 20, right: 380, scrollWidth: width - 20 };
    clip.box = { left: 20, right: 380, overflowX: "auto" };
    inside.box = { left: 20, right: 900 };
    page.resize();
    page.resize();
    await sleep(320);
  };
  await measure(700);
  assert.deepEqual(page.codes(), [["overflow", 7]], "切り抜きの枠の中は数えない");
  const row = page.panel().querySelector("li");
  await measure(800);
  assert.equal(page.panel().querySelector("li"), row, "同じエラーの行は作り直さない");
  await measure(380);
  assert.equal(page.panel(), null);
  assert.equal(page.issues().status, "ok");
  assert.equal(page.observers.filter(o => o.el === article(page)).length, 1);
  assert.ok(!page.observers.some(o => o.el?.contains(document.querySelector(".ds-main"))), "一覧を含む要素は監視しない");
  page.queries.print = page.context.matchMedia("print");
  page.queries.print.matches = true;
  await measure(700);
  assert.deepEqual(page.issues().errors, [], "印刷の配置では測らない");
});

test("一覧のリンクは、閉じた部品を開いてから移動する", async () => {
  const page = await open(doc("::::details 詳しく\n:::nope\nx\n:::\n::::"));
  const details = page.document.querySelector("details");
  assert.equal(details.open, false);
  page.panel().querySelector("a").click();
  assert.equal(details.open, true);
});

test("一覧は印刷に出さない", () => {
  assert.match(read("assets/design-system/ds.css"), /@media print \{\s*\.ds-topbar[^}]*\.ds-issues \{ display: none !important; \}/);
});
