import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import marked from "../assets/design-system/vendor/marked.umd.js";
import { createManuscript } from "../scripts/manuscript.mjs";
import { encodeSource } from "../scripts/browser-parts.mjs";

const manuscript = createManuscript(marked);
const front = "---\ntitle: 月の観察\n---\n\n";

test("readSource keeps original rows and removes one layer of v1 protection", () => {
  const examples = ["</ScRiPt>", "<\\/script>", "<\\\\/script>", "<!--", "<\\!--", "<\\\\!--", "<!\\--"];
  const markdown = front + examples.join(" ") + "\n";
  const encoded = encodeSource(markdown);
  const written = " \t\n\n" + encoded;
  const text = ("\n" + written).replaceAll("\n", "\r\n");
  const expected = { written, encoded, markdown, rows: [" \t", "", ...markdown.split("\n")], offset: 2 };
  assert.deepEqual(manuscript.readSource(text), expected);
  assert.deepEqual(manuscript.readSource(text, "v1"), expected);
  assert.deepEqual(manuscript.readSource(encoded), {
    written: encoded, encoded, markdown, rows: markdown.split("\n"), offset: 0,
  });
});

test("readSource follows the legacy reader only for an explicit format", () => {
  // 従来の書き手が区別しなかった文字列から元の逆斜線の数は推定しない。
  const encoded = front + "<\\/ScRiPt> <\\\\/script> <\\!-- <!\\-- <script>\n";
  const text = "\r\n\uFEFF\r\n\r\n" + encoded;
  const expected = front + "</script> <\\\\/script> <\\!-- <!\\-- <script>\n";
  const old = manuscript.readSource(text, "specdock");
  assert.deepEqual(old, { written: "\uFEFF\n\n" + encoded, encoded, markdown: expected,
    rows: ["\uFEFF", "", ...expected.split("\n")], offset: 2 });
  assert.equal(manuscript.readSource(text).markdown, front + "</ScRiPt> <\\/script> <!-- <!\\-- <script>\n");
  assert.equal(manuscript.readSource("\n<!-- 例 -->", "specdock").markdown, "<!-- 例 -->");
});

test("parseFrontmatter and validation agree on the body after tags and quoted values", () => {
  const fields = ["--- ", 'title: "月: 記録"', "tags:", '  - "青"', "  - 白", "autoterms: false", "---\t"];
  const body = "\n:::note\n満月\n:::\n";
  const markdown = fields.join("\n") + "\n" + body;
  const meta = { title: "月: 記録", tags: ["青", "白"], autoterms: "false" };
  assert.deepEqual(manuscript.parseFrontmatter(markdown), { meta, body });
  const result = manuscript.validateManuscript(markdown);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.components, [{ kind: "block", name: "note", line: 9, endLine: 11 }]);
  const list = "---\ntitle: 月\ntags: [白, '青']\n---";
  assert.deepEqual(manuscript.parseFrontmatter(list), { meta: { title: "月", tags: ["白", "青"] }, body: "" });
  const unfinished = "---\ntitle: 月\n:::unknown\n本文\n:::";
  assert.deepEqual(manuscript.parseFrontmatter(unfinished), { meta: {}, body: unfinished });
  assert.deepEqual(manuscript.validateManuscript(unfinished).errors.map(e => [e.code, e.line]),
    [["frontmatter", 1], ["unknown-block", 3]]);
});

test("fenceOpen and isFenceClose respect indentation, delimiter kind and length", () => {
  const { fenceOpen, isFenceClose } = manuscript;
  assert.equal(fenceOpen("   ~~~~js"), "~~~~");
  assert.equal(fenceOpen("    ~~~~"), null);
  assert.equal(fenceOpen("~~~text `例"), "~~~");
  assert.equal(fenceOpen("```js `例`"), null);
  for (const line of ["    ~~~~", "~~~", "````", "~~~~x", "本文"]) {
    assert.equal(isFenceClose(line, "~~~~"), false);
  }
  assert.equal(isFenceClose("  ~~~~~\t", "~~~~"), true);
});

