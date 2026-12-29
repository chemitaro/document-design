import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../scripts/explanatory-html.mjs", import.meta.url));
const ok = { status: 0, stdout: "OK\n", stderr: "" };
const draft = "---\ntitle: 観察\n---\n\n";

function workspace(t, flags = []) {
  const cwd = mkdtempSync(join(tmpdir(), "document-check-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  function run(...args) {
    const { status, stdout, stderr, error } = spawnSync(process.execPath, [...flags, cli, ...args], {
      cwd, encoding: "utf8", timeout: 10_000,
    });
    assert.ifError(error);
    return { status, stdout, stderr };
  }
  const write = (name, data) => writeFileSync(join(cwd, name), data);
  const read = name => readFileSync(join(cwd, name), "utf8");
  function check(name, data) {
    write(name, data);
    return run("check", name);
  }
  return { run, read, write, check };
}

test("check accepts Markdown and prints only OK", t => {
  const { check } = workspace(t);
  assert.deepEqual(check("note.md", draft + "## 朝\n\n:::tip\n観察する\n:::\n"), ok);
});

test("check reports each error and its fix at the manuscript line, including CRLF input", t => {
  const { check } = workspace(t);
  const bad = draft + ":::unknown\n見本\n:::\n\n:invalid[x]\n";
  const result = check("note.md", "\uFEFF" + bad.replaceAll("\n", "\r\n"));
  assert.deepEqual(result, {
    status: 1, stdout: "",
    stderr: "原稿 5行目　不明なブロック「unknown」です。 一覧のブロック名を使うか DS.component で登録してください。\n" +
      "原稿 9行目　不明な行内タグ「invalid」です。 一覧の行内タグ名を使うか DS.inline で登録してください。\n",
  });
});

test("command errors and unreadable files exit 2 without a manuscript diagnosis", t => {
  const { run, write } = workspace(t);
  assert.match(run("--help").stdout, /document-design check FILE\n/);
  write("note.md", draft);
  for (const args of [[], ["note.md", "extra"], ["--force", "note.md"], ["--inline"]]) {
    assert.deepEqual(run("check", ...args), {
      status: 2, stdout: "", stderr: "FAIL 使い方  document-design check FILE\n",
    });
  }
  const missing = run("check", "absent.md");
  assert.equal(missing.status, 2);
  assert.equal(missing.stdout, "");
  assert.match(missing.stderr, /^FAIL .*absent\.md.*\n$/);
});

test("check reads both wrap formats, preserves escaped examples and recognizes extensions without running them", t => {
  const { run, write, read } = workspace(t);
  const md = draft + [
    "```html", '<script id="ds-source" type="text/markdown">例</ScRiPt>',
    "<!-- <script>", "<\\/script>", "<\\!--", "```", "",
    ":::leaf", "本文", ":::", "", ":seed[実]", "",
  ].join("\n");
  const ext = [
    'throw new Error("must not run");',
    'DS.component("leaf", () => "</script>");',
    'DS.inline("seed", () => "実");',
  ].join("\n");
  write("draft.md", md);
  write("extra.js", ext);
  for (const flags of [[], ["--inline"]]) {
    assert.equal(run("wrap", "draft.md", "note.html", "--extensions", "extra.js", "--force", ...flags).status, 0);
    const before = read("note.html");
    assert.deepEqual(run("check", "note.html"), ok);
    assert.equal(read("note.html"), before);
    assert.equal(run("source", "note.html").stdout, md);
    assert.equal(run("upgrade", "note.html", "--check").status, 0);
  }
});

const source = md => '<script type="text/markdown" id="ds-source">\n' + md + '\n</script>';

test("HTML attributes, comments and literal text cannot change which manuscript is checked", t => {
  const { check } = workspace(t);
  const fake = source("別の例");
  const html = [
    "<!DOCTYPE html>", "<!-- " + fake + " -->",
    "<title>" + fake + "</title>", "<style>/* " + fake + " */</style>",
    "<p data-example='" + fake + "'></p>", "<textarea>" + fake + "</textarea>",
    "<template>" + fake + "</template>", "<noscript>" + fake + "</noscript>",
    "<script>throw Error('ignored')</script>",
    "<script data-id='ds-source' type='text/markdown'>別の例</script>",
    "<SCRIPT ID = 'ds-source'\n data-title='a > b' TYPE=text/markdown>",
    draft + ":::leaf\n緑\n:::", "</SCRIPT  >",
    '<script src="local.js"></script>', '<script data-x=">" id=ds-extensions>',
    'DS.component("leaf", () => "葉");', "</script>",
    "<!-- " + fake + " -->",
  ].join("\r\n");
  assert.deepEqual(check("legacy.HTM", "\uFEFF" + html), ok);
  assert.deepEqual(check("page", html), ok);
  const bad = draft + ":unknown[葉]";
  const expected = check("note.md", bad);
  assert.equal(expected.status, 1);
  assert.match(expected.stderr, /^原稿 5行目/);
  assert.deepEqual(check("legacy.html", html.replace(":::leaf\n緑\n:::", ":unknown[葉]")), expected);
  assert.deepEqual(check("one.html", "<script id=ds-source type=text/markdown>" + bad + "</script>"), expected);
});

function diagnostic(result, pattern) {
  assert.equal(result.status, 1, result.stderr);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, pattern);
}

