import { isUtf8 } from "node:buffer";
import { readFile } from "node:fs/promises";
import marked from "../assets/design-system/vendor/marked.umd.js";
import { createManuscript } from "./manuscript.mjs";

const { readSource, validateManuscript } = createManuscript(marked);
const javascriptType = /^(?:text|application)\/(?:x-)?(?:java|ecma)script$/;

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
  const thinScripts = [];
  let deferred, thinStyle = false, standard = false;
  function checkOrder(index, attrs) {
    const source = scripts.get("ds-source");
    if (!source || index < source.index) return fail(index, "描画スクリプトが先にあります。", "ds-source の後に移してください。");
    if (scripts.get("ds-extensions")?.index < index) return fail(index, "ds-extensions が先にあります。", "描画スクリプトの後に移してください。");
    if (attrs.has("async") || attrs.has("defer")) deferred = index;
  }
  for (const { name, attrs, duplicate, text, index, start, badStart, badEnd } of elements(html)) {
    if (badStart) return fail(index, "script の開始タグが不完全です。", "引用符を対にして、末尾に > を付けてください。");
    if (name === "/script") {
      if (scripts.has("ds-source") && !scripts.has("ds-extensions")) return cutSource(scripts.get("ds-source").text);
      return fail(index, "対応する開始タグのない </script> があります。", "余分な閉じタグを削除してください。");
    }
    const id = attrs.get("id");
    const type = attrs.get("type")?.trim().toLowerCase();
    if (badEnd && id === "ds-source") return cutSource(text);
    const src = attrs.get("src");
    if (name === "link" && (!type || type === "text/css") && attrs.get("href") === "../../../design-system/ds.css" &&
        attrs.get("rel")?.toLowerCase().split(/\s+/).includes("stylesheet")) thinStyle = true;
    if (name === "script" && (!type || javascriptType.test(type)) && src === "../../../design-system/ds.js") {
      thinScripts.push({ index, attrs });
    }
    if (name === "script" && (id === "ds-runtime" || /(?:^|\/)document-design\.js(?:[?#]|$)/.test(src))) {
      standard = true;
      const issue = checkOrder(index, attrs);
      if (issue) return issue;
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
      if (type && type !== "module" && !javascriptType.test(type)) {
        return fail(index, "ds-extensions の種類が違います。", "JavaScript の拡張には type を付けないでください。");
      }
    }
    scripts.set(id, { text, start, index });
  }
  if (!scripts.has("ds-source")) {
    return fail(0, "ds-source がありません。", '原稿を <script type="text/markdown" id="ds-source"> と </script> で囲んでください。');
  }
  const { text, start, index } = scripts.get("ds-source");
  if (swallowedScript(text)) return fail(index, "ds-source の終端が見つかりません。", "次の script の前に </script> を置いてください。");
  // 旧形式の組を両方確認したときだけ切り替える。通常版と単体版は従来の読み方を優先する。
  const thin = thinStyle && thinScripts.length > 0 && !standard;
  if (thin) {
    for (const script of thinScripts) {
      const issue = checkOrder(script.index, script.attrs);
      if (issue) return issue;
    }
  }
  if (deferred !== undefined && scripts.has("ds-extensions")) {
    return fail(deferred, "拡張の実行順が保証されません。", "描画スクリプトから async と defer を外してください。");
  }
  const source = readSource(text, thin ? "specdock" : "v1");
  const extensions = scripts.get("ds-extensions")?.text ?? "";
  return { ...source, extensions, start: start + text.length - source.written.length };
}

const normalize = text => text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");

// 正しく書かれた置換文字を飛ばし、最初の不正箇所を HTML 抽出と同じ座標で返す。
function invalidPosition(bytes, decoded) {
  const replacement = Buffer.from("\uFFFD");
  let start = 0, byte = 0;
  for (const { index } of decoded.matchAll(/[\0\uFFFD]/g)) {
    byte += Buffer.byteLength(decoded.slice(start, index));
    if (decoded[index] === "\0" || !bytes.subarray(byte, byte + replacement.length).equals(replacement)) {
      return normalize(decoded.slice(0, index)).length;
    }
    byte += replacement.length;
    start = index + 1;
  }
}

function inspect(file, bytes) {
  const decoded = bytes.toString("utf8");
  const text = normalize(decoded);
  const html = /\.html?$/i.test(file) || /^\s*<(?:!doctype\s+html|html|head|body|script)\b/i.test(text);
  const input = html ? extract(text) : { written: text, start: 0 };
  if (!isUtf8(bytes) || text.includes("\0")) {
    const index = invalidPosition(bytes, decoded);
    const inside = !input.errors && input.start <= index && index < input.start + input.written.length;
    const line = inside ? lineAt(input.written, index - input.start) : lineAt(text, index);
    return { errors: [{ where: inside ? "原稿" : "HTML", line,
      message: "UTF-8 で読めない文字か NUL があります。", fix: "元の文字に戻し、UTF-8 で保存してください。" }] };
  }
  if (input.errors) return input;
  // 表示側と同じく、前置きの前の空行は構文解析でだけ除き、診断時に数え直す。
  const markdown = input.markdown ?? text.replace(/^\s*\n/, "");
  const offset = input.offset ?? lineAt(text, text.length - markdown.length) - 1;
  const result = validateManuscript(markdown, { rawSource: input.encoded, extensions: input.extensions, lineOffset: offset });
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