test("readDirective preserves raw text and nested fences without relaxing closing diagnostics", () => {
  const { readDirective, validateManuscript } = manuscript;
  const body = [":::note", "内容", ":::", "", "~~~text", "::::", ":::info", "~~~", ""].join("\n");
  const raw = "::::details open '月 の 色'の見方\n" + body + "\n::::\n";
  assert.deepEqual(readDirective(raw + "続き\n"), {
    type: "directive", name: "details", args: "open '月 の 色'の見方", raw, body, fence: "::::", end: "::::", count: 9,
  });
  const valid = validateManuscript(front + raw + "続き\n");
  assert.deepEqual(valid.errors, []);
  assert.deepEqual(valid.components.map(c => [c.name, c.line, c.endLine]),
    [["details", 5, 15], ["note", 6, 8], ["text", 10, 13]]);
  assert.equal(readDirective(":::\n"), undefined);
  assert.equal(readDirective(":::Unknown\n説明\n:::"), undefined);
  assert.equal(readDirective(":::note\n月\n").body, "月\n");
  const uneven = ":::note\n月\n::::\n本文\n:::";
  assert.equal(readDirective(uneven).body, "月\n::::\n本文");
  const errors = validateManuscript(front + uneven).errors;
  assert.deepEqual(errors.map(e => [e.code, e.line]), [["closing-block", 7], ["closing-block", 9]]);
});

test("parseAttrs keeps quoted words, labels and flags and validation still reports bad assignments", () => {
  const args = 'open "春 夏"の記録 date="4月 1日" id=moon color=blue';
  const words = ["open", "春 夏", "の記録"];
  assert.deepEqual(manuscript.parseAttrs(args), {
    attrs: { date: "4月 1日", id: "moon", color: "blue" },
    words, label: "open 春 夏 の記録", flags: new Set(words),
  });
  assert.deepEqual(manuscript.parseAttrs(), { attrs: {}, words: [], label: "", flags: new Set() });
  const repeated = "date=朝 date='夕 方'";
  assert.deepEqual(manuscript.parseAttrs(repeated).attrs, { date: "夕 方" });
  const check = header => manuscript.validateManuscript(front + ":::" + header + "\n本文\n:::");
  assert.deepEqual(check('details open "春 夏"の記録').errors, []);
  assert.ok(check("decision " + repeated).errors.some(e => e.code === "duplicate-attribute" && e.line === 5));
  assert.ok(check('details "月"open').errors.some(e => e.code === "arguments" && e.line === 5));
});

const cli = fileURLToPath(new URL("../scripts/explanatory-html.mjs", import.meta.url));
const css = '<link rel="stylesheet" href="../../../design-system/ds.css">';
const js = '<script src="../../../design-system/ds.js"></script>';
const source = text => '<script type="text/markdown" id="ds-source">\n' + text + "\n</script>";

function checker(t) {
  const cwd = mkdtempSync(join(tmpdir(), "source-check-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  return (content, name = "guide.html") => {
    const file = join(cwd, name);
    writeFileSync(file, content);
    const { status, stdout, stderr, error } = spawnSync(process.execPath, [cli, "check", file], {
      cwd, encoding: "utf8", timeout: 10_000,
    });
    assert.ifError(error);
    assert.ok(readFileSync(file).equals(Buffer.from(content)));
    return { status, stdout, stderr };
  };
}

test("check selects the thin reader only for the exact stylesheet and script pair", t => {
  const check = checker(t);
  const page = source(front + ":term[<\\!--]");
  const term = html => {
    const { status, stdout, stderr } = check(html);
    assert.equal(status, 1);
    assert.equal(stdout, "");
    assert.match(stderr, /^原稿 5行目　用語「.*」.*glossary.*\n$/);
    return stderr.match(/用語「(.*)」/)[1];
  };
  assert.equal(term([css, page, js].join("\n")), "<\\!--");
  assert.equal(term(css.replace('rel="stylesheet"', "REL='stylesheet'") + page + js.replace("src=", "SRC = ")), "<\\!--");
  for (const html of [
    page + js, css + page, css.replace("stylesheet", "preload") + page + js,
    css + page + js.replace("ds.js", "ds.js?copy"), css.replace("../", "") + page + js,
    "<!-- " + css + " -->" + page + js, css + page + "<template>" + js + "</template>",
    source(front + ":term[<\\!--]\n\n~~~html\n" + css + "\n~~~") + js,
    css + page + js + '<script src="document-design.js"></script>',
    css + page + '<script id="ds-runtime">throw Error()</script>' + js,
  ]) assert.equal(term(html), "<!--");
});

test("thin pages check script order at the HTML line without running the extension", t => {
  const check = checker(t);
  const page = source(front + ":::leaf\n本文\n:::");
  const ext = '<script id="ds-extensions">throw Error("実行禁止"); DS.component("leaf", () => "");</script>';
  const html = parts => "\uFEFF" + parts.join("\n").replaceAll("\n", "\r\n");
  const ok = { status: 0, stdout: "OK\n", stderr: "" };
  assert.deepEqual(check(html([css, page, js, ext])), ok);
  for (const [parts, pattern] of [
    [[css, js, page, ext], /^HTML 2行目　.*ds-source.*後.*\n$/],
    [[css, page, ext, js], /^HTML 12行目　.*ds-extensions.*後.*\n$/],
    [[css, page, js.replace("src", "defer src"), ext], /^HTML 11行目　.*defer.*外.*\n$/],
    [[css, page, js.replace("src", "async src"), ext], /^HTML 11行目　.*async.*外.*\n$/],
  ]) {
    const result = check(html(parts));
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, pattern);
  }
  assert.deepEqual(check(html([js, page, ext])), ok);
});

