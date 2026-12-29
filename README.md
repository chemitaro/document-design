# document-design

Markdown から、ブラウザで開ける一枚の説明資料を作ります。本文、スタイル、Markdown の変換器、目次や検索を動かす JavaScript が HTML に入ります。読む人は Node.js やこのリポジトリを用意する必要がありません。

## 最初の一枚

作成には Node.js 24.2 以上、npm の npx、Git、初回取得時の GitHub 接続を用意します。以下はリリースタグ `v1.0.0` 用の例です。既存の Markdown がなくても、ひな形から始められます。

```sh
npx 'github:chemitaro/document-design#v1.0.0' new guide.html --title '観察の手順'
```

`guide.html` を JavaScript が使えるブラウザで開きます。別の場所に持ち出すときも HTML を一つ渡します。原稿や独自のスクリプトはファイル内で読めるので、共有前に内容を確認してください。

既存の原稿を使う場合は、UTF-8 と LF で `draft.md` を保存します。先頭の `title` は必須です。

```markdown
---
title: 観察の手順
lang: ja
---

## 朝にすること

:::summary
- 葉の枚数と土の状態を記録します。
- 一週間分の記録を比べます。
:::
```

```sh
npx 'github:chemitaro/document-design#v1.0.0' wrap draft.md note.html
npx 'github:chemitaro/document-design#v1.0.0' validate note.html
```

[表と図を含む原稿](examples/minimal.md)、[部品の書き方](docs/components.md)、[図の書き方と検証](docs/diagrams.md)も参照できます。

## 原稿を直す

HTML だけを受け取った場合は `source` で Markdown を取り出せます。取り出し先に既存のファイルを指定するとシェルのリダイレクトが上書きするので、新しいファイル名を選んでください。

```sh
npx 'github:chemitaro/document-design#v1.0.0' source note.html > edit.md
```

`edit.md` を修正した後、バックアップを取ってから反映します。

```sh
npx 'github:chemitaro/document-design#v1.0.0' set-source note.html edit.md
npx 'github:chemitaro/document-design#v1.0.0' validate note.html
```

| コマンド | 動き |
|---|---|
| `new OUTPUT.html [--title TITLE]` | 図のあるひな形で作成 |
| `wrap INPUT.md OUTPUT.html [--extensions FILE.js]` | 原稿から作成。必要に応じて資料専用の拡張を入れる |
| `source FILE.html` | 埋め込んだ原稿を標準出力に書く。末尾の空白は作成時に整える |
| `set-source FILE.html INPUT.md` | 本文・タイトル・言語を置き換え、既存のデザインを保つ |
| `upgrade FILE.html --check` | この版の生成結果と全文が一致すれば終了値0、更新差分があれば3。書き込まない |
| `upgrade FILE.html` | 本文と専用拡張を取り出し、指定した版の枠で同じファイルを作り直す |
| `validate FILE.html [--chrome PATH] [--timeout-seconds N]` | 日本語の資料を静的に調べた後、Chrome 系ブラウザで描画を検証する |
| `--version`、`--help` | 使用中のパッケージ版、使い方を表示 |

`new` と `wrap` で既存の出力を置き換える場合は `--force` が必要です。`set-source` と `upgrade` は指定した HTML を直接更新します。契約 v3 の `#ds-source` と `#ds-extensions` の外にある手作業の変更は、枠の再生成で失われる場合があります。

## 接続できない場所での表示

- 本文、基本のレイアウト、目次、検索には埋め込んだ部品を使います。ファイルを単体で開けます。JavaScript やインラインスクリプトを制限する閲覧環境では動作しないことがあります。
- 図がある場合は UNPKG の `@plantuml/core@1.2026.6` から `viz-global.js` と `plantuml.js` を読み、ブラウザ内で描画します。接続できないと図が表示されない場合があります。図が伝える結論は本文にも書いてください。
- コードの色分けには UNPKG の `@highlightjs/cdn-assets@11.11.1/highlight.min.js` を使います。取得できないときは色なしで表示します。
- Google Fonts で BIZ UDPGothic の400と700を指定します。**書体ファイルの版は固定されない。閲覧時にGoogleへ接続する。読めないときは端末の書体で表示する。** 接続先は `fonts.googleapis.com` と `fonts.gstatic.com` です。

## 入力と版の確認

信頼できる原稿、HTML、拡張だけを扱ってください。Marked は HTML を無害化しません。拡張と外部の JavaScript は資料にアクセスできます。画像やリンクなどを原稿に書くと、追加の接続が発生する場合があります。検証器も対象の HTML を実行します。秘密を含む資料や外部接続を許可できない用途には、接続条件を確認してから使用してください。

npx は取得したコードを実行します。発行元と実際のタグを確認し、初回の確認メッセージを読んで進めてください。Git 依存を禁止する設定では実行できません。タグは付け替えられるため、再現が必要なときは対応する完全なコミット SHA を記録し、`#v1.0.0` の部分を `#` とその SHA に置き換えます。タグの指定だけではファイルのハッシュは確認されません。キャッシュや同名コマンドがある場合は `--version` でも確認してください。

新しい版を使う前に原稿と HTML を保存し、新しいタグで `upgrade --check` を試します。差分があればコピーを更新して `source` と `validate` で確かめます。戻すときは以前のタグまたはコミットを指定し、保存した HTML を復元します。既に渡した HTML が自動で書き換わることはありません。

## 手元のソースで試す

依存パッケージのインストールは不要です。ブラウザを使うのは `validate` の段階です。

```sh
node scripts/explanatory-html.mjs wrap examples/minimal.md sample.html
node scripts/explanatory-html.mjs validate sample.html
npm test
```

## 許諾

自作部分は [MIT](LICENSE) です。[第三者の表示](THIRD_PARTY_NOTICES.md)と [Marked の許諾原文](assets/design-system/vendor/marked.LICENSE.md) を同梱します。作成した HTML のソース内では `id="ds-licenses"` を検索すると、実行されないテキストとして全体を読めます。原稿の利用条件は作成者が別に決めます。
