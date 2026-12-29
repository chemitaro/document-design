# document-design

次の HTML を UTF-8 で `guide.html` に保存し、ブラウザで開きます。`ds-source` の Markdown と `:::steps` や `:::tip` を編集して再読込すると、見出しや手順、補足が並んだ資料になります。必要なのはブラウザと配信先への接続です。

```html
<!doctype html>
<html lang="ja" data-plantuml-contract="3">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<title>朝の観察ノート</title>
<style id="ds-fallback-style">
#ds-fallback, #ds-source { display: block; max-width: 46rem; margin: 0 auto; padding: 16px; font: 16px/1.8 system-ui, sans-serif; animation: ds-fallback-show 0s 2s backwards; }
#ds-source { white-space: pre-wrap; overflow-wrap: anywhere; }
@keyframes ds-fallback-show { from { visibility: hidden; } to { visibility: visible; } }
</style>
</head>
<body>
<p id="ds-fallback">資料を整えて表示できませんでした。ネットワーク接続と JavaScript の設定を確認して、開き直してください。以下は原稿です。</p>
<script type="text/markdown" id="ds-source">
---
title: 朝の観察ノート
lead: 毎朝、葉の枚数と土の状態を記録します。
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
<script src="https://chemitaro.github.io/document-design/v1/document-design.js"></script>
</body>
</html>
```

[この HTML を開く](examples/browser.html) · [部品の書き方](docs/components.md) · [図の書き方](docs/diagrams.md) · [表と図を含む Markdown](examples/minimal.md)

## 読み込みと原稿の書き方

末尾の `script` 1行で、CSS、Marked、表示部品をまとめた JavaScript を読み込みます。`ds-source` の後ろに配置してください。拡張を使うときは `async` や `defer` を付けず、その直後に `ds-extensions` を置きます。ほかのページスクリプトと共有する場合は `window.marked` や `window.DS` が設定されることに注意してください。

```html
<script src="https://chemitaro.github.io/document-design/v1/document-design.js"></script>
```

- 先頭の `---` の間に `title` を書き、本文の見出しには `##` を使います。改行は LF を使ってください。
- 手書きするときは **原稿の中の** `</script` を `<\/script`、`<!--` を `<\!--` と書きます。コード例も同じです。もともと `<` と `/script` または `!--` の間にバックスラッシュがあれば、もう一つ足します。実際に要素を閉じるタグはそのまま残します。下の CLI は原稿を保存するときにこの変換を行います。
- 配信を受けられないときや JavaScript が無効なときは、約2秒で案内と原稿の文字が表示されます。上の `style`、案内、原稿の3つを残してください。原稿表示では保護用のバックスラッシュも見えます。ページでスタイルまで禁止されている場合はこの表示を利用できないことがあります。

## 版を選ぶ

通常の `v1` は後方互換のある修正を受け取ります。保存した HTML も次に読み込むときに表示が変わり得ます。特定の版を使う場合は、最小例の末尾の1行を次の **いずれか一つ** に置き換えます。

### GitHub Pages の固定版

```html
<script src="https://chemitaro.github.io/document-design/v1.0.0/document-design.js" integrity="sha384-tV7+eshSv2AKo2KpmXa452ApUJ0KdtoEmtI94uTOUYjCpDMbJN4I1JoVRe+nx68H" crossorigin="anonymous"></script>
```

### jsDelivr から GitHub のタグを指定する場合

```html
<script src="https://cdn.jsdelivr.net/gh/chemitaro/document-design@v1.0.0/docs/v1.0.0/document-design.js" integrity="sha384-tV7+eshSv2AKo2KpmXa452ApUJ0KdtoEmtI94uTOUYjCpDMbJN4I1JoVRe+nx68H" crossorigin="anonymous"></script>
```

固定版はファイルの内容を変えずに保持し、修正には新しい版を使います。`integrity` は受信したスクリプトのバイトを確認します。別オリジンでは配信元の CORS 対応が必要です。不一致や通信エラーのときは、原稿表示に戻ります。更新される `v1` はこの固定ハッシュを付けません。後から取得する図のライブラリや書体、原稿の内容はこの検査の範囲外です。

## 接続先と扱える資料

