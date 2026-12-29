---
title: 朝の観察ノート
lead: 同じ鉢の様子を毎朝記録し、一週間の変化を比べます。
lang: ja
---

## 観察の手順

:::summary
- 毎朝、葉の枚数と土の状態を記録します。
- 七日目に、初日からの変化をまとめます。
:::

流れを :ref[record] に示します。

```plantuml id=record
@startuml
title 観察から記録まで
actor "観察者" as Reader
participant "ノート" as Notebook
Reader -> Notebook : 日付と葉の枚数を記入
Reader -> Notebook : 土の状態を追記
Notebook --> Reader : 一週間の変化を確認
@enduml
```

## 記録例

| 日 | 葉の枚数 | 土の状態 |
|---|---:|---|
| 初日 | 3 | しっとり |
| 七日目 | 5 | 乾いている |

増えた葉の枚数は次の式で求められます。

```js
const newLeaves = 5 - 3;
```
