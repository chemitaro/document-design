#!/usr/bin/env node
// 説明資料（契約v3）を作成・更新する。本文は <script type="text/markdown" id="ds-source"> に入れ、
// デザインシステム（CSS・JavaScript・marked）を同じHTMLに同梱する。

import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const packageDirectory = join(dirname(fileURLToPath(import.meta.url)), "..");
const designDirectory = join(packageDirectory, "assets", "design-system");
const FONT_URL = "https://fonts.googleapis.com/css2?family=BIZ+UDPGothic:wght@400;700&display=swap";
const SOURCE_PATTERN = /<script type="text\/markdown" id="ds-source">\n([\s\S]*?)\n<\/script>/;
const EXTENSIONS_PATTERN = /<script id="ds-extensions">\n([\s\S]*?)\n<\/script>/;
const VERSION_PATTERN = /data-ds-version="([^"]+)"/;

class UsageError extends Error {}

const USAGE = `Usage:
  document-design new OUTPUT.html [--title TITLE] [--force]
  document-design wrap INPUT.md OUTPUT.html [--extensions FILE.js] [--force]
  document-design upgrade FILE.html [--check]
  document-design source FILE.html
  document-design set-source FILE.html INPUT.md
  document-design validate FILE.html [--chrome PATH] [--timeout-seconds N]
  document-design --version
`;

// HTMLの<script>の中で文書が途切れないように、"</script" を "<\\/script" にする（実行時に戻す）
const guardScript = text => text.replace(/<\/script/gi, "<\\/script");
const unguardScript = text => text.replace(/<\\\/script/gi, "</script");
const escapeHtml = text => text.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const frontmatterTitle = markdown => /^---\n[\s\S]*?^title:\s*(.+?)\s*$/m.exec(markdown)?.[1]?.replace(/^["']|["']$/g, "") ?? null;
const frontmatterLang = markdown => /^---\n[\s\S]*?^lang:\s*([A-Za-z0-9-]+)\s*$/m.exec(markdown)?.[1] ?? "ja";

const PREFLIGHT = `(function(){var d=document.documentElement;try{var t=new URLSearchParams(location.search).get("theme")||localStorage.getItem("ds:theme")||"auto";var dark=t==="dark"||(t!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches);d.setAttribute("data-theme",dark?"dark":"light");var f=localStorage.getItem("ds:fontsize");if(f==="large")d.style.setProperty("--ds-body-size","18px");else if(f==="xlarge")d.style.setProperty("--ds-body-size","20px");}catch(e){d.setAttribute("data-theme","light");}})();`;

async function loadDesignSystem() {
  const [css, runtime, marked, license, notices, markedLicense] = await Promise.all([
    readFile(join(designDirectory, "ds.css"), "utf8"),
    readFile(join(designDirectory, "ds.js"), "utf8"),
    readFile(join(designDirectory, "vendor", "marked.umd.js"), "utf8"),
    readFile(join(packageDirectory, "LICENSE"), "utf8"),
    readFile(join(packageDirectory, "THIRD_PARTY_NOTICES.md"), "utf8"),
    readFile(join(designDirectory, "vendor", "marked.LICENSE.md"), "utf8")
  ]);
  const version = /const VERSION = "([^"]+)"/.exec(runtime)?.[1];
  if (!version) throw new Error("assets/design-system/ds.js に VERSION がありません");
  const licenses = [license, notices, markedLicense].join("\n");
  return { css, runtime, marked, version, licenses };
}

function renderDocument({ markdown, extensions = "", design }) {
  const title = frontmatterTitle(markdown) ?? "説明資料";
  const lang = frontmatterLang(markdown);
  return `<!doctype html>
<html lang="${escapeHtml(lang)}" data-plantuml-contract="3" data-ds-version="${design.version}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<title>${escapeHtml(title)}</title>
<!-- ▼ 説明資料の本文（Markdown）。編集するのはこのブロックだけです。 -->
<script type="text/markdown" id="ds-source">
${guardScript(markdown.replace(/\s+$/, ""))}
</script>
<!-- ▲ ここから下はデザインシステムです。編集せず、document-design upgrade で更新します。 -->
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="${FONT_URL}">
<script id="ds-preflight">${PREFLIGHT}</script>
<style id="ds-style">
${design.css.replace(/\s+$/, "")}
</style>
</head>
<body>
<noscript><p style="padding:24px">この資料の表示にはJavaScriptが必要です。</p></noscript>
<script type="text/plain" id="ds-licenses">
${guardScript(design.licenses.trimEnd())}
</script>
<script id="ds-vendor-marked">
${guardScript(design.marked.replace(/\s+$/, ""))}
</script>
<script id="ds-runtime">
${guardScript(design.runtime.replace(/\s+$/, ""))}
</script>
${extensions.trim() ? `<!-- この資料だけで使う独自の部品。upgrade しても残ります。 -->
<script id="ds-extensions">
${guardScript(extensions.replace(/\s+$/, ""))}
</script>
` : ""}</body>
</html>
`;
}

function readSource(html, file) {
  const match = SOURCE_PATTERN.exec(html);
  if (!match) throw new UsageError(`${file} は契約v3の説明資料ではありません（ds-source がありません）`);
  return unguardScript(match[1]);
}

