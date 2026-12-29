#!/usr/bin/env node
// 説明資料（契約v3）を作成・更新する。本文は <script type="text/markdown" id="ds-source"> に入れ、
// 既定は公開スクリプトを読み込み、--inline で主要部品をすべて内包する。

import { isUtf8 } from "node:buffer";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assembleRuntime, FALLBACK_NOTICE, FALLBACK_STYLE, FONT_URL, PREFLIGHT, SCRIPT_TAG, decodeSource, renderSource, renderer } from "./browser-parts.mjs";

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
  document-design check FILE
  document-design validate FILE.html [--chrome PATH] [--timeout-seconds N]
  document-design --version
`;

// HTMLの<script>の中で文書が途切れないように、"</script" を "<\\/script" にする（実行時に戻す）
const guardScript = text => text.replace(/<\/script/gi, "<\\/script");
const escapeHtml = text => text.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const frontmatterTitle = markdown => /^---\n[\s\S]*?^title:\s*(.+?)\s*$/m.exec(markdown)?.[1]?.replace(/^["']|["']$/g, "") ?? null;
const frontmatterLang = markdown => /^---\n[\s\S]*?^lang:\s*([A-Za-z0-9-]+)\s*$/m.exec(markdown)?.[1] ?? "ja";

async function loadDesignSystem() {
  const [css, template, marked, license, notices, markedLicense] = await Promise.all([
    readFile(join(designDirectory, "ds.css"), "utf8"),
    readFile(join(designDirectory, "ds.js"), "utf8"),
    readFile(join(designDirectory, "vendor", "marked.umd.js"), "utf8"),
    readFile(join(packageDirectory, "LICENSE"), "utf8"),
    readFile(join(packageDirectory, "THIRD_PARTY_NOTICES.md"), "utf8"),
    readFile(join(designDirectory, "vendor", "marked.LICENSE.md"), "utf8")
  ]);
  const runtime = assembleRuntime(template);
  const version = /const VERSION = "([^"]+)"/.exec(runtime)?.[1];
  if (!version) throw new Error("assets/design-system/ds.js に VERSION がありません");
  const licenses = [license, notices, markedLicense].join("\n");
  return { css, runtime, marked, version, licenses };
}

async function renderDocument({ markdown, extensions = "", inline = false, loader = SCRIPT_TAG, embedded = false }) {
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
${embedded ? extensions : guardScript(extensions.trimEnd())}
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
  return match?.[1] ?? "";
};

// 公開済みの単体版と同じ版表示・外枠でも、原稿の復号規則が違う資料がある。
// ds-runtime のタグ直後と直前の改行を除いた、HTML 内の実際のバイトを照合する。
const publishedRuntimes = new Set([
  "21d714efc432ba17b4dfe9aee77ef4c06c3841d5c16fdecb7f234df804d184bb", // v1.0.0
  "f37793ac6832c784e9bae226cdac3288ab6300cfc9674275d28ec5ed7d3e4d9e", // v1.1.0
  "d818462f2ca846c258313cf355e2f34c6730fdabdc5884867421a8046cc62704", // v1.1.1
]);
function refuseEdit(reason) {
  throw new UsageError(`${reason} 元の HTML を退避し、保存した原稿と拡張を確認してください。`);
}

async function readForEdit(file) {
  const bytes = await readFile(file);
  if (!isUtf8(bytes) || bytes.includes(0)) refuseEdit("UTF-8 の資料を読み取れません。");
  return bytes.toString("utf8");
}

async function editableDocument(html) {
  const { elements } = await import("./check.mjs");
  const current = renderer(html);
  if (current.error) refuseEdit("描画元または整合性ハッシュを確認できません。");

  const ids = new Map();
  const scripts = [];
  const tags = new Map();
  for (const el of elements(html)) {
    const { name, attrs, text, duplicate, badStart, badEnd } = el;
    if (badStart || badEnd || !attrs || duplicate) refuseEdit("要素が不完全か、属性が重複しています。");
    const id = attrs.get("id");
    if (id) {
      if (ids.has(id)) refuseEdit("要素の id が重複しています。");
      ids.set(id, el);
    }
    if (["html", "head", "title", "body"].includes(name)) {
      if (tags.has(name)) refuseEdit("資料の外枠が重複しています。");
      tags.set(name, el);
    }
    if (name !== "script") continue;
    if (!text?.trim() && !attrs.has("src")) refuseEdit("空または未完の script があります。");
    if (attrs.has("src")) {
      if (!current.loader || !html.startsWith(current.loader, el.index)) refuseEdit("読み込み先が不明です。");
      scripts.push(current.loader);
    } else {
      if (id !== "ds-source" && id !== "ds-licenses" && html.slice(el.index, el.start) !== `<script id="${id}">`) {
        refuseEdit("通常とは異なる script 要素があります。");
      }
      scripts.push(id);
    }
  }

  const source = ids.get("ds-source");
  const extra = ids.get("ds-extensions");
  const expected = current.loader ? ["ds-source", current.loader]
    : ["ds-source", "ds-preflight", "ds-licenses", "ds-vendor-marked", "ds-runtime"];
  if (extra) expected.push("ds-extensions");
  if (scripts.length !== expected.length || scripts.some((name, i) => name !== expected[i]) ||
      !source || SOURCE_PATTERN.exec(html)?.index !== source.index ||
      EXTENSIONS_PATTERN.exec(html)?.index !== extra?.index) {
    refuseEdit("原稿・拡張・描画部品の数か配置が不明です。");
  }
  if (tags.size !== 4 || tags.get("html").attrs.get("data-plantuml-contract") !== "3" ||
      !html.startsWith('<html lang="', tags.get("html").index) ||
      html.indexOf("<title>") !== tags.get("title").index || tags.get("title").text === undefined ||
      !/<\/body>\s*<\/html>\s*$/i.test(html)) refuseEdit("資料の外枠が不明です。");

  if (current.loader) {
    if (ids.has("ds-style") || !ids.get("ds-fallback-style")?.text?.trim() || ids.get("ds-fallback-style").name !== "style" ||
        ids.get("ds-fallback")?.name !== "p") {
      refuseEdit("配信版に必要な要素がありません。");
    }
  } else {
    const runtime = ids.get("ds-runtime").text;
    if (ids.has("ds-fallback") || ids.has("ds-fallback-style") ||
        ids.get("ds-style")?.name !== "style" || !ids.get("ds-style").text?.trim() ||
        ids.get("ds-licenses").attrs.get("type") !== "text/plain" ||
        !runtime.startsWith("\n") || !runtime.endsWith("\n")) refuseEdit("単体版に必要な要素がありません。");
    const body = runtime.slice(1, -1);
    const digest = createHash("sha256").update(body).digest("hex");
    if (!publishedRuntimes.has(digest) && body !== guardScript((await loadDesignSystem()).runtime.trimEnd())) {
      refuseEdit("古い、または未確認の描画スクリプトです。");
    }
  }
  return current;
}

// 外枠と別の改行を使った原稿や拡張もある。確認済みの区画は元のまま戻す。
function forOutput(original, next, { replaceSource = false } = {}) {
  const output = /^[^\n]*\r\n/.test(original) ? next.replace(/\r?\n/g, "\r\n") : next;
  const blocks = /<script (?:type="text\/markdown" )?id="(ds-source|ds-extensions)">\r?\n[\s\S]*?\r?\n<\/script>/g;
  const saved = new Map(Array.from(original.matchAll(blocks), ([text, id]) => [id, text]));
  if (replaceSource) saved.delete("ds-source");
  return output.replace(blocks, (text, id) => saved.get(id) ?? text);
}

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
  const original = args.options.check ? await readFile(file, "utf8") : await readForEdit(file);
  const html = original.replace(/\r\n/g, "\n");
  const current = args.options.check ? renderer(html) : await editableDocument(html);
  const markdown = readSource(html, file);
  if (current.error) throw new UsageError(current.error);
  const inline = args.options.inline || !current.loader;
  const next = await renderDocument({ markdown, extensions: readExtensions(html), embedded: true, inline, loader: current.loader });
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
  await writeFile(file, forOutput(original, next), "utf8");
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
  const original = await readForEdit(file);
  const html = original.replace(/\r\n/g, "\n");
  await editableDocument(html);
  const markdown = await readForEdit(input);
  const normalized = markdown.replace(/\r\n/g, "\n");
  const title = frontmatterTitle(normalized);
  if (!title) throw new UsageError(`${input} の先頭に、title を含む frontmatter（---）を書いてください`);
  const lang = frontmatterLang(normalized);
  const next = html
    .replace(/<html lang="[^"]*"/, () => `<html lang="${escapeHtml(lang)}"`)
    .replace(SOURCE_PATTERN, () => renderSource(markdown))
    .replace(/<title>[\s\S]*?<\/title>/, () => `<title>${escapeHtml(title)}</title>`);
  await writeFile(file, forOutput(original, next, { replaceSource: true }), "utf8");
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
  if (name === "check") {
    if (rest.length !== 1 || !rest[0] || rest[0].startsWith("-")) {
      throw new UsageError("使い方  document-design check FILE");
    }
    try {
      const { check } = await import("./check.mjs");
      return await check(rest[0]);
    } catch (error) {
      throw new UsageError(`検査を実行できません。 ${error.message}`);
    }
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
