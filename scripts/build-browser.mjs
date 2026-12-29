#!/usr/bin/env node
// ds.css、Marked、ds.js、許諾を、通常の script 要素で読み込める1本の JavaScript にまとめる。

import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assembleRuntime, FALLBACK_NOTICE, FALLBACK_STYLE, FONT_URL, PREFLIGHT, PIN, FIXED_URL } from "./browser-parts.mjs";

const packageDirectory = join(dirname(fileURLToPath(import.meta.url)), "..");

// この関数はソースの文字列として配信物に入り、ブラウザで動く。外側の変数は参照しない。
function start(parts) {
  // 二度目の読み込みや、デザインシステムを内包した HTML では何もしない
  if (window.__dsState || window.__dsBrowserLoaded) return;
  window.__dsBrowserLoaded = true;
  const byId = id => document.getElementById(id);

  function addHead(tag, attributes, text) {
    const el = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, value);
    if (text) el.textContent = text;
    document.head.append(el);
  }

  function showSource(source) {
    for (const id of ["ds-style", "ds-root"]) byId(id)?.remove();
    if (!byId("ds-fallback-style")) document.head.insertAdjacentHTML("beforeend", parts.fallbackStyle);
    if (!byId("ds-fallback")) document.body.insertAdjacentHTML("afterbegin", parts.fallbackNotice);
    const notice = byId("ds-fallback");
    notice.after(source);
    for (const el of [notice, source]) el.style.visibility = "visible";
  }

  function run(source) {
    const finish = () => {
      if (window.__dsState?.ready) {
        for (const id of ["ds-fallback-style", "ds-fallback"]) byId(id)?.remove();
      } else {
        showSource(source);
      }
    };
    try {
      parts.preflight();
      addHead("link", { rel: "preconnect", href: "https://fonts.googleapis.com" });
      addHead("link", { rel: "preconnect", href: "https://fonts.gstatic.com", crossorigin: "" });
      addHead("link", { rel: "stylesheet", href: parts.fontUrl });
      addHead("style", { id: "ds-style" }, parts.css);
      parts.marked();
      parts.runtime();
    } catch (error) {
      console.error(error);
      finish();
      return;
    }
    // ds.js は解析中なら DOMContentLoaded で描画する。その後に登録して結果を確かめる
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", finish, { once: true });
    else finish();
  }

  // 原稿がないページには手を加えない
  function runIfPresent() {
    const source = byId("ds-source");
    if (source) run(source);
    else console.error('document-design: <script type="text/markdown" id="ds-source"> がありません');
  }

  if (!byId("ds-source") && document.readyState === "loading") document.addEventListener("DOMContentLoaded", runIfPresent, { once: true });
  else runIfPresent();
}

export async function buildBrowser() {
  const read = path => readFile(join(packageDirectory, path), "utf8");
  const [css, template, marked, ...licenses] = await Promise.all([
    "assets/design-system/ds.css",
    "assets/design-system/ds.js",
    "assets/design-system/vendor/marked.umd.js",
    "LICENSE",
    "THIRD_PARTY_NOTICES.md",
    "assets/design-system/vendor/marked.LICENSE.md"
  ].map(read));
  const runtime = assembleRuntime(template);
  const version = /const VERSION = "([^"]+)"/.exec(runtime)?.[1];
  if (!version) throw new Error("assets/design-system/ds.js に VERSION がありません");
  const notice = licenses.map(text => text.trimEnd()).join("\n\n");
  if (notice.includes("*/")) throw new Error("許諾文に */ があるため、コメントに入れられません");

  // 先頭の BOM により、読み込む HTML の文字コードにかかわらず UTF-8 として読まれる。
  // Marked は引数で exports などを隠し、AMD などがあるページでも window.marked に登録させる。
  const code = `\uFEFF/*!
document-design ${version}

${notice}
*/
(${start})({
fontUrl: ${JSON.stringify(FONT_URL)},
fallbackStyle: ${JSON.stringify(FALLBACK_STYLE)},
fallbackNotice: ${JSON.stringify(FALLBACK_NOTICE)},
css: ${JSON.stringify(css.trimEnd())},
preflight() {
${PREFLIGHT}
},
marked(exports, module, define) {
${marked.trimEnd()}
},
runtime() {
${runtime.trimEnd()}
}
});
`;
  return { code, version };
}

// 版を固定したファイルは新規作成しか許さない。通常版に書き込む前に検査する。
export async function writePages(root, { code, version }, check = false) {
  const digest = "sha384-" + createHash("sha384").update(code).digest("base64");
  if (digest !== PIN) throw new Error("browser integrity mismatch: " + digest);
  if (!/^\d+\.\d+\.\d+$/.test(version) || !FIXED_URL.endsWith(`/v${version}/document-design.js`)) {
    throw new Error("unexpected fixed version");
  }
  const fixed = join(root, "v" + version, "document-design.js");
  const current = join(root, "v1", "document-design.js");
  if (!check) {
    await mkdir(dirname(fixed), { recursive: true });
    try {
      await writeFile(fixed, code, { flag: "wx" });
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    }
  }
  const expected = Buffer.from(code);
  if (!(await readFile(fixed)).equals(expected)) throw new Error("fixed release differs, choose a new version");
  if (!check) {
    await mkdir(dirname(current), { recursive: true });
    await writeFile(current, expected);
  }
  if (!(await readFile(current)).equals(expected)) throw new Error("v1 differs from the source");
}

if (import.meta.main) {
  const action = process.argv[2];
  if (!["--write", "--check"].includes(action) || process.argv.length !== 3) {
    process.stderr.write("Usage: node scripts/build-browser.mjs --write | --check\n");
    process.exitCode = 2;
  } else {
    const release = await buildBrowser();
    const info = JSON.parse(await readFile(join(packageDirectory, "package.json"), "utf8"));
    if (info.version !== release.version) throw new Error("package version mismatch");
    await writePages(join(packageDirectory, "docs"), release, action === "--check");
    process.stdout.write(`v${release.version} · ${Buffer.byteLength(release.code)} bytes · ${PIN}\n`);
  }
}
