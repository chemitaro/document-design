#!/usr/bin/env node
// 説明資料（契約v3）を作成・更新する。本文は <script type="text/markdown" id="ds-source"> に入れ、
// 既定は公開スクリプトを読み込み、--inline で主要部品をすべて内包する。

import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { FALLBACK_NOTICE, FALLBACK_STYLE, FONT_URL, PREFLIGHT, SCRIPT_TAG, decodeSource, renderSource, renderer } from "./browser-parts.mjs";

const packageDirectory = join(dirname(fileURLToPath(import.meta.url)), "..");
const designDirectory = join(packageDirectory, "assets", "design-system");
const SOURCE_PATTERN = /<script type="text\/markdown" id="ds-source">\n([\s\S]*?)\n<\/script>/;
const EXTENSIONS_PATTERN = /<script id="ds-extensions">\n([\s\S]*?)\n<\/script>/;
const VERSION_PATTERN = /data-ds-version="([^"]+)"/;

class UsageError extends Error {}

const USAGE = `Usage:
  document-design new OUTPUT.html [--title TITLE] [--inline] [--force]
  document-design wrap INPUT.md OUTPUT.html [--extensions FILE.js] [--inline] [--force]
  document-design upgrade FILE.html [--inline] [--check]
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

async function renderDocument({ markdown, extensions = "", inline = false, loader = SCRIPT_TAG }) {
  const title = frontmatterTitle(markdown) ?? "説明資料";
  const lang = frontmatterLang(markdown);
  const design = inline ? await loadDesignSystem() : null;
  const header = `<!doctype html>
<html lang="${escapeHtml(lang)}" data-plantuml-contract="3"${inline ? ` data-ds-version="${design.version}"` : ""}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<title>${escapeHtml(title)}</title>`;
  const extra = extensions.trim() ? `<!-- この資料だけで使う独自の部品。upgrade しても残ります。 -->
<script id="ds-extensions">
${guardScript(extensions.trimEnd())}
</script>
` : "";
  if (!inline) {
    return `${header}
${FALLBACK_STYLE}
</head>
<body>
${FALLBACK_NOTICE}
${renderSource(markdown)}
${loader}
${extra}</body>
</html>
`;
  }
  return `${header}
<!-- ▼ 説明資料の本文（Markdown）。編集するのはこのブロックだけです。 -->
${renderSource(markdown)}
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
${extra}</body>
</html>
`;
}

function readSource(html, file) {
  const match = SOURCE_PATTERN.exec(html);
  if (!match) throw new UsageError(`${file} は契約v3の説明資料ではありません（ds-source がありません）`);
  return decodeSource(match[1]);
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
  if (args.options.title) markdown = markdown.replace(/^title: .*$/m, () => `title: ${args.options.title}`);
  markdown = markdown.replace(/^updated: .*$/m, `updated: ${today()}`);
  await writeNewFile(output, await renderDocument({ markdown, inline: args.options.inline }), args.options.force);
  process.stdout.write(`created ${output}\n`);
}

async function commandWrap(args) {
  const [input, output] = args.positional;
  if (!input || !output) throw new UsageError("Markdownファイルと出力先のHTMLファイルを指定してください");
  const markdown = await readFile(input, "utf8");
  if (!frontmatterTitle(markdown)) throw new UsageError(`${input} の先頭に、title を含む frontmatter（---）を書いてください`);
  const extensions = args.options.extensions ? await readFile(args.options.extensions, "utf8") : "";
  await writeNewFile(output, await renderDocument({ markdown, extensions, inline: args.options.inline }), args.options.force);
  process.stdout.write(`created ${output}\n`);
}

// デザインシステムだけを最新版に入れ替える。本文と独自の部品は残す
async function commandUpgrade(args) {
  const file = args.positional[0];
  if (!file) throw new UsageError("説明資料のHTMLファイルを指定してください");
  const html = await readFile(file, "utf8");
  const markdown = readSource(html, file);
  const current = renderer(html);
  if (current.error) throw new UsageError(current.error);
  const inline = args.options.inline || !current.loader;
  const next = await renderDocument({ markdown, extensions: readExtensions(html), inline, loader: current.loader });
  const before = VERSION_PATTERN.exec(html)?.[1] ?? "配信版";
  const after = VERSION_PATTERN.exec(next)?.[1] ?? "配信版";
  if (next === html) {
    process.stdout.write(`up to date ${file}（デザインシステム ${after}）\n`);
    return;
  }
  if (args.options.check) {
    process.stdout.write(`outdated ${file}（${before} → ${after}）。upgrade で更新してください\n`);
    process.exitCode = 3;
    return;
  }
  await writeFile(file, next, "utf8");
  process.stdout.write(`upgraded ${file}（${before} → ${after}）\n`);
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
    else if (a === "--inline") options.inline = true;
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
    .replace(SOURCE_PATTERN, () => renderSource(markdown))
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
