import assert from "node:assert/strict";
import { test } from "node:test";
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
