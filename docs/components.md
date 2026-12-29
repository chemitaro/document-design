# 部品の書き方

[最小の原稿](../examples/minimal.md)をコピーして試せます。本文は Markdown で書き、補足、比較、手順などに下のタグを使います。必要な要素だけを選んでください。

## 文書の骨組み

```markdown
---
title: 朝の観察ノート
lead: 毎朝、葉の枚数を記録します。
lang: ja
category: 観察記録
audience: 初めて植物を育てる人
status: 下書き
version: 1.0
docid: DEMO-01
tags: [植物, 観察]
---

## 観察の手順

### 葉を数える

広がっている葉だけを数えます。
```

先頭の `title` は必須です。`updated` は更新日、`autoterms: false` は用語の自動リンクを止める設定です。章は `##`、節は `###` から始めます。目次、章番号、図番号、読了時間は自動で作られます。

## 初めての部品

```markdown
:::steps
1. **調べる** — 土の表面に触れます。
2. **書く** — 乾いているかどうかを記録します。
:::

:::tip 記録のコツ
毎日同じ時刻に観察しましょう。
:::
```

## タグの書き方

- ブロックのタグは `:::名前 ラベル 属性=値` で始め、`:::` で閉じます。中身はMarkdownで書けます。
- タグを入れ子にするときは、外側のコロンを1つ増やします（`::::tabs` の中に `:::note` など）。
- 行内のタグは `:名前[文字]{属性}` と書きます。
- 見出しを区切りに使うタグ（`cards`・`tabs` など）は、タグの中で最も大きい見出し（多くは `###`）ごとに分けます。見出しの末尾の `{icon=… badge=…}` は、その見出しの設定です。
- 項目を「題名」と「説明」に分けるタグは、`- **題名** — 説明 {設定}` の形で書きます。
- アイコン名（`icon=`）は、この文書の末尾の一覧から選びます。存在しない名前は検証で失敗します。

## 内容に合うタグを選ぶ

| 伝えたいこと | タグ |
|---|---|
| 資料の要点 | `summary` |
| 補足・ヒント・注意・危険・成功 | `note` `tip` `warning` `danger` `success` |
| 構成要素の一覧 | `cards`、層の積み重ねは `layers` |
| 案の比較と推奨 | `compare`、長所と短所は `proscons`、変更前後は `beforeafter` |
| 設計判断の記録 | `decision` |
| 順番のある作業 | `steps`、処理段階の流れは `flow` |
| 1画面ずつ見せたい手順・流れ | `walkthrough` |
| 状況に応じた判断 | `guide` |
| コードの読み方 | `annotate`、コマンドと出力は `terminal` |
| APIの仕様 | `api` |
| 設定値・一覧データ | `datatable`（絞り込み・並べ替え）、項目と値は `keyvalue` |
| 画面の説明 | `frame` |
| 数値の推移・内訳 | `chart`、主要な数値は `metrics` |
| 責任分担・リスク・計画 | `raci` `risks` `roadmap` `progress` |
| 用語の説明 | `glossary`（本文の言葉に吹き出しが自動で付く） |
| 理解の確認 | `quiz` `checklist` `faq` |
| 図 | ```` ```plantuml ````（[図の書き方](diagrams.md)） |

## ブロックのタグ

### 文章を整理する

| タグ | 書き方 | 補足 |
|---|---|---|
| `note` `tip` `warning` `danger` `success` | `:::warning 題名`＋本文 | 題名を省くと「注意」などになる。種類の文字とアイコンが必ず表示される |
| `summary` | `:::summary 題名`＋箇条書き | 番号付きの要点 |
| `tabs` | `:::tabs`＋`### タブ名`ごとの本文 | 矢印キーでも切り替わる。検索で見つかったタブは自動で開く |
| `details` | `:::details 題名 open` | `open` で最初から開く |
| `columns` | `:::columns`＋`### 列の題名`ごとの本文 | 枠のない段組み |
| `wide` | `:::wide`＋本文 | 中身を画面の横幅いっぱいに広げる |

### 情報を比べる

