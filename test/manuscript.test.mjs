import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import marked from "../assets/design-system/vendor/marked.umd.js";
import { createManuscript } from "../scripts/manuscript.mjs";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8").replace(/\r\n?/g, "\n");
const { rules, validateManuscript: check } = createManuscript(marked);
const doc = body => "---\ntitle: 観察ノート\n---\n" + body;
const rows = marked.lexer(read("README.md")).filter(t => t.type === "table" && t.header[0].text === "タグ").flatMap(t => t.rows);

test("検査対象のタグとアイコンが見本・説明・描画部品と一致する", () => {
  const renderer = read("assets/design-system/ds.js");
  const keys = name => [...renderer.split("const " + name + " = {")[1].split("\n  };")[0].matchAll(/^    (\w+):/gm)].map(m => m[1]);
  const registered = kind => [...renderer.matchAll(new RegExp('DS\\.' + kind + '\\("([\\w-]+)"', "g"))].map(m => m[1]);
  assert.deepEqual(Object.keys(rules.blocks).sort(), [...keys("CALLOUTS"), ...registered("component")].sort());
  assert.deepEqual(Object.keys(rules.inlines).sort(), registered("inline").sort());
  assert.deepEqual([...rules.icons].sort(), keys("ICONS").sort());
  const ids = ["code-fence", ...Object.keys(rules.blocks).map(n => "block-" + n),
    ...Object.keys(rules.inlines).map(n => "inline-" + n), ...Object.keys(rules.fences).map(n => "diagram-" + n)].sort();
  assert.deepEqual(rows.map(([cell]) => cell.tokens[0].href.split("#")[1]).sort(), ids);
  assert.deepEqual([...read("docs/components.md").matchAll(/^<a id="([^"]+)">/gm)].map(m => m[1]).sort(), ids);
});

function issue(result, line, code) {
  const error = result.errors.find(e => e.line === line && e.code === code);
  assert.ok(error, JSON.stringify({ line, code, errors: result.errors }));
  assert.ok(error.message.trim() && error.fix.trim());
}
function valid(markdown, options) {
  const result = check(markdown, options);
  assert.deepEqual(result.errors, []);
  return result;
}

test("原稿の先頭で題名、キー、配列、値を検査し、断片では前置きを求めない", () => {
  issue(check("## 章"), 1, "frontmatter");
  valid("## 章", { fragment: true });
  valid("---\r\ntitle: '春: 記録'\r\ntags:\r\n  - 観察\r\n  - 記録\r\nautoterms: false\r\n---");
  valid("---\ntitle: 春\ntags: [赤, 白]\nlang: ja-JP\n---");
  for (const line of ["title:", "title: []", 'title: ""', 'title: "春', "title 春"]) {
    issue(check("---\n" + line + "\n---"), 2, "frontmatter");
  }
  for (const line of ["title: 夏", "titel: 夏", "autoterms: no", "tags: x", "tags: [春", "lang: []", "  - 夕方"]) {
    issue(check("---\ntitle: 春\n" + line + "\n---"), 3, "frontmatter");
  }
  issue(check("---\ntitle: 春\n## 観察"), 1, "frontmatter");
  issue(check("---\nlead: 春\n---\n## 観察"), 1, "frontmatter");
});

test("ブロックを入れ子で辿り、開始行と終了行を保持する", () => {
  const text = doc("::::example 例\n:::note\n本文\n:::\n::::");
  assert.deepEqual(valid(text).components, [
    { kind: "block", name: "example", line: 4, endLine: 8 },
    { kind: "block", name: "note", line: 5, endLine: 7 }
  ]);
  issue(check(text.replace("note", "notte")), 5, "unknown-block");
  issue(check(text.replace("::::example", ":::example")), 5, "nesting");
  issue(check(text.slice(0, -5)), 4, "unclosed-block");
  issue(check(doc(":::note\n本文\n::::")), 6, "closing-block");
  issue(check(doc("冒頭\n:::\n")), 5, "closing-block");
  issue(check(doc(":::Unknown\n本文\n:::")), 4, "unknown-block");
  valid(doc("文中の :::note\n\n\\:::tip\n\n    :::not-a-tag\n\n<!--\n:::bad\n-->"));
  valid(doc("::::wide\n~~~markdown\n::::\n:::bad\n~~~\n::::"));
});

test("行内のタグは実際の Markdown の文脈と行番号で調べる", () => {
  const text = doc("前文\n**:oops[試す]**\n\n- [x] :icon[book]\n- :oops[試す]\n\n|項目|値|\n|---|---|\n|例|:oops[試す]|");
  const result = check(text);
  for (const line of [5, 8, 12]) issue(result, line, "unknown-inline");
  assert.deepEqual(result.components.map(c => c.line), [5, 7, 8, 12]);
  issue(check(doc("例 :badge[未閉鎖")), 4, "unclosed-inline");
  issue(check(doc(":badge[例]{tone=info")), 4, "unclosed-inline");
  assert.deepEqual(valid(doc([
    "文中 `:bad[x]` と `` :bad[y] ` ``", "改行 `例", ":bad[x]`", "a:bad[x] /:bad[x] ::bad[x] \\:bad[x]",
    "[リンク](https://example.org/:bad[x])", "文字 <code>:bad[x]</code> 例", "", "    :bad[x]", "",
    "~~~text", ":bad[x]", "~~~", "", ":::terminal", "$ echo :bad[x]", ":::", ":::tree", ":bad[x]", ":::"
  ].join("\n"))).components.filter(c => c.kind === "inline"), []);
});

test("図の本文と行番号を Markdown のフェンスに従って取り出す", () => {
  const text = doc([
    "````md", "```plantuml", "@startuml", "```", "````", "",
    ":::note", "~~~puml id=route", "@startuml", "title 道順", "A -> B", "@enduml", "~~~~", ":::",
    "", "> ```PlantUML caption=\"時期 一覧\"", "> @startgantt", "> @endgantt", "> ```"
  ].join("\n"));
  assert.deepEqual(valid(text).diagrams, [
    { source: "@startuml\ntitle 道順\nA -> B\n@enduml", line: 12, fenceLine: 11,
      endLine: 16, id: "fig-route", caption: "道順", stripTitle: true },
    { source: "@startgantt\n@endgantt", line: 20, fenceLine: 19, endLine: 22,
      id: "fig-diagram-2", caption: "時期 一覧", stripTitle: false }
  ]);
  for (const fence of ["~~~puml\nx", "```js\nx\n~~~"]) issue(check(doc(fence)), 4, "unclosed-fence");
  issue(check(doc("~~~plantuml\n~~~")), 4, "empty-diagram");
  assert.equal(valid(doc(":::annotate\n~~~puml\nA -> B // (1)\n~~~\n1. 説明\n:::")).diagrams.length, 0);
});

test("HTML 原稿の保護は復号前だけを調べ、コード例も対象にする", () => {
  const md = doc("~~~html\n</ScRiPt>\n<!--\n~~~");
  valid(md);
  const result = check(md, { rawSource: md });
  issue(result, 5, "raw-script");
  issue(result, 6, "raw-comment");
  valid(md, { rawSource: md.replaceAll("<", "<\\") });
});

test("拡張の登録は実行せずに読む。独自指定は検査を混ぜず、組み込みの誤りは隠さない", () => {
  const extensions = [
    'throw Error("実行禁止");',
    'DS.component("leaf", () => "");',
    "window.DS.inline( /* 説明 */ 'bud', ctx => ctx.text);",
    "DS.component( `sun`, () => {});",
    "// DS.component('ghost', render);", "/* DS.inline('ghost', render) */",
    "\"DS.inline('shadow', f)\";", "const pattern = /DS.component('trap', render)/;"
  ].join("\n");
  valid(doc(":::leaf custom=true\n:::\n:::sun\n:::\n:bud[春]{custom=1}"), { extensions });
  valid(doc(":::leaf custom=1\n:::\n:bud[春]{foo}"), {
    blocks: new Map([["leaf", null]]).keys(), inlines: new Set(["bud"])
  });
  for (const name of ["ghost", "trap", "bud"]) issue(check(doc(":::" + name + "\n:::"), { extensions }), 4, "unknown-block");
  for (const name of ["ghost", "shadow", "leaf"]) issue(check(doc(":" + name + "[花]"), { extensions }), 4, "unknown-inline");
  issue(check(doc(":bud[春]")), 4, "unknown-inline");
});

test("ブロック・行内・囲みの引数と値は部品ごとに検査する", () => {
  const block = args => ":::" + args + "\n内容\n:::";
  for (const [body, code] of [
    [block("note color=red"), "unknown-attribute"], [block("wide open"), "unknown-flag"],
    [block("frame tablet"), "unknown-flag"], [block("frame browser phone"), "conflict"],
    [block("cards cols=3"), "value"], [block("cards cols=2 cols=4"), "duplicate-attribute"],
    [block("chart pie"), "unknown-flag"], [block("chart target=Infinity"), "value"],
    [block("chart id=ABC"), "value"], [block('terminal title="不明'), "arguments"],
    [block("details open=true"), "unknown-attribute"], [block("note title="), "arguments"],
    [":icon[no-icon]", "unknown-icon"], [":badge[花]{icon=absent}", "unknown-icon"],
    [":badge[花]{tone=green}", "value"], [":badge[花]{info tone=success}", "conflict"],
    [":btn[決定]{primary danger}", "conflict"], [":abbr[略]", "required-attribute"],
    [":kbd[]", "empty-inline"], [":mark[値]{icon=book}", "unknown-attribute"],
    [":progress[101]", "value"], [":progress[2px]", "value"], [":progress[-1]", "value"],
    ["~~~puml titl=x\n@startuml\n@enduml\n~~~", "unknown-attribute"],
    ["~~~js {3-1}\nx\n~~~", "value"], ["~~~js ln=1\nx\n~~~", "value"]
  ]) issue(check(doc(body)), 4, code);
  valid(doc([
    block('note "x = y"'), block('details 説明 open'), block("frame phone title='今日 の 結果'"),
    ":badge[種類]{info icon=book} :fact[] :guess[] :progress[0] :progress[99.5] :progress[100]",
    ":abbr[別名]{full='説明 です'} :btn[削除]{danger} :status[自由な名前]",
    "~~~js file=x.js hl=1,2 ln", "one", "two", "~~~"
  ].join("\n")));
  issue(check(doc(":icon[bad]"), { inlines: ["icon"] }), 4, "unknown-icon");
});

test("表を必須にする部品は見出し、列の過不足、各列の意味を検査する", () => {
  const table = (tag, header, row, delimiter = header.split("|").map(() => "---").join("|")) =>
    doc(":::" + tag + "\n" + header + "\n" + delimiter + "\n" + row + "\n:::");
  for (const tag of ["compare", "chart", "datatable", "risks", "raci"]) {
    issue(check(doc(":::" + tag + "\n本文\n:::")), 4, "required-table");
    issue(check(table(tag, "項目|値", "")), 5, "empty-table");
  }
  issue(check(table("chart", "項目|値", "朝|不明")), 7, "chart-number");
  issue(check(table("chart", "項目|A|B|C|D|E", "朝|1|2|3|4|5")), 5, "series");
  issue(check(table("chart", "項目|値", "朝|1|2")), 7, "table-width");
  issue(check(table("datatable", "日|値|天気", "朝|1")), 7, "table-width");
  issue(check(table("compare 推奨=夜", "項目|朝|昼", "値|1|2")), 4, "recommend");
  issue(check(table("risks", "項目|影響|値", "遅れ|低|中")), 5, "risk-columns");
  issue(check(table("risks", "項目|影響|頻度", "遅れ|低|多")), 7, "risk-level");
  issue(check(table("raci", "仕事|朝|夕", "記録|X|A")), 7, "role");
  issue(check(table("raci", "仕事|朝|夕", "記録|R|C")), 7, "accountable");
  issue(check(table("raci", "仕事|朝|夕", "記録|R/A|A")), 7, "accountable");
  valid(table("raci", "仕事|朝|夕", "記録|A/R|—"));
  valid(table("risks", "項目|影響度|発生率", "遅れ|小|mid"));
  valid(table("chart", "日|値", "月|1,250"));
  valid(table("datatable", "名前|説明", "A\\|B|C"));
  valid(table("compare recommend=昼", "項目|朝|昼", "費用|○|△"));
  valid(doc("名前|説明\n---|---\n朝|1|2"));
});

test("見出しと部品の形を確認し、内側の見出しを数えない", () => {
  for (const name of ["cards", "columns", "faq", "decision", "tabs", "walkthrough"]) {
    issue(check(doc(":::" + name + "\n本文\n:::")), 4, "required-heading");
  }
  issue(check(doc(":::beforeafter\n### 前\n本文\n:::")), 4, "heading-count");
  issue(check(doc(":::proscons\n### A\na\n### B\nb\n### C\nc\n:::")), 9, "heading-count");
  issue(check(doc(":::faq\n### 質問\n:::")), 5, "empty-section");
  issue(check(doc(":::cards\n### 説明 {icon=bad}\nx\n:::")), 5, "unknown-icon");
  issue(check(doc(":::cards\n### 説明 {tone=bad}\nx\n:::")), 5, "value");
  issue(check(doc(":::cards\n### 説明 {icno=book}\nx\n:::")), 5, "unknown-attribute");
  issue(check(doc(":::cards\n### 説明 {icon=book\nx\n:::")), 5, "arguments");
  issue(check(doc(":::api GET\n内容\n:::")), 4, "api");
  issue(check(doc(":::api BAD /v1/flowers\n内容\n:::")), 4, "api");
  issue(check(doc(":::note\n:::")), 4, "empty-block");
  valid(doc("::::proscons\n### 一\n:::note\n## 参考\n:::\n### 二\n~~~txt\n## コード\n~~~\n::::"));
  valid(doc(":::cards wide cols=4\n### 花 {icon=book link=https://example.org/ badge=A,B tone=success}\n内容\n:::"));
  valid(doc(":::api GET /v1/plants/{id}\n本文\n:::"));
});

test("箇条書きの値、設定、題名、必須項目を各行で検査する", () => {
  const list = (tag, body) => doc(":::" + tag + "\n" + body + "\n:::");
  for (const name of ["steps", "flow", "timeline", "layers", "guide", "metrics", "keyvalue", "roadmap",
    "progress", "annotate", "glossary", "checklist", "quiz", "sources"]) {
    issue(check(list(name, "本文")), 4, "required-list");
  }
  for (const [name, body, code] of [
    ["steps", "- 普通のリスト", "ordered-list"], ["flow", "- **確認** {icon=no}", "unknown-icon"],
    ["timeline", "- **朝** — 起きる {late}", "unknown-flag"], ["layers", "- 画面 — 操作", "item-title"],
    ["layers", "- **画面** — 操作 {icon=absent}", "unknown-icon"], ["progress", "- 名前 | 110", "value"],
    ["progress", "- 名前 | 40 {later}", "unknown-flag"], ["metrics", "- 5 | 葉 {spark=1}", "value"],
    ["metrics", "- 5 | 葉 {spark=1,NaN}", "value"], ["metrics", "- 5 | 葉 {good bad}", "conflict"],
    ["metrics", "- 5", "item-fields"], ["keyvalue", "- 項目 |", "item-fields"],
    ["roadmap", "- **4月** 開始 {finished}", "unknown-flag"], ["roadmap", "- **4月**", "item-title"],
    ["glossary", "- 用語: 説明", "glossary"], ["glossary", "- **用語**:", "glossary"],
    ["sources", "- 題名だけ", "source-link"]
  ]) issue(check(list(name, body)), 5, code);
  issue(check(list("progress", "- 目標 | 20\n- 検査 | 不明")), 6, "value");
  valid(list("timeline", "- **朝** — 記録 {現在}"));
  valid(list("roadmap", "- **4月** 進める {進行中}"));
  valid(list("progress", "- 名前 | 50 | 確認中 {遅れ}"));
  valid(list("keyvalue", "- 花 | A | B"));
  valid(list("summary", "要点を文章で示します。"));
});

test("解説番号、選択肢、分岐を確認し、解説のコードを図として扱わない", () => {
  const block = (tag, body) => doc(":::" + tag + "\n" + body + "\n:::");
  issue(check(block("annotate", "1. 説明")), 4, "required-code");
  issue(check(block("annotate", "~~~js\nx // (2)\n~~~\n1. 説明")), 6, "annotation");
  issue(check(block("annotate", "~~~js\nx // (1)\n~~~\n1. 説明\n2. 説明")), 9, "annotation");
  issue(check(block("quiz", "- [x] 正解\n- [ ] 誤り")), 4, "question");
  issue(check(block("quiz 問題", "- 正解\n- [ ] 誤り")), 5, "choice");
  issue(check(block("quiz 問題", "- [ ] A\n- [ ] B")), 5, "correct");
  issue(check(block("quiz 問題", "- [x] A" + "\n- [ ] B".repeat(8))), 13, "choice-count");
  valid(block("quiz", "問題\n\n- [x] A\n- [ ] B\n\n> 解説"));
  issue(check(block("guide", "- 問い\n  - 選択肢")), 6, "guide");
  issue(check(block("guide", "- 問い\n  - 選択肢\n    - 答え1\n    - 答え2")), 8, "guide");
  valid(block("guide", "- 問い\n  - はい\n    - 別の問い\n      - はい\n        - 答え"));
});

test("ページ内の参照は表示時の見出し、明示した id、図の番号、用語を区別する", () => {
  const body = [
    "[章](#%E8%A6%B3%E5%AF%9F-a) と [次](#観察-a-2) [上](#top) [本文](#ds-main)",
    "## 観察 **A**", "## 観察 A", "", '<h3 title="a > b" id="about">用語</h3>', "",
    "[説明](#about) :ref[route] :ref[g] :term[葉] [語](#term-葉)",
    "~~~puml id=route", "@startuml", "A -> B", "@enduml", "~~~",
    ":::chart line id=g", "日|枚数", "---|---", "月|1", ":::",
    ":::glossary", "- **葉**: 説明", ":::", "",
    ":::cards", "### 案内 {href=#about}", "本文", ":::",
    "![観察](image.png)", "", "[画像](#fig-観察)"
  ].join("\n");
  const result = valid(doc(body));
  assert.ok(result.links.some(link => link.target === "about" && link.line === 10));
  assert.equal(result.components.find(c => c.name === "chart").id, "fig-g");
  issue(check(doc(body.replace("id=g", "id=route"))), 16, "duplicate-id");
  issue(check(doc(body.replace("href=#about", "href=#bad"))), 26, "missing-link");
  issue(check(doc(body.replace(":term[葉]", ":term[つぼみ]"))), 10, "missing-term");
  issue(check(doc(":::checklist id=x\n- 朝\n:::\n:::checklist id=x\n- 夜\n:::")), 7, "duplicate-id");
  issue(check(doc('<i id="x"></i>\n<a id=x></a>')), 5, "duplicate-id");
  issue(check(doc("本文\n[章](#なし)")), 5, "missing-link");
  issue(check(doc('<a href="#none">参照</a>')), 4, "missing-link");
  issue(check(doc('<a id="fig-x"></a> :ref[x]')), 4, "missing-ref");
  issue(check(doc("本文\n\n:::note\n## 内側\n:::\n[章](#内側)")), 9, "missing-link");
  valid(":ref[x] :term[花] [一部](#別の章)", { fragment: true });
  valid(doc("文字 `[例](#なし)` と \\[例](#なし)\n\n<!-- <a href='#なし'> -->\n\n~~~txt\n:id[foo]\n~~~"));
});

function source(html) {
  const [, rawSource] = /<script type="text\/markdown" id="ds-source">\n([\s\S]*?)\n<\/script>/.exec(html);
  const markdown = rawSource.replace(/<\\(\\*)(?=\/script|!--)/gi, "<$1");
  return valid(markdown, { rawSource });
}

test("README の短い例は断片、詳細の例は参照先を含む本文として検査する", () => {
  const readme = marked.lexer(read("README.md"));
  source(readme.find(t => t.type === "code" && t.lang === "html" && t.text.includes('id="ds-source"')).text);
  for (const [cell, , usage] of rows) {
    const fragment = usage.tokens.map(t => t.type === "html" ? "\n" : t.text).join("");
    const result = valid(fragment, { fragment: true });
    const id = cell.tokens[0].href.split("#")[1];
    assert.ok(result.components.some(c => {
      if (c.kind !== "code") return id === c.kind + "-" + c.name;
      return id === (Object.hasOwn(rules.fences, c.name) ? "diagram-" + c.name : "code-fence");
    }), id);
  }
  for (const file of ["docs/components.md", "docs/diagrams.md"]) {
    const samples = marked.lexer(read(file)).filter(t => t.type === "code" && /^(md|markdown)$/.test(t.lang));
    assert.ok(samples.length);
    for (const { text } of samples) valid(text.startsWith("---\n") ? text : doc(text));
  }
});

test("公開見本、最小原稿、ひな形の全体で部品とリンクを解決できる", () => {
  valid(read("examples/minimal.md"));
  valid(read("assets/document-skeleton.md"));
  source(read("examples/browser.html"));
  const page = source(read("docs/examples.html"));
  for (const [kind, ruleset] of [["block", rules.blocks], ["inline", rules.inlines]]) {
    const found = page.components.filter(c => c.kind === kind).map(c => c.name);
    assert.deepEqual([...new Set(found)].sort(), Object.keys(ruleset).sort());
  }
  assert.ok(page.links.length >= rows.length);
  assert.ok(page.diagrams.length >= 2);
});

test("出典の先頭行に強調を重ねたリンクを使える", () => {
  const sources = text => doc(":::sources\n- " + text + "\n:::");
  for (const item of [
    "**[観察](https://example.org/guide)** — 参考",
    "*[観察](guide.md)*", "~~**[旧版](guide.md)**~~", "見本 **[記録](guide.md)**"
  ]) valid(sources(item));
  for (const item of [
    "**観察**", "`[観察](guide.md)`", "![画像](flower.png)", "**[観察]()**",
    "見出しだけ\n  [観察](guide.md)", "![画像 [説明](guide.md)](flower.png)"
  ]) issue(check(sources(item)), 5, "source-link");
  issue(check(sources("**[目次](#missing)**")), 5, "missing-link");
});

test("通常の囲みの自由な情報語を保ち、専用の設定や図の誤りは検出する", () => {
  const block = info => doc("~~~" + info + "\nline 1\nline 2\n~~~");
  valid(block("text a plain sample"));
  valid(block("js 例題 ln {2}"));
  valid(block('python example title="demo.py"'));
  for (const [info, code] of [
    ["js example ln=bad", "value"], ["js sample {3}", "value"], ["js example hl=2-1", "value"],
    ["js sample filee=demo", "unknown-attribute"], ["plantuml extra", "unknown-flag"],
    ["puml ln", "unknown-flag"], ["js sample ln ln", "conflict"]
  ]) issue(check(block(info)), 4, code);
  issue(check(doc(":::chart curve\n日|値\n---|---\n初日|3\n:::")), 4, "unknown-flag");
});

test("列名の要件は表示する役割で決まり、表の角や自由な列は空にできる", () => {
  const table = (tag, header, row) => doc(":::" + tag + "\n| " + header + " |\n|---|---|---|\n| " + row + " |\n:::");
  valid(table("compare 推奨=A", " | A | B", "費用 | 2 | 4"));
  valid(table("raci", " | 朝 | 夜", "掃除 | A | R"));
  valid(table("chart", " | 朝 | 夜", "日 | 1 | 2"));
  valid(table("datatable", "項目 | 値 | ", "月 | 3 | ○"));
  valid(table("risks", " | 影響 | 発生", "遅延 | 中 | 高"));
  for (const [tag, row] of [["compare", "費用 | 2 | 4"], ["raci", "掃除 | A | R"], ["chart", "日 | 1 | 2"]]) {
    issue(check(table(tag, "項目 | 朝 | ", row)), 5, "header");
  }
  issue(check(table("risks", "項目 | 影響 | ", "遅延 | 中 | 高")), 5, "risk-columns");
  issue(check(table("compare 推奨=B", " | A | C", "費用 | 2 | 4")), 4, "recommend");
  issue(check(table("chart", " | 朝 | 夜", " | 1 | 2")), 7, "row-label");
  issue(check(table("datatable", "項目 | 値 | ", "月 | 3")), 7, "table-width");
});

test("列見出しの部分一致や装飾を除いた文字では推奨列を選べない", () => {
  const compare = value => doc(":::compare 推奨=" + value + "\n観点|朝の記録|**夕方**\n---|---|---\n件数|2|1\n:::");
  valid(compare("朝の記録"));
  valid(compare("**夕方**"));
  for (const value of ["朝", "記録", "夕方", "夜", "観点"]) issue(check(compare(value)), 4, "recommend");
});

test("実際の題名に使える語は属性の前後で許し、無視される指定を検出する", () => {
  for (const header of [
    'decision 題名 date="4月 1日"', "decision 題名 date=4月 1日", "decision date=4月 1日 題名",
    "decision 状態=予定 後置の題名 日付=2026-04-01", 'decision "a=b" status=提案 題名'
  ]) valid(doc(":::" + header + "\n### 理由\n説明\n:::"));
  valid(doc(":::details open 長い説明\n文章\n:::"));
  valid(doc(":::steps horizontal\n1. 準備\n:::"));
  issue(check(doc(":::steps 順序\n1. 準備\n:::")), 4, "unknown-flag");
  issue(check(doc(":::tabs 題名\n### 朝\n内容\n:::")), 4, "unknown-flag");
  issue(check(doc(":::flow\n- **確認** {extra}\n:::")), 5, "unknown-flag");
  issue(check(doc(':::decision 題名 date="4月 1日\n### 理由\n本文\n:::')), 4, "arguments");
});

test("自由題名は引用した語のすぐ後に続く語も受け付ける", () => {
  const title = '**星** "春 夏"便り 晴れ';
  for (const name of ["note", "tip", "warning", "danger", "success", "summary"]) {
    valid(doc(":::" + name + " " + title + "\n本文\n:::"));
  }
  valid(doc(":::details open '青い 空'の観察\n本文\n:::"));
  valid(doc(':::example "葉"の数 stack\n**緑**\n:::'));
  valid(doc(':::decision status=提案 "朝 夕"の記録 date="4月 1日"\n### 理由\n説明\n:::'));
  valid(doc(':::quiz "春"の次は？\n- [x] 夏\n- [ ] 冬\n:::'));
});

test("題名と指定の境界、等号、閉じていない引用符は引き続き検査する", () => {
  for (const header of [
    'note "春 夏', "note '春 夏", 'note "春"夏"', 'note "春"=夏', 'note "x=y"の式',
    'details "題名"open', 'details "open"題名', 'example "題名"stack',
    'terminal title="春 夏"続き', 'terminal "題名"title=別名', 'note color="青"補足',
    'api "GET"/v1/plants', 'frame "phone"browser'
  ]) issue(check(doc(":::" + header + "\n本文\n:::")), 4, "arguments");
  issue(check(doc(':badge[例]{"info"solid}')), 4, "arguments");
  issue(check(doc('~~~js "春 夏"続き\nx\n~~~')), 4, "arguments");
  issue(check(doc(':::note "葉"の色 color=青\n本文\n:::')), 4, "unknown-attribute");
  issue(check(doc(':::details open "葉"の色 open\n本文\n:::')), 4, "conflict");
});
