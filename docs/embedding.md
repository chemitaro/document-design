# 自分のアプリに組み込む

資料を作るだけなら、この文書は要りません。[README の最小例](../README.md#最小例)か `wrap --inline` を使ってください。

ここで説明するのは、自分のアプリやサイトが描画部品を手元に置き、読み込みの順番と起動の時機を決める方法です。通常の `v1`、固定版、`--inline` の動きや接続先は変わりません。以下の設定も、それらの資料には適用されません。

## 役割の分担

| document-design が行うこと | 組み込む側が行うこと |
|---|---|
| テーマの適用と、部品を登録する窓口 `window.DS` の用意 | 描画本体、`ds.css`、Marked の配置と読み込み |
| 原稿の検査と描画、誤りの一覧の表示 | 原稿を HTML に入れるときの保護 |
| 指定された範囲での図、色分け、書体の取得 | 図と色分けの部品の配置、取得を許す範囲の指定 |
| 準備の失敗の通知 | 失敗したときの案内と原稿の表示、許諾文の同梱 |

## 1. 自動で起動しない描画本体を作る

このリポジトリの固定版を `document-design/` に置き、次の内容を `build.mjs` に保存して Node.js 24.2 以上で実行します。

```js
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { assembleRuntime } from "./document-design/scripts/browser-parts.mjs";

const from = "document-design/assets/design-system/";
const to = "public/design/";

await mkdir(to, { recursive: true });
const source = await readFile(from + "ds.js", "utf8");
await writeFile(to + "body.js", assembleRuntime(source, { manual: true }));
await copyFile(from + "ds.css", to + "ds.css");
await copyFile(from + "vendor/marked.umd.js", to + "marked.umd.js");
```

`{ manual: true }` を付けた本体は、読み込んだだけでは描画しません。付けなければ、従来どおり自動で起動する本体になります。`ds.js` をそのまま読み込まず、必ず `assembleRuntime` を通してください。同じページで、通常の配信用スクリプトと一緒に読み込まないでください。

## 2. ページから読み込む

次の内容を `public/index.html` に保存します。`body.js` は `head` に、起動用の `host.js` は原稿の後ろに置きます。どちらにも `async` や `defer` を付けません。

```html
<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>朝の観察ノート</title>
<link rel="stylesheet" href="/design/ds.css">
<style id="ds-fallback-style">
#ds-fallback, #ds-source { display: block; max-width: 46rem; margin: 0 auto; padding: 16px; font: 16px/1.8 system-ui, sans-serif; animation: ds-fallback-show 0s 2s backwards; }
#ds-source { white-space: pre-wrap; overflow-wrap: anywhere; }
#ds-root ~ #ds-fallback, #ds-root ~ #ds-source { display: none; }
@keyframes ds-fallback-show { from { visibility: hidden; } to { visibility: visible; } }
</style>
<script src="/design/body.js"></script>
</head>
<body>
<p id="ds-fallback">資料を整えた形で表示できていません。以下は原稿です。</p>
<script type="text/markdown" id="ds-source">
---
title: 朝の観察ノート
lang: ja
---

## 観察の手順

:::steps
1. **数える** — 広がっている葉だけを数えます。
2. **書く** — 日付と枚数をノートに残します。
:::

:::tip 記録のコツ
毎日同じ時刻に観察しましょう。
:::
</script>
<script src="/design/host.js"></script>
</body>
</html>
```

次の内容を `public/design/host.js` に保存します。`document.currentScript` は後からの処理では読めないので、最初に控えます。

```js
(() => {
  const here = document.currentScript.src;

  function load(file) {
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = new URL(file, here).href;
      script.onload = resolve;
      script.onerror = () => reject(new Error(file + " を読み込めません"));
      document.head.append(script);
    });
  }

  function showSource(error) {
    console.error(error);
    document.getElementById("ds-root")?.remove();
    for (const id of ["ds-fallback", "ds-source"]) {
      document.getElementById(id).style.animation = "none";
    }
  }

  async function start() {
    if (!window.DS) throw new Error("body.js を読み込めません");
    const issues = await DS.start({
      sourceFormat: "v1",
      waitFor: load("marked.umd.js"),
      timeoutMs: 10000,
      network: "local",
      vendorBase: "/design/vendor/"
    });
    console.log(issues.status, issues.errors.length);
  }

  start().catch(showSource);
})();
```

`public/` を自分の HTTP サーバーで配信して開きます。原稿は、CLI の `check` にそのまま渡して検査できます。

```sh
node document-design/scripts/explanatory-html.mjs check public/index.html
```

`check` の前に、`document-design/` で `npm install` を1回実行してください。

### 読み込めなかったとき

- `body.js` や Marked を読み込めないとき、または準備に失敗したときは、`host.js` が案内と原稿をすぐに表示します。
- `host.js` を読み込めないときや、JavaScript が無効なときは、上の `style` が約2秒後に案内と原稿を表示します。準備に2秒より長くかかるときも、描画が終わるまで原稿が見えます。
- 描画すると本文の入れ物 `ds-root` が作られ、案内と原稿は隠れます。`style`、案内、原稿の3つを残してください。

### 独自の部品を加える

原稿と `host.js` の間に、次の要素を置きます。`body.js` の後、`DS.start()` の前に実行されます。

```html
<script id="ds-extensions">
DS.component("leaf", () => "<strong>観察メモ</strong>");
</script>
```

原稿では `:::leaf` と `:::` の2行で使います。`check` はこの要素から名前を読み取るので、資料の検査も通ります。`host.js` など別のファイルでの登録も、`waitFor` の Promise が終わる前なら描画に使えますが、`check` からは見えず、不明なタグの誤りになります。

## 起動の順番と結果

1. 本体を読み込むと、テーマが適用され、`window.DS` に部品を登録できるようになります。
2. `DS.start()` は、HTML の読み込みと `waitFor` の Promise の両方が終わるのを待ちます。追加の部品は、`waitFor` が終わるまでに登録してください。
3. `window.marked` を確かめます。`code: true` のときは `window.DSCode` も確かめます。
4. 原稿を検査して描画し、図などの処理が終わると、`DS.issues` の内容で解決します。

- 起動した後は、描画中も完了後も、何度呼んでも同じ Promise が返ります。描画は1回だけです。
- 原稿の誤りや、図・色分けの部品の欠落では、Promise は失敗しません。原稿の誤りは `errors` とページ先頭の一覧に、部品の欠落は `external` に入ります。項目の意味は [README](../README.md#書き間違いを見つける)と同じです。
- `waitFor` の失敗、時間切れ、Marked・`ds-source` の欠落、`code: true` のときの `window.DSCode` の欠落、範囲外の `timeoutMs` など、描画を始める前の失敗では、Promise が失敗します。原因を直せば `DS.start()` をもう一度呼べます。`waitFor` には新しい Promise を渡してください。
- 描画を始めた後に失敗したときは、もう一度呼んでも同じ失敗が返ります。ページを開き直してください。

`window.__dsState` で状態を確かめられます。

| 項目 | 内容 |
|---|---|
| `ready` | 本文を表示したら `true` |
| `completed` | 図や色分けの処理と表示の検査まで終わったら `true` |
| `error` | 失敗の理由。なければ `null` |
| `vendor.plantuml`、`vendor.hljs` | 図のエンジンと色分けの本体の取得元。`"embedded"`（先に用意したもの）、`"local"`、`"cdn"` のどれか。使っていなければ `null` |

## `DS.start()` の設定

| 設定 | 意味 |
|---|---|
| `sourceFormat` | 原稿の保護の形式。このツールの `wrap` と同じ形式は `"v1"` で、省いたときもこれになります。SpecDock の従来の形式だけは `"specdock"` を指定します |
| `waitFor` | Marked の読み込みや部品の登録が終わったことを知らせる Promise |
| `timeoutMs` | 準備を待つ上限。1〜300000 の整数で、単位はミリ秒。省くと10000 |
| `network` | 図、色分け、書体を取得してよい範囲。次の節を参照。省くと取得しません |
| `vendorBase` | 手元に置いた図と色分けの部品の場所。ページと同じ配信元の HTTP(S) のディレクトリを、末尾に `/` を付けて指定します |
| `plantuml` | 先に読み込んだ PlantUML のモジュール。自分で用意するときだけ指定します |
| `code` | `true` にすると、コード枠の表示とコピーを、自分で用意した `window.DSCode` に任せます。`html`、`lineSpans`、`copyText`、`flashCopied`、`hydrate` の5つの関数がすべて要ります |

`sourceFormat` は、原稿を HTML に入れた側の形式に合わせます。形式が違うと `<\/script` などが元の文字に戻らないことがあります。既存の資料の形式が分からないときは、推測で切り替えないでください。

Node.js の側で同じ規則を使うときは、`scripts/manuscript.mjs` の `createManuscript(marked).readSource(text, sourceFormat)` に、`ds-source` の中の文字列をそのまま渡します。戻り値の `markdown` は、保護を外した描画・検査用の原稿です。改行は LF にそろえ、`ds-source` の開始タグ直後の改行と、先頭の空行（空白だけの行を含む）は除いてあります。元のファイルを完全に復元する用途には使えません。`markdown` の行番号に `offset` を足すと、開始タグ直後の改行を除いた `ds-source` の中での行番号になります。

## 図、色分け、書体の取得元

先に用意した部品があれば、どの設定でもそれを使います。足りないときの動きを `network` で選びます。

| `network` | 図と色分け | 書体 |
|---|---|---|
| 指定なし、`"none"` | 取得しません | 取得しません |
| `"local"` | `vendorBase` の場所だけから取得します | 取得しません |
| `"cdn"` | `vendorBase` の場所を先に試し、使えなければ [README](../README.md#接続先と扱える資料)にある固定版の CDN から取得します。`vendorBase` を省くと CDN だけを使います | Google Fonts から取得します |

取得の範囲は `DS.start()` の設定だけで決まります。HTML の `meta` 要素では変わりません。

### 手元に置く

`vendorBase` の下には、次のように置きます。

```text
vendor/
  plantuml/1.2026.6/viz-global.js
  plantuml/1.2026.6/plantuml.js
  plantuml/1.2026.6/emoji.js        図で絵文字を使うときだけ
  plantuml/1.2026.6/openiconic.js   図でアイコンを使うときだけ
  highlightjs/11.11.1/highlight.min.js
```

- 図の4つは npm の `@plantuml/core@1.2026.6`、色分けは `@highlightjs/cdn-assets@11.11.1` のファイルです。手元と CDN のどちらから取得しても、内容を SHA-256 で確かめます。変更したファイルや別の版は使えません。
- `vendorBase` は、ページと同じ配信元の HTTP(S) に限ります。相対 URL は今のページの URL を基準にし、`base` 要素の影響は受けません。空白、`?`、`#` は使えません。`file:` で開いたページでも使えません。
- Cookie などの認証情報は送らず、リダイレクトも拒みます。認証なしで直接取得できる場所に置いてください。
- `sandbox` 属性の付いた `iframe` などで、ページの実行元（オリジン）が不透明になっているときは、部品がページの URL と同じ配信元にあっても、取得には配信側の CORS の許可が必要です。許可できないときは、次の方法で先に用意してください。
- 確かめた部品は `blob:` の URL から実行します。CSP で許可できないときは、次の方法で先に用意してください。

### 先に用意する

組み込む側で読み込みます。図のモジュールは `DS.start()` を呼ぶ前に、`window` に置く部品は `waitFor` が終わるまでに用意してください。版と内容の確認も組み込む側で行います。

| 使うもの | 用意するもの |
|---|---|
| 図 | `viz-global.js` を読み込んだうえで、`renderToString` を持つ `plantuml.js` のモジュールを、`DS.start()` の `plantuml` に渡す |
| 図の絵文字 | `emoji.js` が作る `window.PLANTUML_EMOJI` と `window.PLANTUML_EMOJI_SHORTCUT` |
| 図のアイコン | `openiconic.js` が作る `window.PLANTUML_OPENICONIC` |
| 色分け | highlight.js の `window.hljs` |

### 部品がないとき

- 図の部品がなければ、図の位置に理由と図の原稿が出ます。絵文字やアイコンの部品だけがないときは、それを使う図だけが対象です。どちらも `external` に `diagram-library` として入ります。図が伝える結論は本文にも書いてください。
- 色分けの部品がなければ、コードを色なしで表示し、`external` に `highlight` が入ります。
- 書体を取得しなければ、端末の書体を使います。

### この設定で止まらない通信

`network` が決めるのは、図、色分け、書体の取得だけです。原稿の画像、追加した部品、ページのほかのスクリプトの通信は止めません。ページ全体の通信を制限するには、組み込む側で CSP などを設定してください。なお、組み込み用の本体は、画像などの読み込みに失敗したときに、原因を調べるための再送信をしません。

## 検査と許諾

- [`check`](../README.md#コマンドで原稿を検査する)が調べるのは、原稿と `ds-extensions` です。`host.js` などのスクリプトは実行せず、起動の設定や部品の配置も調べません。図の外部参照や動的な命令は、組み込み用の本体も `check` と同じ規則で誤りにします。
- `check` は、HTML の原稿を `"v1"` の形式で読みます。`../../../design-system/` の `ds.css` と `ds.js` の両方を読み込む、SpecDock の従来の HTML だけは `"specdock"` として読みます。
- `set-source`、`upgrade`、`validate` は、このツールが作った HTML のためのものです。組み込み用のページには使えません。
- 部品を配布するときは、[LICENSE](../LICENSE)、[第三者の表示](../THIRD_PARTY_NOTICES.md)、[Marked の許諾原文](../assets/design-system/vendor/marked.LICENSE.md)を一緒に置きます。図と色分けの部品は、このリポジトリに含まれていません。手元に置いて配布する前に、PlantUML、Viz.js、highlight.js と、絵文字の Twemoji、アイコンの OpenIconic について、それぞれの許諾と必要な表示を配布元で確かめてください。
- 原稿、HTML、追加した部品は、信頼できるものに限ってください。