| タグ | 書き方 | 補足 |
|---|---|---|
| `cards` | `:::cards cols=2 wide`＋`### 題名 {icon=… badge=A,B href=… more=…}` | `href` でカード全体がリンクになる |
| `compare` | `:::compare 推奨=列見出し`＋表 | セル先頭の ✓ ○ ◎ △ ✗ × が印になる。狭い画面では案ごとのカード |
| `proscons` | `:::proscons`＋`### 長所`、`### 短所` | 1つ目が長所、2つ目が短所 |
| `beforeafter` | `:::beforeafter`＋`### 変更前`、`### 変更後` | |
| `decision` | `:::decision 題名 status=決定済み date=2026-04-12`＋`### 決定` `### 理由` `### 採用しなかった案` `### 影響` | 状態の言葉でバッジの色が変わる |

### 流れと構造を示す

| タグ | 書き方 | 補足 |
|---|---|---|
| `steps` | `:::steps horizontal`＋番号付きリスト `1. **題名** — 説明` | `horizontal` で横並び |
| `flow` | `:::flow`＋`- **段階** — 説明 {icon=…}` | 5項目以上で自動的に横幅いっぱい |
| `timeline` | `:::timeline`＋`- **日付** — 出来事 {now}` | `{now}` が「現在」 |
| `layers` | `:::layers`＋`- **層** — 説明 \`タグ\`` | 上から下へ積み重なる |
| `tree` | `:::tree`＋字下げしたパス | `# 説明`、行頭の `+` `-` `~` で追加・削除・変更 |
| `walkthrough` | `::::walkthrough 題名`＋`### 手順名`ごとの本文 | 前へ・次へ、矢印キー、「すべて表示」。手順の中に図や `frame` も書ける |
| `guide` | `:::guide 題名`＋入れ子の箇条書き | 下の「判断ガイドの書き方」を参照 |

### データと業務資料

| タグ | 書き方 | 補足 |
|---|---|---|
| `metrics` | `:::metrics`＋`- 値 \| 名前 \| 補足 {good spark=1,2,3}` | `{good}` `{bad}` で増減の色、`spark=` で推移グラフ |
| `chart` | `:::chart line title="…" unit="ms" target=300 targetLabel="目標"`＋表 | `line` か `bar`。1列目が項目、2列目以降が系列（4系列まで） |
| `datatable` | `:::datatable 題名`＋表 | 絞り込みと並べ替え。数値の列は数値順 |
| `keyvalue` | `:::keyvalue cols=1`＋`- 項目 \| 値` | |
| `raci` | `:::raci`＋表（セルに R・A・C・I） | 責任者（A）が1人でない行に注意が出る |
| `risks` | `:::risks`＋表（「影響」「起きやすさ」の列に 高・中・低） | 優先度を計算して並べ、ヒートマップを付ける |
| `roadmap` | `:::roadmap`＋`- **期間** 名前 — 説明 {done}` | `{done}` `{doing}` `{todo}` `{hold}` |
| `progress` | `:::progress 題名`＋`- 名前 \| 割合 \| 補足 {warn}` | 100で完了、`{warn}` で遅れ |

### コードと画面

| タグ | 書き方 | 補足 |
|---|---|---|
| `annotate` | `:::annotate 題名`＋コードブロック（行末に `// (1)`）＋番号付きリスト | `//` `#` `--` `;` `/* */` `<!-- -->` の印に対応。印はコピーされない |
| `terminal` | `:::terminal title="…"`＋`$ コマンド`、`# 説明`、出力 | コマンドだけをコピーできる |
| `api` | `:::api POST /v1/observations auth=…`＋説明＋`### パラメーター`、`### 例　応答 202`、`### エラー` | 「例」で始まる見出しはタブにまとまる。`{id}` はパスの変数として強調 |
| `frame` | `:::frame browser url="…" caption="…"` または `:::frame phone` | 中に文章・表・`:btn[…]` などで画面を描く |

### 理解の確認

