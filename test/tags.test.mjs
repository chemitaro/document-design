import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Script } from "node:vm";
import { assembleRuntime } from "../scripts/browser-parts.mjs";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8").replace(/\r\n?/g, "\n");
const source = assembleRuntime(read("assets/design-system/ds.js"));
const ds = new Script(source, { filename: "ds.js" });
const marked = new Script(read("assets/design-system/vendor/marked.umd.js"), { filename: "marked.umd.js" });

// 登録の上書きは、登録後のキーを数えるだけでは見つからない。
class ObservedMap extends Map {
  repeated = [];
  set(key, value) {
    if (this.has(key)) this.repeated?.push(key);
    return super.set(key, value);
  }
}

// 同梱の Marked と ds.js を起動し、DOM を作る直前の変換器を使う。
function runtime() {
  let boot, engine;
  const stop = new Error("DOM");
  const context = {};
  marked.runInNewContext(context);
  class Parser extends context.marked.Marked {
    constructor(options) {
      super(options);
      engine = this;
    }
  }
  const window = { marked: { Marked: Parser } };
  const document = {
    documentElement: { dataset: {} }, readyState: "loading",
    addEventListener(type, listener) { if (type === "DOMContentLoaded") boot = listener; },
    querySelectorAll: () => [], getElementById: () => null,
    createElement(name) { assert.equal(name, "article"); throw stop; }
  };
  ds.runInNewContext({
    window, document, URLSearchParams, location: { search: "" },
    Map: ObservedMap, matchMedia: () => ({ addEventListener() {} })
  }, { timeout: 1000 });
  assert.throws(boot, error => error === stop);
  return { ...window.DS, engine, markdown: context.marked };
}