test("HTML requires one unambiguous Markdown source and at most one local extension", t => {
  const { check } = workspace(t);
  const good = source(draft + "葉");
  const ext = "<script id=ds-extensions></script>";
  for (const [html, pattern] of [
    ["<body><!-- " + good + " --></body>", /^HTML 1行目　.*ds-source.*<script/],
    ["<body>\n" + good + "\n" + good, /^HTML 9行目　.*ds-source.*重複.*1つ/],
    ["<div id=ds-source></div>\n" + good, /^HTML 1行目　.*ds-source.*script/],
    [good.replace("text/markdown", "text/plain"), /^HTML 1行目　.*ds-source.*text\/markdown/],
    [good.replace("id=", "id=other id="), /^HTML 1行目　.*id.*重複/],
    [good.replace("id=", "src='a.md' id="), /^HTML 1行目　.*src.*直接/],
    [good + "\n" + ext + "\n" + ext, /^HTML 9行目　.*ds-extensions.*重複.*1つ/],
    [good + "\n<script id=ds-extensions src='extra.js'></script>", /^HTML 8行目　.*src.*直接/],
  ]) diagnostic(check("note.html", html), pattern);
});

test("a raw closing tag in prose or fenced code never silently truncates the source", t => {
  const { check } = workspace(t);
  for (const text of [
    "文中の `</script>` です。",
    "</sCRipt  >\n:invalid[葉]",
    "</script><script src='other.js'></script>",
    "</script/>\n後半",
    "</script data-x='>'>\n続き",
  ]) {
    diagnostic(check("cut.html", source(draft + text)), /^原稿 5行目　.*<\/script.*<\\\/script/);
  }
  diagnostic(check("cut.html", source(draft + "```html\n</script>\n```")), /^原稿 6行目　.*<\/script.*<\\\/script/);
  diagnostic(check("cut.html", source(draft + "葉\n<!-- <script> -->")), /^原稿 6行目　.*<\\!--/);
  const md = draft + "```html\n" + source(":::unknown") + "\n<!-- -->\n```";
  assert.deepEqual(check("examples.md", md), ok);
});

test("diagram issues and manuscript issues are reported together in source order", t => {
  const { check } = workspace(t);
  const bad = draft + [
    "```plantuml", "@startuml", "!include local.puml", "@enduml", "```", "",
    ":unknown[葉]", "", "```puml", "A -> B", "```",
  ].join("\n");
  const result = check("diagram.md", bad);
  diagnostic(result, /^原稿 7行目　.*include.*\n原稿 11行目　.*unknown.*\n原稿 14行目　.*@startuml.*\n$/);
  assert.deepEqual(check("diagram.html", source(bad)), result);
});

test("an unterminated block cannot absorb a following script or the rest of the page", t => {
  const { check } = workspace(t);
  const start = "<head>\n" + source(draft + "葉").replace("</script>", "");
  for (const tail of [
    "", "</head>", "<script src='document-design.js'></script>",
    "<script id=ds-extensions>DS.inline('leaf', () => '葉')</script>",
    "<script id='ds-runtime'>throw Error()</script>",
    source(draft + "2枚目"),
  ]) {
    diagnostic(check("unfinished.html", start + tail), /^HTML 2行目　.*ds-source.*<\/script>/);
  }
  diagnostic(check("extension.html", source(draft + "葉") + "\n<script id=ds-extensions>"),
    /^HTML 8行目　.*ds-extensions.*<\/script>/);
  diagnostic(check("unfinished.html", "<body>\n<script id='ds-source' type='text/markdown'"),
    /^HTML 2行目　.*開始タグ.*>/);
  diagnostic(check("unfinished.html", source(draft + "葉") + "\n<script id='ds-source'"),
    /^HTML 8行目　.*開始タグ.*>/);
});

test("invalid bytes and NUL are document errors with the line of the affected input", t => {
  const { check } = workspace(t);
  const corrupt = text => Buffer.concat([Buffer.from(text), Buffer.from([0xc3, 0x28])]);
  const md = (draft + "葉\n").replaceAll("\n", "\r\n");
  const bad = check("broken.md", corrupt(md));
  diagnostic(bad, /^原稿 6行目　.*UTF-8.*保存.*\n$/);
  const html = Buffer.concat([corrupt("<head>\r\n<script id=ds-source type=text/markdown>\r\n" + md),
    Buffer.from("\r\n</script>")]);
  assert.deepEqual(check("broken.html", html), bad);
  diagnostic(check("note.html", corrupt(source(draft + "水") + "\n")), /^HTML 8行目　.*UTF-8/);
  diagnostic(check("broken.md", draft + "\0"), /^原稿 5行目　.*UTF-8/);
  assert.deepEqual(check("text.md", draft + "置換文字の例 `�`"), ok);
  assert.deepEqual(check("text.md", corrupt(draft + "置換文字の例 `�`\n")), bad);
});