| タグ | 書き方 | 補足 |
|---|---|---|
| `glossary` | `:::glossary`＋`- **用語**（よみ）: 説明` | 本文中の同じ言葉に、各章の最初の1か所だけ吹き出しが自動で付く |
| `checklist` | `:::checklist 題名`＋箇条書き | チェック状態はブラウザーに保存される |
| `quiz` | `:::quiz 問題文`＋`- [x] 正解` `- [ ] 誤り`＋`> 解説` | |
| `faq` | `:::faq`＋`### 質問`ごとの答え | 「すべて開く」 |
| `sources` | `:::sources`＋`- [題名](URL) — 説明` | 出典の一覧 |
| `example` | `::::example 名前 stack tag="…" desc="…"`＋書き方 | 書き方と表示を並べる（部品の説明資料向け） |

### 判断ガイドの書き方

質問の下に選択肢を、選択肢の下に次の質問か答えを書きます。子を持たない項目が答えになります。

```markdown
:::guide 水やりの目安
- 土が乾いていますか？
  - はい
    - **水をあげます。**
  - いいえ
    - **次の朝にもう一度確認します。**
:::
```

## 行内のタグ

| タグ | 例 | 用途 |
|---|---|---|
| `term` | `:term[本葉]` | 用語集の説明を吹き出しで出す（自動リンクで足りない場所に使う） |
| `ref` | `:ref[overview]` | `id=overview` の図への番号付きリンク。指すと図の縮小版が出る |
| `status` | `:status[完了]` | 完了・進行中・未着手・予定・保留・中止・要確認 |
| `badge` | `:badge[同期]{tone=info}` | tone は accent・info・success・warning・danger・solid |
| `fact` `guess` | `:fact[本番で確認済み]` `:guess[ログ未確認]` | 事実と推測を区別する |
| `copy` | `:copy[DEMO-01]` | クリックでコピーできる値 |
| `abbr` | `:abbr[SLA]{title="サービス品質の約束"}` | 略語の説明 |
| `btn` | `:btn[記録を保存]{primary}` | 画面のボタン名。`{danger}` も使える |
| `progress` | `:progress[70]` | 小さな進み具合のバー |
| `kbd` | `:kbd[⌘+K]` | キー操作 |
| `mark` | `:mark[重要な言葉]` | 強調 |
| `icon` | `:icon[server]` | 文中のアイコン |

脚注は `本文[^名前]` と `[^名前]: 説明` で書きます。

## コードブロック

```` ```ts title="examples/count.ts" {6-9} ln ```` のように、ファイル名（`title`）、強調する行（`{…}`）、行番号（`ln`）を指定できます。```` ```diff ```` は追加と削除の行に色が付きます。色分けはCDNから読み込み、読み込めない場合は色なしで表示します。

## 資料専用の拡張

既存のタグを組み合わせても表現できない場合は、独自の部品を登録できます。次の内容を `leaf.js` に保存します。

```js
DS.component("leaf", () => "<strong>観察メモ</strong>");
```

原稿に `:::leaf` の行と、次の行に終端の `:::` を書きます。`wrap draft.md guide.html --extensions leaf.js` で拡張も HTML に収録されます。拡張には信頼できるコードだけを使います。関数が返す文字列は HTML になるため、入力を直接埋め込まないでください。専用の CSS を足す場合は `DS.style(css)` が使えます。

`ctx` には、`label`（ラベル）、`attrs`（属性）、`flags`（値のない属性）、`body`（中身のMarkdown）、`md()`、`inline()`、`sections()`（見出しで分割）、`list()`、`table()` があります。

## アイコン名

dot, info, bulb, alert, octagon, checkCircle, check, x, minus, plus, triangle, plusCircle, minusCircle, fit, fillScreen, fullscreen, fullscreenExit, expand, copy, code, sun, moon, monitor, menu, hash, arrowRight, arrowDown, arrowUp, chevronRight, chevronLeft, chevronDown, external, server, database, cpu, user, shield, clock, zap, layers, file, folder, box, plug, queue, bell, search, book, question, trendUp, trendDown, download, target, branch, terminal, globe, mail, card, cart, pencil, calendar, table, history, sparkle, move, gauge, list, pause, circle, type, flag, sortAsc, sortDesc