// 表示用の言語名は数えない。図への分岐が別形式になったら抽出漏れのまま通さない。
function diagramLanguages() {
  const body = /function renderCodeBlock\([^)]*\)\s*\{([^}]*)\}/.exec(source)?.[1];
  const rule = body?.match(/if\s*\(([^()]+)\)\s*return\s+renderDiagram\(/);
  assert.equal(body?.match(/\brenderDiagram\(/g)?.length, 1, "図への分岐数");
  assert(rule, "ds.js の renderCodeBlock で図の判定を確認してください");
  return rule[1].split("||").map(condition => {
    const match = /^info\.language\s*===\s*(["'])([\w-]+)\1$/.exec(condition.trim());
    assert(match, "図の言語を抽出できません " + condition);
    return match[2];
  });
}

const { components, inlines, markdown, esc } = runtime();
const diagrams = diagramLanguages();
const ids = [
  ...Array.from(components.keys(), name => "block-" + name),
  ...Array.from(inlines.keys(), name => "inline-" + name),
  "code-fence", ...diagrams.map(name => "diagram-" + name)
];

function checkIds(file, actual) {
  const seen = new Set();
  const issues = [];
  for (const id of actual) {
    if (seen.has(id)) issues.push("重複 " + id);
    if (!ids.includes(id)) issues.push("余分 " + id);
    seen.add(id);
  }
  for (const id of ids) if (!seen.has(id)) issues.push("欠落 " + id);
  assert(!issues.length, file + " " + issues.join("、"));
}

test("ds.js の登録とコードブロックの分岐", () => {
  assert(components.size && inlines.size);
  checkIds("ds.js", [
    ...ids,
    ...components.repeated.map(name => "block-" + name),
    ...inlines.repeated.map(name => "inline-" + name)
  ]);
  const { engine } = runtime();
  const render = lang => engine.parse("```" + lang + "\n@startuml\nA -> B\n@enduml\n```");
  for (const lang of diagrams) assert.match(render(lang), /data-kind="diagram"/, lang);
  for (const lang of ["", "sample-language"]) assert.match(render(lang), /class="ds-code /, lang);
});

const label = id => id === "code-fence" ? "コードブロック" : id.slice(id.indexOf("-") + 1);

function checkFence(token, at) {
  const lines = token.raw.trimEnd().split("\n");
  const start = /^ {0,3}(`{3,}|~{3,})/.exec(lines[0])?.[1];
  const end = /^ {0,3}(`{3,}|~{3,})$/.exec(lines.at(-1))?.[1];
  assert(start && end && start[0] === end[0] && start.length <= end.length && token.text.trim(),
    at + " コードフェンスまたは中身がありません");
}

function checkBlock(token, at) {
  // 閉じ忘れを許す変換器では、末尾に見える ::: が内側の部品に属することがある。
  const open = token.raw.split("\n", 1)[0];
  const close = open.match(/^:+/)[0];
  assert(token.body.trim() && token.raw.trimEnd() === [open, token.body, close].join("\n"),
    at + " ブロックの中身または終端がありません");
}

function checkExample(engine, file, id, text) {
  const at = file + "#" + id;
  const tokens = engine.lexer(text);
  const found = new Set();
  const references = [];
  engine.walkTokens(tokens, token => {
    if (token.type === "directive") {
      checkBlock(token, at);
      found.add("block-" + token.name);
    } else if (token.type === "inlineDirective") {
      found.add("inline-" + token.name);
      if (["term", "ref"].includes(token.name)) references.push(token);
    } else if (token.type === "code") {
      checkFence(token, at);
      const lang = token.lang.split(/\s/)[0].toLowerCase();
      if (diagrams.includes(lang)) {
        const diagram = /^@start(\w+)\b[^\n]*\n([\s\S]+)\n@end\1\s*$/i.exec(token.text);
        assert(diagram?.[2].trim(), at + " 図の開始、内容、終端を確認してください");
        found.add("diagram-" + lang);
      } else {
        found.add("code-fence");
      }
    }
  });
  assert(found.has(id), at + " の例がありません。検出 " + [...found].join("、"));
  const html = engine.parser(tokens);
  assert.doesNotMatch(html, /class="ds-unknown\b/, at);
  // 一覧の最短記法には図や用語集を含めない。コピー用の例は単独で参照できること。
  if (file !== "README.md") {
    for (const ref of references) {
      const pattern = ref.name === "term" ? /<dt\b[^>]* data-term="([^"]+)"/g : /<figure\b[^>]* id="fig-([^"]+)"/g;
      assert([...html.matchAll(pattern)].some(m => m[1] === esc(ref.text)), at + " 参照先がありません " + ref.raw);
    }
  }
}

// コード例やコメント内の文字列は、リンク先や見本の印に含めない。
function checkTargets(file, html) {
  const tags = html.replace(/<!--[\s\S]*?-->/g, "").match(/<[a-z][^>]*>/gi) ?? [];
  const targets = tags.flatMap(tag => [...tag.matchAll(/\sid="((?:block|inline|diagram|code)-[^"]+)"/g)].map(m => m[1]));
  checkIds(file + " id", targets);
}

function checkLinks(file, tokens) {
  const headings = ts => ts.filter(t => t.type === "heading").map(t => t.text);
  const local = new Set(headings(tokens));
  if (file === "docs/components.md") for (const id of ids) local.add(id);
  markdown.walkTokens(tokens, token => {
    if (token.type !== "link") return;
    const { href } = token;
    if (href.startsWith("#")) assert(local.has(href.slice(1)), file + " リンク切れ " + href);
    if (href.startsWith("../README.md#")) {
      assert(headings(markdown.lexer(read("README.md"))).includes(href.split("#")[1]), href);
    }
  });
}

test("README.md の一覧と書き方が各項目に対応する", () => {
  const tokens = markdown.lexer(read("README.md"));
  checkLinks("README.md", tokens);
  const rows = tokens
    .filter(t => t.type === "table" && t.header[0].text === "タグ").flatMap(t => t.rows);
  const links = rows.map(([cell]) => {
    const [link] = cell.tokens;
    assert(cell.tokens.length === 1 && link.type === "link", cell.text);
    assert.match(link.href, /^docs\/components\.md#[\w-]+$/, cell.text);
    return link.href.split("#")[1];
  });
  checkIds("README.md", links);
  const { engine } = runtime();
  rows.forEach(([cell, , usage], i) => {
    const id = links[i];
    assert.equal(cell.tokens[0].tokens.length, 1, id);
    assert.equal(cell.tokens[0].tokens[0].text, label(id), id);
    const text = usage.tokens.map(t => {
      if (t.type === "html" && /^<br\s*\/?>$/i.test(t.raw)) return "\n";
      assert.equal(t.type, "codespan", id);
      return t.text;
    }).join("");
    checkExample(engine, "README.md", id, text);
  });
});

test("docs/components.md の各アンカーに項目とコピー用の例がある", () => {
  const file = "docs/components.md";
  const tokens = markdown.lexer(read(file)).filter(t => t.type !== "space");
  const anchors = tokens.map(t => t.type === "paragraph" && /^<a id="([^"]+)"><\/a>$/.exec(t.text)?.[1]);
  checkIds(file, anchors.filter(Boolean));
  checkTargets(file, markdown.parser(tokens));
  checkLinks(file, tokens);
  const { engine } = runtime();
  tokens.forEach((token, i) => {
    if (token.type === "heading" && /^(?:`[\w-]+`|コードブロック)$/.test(token.text)) {
      assert(anchors[i - 1], file + " アンカーがありません " + token.text);
    }
    const id = anchors[i];
    if (!id) return;
    const heading = tokens[i + 1];
    assert.equal(heading?.type, "heading", id);
    assert.equal(heading.tokens.length, 1, id);
    assert.equal(heading.tokens[0].text, label(id), id);
    const examples = [];
    for (let j = i + 2; j < tokens.length && !anchors[j] && tokens[j].type !== "heading"; j++) {
      if (tokens[j].type === "code" && /^(md|markdown)$/.test(tokens[j].lang)) examples.push(tokens[j]);
    }
    assert.equal(examples.length, 1, id + " のコピー用の例");
    checkFence(examples[0], id);
    checkExample(engine, file, id, examples[0].text);
  });
});

test("docs/examples.html の見本、元の Markdown、目次が対応する", () => {
  const file = "docs/examples.html";
  const scripts = [...read(file).matchAll(/<!--[\s\S]*?-->|<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)]
    .filter(m => /\sid="ds-source"/.test(m[1]));
  assert.equal(scripts.length, 1, "ds-source");
  assert.match(scripts[0][1], /\stype="text\/markdown"/);
  const text = scripts[0][2].replace(/<\\(\\*)(?=\/script|!--)/gi, "<$1").replace(/^\s*---\n[\s\S]*?\n---\n/, "");
  const { engine } = runtime();
  const tokens = engine.lexer(text).filter(t => t.type !== "space");
  const headings = tokens.map(t => t.type === "html" && /^<h3\b([^>]*)>(.*?)<\/h3>$/.exec(t.raw));
  const items = headings.map(h => h && /\sid="([^"]+)"/.exec(h[1])?.[1]);
  checkIds(file, items.filter(Boolean));

  const rendered = tokens.map(t => engine.parser([t]));
  const fixtures = runtime();
  tokens.forEach((token, i) => {
    if (token.type === "directive" && token.name === "example") {
      assert(items[i - 1], file + " 見出しがない見本 " + token.args);
    }
    if (!headings[i]) return;
    const id = items[i];
    const [, attrs, title] = headings[i];
    assert.equal(/\sdata-example="([^"]+)"/.exec(attrs)?.[1], id, id);
    assert.equal(/^<code>([^<]+)<\/code>/.exec(title)?.[1] ?? title, label(id), id);
    const example = tokens[i + 1];
    assert(example?.type === "directive" && example.name === "example" && example.raw.startsWith("::::"), id);
    checkBlock(example, id);
    checkExample(fixtures.engine, file, id, example.body);
    // example 自体を紹介する見本では、最後が外側のコピー欄。
    const copies = rendered[i + 1].matchAll(/<div class="ds-example__source">[\s\S]*?<pre\b[^>]*><code>([^<]*)<\/code>/g);
    assert.equal([...copies].at(-1)?.[1], esc(example.body.trimEnd().replace(/^\n+/, "")), id);
  });

  const html = rendered.join("");
  checkTargets(file, html);
  checkIds(file + " data-example", [...html.matchAll(/\sdata-example="([^"]+)"/g)].map(m => m[1]));
  const links = [...html.matchAll(/<a\b[^>]*\shref="#([^"]+)"[^>]*>([^<]*)<\/a>/g)];
  const index = links.filter(([, id]) => !id.startsWith("fig-"));
  checkIds(file + " 目次", index.map(m => m[1]));
  for (const [, id, title] of index) assert.equal(title, id === "code-fence" ? "コード" : label(id), id);
});