// 既存のファイルは --force がない限り上書きしない
async function writeNewFile(path, content, force) {
  try {
    await writeFile(path, content, { encoding: "utf8", flag: force ? "w" : "wx" });
  } catch (error) {
    if (error.code === "EEXIST") throw new UsageError(`${path} はすでに存在します。上書きする場合は --force を付けてください`);
    throw error;
  }
}

const readExtensions = html => {
  const match = EXTENSIONS_PATTERN.exec(html);
  return match ? unguardScript(match[1]) : "";
};

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

async function commandNew(args) {
  const output = args.positional[0];
  if (!output) throw new UsageError("出力先のHTMLファイルを指定してください");
  let markdown = await readFile(join(packageDirectory, "assets", "document-skeleton.md"), "utf8");
  if (args.options.title) markdown = markdown.replace(/^title: .*$/m, `title: ${args.options.title}`);
  markdown = markdown.replace(/^updated: .*$/m, `updated: ${today()}`);
  await writeNewFile(output, renderDocument({ markdown, design: await loadDesignSystem() }), args.options.force);
  process.stdout.write(`created ${output}\n`);
}

async function commandWrap(args) {
  const [input, output] = args.positional;
  if (!input || !output) throw new UsageError("Markdownファイルと出力先のHTMLファイルを指定してください");
  const markdown = await readFile(input, "utf8");
  if (!frontmatterTitle(markdown)) throw new UsageError(`${input} の先頭に、title を含む frontmatter（---）を書いてください`);
  const extensions = args.options.extensions ? await readFile(args.options.extensions, "utf8") : "";
  await writeNewFile(output, renderDocument({ markdown, extensions, design: await loadDesignSystem() }), args.options.force);
  process.stdout.write(`created ${output}\n`);
}

// デザインシステムだけを最新版に入れ替える。本文と独自の部品は残す
async function commandUpgrade(args) {
  const file = args.positional[0];
  if (!file) throw new UsageError("説明資料のHTMLファイルを指定してください");
  const html = await readFile(file, "utf8");
  const design = await loadDesignSystem();
  const next = renderDocument({ markdown: readSource(html, file), extensions: readExtensions(html), design });
  const before = VERSION_PATTERN.exec(html)?.[1] ?? "不明";
  if (next === html) {
    process.stdout.write(`up to date ${file}（デザインシステム ${design.version}）\n`);
    return;
  }
  if (args.options.check) {
    process.stdout.write(`outdated ${file}（${before} → ${design.version}）。upgrade で更新してください\n`);
    process.exitCode = 3;
    return;
  }
  await writeFile(file, next, "utf8");
  process.stdout.write(`upgraded ${file}（${before} → ${design.version}）\n`);
}

async function commandSource(args) {
  const file = args.positional[0];
  if (!file) throw new UsageError("説明資料のHTMLファイルを指定してください");
  process.stdout.write(`${readSource(await readFile(file, "utf8"), file)}\n`);
}

function parseArgs(argv) {
  const positional = [];
  const options = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--title") options.title = argv[++i];
    else if (a === "--force") options.force = true;
    else if (a === "--check") options.check = true;
    else if (a === "--extensions") options.extensions = argv[++i];
    else if (a.startsWith("--")) throw new UsageError(`不明なオプションです: ${a}`);
    else positional.push(a);
  }
  return { positional, options };
}

// 本文と <title> だけを置き換える。デザインシステムの版は変えない
async function commandSetSource(args) {
  const [file, input] = args.positional;
  if (!file || !input) throw new UsageError("説明資料のHTMLファイルと、Markdownファイルを指定してください");
  const html = await readFile(file, "utf8");
  readSource(html, file);
  const markdown = await readFile(input, "utf8");
  const title = frontmatterTitle(markdown);
  if (!title) throw new UsageError(`${input} の先頭に、title を含む frontmatter（---）を書いてください`);
  const lang = frontmatterLang(markdown);
  const next = html
    .replace(/<html lang="[^"]*"/, () => `<html lang="${escapeHtml(lang)}"`)
    .replace(SOURCE_PATTERN, () => `<script type="text/markdown" id="ds-source">\n${guardScript(markdown.replace(/\s+$/, ""))}\n</script>`)
    .replace(/<title>[\s\S]*?<\/title>/, () => `<title>${escapeHtml(title)}</title>`);
  await writeFile(file, next, "utf8");
  process.stdout.write(`updated ${file}\n`);
}

const COMMANDS = { new: commandNew, wrap: commandWrap, upgrade: commandUpgrade, source: commandSource, "set-source": commandSetSource };

async function main() {
  const [name, ...rest] = process.argv.slice(2);
  if (name === "--version") {
    const { version } = JSON.parse(await readFile(join(packageDirectory, "package.json"), "utf8"));
    process.stdout.write(`document-design ${version}\n`);
    return;
  }
  if (name === "validate") {
    const { validate } = await import("./validate-plantuml-html.mjs");
    return validate(rest);
  }
  if (!Object.hasOwn(COMMANDS, name)) {
    process.stdout.write(USAGE);
    process.exitCode = !name || name === "--help" || name === "-h" ? 0 : 2;
    return;
  }
  await COMMANDS[name](parseArgs(rest));
}

main().catch(error => {
  process.stderr.write(`FAIL ${error.message}\n`);
  process.exitCode = error instanceof UsageError ? 2 : 1;
});
