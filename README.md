# document-design

特殊タグ付きの Markdown を、見出し・手順・比較表・グラフ・図のそろった読みやすい HTML 資料にする道具です。説明資料や手順書を作る人と資料作りを任された AI エージェントが、JavaScript を1本読み込むだけで使えます。タグや図を書き間違えると、ページの先頭に原稿の行番号と直し方が出ます。

**[全てのタグの表示と書き方を見本ページで見る](https://chemitaro.github.io/document-design/examples.html)** ・ [タグの一覧から選ぶ](#タグの一覧)

## 最小例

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

## タグの一覧

タグを選び、「最も短い書き方」を `ds-source` の原稿に写して、文字を書き換えます。タグ名のリンク先に、指定できる項目とコピーできる例があります。[全てのタグの表示は見本ページ](https://chemitaro.github.io/document-design/examples.html)で確かめられます。

- 表の中の改行は、原稿でも改行します。行頭の空白も必要です。この README を Markdown のまま読むときは、表の中の `<br>` を改行、`\|` を `|` と読み替えます。
- ブロックのタグは行の先頭から `:::名前 題名 属性=値` で始め、`:::` だけの行で閉じます。題名と属性は必要なときだけ付けます。
- タグの中にタグを入れるときは、外側のコロンを1つ増やします。
- 行内のタグは `:名前[文字]{属性}` と書きます。直前が半角の英数字のときは、間に空白を入れます。
- 使えるタグは次の表のものです（独自の拡張で追加したものを除く）。普通の段落、リスト、表、リンクは Markdown のまま書けます。

### ブロックのタグ

#### 文章を整理する

| タグ | 何を伝えるときに使うか | 最も短い書き方 |
|---|---|---|
| [`note`](docs/components.md#block-note) | 本文を補う | `:::note`<br>`補足の内容`<br>`:::` |
| [`tip`](docs/components.md#block-tip) | 役に立つコツを伝える | `:::tip`<br>`コツの内容`<br>`:::` |
| [`warning`](docs/components.md#block-warning) | 失敗しやすい点に注意を促す | `:::warning`<br>`注意の内容`<br>`:::` |
| [`danger`](docs/components.md#block-danger) | 元に戻せない操作や大きな害を止める | `:::danger`<br>`危険の内容`<br>`:::` |
| [`success`](docs/components.md#block-success) | うまくいった結果や満たした条件を示す | `:::success`<br>`成功の内容`<br>`:::` |
| [`summary`](docs/components.md#block-summary) | 資料や章の要点を先に見せる | `:::summary`<br>`- 要点`<br>`:::` |
| [`tabs`](docs/components.md#block-tabs) | 環境や立場ごとに読む部分を切り替える | `:::tabs`<br>`### 朝`<br>`朝の内容`<br>`### 夜`<br>`夜の内容`<br>`:::` |
| [`details`](docs/components.md#block-details) | 長い補足を折りたたむ | `:::details`<br>`折りたたむ内容`<br>`:::` |
| [`columns`](docs/components.md#block-columns) | 短い内容を横に並べる | `:::columns`<br>`### 左`<br>`左の内容`<br>`### 右`<br>`右の内容`<br>`:::` |
| [`wide`](docs/components.md#block-wide) | 列の多い表などを横幅いっぱいに広げる | `:::wide`<br>`広げる内容`<br>`:::` |

#### 情報を比べる

| タグ | 何を伝えるときに使うか | 最も短い書き方 |
|---|---|---|
| [`cards`](docs/components.md#block-cards) | 同じ種類の項目をカードで並べる | `:::cards`<br>`### 題名`<br>`説明`<br>`:::` |
| [`compare`](docs/components.md#block-compare) | 複数の案を同じ観点で比べ、推奨を示す | `:::compare 推奨=A案`<br>`観点 \| A案 \| B案`<br>`--- \| --- \| ---`<br>`費用 \| ○ \| △`<br>`:::` |
| [`proscons`](docs/components.md#block-proscons) | 1つの案の長所と短所を並べる | `:::proscons`<br>`### 長所`<br>`良い点`<br>`### 短所`<br>`困る点`<br>`:::` |
| [`beforeafter`](docs/components.md#block-beforeafter) | 変更の前と後を並べる | `:::beforeafter`<br>`### 変更前`<br>`前の状態`<br>`### 変更後`<br>`後の状態`<br>`:::` |
| [`decision`](docs/components.md#block-decision) | 何を、なぜ決めたかを記録する | `:::decision 題名`<br>`### 決定`<br>`決めた内容`<br>`### 理由`<br>`決めた理由`<br>`:::` |

#### 流れと構造を示す

| タグ | 何を伝えるときに使うか | 最も短い書き方 |
|---|---|---|
| [`steps`](docs/components.md#block-steps) | 順番どおりに進める作業を示す | `:::steps`<br>`1. 最初の作業`<br>`2. 次の作業`<br>`:::` |
| [`flow`](docs/components.md#block-flow) | 処理や状態が進む段階を矢印でつなぐ | `:::flow`<br>`- 観察`<br>`- 記録`<br>`:::` |
| [`timeline`](docs/components.md#block-timeline) | 出来事を時間の順に並べる | `:::timeline`<br>`- **4月1日** — 出来事`<br>`:::` |
| [`layers`](docs/components.md#block-layers) | 役割の違う層を積み重ねて示す | `:::layers`<br>`- **画面** — 役割`<br>`- **保存** — 役割`<br>`:::` |
| [`tree`](docs/components.md#block-tree) | ファイルやフォルダーの配置を示す | `:::tree`<br>`notes/`<br>`  april.md`<br>`:::` |
| [`walkthrough`](docs/components.md#block-walkthrough) | 長い手順を1画面ずつ進めて見せる | `:::walkthrough`<br>`### 手順1`<br>`最初の内容`<br>`### 手順2`<br>`次の内容`<br>`:::` |
| [`guide`](docs/components.md#block-guide) | 質問に答えながら答えへ進める | `:::guide`<br>`- 土が乾いていますか？`<br>`  - はい`<br>`    - 水をあげる`<br>`  - いいえ`<br>`    - 明日確かめる`<br>`:::` |

#### データと業務資料

| タグ | 何を伝えるときに使うか | 最も短い書き方 |
|---|---|---|
| [`metrics`](docs/components.md#block-metrics) | 主要な数値を大きく見せる | `:::metrics`<br>`- 5枚 \| 葉の数`<br>`:::` |
| [`chart`](docs/components.md#block-chart) | 数値の推移（`line`）や大小（`bar`）をグラフにする | `:::chart bar title="葉の枚数"`<br>`日 \| 枚数`<br>`--- \| ---`<br>`初日 \| 3`<br>`七日目 \| 5`<br>`:::` |
| [`datatable`](docs/components.md#block-datatable) | 行の多い表を絞り込み・並べ替えできる形で見せる | `:::datatable`<br>`日 \| 枚数`<br>`--- \| ---`<br>`初日 \| 3`<br>`:::` |
| [`keyvalue`](docs/components.md#block-keyvalue) | 設定や基本情報を項目と値で並べる | `:::keyvalue`<br>`- 項目 \| 値`<br>`:::` |
| [`raci`](docs/components.md#block-raci) | 作業ごとの責任分担を示す | `:::raci`<br>`作業 \| 係 \| 先生`<br>`--- \| --- \| ---`<br>`記録 \| R \| A`<br>`:::` |
| [`risks`](docs/components.md#block-risks) | リスクを優先度の順に並べる | `:::risks`<br>`リスク \| 影響 \| 起きやすさ`<br>`--- \| --- \| ---`<br>`記録忘れ \| 高 \| 中`<br>`:::` |
| [`roadmap`](docs/components.md#block-roadmap) | 時期ごとの計画と今の段階を示す | `:::roadmap`<br>`- **4月** 種まき {done}`<br>`- **5月** 観察 {doing}`<br>`:::` |
| [`progress`](docs/components.md#block-progress) | 複数の作業の進み具合を並べる | `:::progress`<br>`- 記録 \| 60`<br>`:::` |

#### コードと画面

| タグ | 何を伝えるときに使うか | 最も短い書き方 |
|---|---|---|
| [`annotate`](docs/components.md#block-annotate) | コードの行に解説を付ける | `:::annotate`<br>```` ```js ````<br>`const n = 3; // (1)`<br>```` ``` ````<br>`1. 行の解説`<br>`:::` |
| [`terminal`](docs/components.md#block-terminal) | コマンドと出力を見せる | `:::terminal`<br>`$ ls`<br>`README.md`<br>`:::` |
| [`api`](docs/components.md#block-api) | HTTP API の1つの操作を説明する | `:::api GET /v1/plants`<br>`操作の説明`<br>`:::` |
| [`frame`](docs/components.md#block-frame) | 画面の見た目を `browser` か `phone` の枠に描く | `:::frame browser`<br>`画面の内容`<br>`:::` |
| [`example`](docs/components.md#block-example) | Markdown の書き方と表示を並べて見せる | `:::example`<br>`**太字**`<br>`:::` |

#### 理解の確認と参照

| タグ | 何を伝えるときに使うか | 最も短い書き方 |
|---|---|---|
| [`glossary`](docs/components.md#block-glossary) | 用語を説明し、本文に吹き出しを付ける | `:::glossary`<br>`- **用語**: 説明`<br>`:::` |
| [`checklist`](docs/components.md#block-checklist) | 読む人が確かめる項目を並べる | `:::checklist`<br>`- 確かめること`<br>`:::` |
| [`quiz`](docs/components.md#block-quiz) | 選択式の問題で理解を確かめる | `:::quiz 問題文`<br>`- [x] 正解`<br>`- [ ] 誤り`<br>`:::` |
| [`faq`](docs/components.md#block-faq) | 質問と答えを開閉できる形で並べる | `:::faq`<br>`### 質問`<br>`答え`<br>`:::` |
| [`sources`](docs/components.md#block-sources) | 参考にした資料を一覧にする | `:::sources`<br>`- [題名](https://example.com/)`<br>`:::` |

### 行内のタグ

| タグ | 何を伝えるときに使うか | 最も短い書き方 |
|---|---|---|
| [`badge`](docs/components.md#inline-badge) | 分類や種類を小さなラベルで示す | `:badge[毎日]` |
| [`status`](docs/components.md#inline-status) | 作業の状態を示す | `:status[完了]` |
| [`fact`](docs/components.md#inline-fact) | 根拠を確かめた事実だと示す | `:fact[確かめた内容]` |
| [`guess`](docs/components.md#inline-guess) | まだ確かめていない推測だと示す | `:guess[推測の内容]` |
| [`mark`](docs/components.md#inline-mark) | 読み落としてほしくない言葉を強調する | `:mark[大切な言葉]` |
| [`term`](docs/components.md#inline-term) | `glossary` に書いた用語の説明を吹き出しで出す | `:term[用語]` |
| [`abbr`](docs/components.md#inline-abbr) | 略語の説明を吹き出しで出す | `:abbr[CSV]{title="カンマ区切りの形式"}` |
| [`ref`](docs/components.md#inline-ref) | `id=leaves` を付けた図やグラフへ番号付きでリンクする | `:ref[leaves]` |
| [`copy`](docs/components.md#inline-copy) | クリックでコピーできる値を置く | `:copy[DEMO-01]` |
| [`kbd`](docs/components.md#inline-kbd) | キー操作を示す | `:kbd[Ctrl+K]` |
| [`btn`](docs/components.md#inline-btn) | 画面のボタン名を示す | `:btn[保存]` |
| [`progress`](docs/components.md#inline-progress) | 文中に小さな進み具合の棒を置く | `:progress[70]` |
| [`icon`](docs/components.md#inline-icon) | 文中にアイコンを置く | `:icon[book]` |

### コードブロックと図

| タグ | 何を伝えるときに使うか | 最も短い書き方 |
|---|---|---|
| [コードブロック](docs/components.md#code-fence) | コードを言語名とコピーのボタン付きで見せる | ```` ```js ````<br>`const n = 3;`<br>```` ``` ```` |
| [`plantuml`](docs/components.md#diagram-plantuml) | 関係・順序・構造を図で見せる | ```` ```plantuml ````<br>`@startuml`<br>`A -> B`<br>`@enduml`<br>```` ``` ```` |
| [`puml`](docs/components.md#diagram-puml) | `plantuml` の別名。同じ図になる | ```` ```puml ````<br>`@startuml`<br>`A -> B`<br>`@enduml`<br>```` ``` ```` |

図の種類と使えない命令は[図の書き方](docs/diagrams.md)にあります。

## 読み込みと原稿の書き方

末尾の `script` 1行で、CSS、Marked、表示部品をまとめた JavaScript を読み込みます。`ds-source` の後ろに配置してください。拡張を使うときは `async` や `defer` を付けず、その直後に `ds-extensions` を置きます。ほかのページスクリプトと共有する場合は `window.marked` や `window.DS` が設定されることに注意してください。

```html
<script src="https://chemitaro.github.io/document-design/v1/document-design.js"></script>
```

- 先頭の `---` の間に `title` を書き、本文の見出しには `##` を使います。改行は LF を使ってください。`title` のほかに書ける項目は `lead`、`lang`、`category`、`audience`、`updated`、`status`、`version`、`docid`、`tags`、`autoterms` です。
- 手書きするときは **原稿の中の** `</script` を `<\/script`、`<!--` を `<\!--` と書きます。コード例も同じです。もともと `<` と `/script` または `!--` の間にバックスラッシュがあれば、もう一つ足します。実際に要素を閉じるタグはそのまま残します。下の CLI は原稿を保存するときにこの変換を行います。
- 配信を受けられないときや JavaScript が無効なときは、約2秒で案内と原稿の文字が表示されます。上の `style`、案内、原稿の3つを残してください。原稿表示では保護用のバックスラッシュも見えます。ページでスタイルまで禁止されている場合はこの表示を利用できないことがあります。

タグと図は、次の決まりに沿って書きます。外れた箇所の多くは、原稿の誤りとして行番号と直し方が出ます。

- 値に空白があるときは `title="4月 葉の枚数"` のように `"` で囲みます。題名を付けられるタグでは、囲み忘れても誤りにならず、空白の後ろが題名として扱われます。使える属性はタグごとに決まっていて、[部品の書き方](docs/components.md)にあります。
- `### 見出し` で区切るタグでは、見出しごとに本文を書きます。表を入れるタグでは、全ての行の列数を見出しとそろえます。
- `chart` の値は数値だけにし、単位は `unit="枚"` で付けます。
- `id` は文書内で重ねません。`:ref[名前]` には `id=名前` の図かグラフ、`:term[用語]` には `glossary` の同じ用語が要ります。
- 図は1つの囲みに1つだけ書き、`@startuml` と `@enduml` のように開始行と終了行をそろえます。`!include` などの外部の取り込みは使えません。

## 書き間違いを見つける

原稿に誤りがあると、ページの先頭に件数と一覧が出ます。それぞれに原稿の行番号、原因、直し方、該当箇所への移動先が付き、本文は表示できるところまで表示します。一覧に従って `ds-source` を直し、再読込してください。誤りが0件なら何も出ません。

- 調べるのは、タグと属性の書き方、参照先、図の文法、描画の結果です。文章の内容が正しいかどうかは判定しません。
- 書体、図、色分けの部品を取得できなかったことは、原稿の誤りと分けて扱い、件数に入れません。
- プログラムからは `window.DS.issues` で同じ結果を読めます。`status` は `running`、`ok`、`error` のいずれかです。`errors` の各項目に `code`、`line`、`message`、`fix`、`target` があり、`line` は行を特定できないときに `null` になります。通信の問題は `external` に入ります。`manuscript` が `checked` なら、原稿の検査まで済んでいます。

ブラウザを開かずに調べるときは、次のコマンドを使います。AI エージェントに資料を任せる場合もこれで確かめられます。

## コマンドで原稿を検査する

```sh
npx 'github:chemitaro/document-design#v1.2.0' check guide.html
```

**資料の提出基準は、この検査の誤りが0件であることだけです。** `OK` と表示されれば完成です。誤りが出たら、示された行を直してもう一度実行します。`draft.md` のような Markdown も、HTML も、同じように指定できます。

| 終了値 | 意味 | 次にすること |
|---:|---|---|
| 0 | 誤りなし。標準出力は `OK` の1行だけ | 提出できます |
| 1 | 原稿か HTML に誤りがある。標準エラー出力に行、原因、直し方が出る | 示された行を直します |
| 2 | 使い方の誤り、ファイルを読めない、実行環境の異常。原稿の合否は出ていない | メッセージに従い、指定、Node.js、導入状態を直します |

誤りは次の形で出ます。

```text
原稿 5行目　不明なブロック「unknown」です。 一覧のブロック名を使うか DS.component で登録してください。
```

`原稿` の行番号は、Markdown ではファイルの先頭を1行目とします。HTML では `ds-source` の開始タグの直後にある改行を1つだけ除き、そこからを1行目とします。開始タグと同じ行から書き始めた原稿では、その行が1行目です。どちらも、前置きの `---` より前に空行があれば、その空行も数えます。HTML の枠に誤りがあるときは、`HTML` とそのファイルの行番号が出ます。

- **用意するもの：** Node.js 24.2 以上、npm の npx、Git です。初回は、CLI を GitHub から、図の検査に使う `@plantuml/core@1.2026.6` を npm から取得します。Chrome は要りません。
- **検査の動き：** 原稿の検査は手元の Node.js で行います。原稿や拡張のコードを実行せず、外部へ送りません。図の文法も Node.js の中で調べます。
- **拡張を使う資料：** `ds-extensions` では、`DS.component("名前", …)` と `DS.inline("名前", …)` のように、名前の文字列を渡して直接呼び出します。`check` はコードを実行せずにこの形から名前を読み取るので、`const add = DS.component` のような別名を通した登録や、変数や式で作った名前は確認できず、不明なタグの誤りになります。Markdown には拡張が入らないので、`wrap` で作った HTML を検査してください。

名前の似たコマンドは目的が違います。`check` の代わりにはなりません。

| コマンド | 調べること | 差や誤りがあったとき |
|---|---|---|
| `check FILE` | 資料の原稿 | 原稿を直す |
| `upgrade FILE.html --check` | HTML の枠がこの CLI の版と同じか。違えば終了値3 | `upgrade FILE.html` で枠を作り直す |
| `validate FILE.html` | 表示部品や新しい拡張が実際のブラウザで動くか。通常の資料では使わない | [表示部品と拡張の検査](docs/diagrams.md#表示部品と拡張をブラウザで検査する)を参照する |
| `npm run check` | このリポジトリの生成元と配信用 JavaScript が一致するか | `npm run build` を実行する。詳しくは末尾の「ソースから配信用 JavaScript を作る」 |

## 版を選ぶ

通常の `v1` は後方互換のある修正を受け取ります。保存した HTML も次に読み込むときに表示が変わり得ます。書き間違いの一覧も、`v1` を読み込む保存済みの資料に付きます。特定の版を使う場合は、最小例の末尾の1行を次の **いずれか一つ** に置き換えます。

### GitHub Pages の固定版

```html
<script src="https://chemitaro.github.io/document-design/v1.2.0/document-design.js" integrity="sha384-P0euwv9OdOr/I3McsEXBWHOujnCv6h7K6KH52iuuAUjutqoIEBDyXp6T1RjkyFd1" crossorigin="anonymous"></script>
```

### jsDelivr から GitHub のタグを指定する場合

```html
<script src="https://cdn.jsdelivr.net/gh/chemitaro/document-design@v1.2.0/docs/v1.2.0/document-design.js" integrity="sha384-P0euwv9OdOr/I3McsEXBWHOujnCv6h7K6KH52iuuAUjutqoIEBDyXp6T1RjkyFd1" crossorigin="anonymous"></script>
```

固定版はファイルの内容を変えずに保持し、修正には新しい版を使います。以前の `v1.0.0`、`v1.1.0`、`v1.1.1` も、同じ URL から同じ内容の描画スクリプトを引き続き使えます。書き間違いの一覧は `v1.1.0` からの機能です。新しい版へ移すときは、URL と `integrity` を組で置き換えます。`integrity` は受信したスクリプトのバイトを確認します。別オリジンでは配信元の CORS 対応が必要です。不一致や通信エラーのときは、原稿表示に戻ります。更新される `v1` はこの固定ハッシュを付けません。後から取得する図のライブラリや書体、原稿の内容はこの検査の範囲外です。
`v1.2.0` では、コードブロックのコピーのボタンを押してコピーできても「コピーしました」と表示されない問題を直しました。

## 接続先と扱える資料

- 配信版では閲覧時に GitHub Pages または指定した CDN へ接続します。原稿はブラウザ内で処理します。読み込んだ JavaScript は資料にアクセスできます。接続先には通常のリクエスト情報が届きます。
- ページの図には UNPKG の `@plantuml/core@1.2026.6` の `viz-global.js` と `plantuml.js` を使います。接続できないと図が表示されない場合があります。図が伝える結論は本文にも書いてください。
- コードの色分けには UNPKG の `@highlightjs/cdn-assets@11.11.1/highlight.min.js` を使い、取得できない場合は色なしで表示します。
- Google Fonts で BIZ UDPGothic の400と700を指定します。**書体ファイルの版は固定されない。閲覧時にGoogleへ接続する。読めないときは端末の書体で表示する。** 接続先は `fonts.googleapis.com` と `fonts.gstatic.com` です。
- Marked は HTML を無害化しません。原稿、HTML、拡張は信頼できるものに限ってください。原稿に画像などを記述すると追加の通信が発生します。外部接続や外部スクリプトを許可できない資料には使用条件を確認してください。閲覧環境の CSP によっては描画や通信に制限があります。

## コマンドで HTML を作る

原稿からまとめて作る場合や端末に表示部品を持ち出す場合にも CLI を使えます。用意するものは[検査](#コマンドで原稿を検査する)と同じです。既存の Markdown がなくても、ひな形から始められます。

```sh
npx 'github:chemitaro/document-design#v1.2.0' new guide.html --title '観察の手順'
npx 'github:chemitaro/document-design#v1.2.0' wrap draft.md note.html
npx 'github:chemitaro/document-design#v1.2.0' wrap draft.md portable.html --inline
npx 'github:chemitaro/document-design#v1.2.0' check note.html
```

`new` と `wrap` は既定で上の `v1` を読み込む小さな HTML を作ります。末尾に `--inline` を付けると本文、スタイル、Markdown 変換器、目次や検索を HTML に内包します。後者は配信元に接続できない場所でも JavaScript が動けば基本表示が可能です。**図、色分け、書体の接続条件は両方で共通です。** 読む人は Node.js やこのリポジトリを用意する必要がありません。

### 編集と更新

```sh
npx 'github:chemitaro/document-design#v1.2.0' source note.html > edit.md
npx 'github:chemitaro/document-design#v1.2.0' set-source note.html edit.md
npx 'github:chemitaro/document-design#v1.2.0' upgrade note.html --check
```

- `source FILE.html` は原稿を抽出します。リダイレクト先には新しいファイル名を選び、末尾の空白は生成時に整えられる点に注意してください。`set-source FILE.html INPUT.md` は枠を維持し、原稿・表題・言語を直接更新します。
- `upgrade FILE.html --check` はこの版で組み直した HTML と全文一致なら終了値0、差分があれば3です。配信先の現在のバイトは確認しません。`upgrade FILE.html` は既存の配信形式や単体形式を保ち、原稿と拡張から枠を作り直します。`upgrade FILE.html --inline` で配信形式を単体形式にできます。単体形式から配信形式に移す際は `source` と `wrap` で別の出力を作ります。
- `wrap INPUT.md OUTPUT.html --extensions FILE.js` で独自部品を登録できます。`new` と `wrap` で既存の出力を置き換えるには `--force` が必要です。`set-source` と `upgrade` はバックアップした複製で試してください。原稿と拡張の外の手作業の変更は再生成で失われる場合があります。

`set-source` と、`--check` を付けない `upgrade` は、書き込む前に HTML の作りを確かめます。正規の通常版の URL、固定版の URL と `integrity` の正しい組、既知の単体版の描画スクリプトのどれか1つを使い、原稿と拡張が重複していないものだけを更新します。その場合は、`upgrade --inline` で単体版に変えるときを除き、通常版・固定版・単体版の選択を保ちます。拡張も残ります。原稿が変わるのは `set-source` だけです。

古い、または判別できない作り、必要な要素の欠落、方式の混在、要素の重複があれば、終了値2で止まり、元のファイルは変わりません。古い単体版には、版の表示が同じでも `<\/script` などを元の文字に戻す規則が違うものがあります。止まったときは、次の手順で新しいファイルに移します。

1. 元の HTML を別の場所に退避します。
2. 保存してある元の Markdown と拡張を複製し、通常版・固定版・単体版のどれで作ったかを確かめます。`source` の出力は元の原稿と違うことがあるので、照合せずに使わないでください。
3. 複製から `wrap` で別名の HTML を作ります。拡張があれば `--extensions FILE.js`、単体版なら `--inline` を付けます。固定版なら、読み込みの1行を[固定版の行](#版を選ぶ)に置き換えます。
4. 新しい HTML の `check` が `OK` になったら切り替えます。内容を判別できないまま、古いファイルに書き戻さないでください。

`source` と `upgrade --check` は読み取るだけです。結果が出ても、そのファイルを更新できるという意味ではありません。

npx は取得したコードを実行します。原稿を実行しない `check` でも、CLI とその依存パッケージのコードは手元で動きます。発行元とタグを確認し、初回の確認メッセージを読んで進めてください。Git 依存を禁止する設定では実行できません。再現が必要な場合はタグに対応する完全なコミット SHA を記録し、`#v1.2.0` の部分を `#` とその SHA に置き換えます。`--version` で CLI 版を確認できます。CLI の版と閲覧時に取得する版は独立です。

更新時は旧 HTML を保存し、更新した複製の `check` が `OK` になったら切り替えます。戻すときは旧 HTML と、必要に応じて以前の固定 URL・整合性ハッシュの組、または保存した単体版を使います。

## 自分のアプリに組み込む

描画部品を手元に置き、読み込みと起動の順番を自分のアプリで決めたい場合は、[組み込みの手順](docs/embedding.md)を参照してください。資料を作るだけなら不要です。通常の `v1`、固定版、`--inline` の使い方と動きは変わりません。

## ソースから配信用 JavaScript を作る

`npm run build` が `docs/v1/document-design.js` と `docs/v1.2.0/document-design.js` を生成します。生成に依存パッケージは不要です。`npm run check` で生成元との一致を確認し、`v1` だけがずれていれば `npm run build` で作り直します。`npm test` は回帰試験です。先に `npm install` で `@plantuml/core@1.2026.6` を入れてください。固定版と内容が異なれば生成を中止します。公開済みの固定版を上書きせず、新しい版では版番号、URL、SRI と作例を一緒に更新します。

デザインシステムを変えたときと、資料専用の拡張を新しく書いたときは、[実際のブラウザでの検査](docs/diagrams.md#表示部品と拡張をブラウザで検査する)も行います。

## 許諾

自作部分は [MIT](LICENSE) です。[第三者の表示](THIRD_PARTY_NOTICES.md)と [Marked の許諾原文](assets/design-system/vendor/marked.LICENSE.md) を同梱します。配信版は JavaScript 冒頭のコメント、単体版は HTML の `id="ds-licenses"` に原文を含めます。原稿の利用条件は作成者が別に決めます。