test("a data script or non-CSS link cannot activate legacy decoding", t => {
  const check = checker(t);
  const page = source(front + ":term[<\\\\/script]");
  for (const html of [
    css + page + js.replace("src", 'type="text/plain" src'),
    css.replace("href", 'type="text/plain" href') + page + js,
  ]) {
    const result = check(html);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.ok(result.stderr.startsWith("原稿 5行目　用語「<\\/script」"), result.stderr);
  }
  const active = css.replace("href", 'type="text/css" href') + page + js.replace("src", 'type="text/javascript" src');
  assert.ok(check(active).stderr.startsWith("原稿 5行目　用語「<\\\\/script」"));
});

test("thin pages keep raw comment, script and diagram errors on the original manuscript rows", t => {
  const check = checker(t);
  const page = text => "\uFEFF" + [css, source("\n\n" + front + text), js].join("\n").replaceAll("\n", "\r\n");
  const safe = "~~~html\n<!\\-- <script> <\\/ScRiPt> -->\n~~~";
  assert.deepEqual(check(page(safe)), { status: 0, stdout: "OK\n", stderr: "" });
  for (const [body, pattern] of [
    ["<!-- 原稿の印 -->\n<!-- 説明 -->", /^原稿 7行目　.*<\\!--.*\n原稿 8行目　.*<\\!--.*\n$/],
    ["~~~html\n</script>\n~~~", /^原稿 8行目　.*<\\\/script.*\n$/],
    ["~~~puml\n@startuml\ntitle 月の記録\n!include example.puml\n@enduml\n~~~", /^原稿 10行目　.*include.*\n$/],
    ["\0", /^原稿 7行目　.*UTF-8.*\n$/],
  ]) {
    const result = check(page(body));
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, pattern);
  }
});

test("duplicate id messages include leading rows without shifting the returned locations", t => {
  const diagram = "~~~plantuml id=moon\n@startuml\n!include local.puml\n@enduml\n~~~";
  const text = front + diagram + "\n\n" + diagram;
  const original = manuscript.validateManuscript(text);
  const shifted = manuscript.validateManuscript(text, { lineOffset: 2 });
  assert.deepEqual(shifted.errors.map(e => [e.code, e.line]), [["duplicate-id", 11]]);
  assert.deepEqual(shifted.diagrams.map(d => [d.fenceLine, d.line, d.endLine]), [[5, 6, 9], [11, 12, 15]]);
  assert.deepEqual(shifted.components, original.components);
  assert.match(original.errors[0].message, /「moon」は5行目/);
  assert.match(shifted.errors[0].message, /「moon」は7行目/);

  const check = checker(t);
  const written = "\n\n" + text;
  const result = check(written, "guide.md");
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /^原稿 9行目　.*include.*\n原稿 13行目　.*「moon」は7行目.*\n原稿 15行目　.*include.*\n$/);
  assert.deepEqual(check(source(written)), result);
  assert.deepEqual(check((css + source(written) + js).replaceAll("\n", "\r\n")), result);
});

test("invalid bytes and NUL on a shared line belong to the correct side of each HTML boundary", t => {
  const check = checker(t);
  const prefix = "\uFEFF<!doctype html>\r\n" + css + "\r\n<!-- 月� -->";
  const open = '<script id="ds-source" type="text/markdown">';
  const text = front.replaceAll("\n", "\r\n") + "月🌙��";
  const beforeEnd = prefix + open + "\r\n\r\n\r\n" + text;
  const close = "</script>";
  assert.deepEqual(check(beforeEnd + close + js), { status: 0, stdout: "OK\n", stderr: "" });
  for (const [before, after, location] of [
    [prefix, open + text + close + js, "HTML 3行目"],
    [prefix + open, text + close + js, "原稿 1行目"],
    [beforeEnd, close + js, "原稿 7行目"],
    [beforeEnd + close, js, "HTML 10行目"],
  ]) {
    for (const bad of [Buffer.from([0xef, 0xbf]), Buffer.from([0])]) {
      const result = check(Buffer.concat([Buffer.from(before), bad, Buffer.from(after)]));
      assert.equal(result.status, 1);
      assert.equal(result.stdout, "");
      assert.ok(result.stderr.startsWith(location + "　"), result.stderr);
      assert.match(result.stderr, /UTF-8.*保存してください。\n$/);
    }
  }
});