test("only a usable extension can declare a custom tag, without loading any script", t => {
  const { check } = workspace(t);
  const page = source(draft + ":::leaf\n緑\n:::");
  const loader = "<script src='./v1/document-design.js'></script>";
  const ext = '<script id="ds-extensions">DS.component("leaf", () => "葉");</script>';
  const plain = ext.replace("id=", "type='text/plain' id=");
  assert.deepEqual(check("local.html", page + loader + ext), ok);
  diagnostic(check("ignore.html", page + loader + ext.replace("ds-extensions", "other")), /原稿 5行目　.*leaf/);
  diagnostic(check("data.html", page + loader + plain), /HTML .*ds-extensions.*JavaScript/);
  diagnostic(check("order.html", loader + page + ext), /HTML .*ds-source.*後/);
  diagnostic(check("order.html", page + ext + loader), /HTML .*ds-extensions.*後/);
  diagnostic(check("timing.html", page + loader.replace("src", "defer src") + ext), /HTML .*defer.*外/);
  const inline = "<script id=ds-runtime>throw Error()</script>";
  assert.deepEqual(check("local.html", page + inline + ext), ok);
});

test("only the wrapper newline is outside the manuscript, even before blank lines and a BOM", t => {
  const { check, run } = workspace(t);
  const bad = draft + ":::unknown\n本文\n:::";
  for (const [prefix, line] of [["", 5], ["\n\n", 7], [" \t\n", 6], ["\uFEFF\n\n", 7]]) {
    const md = prefix + bad;
    const result = check("note.html", source(md));
    diagnostic(result, new RegExp("^原稿 " + line + "行目　.*unknown.*\\n$"));
    assert.equal(run("source", "note.html").stdout, md + "\n");
    assert.deepEqual(check("note.html", "\uFEFF" + source(md).replaceAll("\n", "\r\n")), result);
    assert.deepEqual(check("note.md", md), result);
  }
  diagnostic(check("note.html", source("\n\n---\ntitle:\n---\n葉")), /^原稿 4行目　.*title/);
  diagnostic(check("note.html", source("\n\n記録\n" + draft)), /^原稿 3行目　.*前置き/);
});

test("diagram, encoding and script diagnostics count the original blank lines once", t => {
  const { check } = workspace(t);
  const page = body => "\uFEFF" + source("\n\n" + draft + body).replaceAll("\n", "\r\n");
  diagnostic(check("note.html", page("```puml\n@startuml\n!include local.puml\n@enduml\n```")), /^原稿 9行目　.*include/);
  diagnostic(check("note.html", page("\0")), /^原稿 7行目　.*UTF-8/);
  diagnostic(check("note.html", page("<!--")), /^原稿 7行目　.*<\\!--/);
  diagnostic(check("note.html", page("</script>\n後半")), /^原稿 7行目　.*<\\\/script/);
});

test("an HTML example may quote an opening script, but its raw end still has a source line", t => {
  const { check } = workspace(t);
  const opening = '<script src="demo.js">';
  assert.deepEqual(check("quoted.html", source(draft + "開始は `" + opening + "` です。")), ok);
  const fence = draft + "```html\n" + opening;
  assert.deepEqual(check("fenced.html", source(fence + "\n```")), ok);
  diagnostic(check("cut.html", source(fence + "</script>\n```")), /^原稿 6行目　.*<\\\/script/);
});

test("diagnostics cannot send control sequences from an unknown tag to the terminal", t => {
  const { check } = workspace(t);
  const result = check("note.md", draft + ":::sample\x1b[31m\n観察\n:::");
  diagnostic(result, /^原稿 5行目　.*sample.*\n$/);
  assert.doesNotMatch(result.stderr, /\x1b/);
});

test("a real diagram prints only OK and an engine error keeps the original line", t => {
  const { check } = workspace(t);
  const diagram = draft + "```plantuml\n@startuml\nA -> B\n@enduml\n```";
  assert.deepEqual(check("figure.md", diagram), ok);
  const bad = "\n\n" + diagram.replace("@enduml", "invalid statement !!!\n@enduml");
  diagnostic(check("figure.html", source(bad)), /^原稿 10行目　.*PlantUML.*ください。\n$/);
});

test("without worker permission only a diagram needs the missing capability", t => {
  const { check } = workspace(t, ["--permission", "--allow-fs-read=*"]);
  assert.deepEqual(check("text.md", draft + "記録"), ok);
  const result = check("figure.md", draft + "```puml\n@startuml\nA -> B\n@enduml\n```");
  assert.equal(result.status, 2);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /^原稿 6行目　.*PlantUML.*実行環境.*\n$/);
});
