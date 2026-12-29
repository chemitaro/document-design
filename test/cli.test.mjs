import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { assembleRuntime } from "../scripts/browser-parts.mjs";

const cli = fileURLToPath(new URL("../scripts/explanatory-html.mjs", import.meta.url));
const currentVersion = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;
const previousVersions = ["1.0.0", "1.1.0", "1.1.1"];
const releaseScript = version => readFileSync(new URL(`../docs/v${version}/document-design.js`, import.meta.url), "utf8");

function workspace(t) {
  const cwd = mkdtempSync(join(tmpdir(), "document-design-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  return {
    write: (name, text) => writeFileSync(join(cwd, name), text),
    read: name => readFileSync(join(cwd, name), "utf8"),
    run(args, expected = 0) {
      const { status, stdout, stderr } = spawnSync(process.execPath, [cli, ...args], {
        cwd, encoding: "utf8", timeout: 10_000,
      });
      assert.equal(status, expected, stderr || stdout);
      return { stdout, stderr };
    },
  };
}

test("inline wrap produces a single v3 document and source recovers the draft", t => {
  const { write, read, run } = workspace(t);
  const text = "---\ntitle: 水と光 & 土\n---\n\n## 観察\n\n記号 `</script>` を含む例。\n";
  write("draft.md", text);
  run(["wrap", "draft.md", "result.html", "--inline"]);
  const html = read("result.html");
  assert.ok(html.includes('<html lang="ja" data-plantuml-contract="3"'));
  assert.ok(html.includes("<title>水と光 &amp; 土</title>"));
  for (const id of ["ds-source", "ds-preflight", "ds-style", "ds-vendor-marked", "ds-runtime"]) {
    assert.equal(html.split("\n").filter(line => /^<(script|style) /.test(line) && line.includes(`id="${id}"`)).length, 1, id);
  }
  assert.ok(html.includes("marked v18.0.14"));
  const source = readFileSync(new URL("../assets/design-system/ds.js", import.meta.url), "utf8");
  const expected = assembleRuntime(source).trimEnd().replace(/<\/script/gi, "<\\/script");
  assert.ok(html.includes('<script id="ds-runtime">\n' + expected + '\n</script>'));
  assert.ok(html.includes('"https://unpkg.com/@plantuml/core@1.2026.6"'));
  for (const file of ["viz-global.js", "plantuml.js"]) assert.ok(html.includes("/" + file));
  assert.ok(html.includes("https://unpkg.com/@highlightjs/cdn-assets@11.11.1/highlight.min.js"));
  assert.ok(html.includes("https://fonts.googleapis.com/css2?family=BIZ+UDPGothic:wght@400;700&display=swap"));
  assert.equal(run(["source", "result.html"]).stdout, text);
  run(["wrap", "draft.md", "result.html"], 2);
  assert.equal(read("result.html"), html);
});

test("new keeps notices in the one-file output without executing their text", t => {
  const { read, run } = workspace(t);
  run(["new", "guide.html", "--title", "観察の記録", "--inline"]);
  const html = read("guide.html");
  assert.ok(html.includes("<title>観察の記録</title>"));
  const notice = /<script type="text\/plain" id="ds-licenses">\n([\s\S]*?)\n<\/script>/.exec(html)?.[1];
  assert.ok(notice);
  for (const path of ["LICENSE", "THIRD_PARTY_NOTICES.md", "assets/design-system/vendor/marked.LICENSE.md"]) {
    const original = readFileSync(new URL("../" + path, import.meta.url), "utf8");
    assert.ok(notice.includes(original.trimEnd()), path);
  }
  assert.ok(notice.includes("Copyright (c) 2026 chemitaro"));
  assert.ok(notice.includes("Neither the name"));
  for (const name of ["Lucide", "Feather", "Tabler", "Heroicons"]) assert.ok(notice.includes(name));
  assert.equal(html.includes("sourceMappingURL"), false);
  run(["upgrade", "guide.html", "--check"]);
});

test("the package exposes one command with a discoverable release and validator", t => {
  const { run } = workspace(t);
  assert.equal(run(["--version"]).stdout, "document-design 1.2.0\n");
  assert.match(run(["--help"]).stdout, /document-design validate/);
  assert.match(run(["validate", "--help"]).stdout, /--timeout-seconds/);
  assert.match(run(["validate", "absent.html"], 1).stderr, /absent\.html/);
  assert.match(run(["wrap"], 2).stderr, /Markdown/);
});

test("editing and upgrading preserve independent extensions and the selected source", t => {
  const { run, write, read } = workspace(t);
  const ext = 'DS.component("leaf", () => "<em>葉</em>");';
  write("extra.js", ext);
  write("input.md", "---\ntitle: 観察表\n---\n\n## 今週\n");
  run(["wrap", "input.md", "note.html", "--extensions", "extra.js", "--inline"]);
  const expected = "---\ntitle: Growth\nlang: en\n---\n\n## Today\n";
  write("next.md", expected);
  const drift = read("note.html").replace('id="ds-style">', 'id="ds-style">\n/* previous */');
  write("note.html", drift);
  run(["set-source", "note.html", "next.md"]);
  const edited = read("note.html");
  assert.ok(edited.includes('<html lang="en"'));
  assert.ok(edited.includes("<title>Growth</title>"));
  assert.ok(edited.includes("/* previous */"));
  run(["upgrade", "note.html", "--check"], 3);
  assert.equal(read("note.html"), edited);
  run(["upgrade", "note.html"]);
  assert.ok(!read("note.html").includes("/* previous */"));
  assert.ok(read("note.html").includes(ext));
  assert.equal(run(["source", "note.html"]).stdout, expected);
  run(["upgrade", "note.html", "--check"]);
  run(["wrap", "input.md", "note.html", "--force"]);
  assert.ok(!read("note.html").includes(ext));
});

test("the validator rejects a remote include before launching the browser", t => {
  const { run, write } = workspace(t);
  write("bad.md", [
    "---", "title: 図の検査", "---", "## 図",
    "```plantuml", "@startuml", "!include https://example.invalid/style",
    "@enduml", "```",
  ].join("\n"));
  run(["wrap", "bad.md", "bad.html"]);
  const result = run(["validate", "bad.html", "--chrome", "absent-browser"], 1);
  assert.match(result.stderr, /remote include\/import is not allowed/);
});

const published = "https://chemitaro.github.io/document-design/v1/document-design.js";

test("new and wrap use one script by default and always expose a text fallback", t => {
  const { run, write, read } = workspace(t);
  const markdown = "---\ntitle: 観察\n---\n\n:::tip\n記録\n:::\n";
  write("draft.md", markdown);
  run(["new", "a.html", "--title", "観察"]);
  run(["wrap", "draft.md", "b.html"]);
  for (const file of ["a.html", "b.html"]) {
    const html = read(file);
    assert.ok(Buffer.byteLength(html) < 10000);
    assert.equal(html.split(published).length, 2);
    const positions = ["ds-fallback-style", '<p id="ds-fallback">', '<script type="text/markdown" id="ds-source">', published].map(s => html.indexOf(s));
    assert.ok(positions.every((at, i) => at > (positions[i - 1] ?? -1)));
    assert.doesNotMatch(html, /id="ds-(?:vendor-marked|runtime|style)"|integrity=/);
    run(["upgrade", file, "--check"]);
  }
  assert.equal(run(["source", "b.html"]).stdout, markdown);
});

test("editing an import preserves its extensions and raw text, upgrade never externalizes an inline page", t => {
  const { run, write, read } = workspace(t);
  const body = "`</ScRiPt>` `<\\/script>` `<!-- <script>` $& $1";
  const original = "---\ntitle: A\n---\n\n" + body + "\n";
  const updated = original.replace("title: A", "title: B & C\nlang: en");
  const extension = 'DS.component("leaf", () => "<b>Leaf</b>");';
  write("a.md", original);
  write("b.md", updated);
  write("part.js", extension);
  for (const inline of [false, true]) {
    const page = inline ? "inline.html" : "small.html";
    run(["wrap", "a.md", page, "--extensions", "part.js", ...(inline ? ["--inline"] : [])]);
    assert.equal(run(["source", page]).stdout, original);
    assert.doesNotMatch(read(page), /<!-- <script>|<\/ScRiPt>/);
    run(["set-source", page, "b.md"]);
    const edited = read(page);
    assert.ok(edited.includes("<title>B &amp; C</title>"));
    assert.ok(edited.includes('<html lang="en"'));
    assert.equal(edited.includes(published), !inline);
    assert.equal(run(["source", page]).stdout, updated);
    run(["upgrade", page, "--check"]);
    write(page, edited.replace("</body>", "<!-- drift -->\n</body>"));
    run(["upgrade", page, "--check"], 3);
    run(["upgrade", page]);
    assert.equal(read(page), edited);
    assert.ok(edited.includes(extension));
    run(["upgrade", page, "--inline"]);
    assert.ok(read(page).includes('id="ds-runtime"'));
    assert.equal(run(["source", page]).stdout, updated);
    run(["upgrade", page, "--check"]);
    assert.ok(!read(page).includes(published));
  }
});

test("validation distinguishes supported imports, missing fallback and incomplete inline blocks", t => {
  const { run, write, read } = workspace(t);
  const inspect = () => run(["validate", "page.html", "--chrome", "missing-browser"], 1);
  run(["new", "page.html"]);
  const html = read("page.html");
  assert.match(inspect().stderr, /Chrome, Chromium, or Edge was not found/);
  write("page.html", html.replace(published, "https://example.invalid/file.js"));
  assert.match(inspect().stderr, /script URL/);
  run(["upgrade", "page.html"], 2);
  write("page.html", html.replace('id="ds-fallback"', 'id="other"'));
  assert.match(inspect().stderr, /ds-fallback/);
  run(["new", "page.html", "--inline", "--force"]);
  write("page.html", read("page.html").replace('id="ds-vendor-marked"', 'id="other"'));
  assert.match(inspect().stderr, /ds-vendor-marked/);
});

test("fixed imports survive edits and a bad integrity value is rejected before launch", t => {
  const { run, write, read } = workspace(t);
  const sample = readFileSync(new URL("../examples/browser.html", import.meta.url), "utf8");
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  const fixed = readme.match(/<script src="[^"]+" integrity="sha384-[^"]+" crossorigin="anonymous"><\/script>/g);
  assert.equal(fixed.length, 2);
  const previous = previousVersions.flatMap(version => {
    const pin = "sha384-" + createHash("sha384").update(releaseScript(version)).digest("base64");
    return fixed.map(tag => tag.replaceAll("v" + currentVersion, "v" + version).replace(/sha384-[^"]+/, pin));
  });
  assert.equal(new Set([...fixed, ...previous]).size, 8);
  for (const tag of [...fixed, ...previous]) {
    const pinned = sample.replace(`<script src="${published}"></script>`, tag);
    write("fixed.html", pinned);
    run(["upgrade", "fixed.html", "--check"]);
    write("edit.md", "---\ntitle: 変更\n---\n\n変更点\n");
    run(["set-source", "fixed.html", "edit.md"]);
    run(["upgrade", "fixed.html", "--check"]);
    assert.ok(read("fixed.html").includes(tag));
    const ext = '<script id="ds-extensions">\nDS.component("leaf", () => "葉");\n</script>';
    write("fixed.html", read("fixed.html").replace("</body>", ext + "\n<!-- drift -->\n</body>"));
    run(["upgrade", "fixed.html"]);
    assert.ok(read("fixed.html").includes(ext) && read("fixed.html").includes(tag));
    assert.equal(run(["source", "fixed.html"]).stdout, read("edit.md"));
    write("fixed.html", pinned.replace("sha384-", "sha384-0"));
    assert.match(run(["validate", "fixed.html", "--chrome", "missing-browser"], 1).stderr, /integrity/);
    run(["upgrade", "fixed.html"], 2);
  }
});

test("writes leave unsupported, mixed and ambiguous documents byte-for-byte unchanged", t => {
  const { run, write, read } = workspace(t);
  write("old.md", "---\ntitle: 朝\n---\n\n`<\\!--`\n");
  write("next.md", "---\ntitle: 夕\n---\n\n別の文\n");
  for (const inline of [false, true]) {
    run(["wrap", "old.md", "sample.html", "--force", ...(inline ? ["--inline"] : [])]);
    const html = read("sample.html");
    const src = '<script type="text/markdown" id="ds-source">';
    const loader = `<script src="${published}"></script>`;
    const ext = '<script id="ds-extensions">\n// 例\n</script>\n';
    const variants = [
      html.replace(src, '<script type="text/markdown" id="missing">'),
      html.replace(src, '<script id="ds-source" type="text/markdown">\n別\n</script>\n' + src),
      html.replace("</body>", ext + ext + "</body>"),
      html.replace("</body>", '<i id="ds-source"></i></body>'),
      html.replace("</body>", '<script src="https://example.invalid/other.js"></script></body>'),
      ...inline ? [
        html.replace('id="ds-runtime"', 'id="missing"'),
        html.replace('id="ds-runtime"', 'id="ds-runtime" type="text/plain"'),
        html.replace("</body>", '<p id="ds-fallback">本文</p></body>'),
        html.replace('<script id="ds-runtime">', '<script id="ds-runtime">\n/* 変更 */'),
        html.replace("</body>", '<script id="ds-runtime">\n// 別\n</script></body>'),
        html.replace("</body>", loader + "</body>"),
        html.replace('id="ds-licenses"', 'id="missing"'),
      ] : [
        html.replace(loader, ""),
        html.replace(loader, '<!-- ' + loader + ' --><script id="import">\n// 例\n</script>'),
        html.replace(loader, loader.replace("></script>", ' integrity="sha384-0"></script>')),
        html.replace(loader, loader + loader),
        html.replace(published, "https://example.invalid/document-design.js"),
        html.replace(loader, '<script id="ds-runtime">\n// 別\n</script>' + loader),
      ]
    ];
    for (const broken of variants) {
      assert.notEqual(html, broken);
      write("broken.html", broken);
      for (const args of [["set-source", "broken.html", "next.md"], ["upgrade", "broken.html"]]) {
        const { stderr } = run(args, 2);
        assert.match(stderr, /退避.*原稿/);
        assert.ok(read("broken.html") === broken, args[0]);
      }
    }
  }
});

test("published and current inline documents retain CRLF, source and extensions across writes", t => {
  const { run, write, read } = workspace(t);
  const draft = "---\ntitle: 朝\n---\n\n`<\\!--` と `</ScRiPt>` $& $1\n";
  const ext = 'DS.component("leaf", () => "<b>葉</b>");';
  write("draft.md", draft);
  write("ext.js", ext);
  run(["wrap", "draft.md", "new.html", "--extensions", "ext.js", "--inline"]);
  const current = read("new.html");
  for (const version of [...previousVersions, currentVersion]) {
    const runtime = version === currentVersion ? null : releaseScript(version)
      .split("\nruntime() {\n")[1].split("\n}\n});\n")[0].replace(/<\/script/gi, "<\\/script");
    const input = runtime === null ? current : current
      .replace(`data-ds-version="${currentVersion}"`, `data-ds-version="${version}"`)
      .replace(/(<script id="ds-runtime">\n)[\s\S]*?(\n<\/script>)/, (_, a, b) => a + runtime + b);
    write("page.html", input.replaceAll("\n", "\r\n"));
    run(["set-source", "page.html", "draft.md"]);
    assert.ok(read("page.html").replaceAll("\r\n", "\n") === input);
    assert.ok(read("page.html").includes(`data-ds-version="${version}"`));
    run(["upgrade", "page.html"]);
    const output = read("page.html");
    assert.doesNotMatch(output, /(?<!\r)\n/);
    assert.ok(output.replaceAll("\r\n", "\n") === current && output.includes(ext));
  }
});

test("writes preserve line endings inside embedded extensions and accept CRLF replacement drafts", t => {
  const { run, write, read } = workspace(t);
  const extension = 'DS.component("leaf", () => {\r\n  return "<b>葉</b>";\r\n});';
  const draft = "---\ntitle: 葉\n---\n\n本文\n";
  const replacement = "---\r\ntitle: 秋\r\nlang: ja\r\n---\r\n\r\n次の文\r\nもう一行\r\n";
  write("leaf.js", extension);
  write("draft.md", draft);
  write("next.md", replacement);
  run(["wrap", "draft.md", "doc.html", "--extensions", "leaf.js"]);
  const check = () => assert.ok(read("doc.html").includes(extension));
  check();
  run(["set-source", "doc.html", "draft.md"]);
  check();
  run(["set-source", "doc.html", "next.md"]);
  check();
  assert.ok(read("doc.html").includes("<title>秋</title>"));
  const source = run(["source", "doc.html"]).stdout;
  assert.equal(source.replaceAll("\r\n", "\n"), replacement.replaceAll("\r\n", "\n"));
  run(["upgrade", "doc.html", "--inline"]);
  check();
  assert.equal(run(["source", "doc.html"]).stdout, source);
  run(["upgrade", "doc.html", "--check"]);
});