- 配信版では閲覧時に GitHub Pages または指定した CDN へ接続します。原稿はブラウザ内で処理します。読み込んだ JavaScript は資料にアクセスできます。接続先には通常のリクエスト情報が届きます。
- 図には UNPKG の `@plantuml/core@1.2026.6` の `viz-global.js` と `plantuml.js` を使います。接続できないと図が表示されない場合があります。図が伝える結論は本文にも書いてください。
- コードの色分けには UNPKG の `@highlightjs/cdn-assets@11.11.1/highlight.min.js` を使い、取得できない場合は色なしで表示します。
- Google Fonts で BIZ UDPGothic の400と700を指定します。**書体ファイルの版は固定されない。閲覧時にGoogleへ接続する。読めないときは端末の書体で表示する。** 接続先は `fonts.googleapis.com` と `fonts.gstatic.com` です。
- Marked は HTML を無害化しません。原稿、HTML、拡張は信頼できるものに限ってください。原稿に画像などを記述すると追加の通信が発生します。外部接続や外部スクリプトを許可できない資料には使用条件を確認してください。閲覧環境の CSP によっては描画や通信に制限があります。

## コマンドで HTML を作る

原稿からまとめて作る場合や端末に表示部品を持ち出す場合には CLI も使えます。Node.js 24.2 以上、npm の npx、Git、初回取得時の GitHub 接続を用意します。既存の Markdown がなくても、ひな形から始められます。

```sh
npx 'github:chemitaro/document-design#v1.0.0' new guide.html --title '観察の手順'
npx 'github:chemitaro/document-design#v1.0.0' wrap draft.md note.html
npx 'github:chemitaro/document-design#v1.0.0' wrap draft.md portable.html --inline
npx 'github:chemitaro/document-design#v1.0.0' validate note.html
```

`new` と `wrap` は既定で上の `v1` を読み込む小さな HTML を作ります。末尾に `--inline` を付けると本文、スタイル、Markdown 変換器、目次や検索を HTML に内包します。後者は配信元に接続できない場所でも JavaScript が動けば基本表示が可能です。**図、色分け、書体の接続条件は両方で共通です。** 読む人は Node.js やこのリポジトリを用意する必要がありません。

### 編集と更新

```sh
npx 'github:chemitaro/document-design#v1.0.0' source note.html > edit.md
npx 'github:chemitaro/document-design#v1.0.0' set-source note.html edit.md
npx 'github:chemitaro/document-design#v1.0.0' upgrade note.html --check
```

- `source FILE.html` は原稿を抽出します。リダイレクト先には新しいファイル名を選び、末尾の空白は生成時に整えられる点に注意してください。`set-source FILE.html INPUT.md` は枠を維持し、原稿・表題・言語を直接更新します。
- `upgrade FILE.html --check` はこの版で組み直した HTML と全文一致なら終了値0、差分があれば3です。配信先の現在のバイトは確認しません。`upgrade FILE.html` は既存の配信形式や単体形式を保ち、原稿と拡張から枠を作り直します。`upgrade FILE.html --inline` で配信形式を単体形式にできます。単体形式から配信形式に移す際は `source` と `wrap` で別の出力を作ります。
- `wrap INPUT.md OUTPUT.html --extensions FILE.js` で独自部品を登録できます。`new` と `wrap` で既存の出力を置き換えるには `--force` が必要です。`set-source` と `upgrade` はバックアップした複製で試してください。原稿と拡張の外の手作業の変更は再生成で失われる場合があります。
- `validate FILE.html` は信頼できる日本語の HTML をブラウザで実行し、図、操作、画面幅を検査します。[必要なブラウザと検査手順](docs/diagrams.md)を参照してください。

npx は取得したコードを実行します。発行元とタグを確認し、初回の確認メッセージを読んで進めてください。Git 依存を禁止する設定では実行できません。再現が必要な場合はタグに対応する完全なコミット SHA を記録し、`#v1.0.0` の部分を `#` とその SHA に置き換えます。`--version` で CLI 版を確認できます。CLI の版と閲覧時に取得する版は独立です。

更新時は旧 HTML を保存し、複製の `source` と `validate` を確認してから切り替えます。戻すときは旧 HTML と、必要に応じて以前の固定 URL・整合性ハッシュの組、または保存した単体版を使います。

## ソースから配信用 JavaScript を作る

依存パッケージのインストールは不要です。`npm run build` が `docs/v1/document-design.js` と `docs/v1.0.0/document-design.js` を生成します。`npm run check` で生成元との一致、`npm test` で追加の回帰試験を確認します。固定版と内容が異なれば生成を中止します。公開済みの固定版を上書きせず、新しい版では版番号、URL、SRI と作例を一緒に更新します。

## 許諾

自作部分は [MIT](LICENSE) です。[第三者の表示](THIRD_PARTY_NOTICES.md)と [Marked の許諾原文](assets/design-system/vendor/marked.LICENSE.md) を同梱します。配信版は JavaScript 冒頭のコメント、単体版は HTML の `id="ds-licenses"` に原文を含めます。原稿の利用条件は作成者が別に決めます。
