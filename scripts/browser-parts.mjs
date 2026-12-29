// 配信用スクリプトを読み込む HTML で、CLI と組立処理が共有する部分。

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
export const PIN = "sha384-tV7+eshSv2AKo2KpmXa452ApUJ0KdtoEmtI94uTOUYjCpDMbJN4I1JoVRe+nx68H";
export const FIXED_URL = "https://chemitaro.github.io/document-design/v1.0.0/document-design.js";
export const MIRROR_URL = "https://cdn.jsdelivr.net/gh/chemitaro/document-design@v1.0.0/docs/v1.0.0/document-design.js";
export const SCRIPT_TAG = `<script src="${SCRIPT_URL}"></script>`;
export const pinnedTag = url => `<script src="${url}" integrity="${PIN}" crossorigin="anonymous"></script>`;

// 原稿や拡張にあるタグの文字列は判定から除く。未知の取り込み先は勝手に変更しない。
export function renderer(html) {
  const skeleton = html.replace(/(<(script|style)\b[^>]*>)[\s\S]*?(<\/\2>)/gi, "$1$3");
  const imports = skeleton.match(/<script\b[^>]*\ssrc\s*=[^>]*><\/script>/gi) ?? [];
  const inline = ["ds-style", "ds-vendor-marked", "ds-runtime"].some(id => skeleton.includes(`id="${id}"`));
  if (inline && imports.length) return { error: "mixed inline and imported design" };
  if (!imports.length) return { skeleton, loader: null };
  const [loader] = imports;
  if (imports.length !== 1 || ![SCRIPT_TAG, pinnedTag(FIXED_URL), pinnedTag(MIRROR_URL)].includes(loader)) {
    return { error: "unrecognized document-design script URL or integrity attribute" };
  }
  return { skeleton, loader };
}
