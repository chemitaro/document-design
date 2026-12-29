// 配信用スクリプトを読み込む HTML で、CLI と組立処理が共有する部分。

import { createManuscript } from "./manuscript.mjs";
import { createVendors } from "./vendors.mjs";
import { createDiagramTools } from "./diagram.mjs";

export function assembleRuntime(source, { manual = false } = {}) {
  const marker = "/* document-design:manuscript */";
  if (!source.includes(marker) || source.indexOf(marker) !== source.lastIndexOf(marker)) {
    throw new Error("ds.js の manuscript 挿入位置が1か所ではありません");
  }
  const host = manual === true ? `
  assembly.fontUrl = ${JSON.stringify(FONT_URL)};
  assembly.createVendors = ${createVendors};
  assembly.diagram = (${createDiagramTools})();` : "";
  return source.replace(marker, () => `assembly.manual = ${manual === true};${host}
  assembly.createManuscript = ${createManuscript};`);
}

export const SCRIPT_URL = "https://chemitaro.github.io/document-design/v1/document-design.js";
export const FONT_URL = "https://fonts.googleapis.com/css2?family=BIZ+UDPGothic:wght@400;700&display=swap";

export const PREFLIGHT = `(function(){var d=document.documentElement;try{var t=new URLSearchParams(location.search).get("theme")||localStorage.getItem("ds:theme")||"auto";var dark=t==="dark"||(t!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches);d.setAttribute("data-theme",dark?"dark":"light");var f=localStorage.getItem("ds:fontsize");if(f==="large")d.style.setProperty("--ds-body-size","18px");else if(f==="xlarge")d.style.setProperty("--ds-body-size","20px");}catch(e){d.setAttribute("data-theme","light");}})();`;

// 配信用スクリプトが動かないときは、script 要素の原稿を CSS でそのまま見せる。
// 通常の読み込み中に原稿がちらつかないよう、2秒待ってから表示する。
export const FALLBACK_STYLE = `<style id="ds-fallback-style">
#ds-fallback, #ds-source { display: block; max-width: 46rem; margin: 0 auto; padding: 16px; font: 16px/1.8 system-ui, sans-serif; animation: ds-fallback-show 0s 2s backwards; }
#ds-source { white-space: pre-wrap; overflow-wrap: anywhere; }
@keyframes ds-fallback-show { from { visibility: hidden; } to { visibility: visible; } }
</style>`;
export const FALLBACK_NOTICE = `<p id="ds-fallback">資料を整えて表示できませんでした。ネットワーク接続と JavaScript の設定を確認して、開き直してください。以下は原稿です。</p>`;

// "</script" は要素を閉じ、"<!--" は後続の "<script" と組み合わさると閉じタグを無効にする。
// どちらもバックスラッシュを1つ足して防ぎ、読み出すときに1つ外す。
export const encodeSource = text => text.replace(/<(\\*)(?=\/script|!--)/gi, "<$1\\");
export const decodeSource = text => text.replace(/<\\(\\*)(?=\/script|!--)/gi, "<$1");

export const renderSource = markdown => `<script type="text/markdown" id="ds-source">
${encodeSource(markdown.replace(/\s+$/, ""))}
</script>`;

// 通常版は同じ URL で後方互換の更新を受ける。固定版ではバイトの一致も要求する。
// 数値版は対応する URL とハッシュの組で許可する。公開済みの組は保持する。
export const PIN = "sha384-P0euwv9OdOr/I3McsEXBWHOujnCv6h7K6KH52iuuAUjutqoIEBDyXp6T1RjkyFd1";
const pins = new Map();
function release(version, pin) {
  const primary = `https://chemitaro.github.io/document-design/v${version}/document-design.js`;
  const mirror = `https://cdn.jsdelivr.net/gh/chemitaro/document-design@v${version}/docs/v${version}/document-design.js`;
  pins.set(primary, pin);
  pins.set(mirror, pin);
  return [primary, mirror];
}
release("1.0.0", "sha384-tV7+eshSv2AKo2KpmXa452ApUJ0KdtoEmtI94uTOUYjCpDMbJN4I1JoVRe+nx68H");
release("1.1.0", "sha384-+6RWPgnx2HyXcZX+zg+LyiZCkBfQzQHNEtEiNrl7UHvPeVCyVDbOvrgUoaxjlKSI");
release("1.1.1", "sha384-eHSwFHHgIvGf9Ri/FFEMztEsoRxK/fuZ0Yo92BoCujVC1FZskfmI5I6GG5HorPJV");
export const [FIXED_URL, MIRROR_URL] = release("1.2.0", PIN);
export const SCRIPT_TAG = `<script src="${SCRIPT_URL}"></script>`;
export function pinnedTag(url) {
  if (!pins.has(url)) throw new Error("unknown document-design release URL");
  return `<script src="${url}" integrity="${pins.get(url)}" crossorigin="anonymous"></script>`;
}
const allowed = new Set([SCRIPT_TAG, ...Array.from(pins.keys(), pinnedTag)]);

// 原稿や拡張にあるタグの文字列は判定から除く。未知の取り込み先は勝手に変更しない。
export function renderer(html) {
  const skeleton = html.replace(/(<(script|style)\b[^>]*>)[\s\S]*?(<\/\2>)/gi, "$1$3");
  const imports = skeleton.match(/<script\b[^>]*\ssrc\s*=[^>]*><\/script>/gi) ?? [];
  const inline = ["ds-style", "ds-vendor-marked", "ds-runtime"].some(id => skeleton.includes(`id="${id}"`));
  if (inline && imports.length) return { error: "mixed inline and imported design" };
  if (!imports.length) return { skeleton, loader: null };
  const [loader] = imports;
  if (imports.length !== 1 || !allowed.has(loader)) {
    return { error: "unrecognized document-design script URL or integrity attribute" };
  }
  return { skeleton, loader };
}
