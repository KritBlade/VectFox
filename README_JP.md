# VectFox

> 翻訳しているのはこのページだけです。ほかの説明ページはすべて英語です。

VectFox は SillyTavern 用のメモリ拡張で、長編ストーリーのために作りました。すべての返信からイベントを取り出し、その一つひとつをベクトルデータベースに保存して、次の返信に必要なものを AI モデルに渡します。

![License](https://img.shields.io/badge/license-GPLv3-blue) ![Status](https://img.shields.io/badge/status-Active-brightgreen)

**Languages:** [English](README.md) | [繁體中文](README_ZH.md) | **日本語** | [한국어](README_KR.md)

![vectfox-banner](image/vectfox_banner.jpg)

## 目次

- [VectFox とは](#vectfox-とは)
- [SillyTavern の記憶の種類](#sillytavern-の記憶の種類)
- [少ないほど良い：EventBase](#少ないほど良いeventbase)
- [VectFox ではないもの](#vectfox-ではないもの)
- [機能](#機能)
  - [StoryArc](#storyarc)
  - [LoreBase](#lorebase)
  - [Entity-Lore、NPC のエントリーを自動で書く](#entity-lorenpc-のエントリーを自動で書く)
  - [直近の記憶とゴースティング](#直近の記憶とゴースティング)
  - [Agent Mode](#agent-mode)
  - [本当の多言語対応](#本当の多言語対応)
  - [SillyTavern の接続プロファイル](#sillytavern-の接続プロファイル)
  - [スラッシュコマンド](#スラッシュコマンド)
  - [Action ページのツール](#action-ページのツール)
  - [公開 API](#公開-api)
  - [GUI](#gui)
- [インストール](#インストール)
- [最初の設定](#最初の設定)
- [よくある質問とトラブルシューティング](#よくある質問とトラブルシューティング)
- [すべてのページ](#すべてのページ)
- [クレジット](#クレジット)

## VectFox とは

VectFox は超長編ストーリーのために作ったメモリ拡張です。300 メッセージ未満のストーリーは、VectFox にとってはとても短いものです。**300 から 5000+ メッセージのストーリーでよく動きます。**

短いチャットでも使えます。ただ、短いチャットなら、ベクトルデータベースを必要としない素晴らしい拡張がほかにたくさんあります。VectFox は Qdrant を必要とします。Qdrant がなくても SillyTavern 自身のベクトルストレージで動きますが、高度な機能のほとんどは使えません。それに Qdrant を自分で動かす必要はありません。無料のクラウド版があります（[インストール](#インストール)を見てください）。

VectFox はもともと、素晴らしい拡張である VectHare から分岐したものです。当時の私は、英語以外のストーリーでも動くベクトル拡張が必要でした。英語以外のストーリーで、スパースベクトルとデンスベクトルを使った検索を正しくこなせる拡張は、ほとんどありませんでした。今では、ほぼ半分を書き直しています。もちろん、英語のストーリーでも問題なく動きます。

では、なぜベクトルなのか。SillyTavern のコンテキストには限りがあります。2000+ メッセージのストーリーを詰め込もうとするメモリ拡張は、いずれ要約を圧縮するしかなく、残したかった細部が失われます。ベクトルなら、すべてのメッセージを保存しておき、返信の内容とストーリーの状況に合わせて、必要なときに記憶を取り出せます。ただし、保存したものが雑談だらけだと、探しているものが見つからないことがあります。VectFox は、この問題に EventBase で対処しています。今は LoreBase で [Jev](https://typesafe.ai/) も使っています。

## 旧バージョンから v4 にアップグレードする人へ

下の [SillyTavern の接続プロファイル](#sillytavern-の接続プロファイル) を読んでください。変える必要があるのはそこだけです。[ロアブック](Doc/features/lorebase.md)は大きく変わったので、ベクトル化をやり直す必要があります。それから Auto-sync、Summarizer、Ghosting をオンにして、デフォルトの設定のまま使ってください。EventBase のコレクションをベクトル化し直す必要はないはずですが、やり直すとデータベースの古いタグが整理されるので、やっても害はありません。SillyTavern のサーバーを再起動して、サーバープラグインを最新版に更新するのを忘れないでください。サーバープラグインは必須になりました。もちろん、新しい機能は使いたければオンにしてかまいません。

- **StoryArc**：**StoryArc** ページで **Enable StoryArc mode** をオンにし、リンクモデルを選び、前からあるチャットでは **Regenerate links** を 1 回押します。[StoryArc](Doc/features/story-arc.md)。（記憶を呼び出すとき、VectFox がイベントの鎖をまるごと返せるようになります）
- **LoreBase**：**WorldInfo** ページで **LoreBase model** カードを設定し、**Choose entries** を押して、**Use LoreBase** をオンにします。[LoreBase](Doc/features/lorebase.md)。（VectFox が、今のストーリーの状況に合わせてロアブックのエントリーを入れられるようになります）
- **Entity-Lore**：**WorldInfo** ページの **Entity-Lore** タブで。StoryArc と LoreBase が両方動いている必要があります。[Entity-Lore](Doc/features/entity-lore.md)。（新しい NPC のロアブックエントリーを VectFox が自動で作れるようになります）

## 長すぎて読めない人へ

VectFox が何をするかはどうでもよくて、とにかく動かしたいなら、[Install](Doc/getting-started/install.md) に進み、次に [First setup](Doc/getting-started/first-setup.md) へ。

## SillyTavern の記憶の種類

ストーリーで、いつも記憶の問題が起きていませんか？まずは、SillyTavern で記憶がどう働くかを理解する必要があります。人間は 1 つの記憶ですべてをまかなっています。一方 SillyTavern は、同じことをするのに 4 種類の記憶が必要です。

1. **ストーリー全体の歴史**：ストーリーで何が、いつ起きたか。これは記憶の拡張が担当します。
2. **場所や概念の情報**：世界の場所や概念と、その背景。これはロアブックが担当します。
3. **キャラクターの静的な情報と経歴**：静的というのは、めったに変わらない、またはまったく変わらないもののことです。NPC の生い立ち、経歴、性格などです。これはロアブックが担当します。
4. **キャラクターの動的な情報**：いつも変わるもの全部です。キャラクターの気分、今日の服装、今いる場所、RPG の冒険でのステータスなど。これはトラッカー拡張が担当します。

VectFox は #1 と #3 を担当します。[mvu-helper](https://github.com/KritBlade/mvu-helper) で作ったキャラクターカードは #4 を担当し、たいていのトラッカー拡張も同じです。#2 は、ロアブックのエントリーを自分で書く必要があります。詳しい説明は [Types of memory in SillyTavern](Doc/getting-started/types-of-memory.md) を読んでください。

## 少ないほど良い：EventBase

VectFox はチャットを要約しません。すべての返信から重要なイベントだけを取り出して、それだけを保存します。これが EventBase です。

600 語の返信を考えてみてください。ほとんどのストーリーでは、そのうち 500 語以上は、記憶を思い出すときに何の役にも立たない雑談です。そして保存したものは、いつか必ず思い出すときに返ってきます。つまり、ゴミを保存すればするほど、返ってくるゴミも増えます。最高のベクトル要約コレクションとは、価値のあるイベントをすべて残しつつ、エントリーの数が**一番少ない**ものです。

日記と同じです。夕食で話した言葉を一言一句書き残したりはしません。「Mira と夕食。彼女は金曜日に Vell を出ていく。」と書きます。これがイベントで、EventBase が残すのはこれだけです。

だから VectFox の原則は 1 つだけです。少ないほど良い。記憶が少なくてきれいなほど、検索は探しているものをずっと見つけやすくなります。

<details>
<summary>イベントの中身</summary>

Wren が Mira と 100 文ぶん買い物をして、周りでは 3 人がしゃべっています。EventBase が残すのは 1 つのイベントだけです：

```
event_type:     item_acquired
importance:     6
summary:        Wren と Mira は Vell の港の市場で鎧を買った。Mira は値段をからかった。
                Wren は 80 ゴールドで革の胸当てを買った。
DateTime:       1203-04-02T14:00:00
cause:          Wren は古い水車小屋へ向かう前に、もっと良い鎧が必要だった
result:         Wren は革の胸当てを着ている。パーティーの財布から 80 ゴールドが出た
characters:     [Wren, Mira]
locations:      [Vell]
items:          [革の胸当て, 80 ゴールド]
concepts:       []
sub_tags:       {}
keywords:       [鎧, 革, 胸当て, ゴールド, 買い物]
open_threads:   [古い水車小屋への旅]
should_persist: false
```

300 返信後に「あの買い物のこと、覚えてる？」と聞くと、検索はこのイベントを見つけます。100 文の原文でも、その晩全体をまとめたぼんやりした要約でもありません。イベントはチャット自身の言語で書かれるので、日本語のストーリーなら日本語のイベントになります。

</details>

[EventBase](Doc/features/eventbase.md) では、イベントがどう書かれるのか、なぜベクトルデータベースが必要なのかを説明しています。[The search](Doc/features/search.md) では、正しいイベントがどう返ってくるのかを説明しています。

## VectFox ではないもの

VectFox はトラッカーではありません。ステータス、居場所、服装のように常に変わるものは追跡しません。ストーリーのための記憶システムです。

追跡は、私のもう 1 つのプロジェクト [mvu-helper](https://github.com/KritBlade/mvu-helper) が担当しています。キャラクター単位で追跡し、画像の自動生成もします。

「少ないほど良い」はスローガンではなく、私の設計方法です。VectFox は設定したらあとは放っておけるツールで、それは意図的です。いじる項目が少ないのは、ツールで遊ぶより SillyTavern で遊びたいからです。

## 機能

### StoryArc

![LinkGraph タブ。チャットのイベントを 1 つずつ点で、リンクを線で表示している](image/story-arc-linkgraph.webp)

普通の記憶検索は、メッセージに一番近く見える 10 個のイベントを見つけます。StoryArc は、そうではなくストーリーの流れをたどります。

すべてのイベントは、それが属するもっと前のイベントにつながっています。だから検索が 1 つのイベントを見つけると、StoryArc はその鎖をたどって、最初の 1 歩から今までを全部歩けます。

たとえば、私はこう入力しました：「ヴェラと彼女の父『シャドウウィング』の話を、アトランティスに向けて出発したときから全部語り始めた。」

返ってきた文章が、下のストーリーです。下のストーリーが AI のその場の作り話ではないとわかるのは、私が入力した一文に対して細かすぎるからです。どれもストーリーで実際に起きたイベントです。私が返信したとき、下のイベントの鎖はまったくコンテキストに入っていませんでした。下のストーリーの細部は、500+ メッセージにわたって散らばった個々のイベントから来ていて、StoryArc のない古い VectFox では、1 回の記憶の呼び出しでこれだけの細部を取ることは絶対にできません。StoryArc は、私がアトランティスに向けて出発したところから今まで、500+ メッセージにわたるイベントの鎖をまるごと正確に見つけ出します。

![story-arc-example](image/story-arc-example.jpg)

欠点は？鎖が長いほど、送る量も増えます。500+ 返信にまたがる鎖だと、8,000+ トークン送ることがあります。2,500+ メッセージのストーリーならわずかですが、タダではありません。それに、ローリング要約（rolling summary）方式よりは断然いいです。20k トークンの原文ウィンドウには、2,500+ メッセージのストーリーは物理的に入りきりません。ましてや各イベントの細部まではとても無理です。

StoryArc には Qdrant が必要で、リンクモデルがメッセージごとに小さな LLM 呼び出しを 1 回増やします。詳しくは [StoryArc](Doc/features/story-arc.md) にあります。

使うには、**StoryArc** ページで **Enable StoryArc mode** をオンにします。前からあるチャットでは **Regenerate links** を 1 回押して、古いイベントもリンクさせます。始める前に費用を表示します。**Events at once** は、AI モデルに同時に送る LLM 呼び出しの数です。OpenRouter を使っているなら、8 まで一気に上げてリンク作成を速くできます。ローカルモデルなら 1 に下げてください。

![StoryArc ページ](image/story-arc.webp)

### LoreBase

LoreBase は、キーで発動させる代わりに、各返信に必要なロアブックのエントリーを選びます。どのエントリーを任せるかは、あなたが決めます。それ以外のエントリーは SillyTavern のもののままで、いつも通りキーで発動します。

素の SillyTavern では、キーは単語しか知りません。たとえば、ロアブックに 1,500 トークンのエントリー Lighthouse of Vell があり、キーが「lighthouse」だとします。誰かが「lighthouse」と言うたびに、SillyTavern は 1,500 トークンをまるごと入れます。Wren が「I can see the lighthouse from here」と言っただけでもです。LoreBase は場面の中身を見て、場面が本当に必要とするときだけ、そのエントリーを送ります。

ゼロから作り直したので、VectHare や古い VectFox のロアブックのベクトルは引き継がれません。作る前に、ほかの拡張や製品がどうやってロアを選んでいるかをたくさん調べ、Obsidian、Graphiti、Hindsight などの既製品も見ました。そして、それらと自分のものを公平に比べる方法が必要でした。そこで WorldsApart という別の拡張のベンチマークを使い、300+、400+、1000+ エントリーの 3 つのロアブックで 40+ 回テストしました。LoreBase は、もっと少ないエントリーで、同じかそれ以上に関連性の高い結果を出し、もっと安く、1 返信あたり最短 1 秒で送ります。詳しい技術的なベンチマークは[こちら](Doc/technical/benchmarking.md)にあります。

選び方は 2 つあります：

- **Fast and Cheap [Jev]**、デフォルト。ベクトル検索で大きなロアブックを 100 エントリーに絞り、Jev（はい・いいえだけで答える小さなモデル）がその一つひとつを採点します。速くて、とても安いです。
- **High Accuracy**。LoreBase モデルがエントリーのリストを読んで、Jev なしで自分で選びます。遅いですが、選ぶ精度は上です。ローカルモデルならこちらです。

どちらでも、選ばれたエントリーは丸ごと、必要なものから順に、**Lore budget** がいっぱいになるまで入ります。1 つのチャットで複数のロアブックを使えるので、同じチャットで本を組み合わせられます。そして SillyTavern の送信ボックスの横にある魔法の杖メニューの **Last reply's lore** で、直近の返信に入ったエントリーがすべて見られます。

![SillyTavern の魔法の杖メニューにある VectFox](image/wand-menu.webp)

LoreBase には Qdrant が必要です。[LoreBase](Doc/features/lorebase.md) で、選び方、かかる費用、すべてのボタンを説明しています。

設定するには、VectFox の **WorldInfo** ページを開きます。**LoreBase model** カードの **Accuracy** で選び方を決めます：Fast and Cheap [Jev]（Jev のプロファイルも必要）か High Accuracy です。それから **Choose entries** を押して LoreBase が決めるエントリーを選び、**Use LoreBase** をオンにします。

![WorldInfo ページの LoreBase model カード](image/lorebase.webp)

それから、キャラクターカード 1 枚に複数のキャラクターを入れるためのロアブックの正しい使い方を、知らない人が多いようです。1 つのチャットに複数のキャラクターを出すのに、グループチャットは**必要ありません**。主要キャラと脇役が 10 人以上いる大きなアニメ作品を遊びたいなら、グループチャットは悪夢です。[Writing lorebook entries](Doc/getting-started/writing-lorebook-entries.md) を読んで、ストーリーの記憶がもっと一貫する、ちゃんとしたロアブックの書き方を知ってください。下の機能も助けになりますが、それがどう動くべきかは、やはり理解しておく必要があります。

### Entity-Lore、NPC のエントリーを自動で書く

StoryArc は、各キャラクターが何個のイベントに出てくるかを正確に知っています。だから NPC のロアブックエントリーがおまけで手に入ります。

名前のあるキャラクターが 10 個のイベントに出てくると、Entity-Lore は LoreBase モデルに、そのイベントからそのキャラクターのエントリーを書かせます。その後もイベントが 30 個増えるごとに、エントリーを最新の内容に追いつかせます。たとえば宿屋の主人 Mira が、10 個目のイベントのあたりでエントリーを得たとします。300 返信後、Wren が彼女の宿に戻ってきても、AI は彼が部屋代を一度も払っていないことを覚えています...

ゲームマスターが、プレイヤーが出会ったすべての NPC について書いたメモのようなものです。3 セッション後には、誰も宿屋の主人の名前を覚えていません。でもメモは覚えています。

そして、これもトラッカーではありません。エントリーに残すのは、キャラクターについて変わらないことです。誰なのか、性格、過去、ストーリーの転機、誰とつながっているか。今どこにいるか、何を着ているか、どんな気分か、ステータスや服装のような変わるものは残しません。そうすれば AI は、各 NPC がどう振る舞うべきか、何を知っていて何を知らないべきかがわかります。

Entity-Lore は、StoryArc mode と LoreBase の両方がオンのときに動きます。詳しくは [Entity-Lore](Doc/features/entity-lore.md) にあります。

VectFox の **WorldInfo** ページの **Entity-Lore** タブにあります。**Use Entity-Lore** でオンになり、すべてのチャットに効きます。**Write at** は、キャラクターの最初のエントリーが書かれるまでに必要なイベント数で、デフォルトは 10 です。**Catch up every** は、エントリーが追いつくまでに必要な追加のイベント数で、デフォルトは 30 です。**Run now** は、書く時期が来たエントリーをすぐに全部書きます。書く前に確認します。

![Entity-Lore タブ](image/entity-lore.webp)

### 直近の記憶とゴースティング

**ほぼすべての環境で、Auto-sync、Summarizer、Ghosting をデフォルト設定のままオンにしてください。トークンを大きく節約できます。**

検索が答えるのは「このメッセージに関係する古いイベントはどれか？」です。でも返信には、直近の数ターンで何が起きたかも必要です。それは検索に勝たないと入れない、というものであってはいけません。

だから **Summarizer Injection** は、最新のイベント（デフォルトで 15 個）を、ストーリー順ですべてのプロンプトに入れます。そしてそれが入っているなら、古いメッセージの原文は二重に払っているだけです。**Ghosting** は、EventBase がもう読んだ古いメッセージをプロンプトから外し、そのイベントに代わりをさせます。チャットのファイルには一切触れません。

つまり、2,000 メッセージのストーリーでも、送る原文のメッセージ数は 200 メッセージのストーリーとほとんど同じです。両方とも [Recent memory and ghosting](Doc/features/recent-memory.md) で説明しています。

どちらも **AutoSync** ページにあり、デフォルトではオフです。**Inject recent events** で Summarizer Injection をオンにし、**Events to inject** で入れるイベントの数を決めます（デフォルトは 15）。**Ghost vectorized messages** で Ghosting をオンにし（Summarizer Injection がオンである必要があります）、**Messages kept verbatim** で原文のまま残す最新メッセージの数を決めます（デフォルトは 1）。

![AutoSync ページの Summarizer Injection と Ghosting](image/recent-memory.webp)

### Agent Mode

普通の検索は、文字通り入力したものしか探せません。Agent Mode は小さなプランナーモデルを追加します。最近のチャットを読んで、何がきっかけだったか、そのとき誰がいたかなど、別の角度から検索をいくつか書き足します。それで、普通の検索が見落としたイベントを最大 5 個追加します。

Qdrant が必要で、StoryArc mode がオンのあいだは動きません。その仕事は StoryArc のほうが上手だからです。詳しくは [The search](Doc/features/search.md#agent-mode) にあります。StoryArc を使っているなら、Agent Mode をオンにする必要は**ありません**。StoryArc は Agent Mode の上位版です。

### 本当の多言語対応

ほかのベクトル拡張はほぼすべて、SillyTavern のようなアプリでさえ、どこかで英語をハードコードしています。こちらにトリガーワード、あちらに正規表現、という具合です。VectFox はしていません。多くの言語は英語とまったく違う作りなので、英語を前提に作った検索は、そういう言語ではとても壊れやすいのです。それが、私が VectFox を作った最初の理由です。

どの言語でも動くコードだからといって、結果が筋の通ったものになるとは限りません。開発中にわかったのは、検索結果が筋が通っているかどうかを AI はまったく判断できない、ということです。だから英語以外のストーリーの検索結果を、自分の目で、とてもたくさん読みました。だから EventBase の検索も LoreBase の選び方も、英語でも、作りがまったく違う言語でも同じように動きます。

**これはまったく新しいものです。** 英語で遊びながら中国語のロアブックを使うことも、その逆もできます。素の SillyTavern のキーは、言語をまたぐと発動しません。LoreBase は外れません。トークナイザーとストップワードは [Multi-language support](Doc/features/multi-language.md) にあります。

### SillyTavern の接続プロファイル

VectFox は SillyTavern 自身の接続プロファイル（connection profile）を使って、あらゆる AI ベンダーとモデルにつなぎます。OpenAI 互換のカスタムエンドポイント、Ollama、KoboldCpp、llama.cpp も含みます。キーは SillyTavern に残り、VectFox が覚えるのはどのプロファイルを選んだかだけです。

**古い手動の OpenRouter と vLLM の接続は、プロファイルを導入したリリースの 3 か月後に廃止されます。** まだ使っているなら、プロファイルに移してください。VectFox が一度だけ知らせて、移すべきドロップダウンを全部挙げます。やり方は [First setup](Doc/getting-started/first-setup.md) にあります。

### スラッシュコマンド

いくつかの `/vf-` コマンドで、VectFox のボタンがすることを Quick Reply やスクリプトからできます。一番人気なのは `/vf-search` でしょう。好きなテキストに対して、EventBase が AI に渡す記憶を取り出して変数に入れるので、Author's Note など好きな場所に置けます。すべてのコマンドと例は [Slash commands](Doc/features/slash-commands.md) にあります。

### Action ページのツール

**Action** ページには、VectFox の中身を見るためのツールが 4 つあります。**Database Browser** は何を保存したかを見せ、**Text Cleaning** はメッセージから何を取り除くかを決め、**Query Tester** と **Summarizer preview** はプロンプトに何を入れるかを見せます。それぞれ [Tools on the Action page](Doc/features/action-page-tools.md) で説明しています。

### 公開 API

VectFox のブランチは、世の中にけっこうあります。その作者たちが VectFox のコードをいじる苦労をしなくて済むように、mvu-helper と同じく、VectFox には公開 API があります。ほかの拡張は、フォークせずに EventBase や LoreBase を読み、検索し、VectFox と連携できます。たとえば InlineSummary のような要約ツールなら、自分の側に短いコードを足すだけで、自分の要約がどのメッセージの代わりなのかを VectFox に伝えられます。

VectFox の LoreBase エントリーの一覧が地味すぎると思いますか？ API の上に自分だけの一覧を作ってください。すべて [VectFox for extension developers](Doc/developers/public-api.md) にあります。

### GUI

GUI は mvu-helper に合わせて、同じデザインプロトコルで完全に作り直しました。そのため、コードの構成も VectHare のものから mvu-helper に近いものに変わっています。VectFox をブランチしている人は少し手直しが必要になるはずなので、公開 API がその苦労を減らせればと思います。

![VectFox の設定パネル](image/settings-panel.webp)

## インストール

必要なものは 3 つです：

1. **Qdrant。** 一番簡単なのは [qdrant.tech](https://qdrant.tech/) の無料クラウド版です。登録して、その URL とキーを VectFox に貼り付けます。自分のパソコンで動かすこともでき、そのほうが速いです：[Qdrant on your own computer](Doc/getting-started/qdrant-local.md)。

2. **拡張。** SillyTavern の **Extensions** パネルで **Install Extension** を押し、`https://github.com/KritBlade/VectFox` を貼り付けます。

3. **Similharity プラグイン。** どのバックエンドと埋め込みプロファイルを選んでも、VectFox には必要です：

   ```bash
   cd SillyTavern/plugins
   git clone -b Similharity-Plugin https://github.com/KritBlade/VectFox.git similharity
   cd similharity
   npm install
   ```

   次に SillyTavern の `config.yaml` で `enableServerPlugins: true` にして、SillyTavern を再起動します。

すべての手順、Windows での Git と Node.js、VectFox とプラグインの更新については [Install](Doc/getting-started/install.md) にあります。

## 最初の設定

1. SillyTavern で接続プロファイルを 2 つ作ります。1 つは埋め込み（embedding）用、もう 1 つはイベントを書くモデル用です。
2. VectFox を開き、**Core** ページでバックエンド、2 つのプロファイル、そして **CJK tokenizer** でストーリーの言語を選びます。
3. チャットを開き、**Action** ページで **Vectorize content**、次に **Vectorize** を押します。最初のデータベースを作るため、これは必ず 1 回やってください。
4. **AutoSync** ページで **Auto-sync this chat** をオンにすると、そこから先は VectFox がチャットについていきます。

あとは使いたいものをオンにします：StoryArc、LoreBase、Entity-Lore、Summarizer Injection。[First setup](Doc/getting-started/first-setup.md) で、私のおすすめのモデルと一緒に一歩ずつ説明しています。

ステップ 3 の **Vectorize content** は、**Action** ページの **Memory** カードにあります。同じカードには、EventBase がまだ読んでいないメッセージを読む **Sync chat** と、[Tools on the Action page](Doc/features/action-page-tools.md) で説明している **Database Browser** と **Text Cleaning** もあります。

![Action ページの Memory カード](image/action-page.webp)

## よくある質問とトラブルシューティング

一番よく聞かれる 3 つです：

- **CJK tokenizer と埋め込みモデルは、ベクトル化の前に選んで、変えないでください。** あとでどちらかを変えると、チャットを最初からベクトル化し直すことになります。
- **コレクションの削除は、必ず VectFox の Database Browser で。** Qdrant 自身のページで消すと VectFox の記録が残り、あとでおかしなエラーの原因になります。
- **VectFox は自分のパソコンか、信頼できるネットワークで使うものです。** Qdrant と Similharity プラグインにはユーザーごとのアクセス制御がないので、共有しないでください。

残りは [FAQ and troubleshooting](Doc/getting-started/faq.md) にあります。ベクトル化が遅いとき、記憶が返ってこないときに確認することも書いてあります。

## すべてのページ

これらのページはすべて英語です。

| ページ | 内容 |
| --- | --- |
| [Install](Doc/getting-started/install.md) | Qdrant、拡張、Similharity プラグイン、更新 |
| [Qdrant on your own computer](Doc/getting-started/qdrant-local.md) | Windows、Linux、macOS の Docker で Qdrant を動かす |
| [First setup](Doc/getting-started/first-setup.md) | プロファイル、Core ページ、最初のベクトル化、自動同期 |
| [FAQ and troubleshooting](Doc/getting-started/faq.md) | よくある質問と、困ったときに確認すること |
| [Types of memory in SillyTavern](Doc/getting-started/types-of-memory.md) | ストーリーに必要な 4 種類の記憶と、それぞれを何が担当するか |
| [Writing lorebook entries](Doc/getting-started/writing-lorebook-entries.md) | キャラクター、場所、背景ごとに 1 エントリー、そしてキーワードのエントリーがどう入ってどう抜けるか |
| [EventBase](Doc/features/eventbase.md) | イベントの書かれ方と、ベクトルデータベースが必要な理由 |
| [The search](Doc/features/search.md) | 3 つの検索パス、バックエンド、Agent Mode |
| [Recent memory and ghosting](Doc/features/recent-memory.md) | Summarizer Injection と Ghosting |
| [Vectorizing a chat](Doc/features/vectorizing.md) | Vectorize Content、自動同期、チャットの一部の読み直し、コレクション |
| [StoryArc](Doc/features/story-arc.md) | ストーリーの流れ、リンク、過去についての質問に StoryArc がどう答えるか |
| [LoreBase](Doc/features/lorebase.md) | LoreBase のロアブックエントリーの選び方と、すべてのボタン |
| [Entity-Lore](Doc/features/entity-lore.md) | Entity-Lore が書いて最新に保つ NPC のエントリー |
| [Multi-language support](Doc/features/multi-language.md) | 言語ごとのトークナイザーとストップワード |
| [Slash commands](Doc/features/slash-commands.md) | 6 つの `/vf-` コマンドと例 |
| [Tools on the Action page](Doc/features/action-page-tools.md) | Database Browser、Text Cleaning、Query Tester、Summarizer preview |
| [VectFox for extension developers](Doc/developers/public-api.md) | 公開 API、そのイベント、呼び出し方 |

[Doc/technical](Doc/technical) のページは、VectFox のコードを触る人向けのメモです。

## クレジット

VectFox は、**Coneja Chibi** さんが作った VectHare から分岐したものです。フィードバックとテストをしてくれた SillyTavern コミュニティに感謝します。

GPLv3 License、LICENSE を見てください。
