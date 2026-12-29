import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../scripts/explanatory-html.mjs", import.meta.url));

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

test("wrap produces a single v3 document and source recovers the draft", t => {
  const { write, read, run } = workspace(t);
  const text = "---\ntitle: 水と光 & 土\n---\n\n## 観察\n\n記号 `</script>` を含む例。\n";
  write("draft.md", text);
  run(["wrap", "draft.md", "result.html"]);
  const html = read("result.html");
  assert.ok(html.includes('<html lang="ja" data-plantuml-contract="3"'));
  assert.ok(html.includes("<title>水と光 &amp; 土</title>"));
  for (const id of ["ds-source", "ds-preflight", "ds-style", "ds-vendor-marked", "ds-runtime"]) {
    assert.equal(html.split("\n").filter(line => /^<(script|style) /.test(line) && line.includes(`id="${id}"`)).length, 1, id);
  }
  assert.ok(html.includes("marked v18.0.14"));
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
  run(["new", "guide.html", "--title", "観察の記録"]);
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
  assert.match(run(["--version"]).stdout, /^document-design 1\.0\.0\n$/);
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
  run(["wrap", "input.md", "note.html", "--extensions", "extra.js"]);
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
