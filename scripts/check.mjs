import { isUtf8 } from "node:buffer";
import { readFile } from "node:fs/promises";
import marked from "../assets/design-system/vendor/marked.umd.js";
import { decodeSource } from "./browser-parts.mjs";
import { createManuscript } from "./manuscript.mjs";

const { validateManuscript } = createManuscript(marked);

// 原稿・拡張に必要な要素だけを読む。属性の引用符や script 内の HTML 例を境界にしない。
export function* elements(html) {
  const open = /<!--|<(\/?)([a-z][^ \t\n\f/>]*)/gi;
  const attribute = /[ \t\n\f]*(?:(\/?>)|([^ \t\n\f=/>]+)(?:[ \t\n\f]*=[ \t\n\f]*(?:"([^"]*)"|'([^']*)'|([^ \t\n\f>"']*)))?)/y;
  let tag, templates = 0;
  while ((tag = open.exec(html))) {
    if (tag[0] === "<!--") {
      const end = html.indexOf("-->", open.lastIndex);
      if (end < 0) return;
      open.lastIndex = end + 3;
      continue;
    }
    const name = tag[2].toLowerCase();
    const attrs = new Map();
    attribute.lastIndex = open.lastIndex;
    let a, duplicate;
    while ((a = attribute.exec(html)) && !a[1]) {
      const key = a[2].toLowerCase();
      const value = a[3] ?? a[4] ?? a[5] ?? "";
      if (attrs.has(key) && (key === "id" || key === "type")) duplicate = key;
      if (!attrs.has(key) || (key === "id" && ["ds-source", "ds-extensions"].includes(value))) attrs.set(key, value);
    }
    if (!a) {
      if (!templates && name === "script") yield { name, index: tag.index, badStart: true };
      return;
    }
    open.lastIndex = attribute.lastIndex;
    if (name === "template") templates = Math.max(0, templates + (tag[1] ? -1 : 1));
    if (tag[1]) {
      if (!templates && name === "script") yield { name: "/script", index: tag.index };
      continue;
    }
    const start = open.lastIndex;
    let text;
    if (["script", "style", "textarea", "title", "noscript", "iframe", "xmp"].includes(name)) {
      const end = new RegExp("</" + name + "(?=[ \\t\\n\\f/>])[ \\t\\n\\f]*>?", "ig");
      end.lastIndex = start;
      const match = end.exec(html);
      if (!match) {
        if (!templates) yield { name, attrs, index: tag.index };
        return;
      }
      text = html.slice(start, match.index);
      if (!match[0].endsWith(">")) {
        if (!templates) yield { name, attrs, text, index: tag.index, badEnd: true };
        return;
      }
      open.lastIndex = end.lastIndex;
    }
    if (!templates) yield { name, attrs, duplicate, text, start, index: tag.index };
  }
}

const lineAt = (text, index) => text.slice(0, index).split("\n").length;

const writtenSource = text => text.replace(/^\n/, "");

function cutSource(text) {
  const line = writtenSource(text).split("\n").length;
  return { errors: [{ line, message: "原稿が </script> で途中で閉じています。",
    fix: "原稿内では <\\/script と書き、末尾の </script> だけを残してください。" }] };
}

// 本来の終端が抜けると、次の script の終端までが原稿になる。
// コード例の終わりや保護済みの閉じタグより前にある開始タグは数えない。
function swallowedScript(text) {
  const boundary = /^[ \t]*<script(?=[ \t\n\f])[^<>]*[ \t\n\f](?:src|id)\s*=|<\\+\/script|^[ \t]*(?:`{3,}|~{3,})[ \t]*$/gim;
  let nested = false;
  for (const [token] of text.matchAll(boundary)) nested = /^\s*<script/i.test(token);
  return nested;
}

function extract(html) {
  const fail = (index, message, fix) => ({ errors: [{ where: "HTML", line: lineAt(html, index), message, fix }] });
  const scripts = new Map();
  let deferred;
  for (const { name, attrs, duplicate, text, index, start, badStart, badEnd } of elements(html)) {
    if (badStart) return fail(index, "script の開始タグが不完全です。", "引用符を対にして、末尾に > を付けてください。");
    if (name === "/script") {
      if (scripts.has("ds-source") && !scripts.has("ds-extensions")) return cutSource(scripts.get("ds-source").text);
      return fail(index, "対応する開始タグのない </script> があります。", "余分な閉じタグを削除してください。");
    }
    const id = attrs.get("id");
    const type = attrs.get("type")?.trim().toLowerCase();
    if (badEnd && id === "ds-source") return cutSource(text);
    if (name === "script" && (id === "ds-runtime" || /(?:^|\/)document-design\.js(?:[?#]|$)/.test(attrs.get("src")))) {
      if (!scripts.has("ds-source")) return fail(index, "描画スクリプトが先にあります。", "ds-source の後に移してください。");
      if (scripts.has("ds-extensions")) return fail(index, "ds-extensions が先にあります。", "描画スクリプトの後に移してください。");
      if (attrs.has("async") || attrs.has("defer")) deferred = index;
    }
    if (id !== "ds-source" && id !== "ds-extensions") continue;
    if (name !== "script") return fail(index, id + " の要素が違います。", "script 要素を使ってください。");
    if (text === undefined || badEnd) {
      return fail(index, id + " の終端が見つかりません。", "内容の直後に </script> を置いてください。");
    }
    if (duplicate) return fail(index, id + " の " + duplicate + " 属性が重複しています。", "属性を1つにしてください。");
    if (scripts.has(id)) return fail(index, id + " が重複しています。", "同じ id の要素を1つにまとめてください。");
    if (attrs.has("src")) return fail(index, id + " に src があります。", "src を外して内容を直接書いてください。");
    if (id === "ds-source" && type !== "text/markdown") {
      return fail(index, "ds-source の種類が違います。", 'type="text/markdown" を指定してください。');
    }
    if (id === "ds-extensions") {
      if (type && !/^(?:module|(?:text|application)\/(?:x-)?(?:java|ecma)script)$/.test(type)) {
        return fail(index, "ds-extensions の種類が違います。", "JavaScript の拡張には type を付けないでください。");
      }
      if (deferred !== undefined) {
        return fail(deferred, "拡張の実行順が保証されません。", "描画スクリプトから async と defer を外してください。");
      }
    }
    scripts.set(id, { text, start, index });
  }
  if (!scripts.has("ds-source")) {
    return fail(0, "ds-source がありません。", '原稿を <script type="text/markdown" id="ds-source"> と </script> で囲んでください。');
  }
  const { text, start, index } = scripts.get("ds-source");
  if (swallowedScript(text)) return fail(index, "ds-source の終端が見つかりません。", "次の script の前に </script> を置いてください。");
  const written = writtenSource(text);
  const extensions = scripts.get("ds-extensions")?.text ?? "";
  return { written, extensions, start: start + text.length - written.length };
}

function inspect(file, bytes) {
  const text = bytes.toString("utf8").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const html = /\.html?$/i.test(file) || /^\s*<(?:!doctype\s+html|html|head|body|script)\b/i.test(text);
  const input = html ? extract(text) : { written: text, start: 0 };
  if (!isUtf8(bytes) || text.includes("\0")) {
    // 置換文字そのものと復号エラーを区別するため、元のバイト列を行ごとに調べる。
    const row = bytes.toString("latin1").split(/\r\n?|\n/).findIndex(s =>
      s.includes("\0") || !isUtf8(Buffer.from(s, "latin1"))) + 1;
    const first = input.errors ? Infinity : lineAt(text, input.start);
    const inside = first <= row && row < first + input.written.split("\n").length;
    const line = inside ? row - first + 1 : row;
    return { errors: [{ where: inside ? "原稿" : "HTML", line,
      message: "UTF-8 で読めない文字か NUL があります。", fix: "元の文字に戻し、UTF-8 で保存してください。" }] };
  }
  if (input.errors) return input;
  // 表示側と同じく、前置きの前の空行は構文解析でだけ除き、診断時に数え直す。
  const { written, extensions } = input;
  const content = written.replace(/^\s*\n/, "");
  const offset = lineAt(written, written.length - content.length) - 1;
  const markdown = html ? decodeSource(content) : content;
  const result = validateManuscript(markdown, { rawSource: html ? content : undefined, extensions });
  return { ...result, offset };
}

export async function check(file) {
  const { errors, diagrams = [], offset = 0 } = inspect(file, await readFile(file));
  if (diagrams.length) {
    const { checkPlantUml } = await import("./plant.mjs");
    errors.push(...await checkPlantUml(diagrams));
    errors.sort((a, b) => a.line - b.line);
  }
  if (!errors.length) {
    process.stdout.write("OK\n");
    return;
  }
  for (const { where = "原稿", line, message, fix } of errors) {
    const detail = `${message} ${fix}`.replace(/[\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}]/gu, "�");
    process.stderr.write(`${where} ${line + offset}行目　${detail}\n`);
  }
  process.exitCode = errors.some(issue => issue.code === "plantuml-runtime") ? 2 : 1;
}
