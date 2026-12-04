# VectFox

> 只有這一頁有翻譯，其他說明頁都是英文。

VectFox 是給 SillyTavern 用的記憶擴充功能，專門為長篇故事打造。它會從每一則回覆裡抓出事件，把每一個事件都存進向量資料庫，再把你下一則回覆需要的那幾個交給 AI 模型。

![License](https://img.shields.io/badge/license-GPLv3-blue) ![Status](https://img.shields.io/badge/status-Active-brightgreen)

**Languages:** [English](README.md) | **繁體中文** | [日本語](README_JP.md) | [한국어](README_KR.md)

![vectfox-banner](image/vectfox_banner.jpg)

## 目錄

- [VectFox 是什麼？](#vectfox-是什麼)
- [SillyTavern 的記憶類型](#sillytavern-的記憶類型)
- [少即是多：EventBase](#少即是多eventbase)
- [VectFox 不是什麼](#vectfox-不是什麼)
- [功能](#功能)
  - [StoryArc](#storyarc)
  - [LoreBase](#lorebase)
  - [Entity-Lore，幫你寫好的 NPC 條目](#entity-lore幫你寫好的-npc-條目)
  - [近期記憶與 Ghosting](#近期記憶與-ghosting)
  - [Agent Mode](#agent-mode)
  - [真正的多語言支援](#真正的多語言支援)
  - [SillyTavern 連線設定檔](#sillytavern-連線設定檔)
  - [斜線指令](#斜線指令)
  - [Action 頁面上的工具](#action-頁面上的工具)
  - [公開 API](#公開-api)
  - [介面](#介面)
- [安裝](#安裝)
- [第一次設定](#第一次設定)
- [常見問題與疑難排解](#常見問題與疑難排解)
- [所有說明頁](#所有說明頁)
- [致謝](#致謝)

## VectFox 是什麼？

VectFox 是專門為超長篇故事打造的記憶擴充功能。少於 300 則訊息的故事，對 VectFox 來說都很短。**它最適合 300 到 5000+ 則訊息的故事。**

短的聊天也能用。不過短篇的話，外面有很多很棒的替代方案，不需要另外裝向量資料庫。VectFox 需要：它要 Qdrant。沒有 Qdrant 的話，它還是能改用 SillyTavern 自己的向量儲存來跑，但大部分的進階功能就沒有了。而且你不一定要自己架 Qdrant，它有免費的雲端版本（請看[安裝](#安裝)）。

VectFox 原本是從 VectHare 分支出來的，那是一個很棒的擴充功能。當時我需要一個在非英文故事裡也能用的向量擴充功能。那時幾乎沒有任何擴充功能，能在非英文故事裡正確地用稀疏向量和稠密向量搜尋。到現在，它差不多已經重寫了一半。當然，它在英文故事裡也完全沒問題。

那為什麼要用向量？SillyTavern 的 context 是有限的。任何想把 2000+ 則訊息的故事硬塞進去的記憶擴充功能，遲早都得壓縮它的摘要，然後你想保留的細節就不見了。用向量的話，每一則訊息都會存起來，記憶會依照你的回覆和故事的進度，在需要的時候被找回來。問題是：如果儲存裡塞滿了閒聊，它就可能找不到你要的東西。VectFox 用 EventBase 來解決這個問題。現在 VectFox 的 LoreBase 也用上了 [Jev](https://typesafe.ai/)。

## 從舊版升級到 v4 的人

請讀下面的 [SillyTavern 連線設定檔](#sillytavern-連線設定檔)，那是你唯一需要改的地方。[世界書](Doc/features/lorebase.md)要重新向量化一次，因為這部分改動很大。然後打開 Auto-sync、Summarizer 和 Ghosting，用預設的設定就好。你應該不需要重新向量化你的 EventBase collection，不過重新向量化會把資料庫裡舊的標籤汰換掉，也沒有壞處。記得重新啟動 SillyTavern 伺服器，讓它更新到最新的伺服器外掛。伺服器外掛現在是必裝的。當然，任何新功能你想開都可以開。

- **StoryArc**，在 **StoryArc** 頁面：打開 **Enable StoryArc mode**，選一個連結模型，之前就有的聊天按一次 **Regenerate links**。[StoryArc](Doc/features/story-arc.md)。（它讓 VectFox 在回想記憶時，交回一條完整的事件鏈）
- **LoreBase**，在 **WorldInfo** 頁面：設定好 **LoreBase model** 卡片，按 **Choose entries**，再打開 **Use LoreBase**。[LoreBase](Doc/features/lorebase.md)。（它讓 VectFox 依照目前的故事狀況，送出你的世界書條目）
- **Entity-Lore**，在 **WorldInfo** 頁面的 **Entity-Lore** 分頁，要等 StoryArc 和 LoreBase 都在運作。[Entity-Lore](Doc/features/entity-lore.md)。（它讓 VectFox 自動幫新的 NPC 寫世界書條目）

## 太長不看

如果你不在乎 VectFox 在做什麼，只想把它跑起來，請直接看 [Install](Doc/getting-started/install.md)，然後是 [First setup](Doc/getting-started/first-setup.md)。

## SillyTavern 的記憶類型

你的故事總是有記憶問題嗎？首先你得了解 SillyTavern 的記憶是怎麼運作的。人類只有 1 套記憶，什麼都靠它。SillyTavern 則需要 4 種，才能做到同樣的事：

1. **整個故事的歷史**：故事裡發生了什麼、在什麼時候。這由記憶擴充功能負責。
2. **地點與概念的資訊**：你的世界裡的地點和概念，以及它們的背景故事。這由世界書負責。
3. **角色的靜態資訊與經歷**：靜態是指很少變、或根本不會變的東西，像是 NPC 的背景、經歷或個性。這由世界書負責。
4. **角色的動態資訊**：任何一直在變的東西，像是角色的心情、今天的穿著、此刻在哪裡，或是在 RPG 冒險裡的數值。這由追蹤器擴充功能負責。

VectFox 負責 #1 和 #3。用 [mvu-helper](https://github.com/KritBlade/mvu-helper) 做的角色卡負責 #4，大部分的追蹤器擴充功能也是。#2 的話，你得自己寫世界書條目。更詳細的說明請讀 [Types of memory in SillyTavern](Doc/getting-started/types-of-memory.md)。

## 少即是多：EventBase

VectFox 不會摘要你的聊天。它只會從每一則回覆裡抓出重要的事件，然後只存這些。這就是 EventBase。

想想一則 600 字的回覆。在大部分的故事裡，超過 500 字都是閒聊，對回想記憶一點幫助都沒有。而你存進去的東西，總有一天都會在回想時被找回來。所以你存越多垃圾，找回來的垃圾就越多。最好的向量摘要 collection，是用**最少的條目**，同時留住所有值得留下的事件。

就像寫日記一樣。你不會把晚餐時說的每一句話都寫下來。你會寫「跟 Mira 吃了晚餐。她星期五要離開 Vell。」這就是一個事件，而 EventBase 只留這個。

所以 VectFox 只有 1 個原則：少即是多。記憶越少越乾淨，搜尋就越常找到你要的東西。

<details>
<summary>一個事件長什麼樣子</summary>

Wren 跟 Mira 逛街逛了 100 句，旁邊還有 3 個人在講話。EventBase 只留下 1 個事件：

```
event_type:     item_acquired
importance:     6
summary:        Wren 和 Mira 在 Vell 的港口市場買盔甲。Mira 一直嫌價錢太貴。
                Wren 花 80 金幣買了一件皮革胸甲。
DateTime:       1203-04-02T14:00:00
cause:          Wren 出發去舊磨坊之前需要更好的盔甲
result:         Wren 現在穿著皮革胸甲，隊伍的錢包少了 80 金幣
characters:     [Wren, Mira]
locations:      [Vell]
items:          [皮革胸甲, 80 金幣]
concepts:       []
sub_tags:       {}
keywords:       [盔甲, 皮革, 胸甲, 金幣, 購物]
open_threads:   [前往舊磨坊]
should_persist: false
```

300 則回覆之後，你問「還記得那次逛街嗎？」，搜尋就會找到這個事件。不是 100 句原文，也不是把整個晚上混在一起的模糊摘要。事件是用聊天本身的語言寫的，所以中文的故事就會寫出中文的事件。

</details>

[EventBase](Doc/features/eventbase.md) 說明事件是怎麼寫出來的，以及為什麼需要向量資料庫。[搜尋](Doc/features/search.md) 說明對的事件是怎麼被找回來的。

## VectFox 不是什麼

VectFox 不是追蹤器。它不會追蹤一直在變的東西，像是數值、位置或服裝。它是故事層級的記憶系統。

追蹤是我的另一個專案 [mvu-helper](https://github.com/KritBlade/mvu-helper) 在做的。它在角色層級追蹤，還會自動生成圖片。

「少即是多」不是口號，是我設計的方式。VectFox 是設定好就可以不用管的工具，這是故意的。可以調的東西不多，因為我寧願玩 SillyTavern，也不想玩它的工具。

## 功能

### StoryArc

![LinkGraph 分頁，把聊天的每個事件畫成一個點，每條連結畫成一條線](image/story-arc-linkgraph.webp)

一般的記憶搜尋，會找出看起來最接近你訊息的 10 個事件。StoryArc 則是跟著故事的線走。

每個事件都會連到它所屬的、更早的事件。所以當搜尋找到 1 個事件時，StoryArc 可以沿著整條鏈走，從第 1 步一路走到現在。

舉個例子，我輸入了：「我開始把薇拉和她父親『影翼』的整個故事從頭講起，從我們出發前往亞特蘭蒂斯的那時候開始。」

寫出來的內容就是下面這段故事。你知道下面的故事不是 AI 當場編的，因為以我打的那句話來說，它實在太詳細了；這些都是故事裡真的發生過的事件。我回覆的時候，下面這條事件鏈完全不在 context 裡。下面故事裡的細節，來自橫跨 500+ 則訊息、散落各處的單一事件，沒有 StoryArc 的舊版 VectFox，絕對不可能在一次記憶回想裡拿到這麼多細節。StoryArc 能精準找出整條事件鏈，從我出發前往亞特蘭蒂斯，一路到現在，橫跨 500+ 則訊息。

![story-arc-example](image/story-arc-example.jpg)

問題是？鏈越長，送出去的就越多。一條橫跨 500+ 則回覆的鏈，可能會送出 8,000+ tokens。在 2,500+ 則訊息的故事裡這不算多，但也不是免費的。而且這絕對比滾動摘要（rolling summary）的做法好。一個 20k tokens 的原文視窗，物理上根本裝不下 2,500+ 則訊息的故事，更別說每個事件的所有細節了。

StoryArc 需要 Qdrant，它的連結模型每則訊息會多 1 次小的 LLM 呼叫。詳細內容在 [StoryArc](Doc/features/story-arc.md)。

要開啟它，到 **StoryArc** 頁面打開 **Enable StoryArc mode**。之前就有的聊天，要按一次 **Regenerate links**，讓舊的事件也連結起來。開始前它會先告訴你費用。**Events at once** 是同時送給 AI 模型的 LLM 呼叫數量。如果你用的是 OpenRouter，可以一路拉到 8，加快產生連結的速度。如果你用的是本機模型，就應該調低到 1。

![StoryArc 頁面](image/story-arc.webp)

### LoreBase

LoreBase 會挑出每則回覆需要的世界書條目，而不是讓它們的關鍵字去觸發。哪些條目交給它，由你決定。其他條目還是 SillyTavern 的，照舊靠關鍵字觸發。

在原版 SillyTavern 裡，關鍵字只認得一個詞。假設你的世界書有一個 1,500 tokens 的條目 Lighthouse of Vell，關鍵字是「lighthouse」。每次有人提到「lighthouse」，SillyTavern 就會把整整 1,500 tokens 塞進去，就算 Wren 只是說「I can see the lighthouse from here」。LoreBase 則是看場景在講什麼，只在場景真的需要時才送這個條目。

我是從零開始打造它的，所以如果你用過 VectHare 或舊版 VectFox 的世界書向量，它們不會沿用過來。在做之前，我研究了很多其他擴充功能和產品是怎麼挑世界書的，也看了 Obsidian、Graphiti、Hindsight 等現成的產品，而且我需要一個公平的方式來跟我的比較。所以我用了另一個叫 WorldsApart 的擴充功能的基準測試，在 300+、400+ 和 1000+ 條目的 3 本世界書上跑了 40+ 次測試。LoreBase 送出的條目更少，相關性卻一樣好或更好，而且更便宜，每則回覆最快只要 1 秒。詳細的技術基準測試在[這裡](Doc/technical/benchmarking.md)。

它有 2 種挑法：

- **Fast and Cheap [Jev]**，預設值。向量搜尋先把大本的世界書縮小到 100 個條目，再由 Jev（一個只回答是或否的小模型）幫每一個條目打分數。很快，而且真的很便宜。
- **High Accuracy**。LoreBase 模型自己讀條目清單來挑，不用 Jev。比較慢，但挑得比較好。本機模型就用這個。

不管哪一種，挑中的條目都會整個送進去，最需要的先送，直到 **Lore budget** 滿了為止。一個聊天可以用不只 1 本世界書，所以你可以在同一個聊天裡混搭不同的書。另外，SillyTavern 送出框旁邊魔杖選單裡的 **Last reply's lore**，會列出最新一則回覆用到的每一個條目。

![SillyTavern 魔杖選單裡的 VectFox](image/wand-menu.webp)

LoreBase 需要 Qdrant。[LoreBase](Doc/features/lorebase.md) 說明它怎麼挑、要花多少錢，還有每一個按鈕。

設定方式：打開 VectFox 的 **WorldInfo** 頁面。在 **LoreBase model** 卡片的 **Accuracy** 選它怎麼挑：Fast and Cheap [Jev]（還需要一個 Jev 連線設定檔），或 High Accuracy。然後按 **Choose entries** 選出由 LoreBase 決定的條目，再打開 **Use LoreBase**。

![WorldInfo 頁面上的 LoreBase model 卡片](image/lorebase.webp)

另外，似乎很多人不知道怎麼正確使用世界書，讓一張角色卡裡有不只一個角色。你**不需要**群組聊天，也能在一個聊天裡有好幾個角色。如果你想玩任何一部主角和配角加起來 10 個以上的大型動畫作品，用群組聊天會是一場惡夢。請讀 [Writing lorebook entries](Doc/getting-started/writing-lorebook-entries.md)，了解怎麼寫出正確的世界書，讓你的故事在記憶上更一致。下面的功能會有幫助，但你還是得了解它應該怎麼運作。

### Entity-Lore，幫你寫好的 NPC 條目

StoryArc 清楚知道每個角色出現在多少個事件裡。這讓我們可以順便拿到 NPC 的世界書條目。

當一個有名字的角色出現在 10 個事件裡，Entity-Lore 就會請 LoreBase 模型根據那些事件幫他寫一個條目。之後每多 30 個事件，就會把條目補上新的內容。假設你的旅店老闆 Mira 在她第 10 個事件左右拿到她的條目。300 則回覆之後，Wren 走回她的旅店，AI 還是記得他從來沒付過那間房的錢...

就像遊戲主持人替玩家遇過的每個 NPC 做的筆記。過了 3 次團，沒人記得旅店老闆叫什麼名字。但筆記記得。

而且它還是不是追蹤器。條目只記錄角色不太會變的東西：他們是誰、個性、過去、故事的轉折點，以及跟誰有關係。不會記錄他們現在在哪、穿什麼、心情如何，或任何像數值和服裝這種會變動的東西。這樣 AI 就知道每個 NPC 該怎麼表現，以及他們該知道或不該知道什麼。

Entity-Lore 在 StoryArc mode 和 LoreBase 都開啟時運作。詳細內容在 [Entity-Lore](Doc/features/entity-lore.md)。

它在 VectFox **WorldInfo** 頁面的 **Entity-Lore** 分頁。**Use Entity-Lore** 會開啟它，而且是對你所有的聊天。**Write at** 是一個角色要出現在多少個事件裡，才會寫第一篇條目，預設 10；**Catch up every** 是再多幾個事件後，條目會補上新內容，預設 30。**Run now** 會馬上寫出所有該寫的條目，寫之前會先問你。

![Entity-Lore 分頁](image/entity-lore.webp)

### 近期記憶與 Ghosting

**幾乎所有安裝，都應該用預設設定打開 Auto-sync、Summarizer 和 Ghosting。這會省下很多 token。**

搜尋回答的是「哪個舊事件跟這則訊息有關？」。但一則回覆也需要知道最近幾回合剛發生了什麼，而這不應該要贏過搜尋才進得來。

所以 **Summarizer Injection** 會把最新的事件（預設 15 個）照故事順序放進每一次的 prompt。而它們一旦在裡面，舊訊息的原文就等於付了兩次錢。**Ghosting** 會把 EventBase 已經讀過的舊訊息從 prompt 裡拿掉，用它們的事件代替。你的聊天檔案完全不會被動到。

簡單說，一個 2,000 則訊息的故事，送出的原文訊息數量跟 200 則訊息的故事差不多。兩個都在 [Recent memory and ghosting](Doc/features/recent-memory.md) 裡說明。

兩個都在 **AutoSync** 頁面上，預設都是關的。**Inject recent events** 開啟 Summarizer Injection，**Events to inject** 設定要放幾個事件，預設 15。**Ghost vectorized messages** 開啟 Ghosting（要先開 Summarizer Injection），**Messages kept verbatim** 設定最新的幾則訊息保留原文，預設 1。

![AutoSync 頁面上的 Summarizer Injection 和 Ghosting](image/recent-memory.webp)

### Agent Mode

一般的搜尋只能找你字面上打的東西。Agent Mode 加了一個小的規劃模型，它會讀你最近的聊天，再從其他角度多寫幾個搜尋，像是事情是怎麼開始的，或當時還有誰在場。這些搜尋最多會補上 5 個一般搜尋漏掉的事件。

它需要 Qdrant，而且 StoryArc mode 開著的時候它不會執行，因為 StoryArc 做這件事做得更好。詳細內容在 [The search](Doc/features/search.md#agent-mode)。請注意，如果你用 StoryArc，就**不需要**開 Agent Mode。StoryArc 是 Agent Mode 的進階版。

### 真正的多語言支援

幾乎所有其他的向量擴充功能，甚至連類似 SillyTavern 的應用程式，都在某個地方把英文寫死了，這裡一個觸發詞，那裡一個 regex。VectFox 沒有。很多語言的結構跟英文完全不一樣，所以以英文為前提做出來的搜尋，在這些語言裡很容易壞掉。這就是我一開始做 VectFox 的原因。

就算程式在任何語言都能跑，也不代表結果是合理的。開發的時候我發現，AI 根本分不出搜尋結果合不合理。所以我自己親手看了非英文故事的搜尋結果，看了非常多。這就是為什麼 EventBase 的搜尋和 LoreBase 的挑選，在英文和結構完全不同的語言裡都一樣好用。

**我帶來的是全新的東西。** 你可以用英文玩中文的世界書，反過來也可以。原版 SillyTavern 的關鍵字跨語言就觸發不了，LoreBase 不會。斷詞器和停用詞在 [Multi-language support](Doc/features/multi-language.md)。

### SillyTavern 連線設定檔

VectFox 用 SillyTavern 自己的連線設定檔（connection profile）連到所有 AI 廠商和模型，包括任何相容 OpenAI 的自訂端點、Ollama、KoboldCpp 和 llama.cpp。你的金鑰留在 SillyTavern 裡，VectFox 只記得你選了哪個設定檔。

**舊的手動 OpenRouter 和 vLLM 連線，會在推出設定檔的那個版本之後 3 個月退役。** 如果你還在用，請改成設定檔。VectFox 會提醒你一次，並列出每個要改的下拉選單。[First setup](Doc/getting-started/first-setup.md) 有教怎麼做。

### 斜線指令

幾個 `/vf-` 指令，可以從 Quick Reply 或腳本做到 VectFox 按鈕做的事。大部分人最想要的是 `/vf-search`：它會針對你指定的任何文字，取得 EventBase 會給 AI 的記憶，放進一個變數，讓你放在任何地方，像是你的 Author's Note。每個指令和範例都在 [Slash commands](Doc/features/slash-commands.md)。

### Action 頁面上的工具

**Action** 頁面上有 4 個工具，讓你看看 VectFox 裡面。**Database Browser** 顯示它存了什麼，**Text Cleaning** 設定它從你的訊息裡清掉什麼，**Query Tester** 和 **Summarizer preview** 則顯示它會放進 prompt 的是什麼。每一個都在 [Tools on the Action page](Doc/features/action-page-tools.md) 裡有說明。

### 公開 API

外面有不少 VectFox 的分支。為了省去它們的作者改 VectFox 程式碼的痛苦，VectFox 有一個公開 API，就跟 mvu-helper 一樣。其他擴充功能可以讀取 EventBase 和 LoreBase、做搜尋，不用 fork 就能跟 VectFox 合作。例如，像 InlineSummary 這種摘要工具，只要在它那邊加一小段程式碼，就能告訴 VectFox 它的摘要代表哪些訊息。

覺得 VectFox 列出 LoreBase 條目的方式不夠花俏？在 API 上面做你自己的清單就好。[VectFox for extension developers](Doc/developers/public-api.md) 什麼都有。

### 介面

介面完全重新設計，跟 mvu-helper 一致，用的是同一套設計規範。因為這樣，程式碼的結構也從 VectHare 的結構換成類似 mvu-helper 的結構。如果你有 VectFox 的分支，可能要稍微調整一下，希望公開 API 能減輕你的痛苦。

![VectFox 的設定面板](image/settings-panel.webp)

## 安裝

你需要 3 樣東西：

1. **Qdrant。** 最簡單的是 [qdrant.tech](https://qdrant.tech/) 的免費雲端版本：註冊之後，把它的 URL 和金鑰貼進 VectFox。或是在你自己的電腦上跑，速度更快：[Qdrant on your own computer](Doc/getting-started/qdrant-local.md)。

2. **擴充功能。** 在 SillyTavern 的 **Extensions** 面板按 **Install Extension**，貼上 `https://github.com/KritBlade/VectFox`。

3. **Similharity 外掛。** 不管你選哪個後端和嵌入設定檔，VectFox 都需要它：

   ```bash
   cd SillyTavern/plugins
   git clone -b Similharity-Plugin https://github.com/KritBlade/VectFox.git similharity
   cd similharity
   npm install
   ```

   然後在 SillyTavern 的 `config.yaml` 裡設定 `enableServerPlugins: true`，再重新啟動 SillyTavern。

每一個步驟都在 [Install](Doc/getting-started/install.md)，包括 Windows 上的 Git 和 Node.js，以及 VectFox 和外掛怎麼保持最新。

## 第一次設定

1. 在 SillyTavern 裡建立 2 個連線設定檔：一個給嵌入（embedding），一個給寫事件的模型。
2. 打開 VectFox，在 **Core** 頁面選好後端、這 2 個設定檔，再在 **CJK tokenizer** 選你故事的語言。
3. 打開你的聊天，在 **Action** 頁面按 **Vectorize content**，再按 **Vectorize**。這一步一定要做一次，才會建立第一個資料庫。
4. 在 **AutoSync** 頁面打開 **Auto-sync this chat**，之後 VectFox 就會自己跟上聊天。

然後打開你想要的功能：StoryArc、LoreBase、Entity-Lore、Summarizer Injection。[First setup](Doc/getting-started/first-setup.md) 會一步一步帶你做，還有我推薦的模型。

第 3 步的 **Vectorize content** 在 **Action** 頁面的 **Memory** 卡片上。同一張卡片還有 **Sync chat**，讀 EventBase 還沒讀過的訊息；還有 **Database Browser** 和 **Text Cleaning**，在 [Tools on the Action page](Doc/features/action-page-tools.md) 裡有說明。

![Action 頁面上的 Memory 卡片](image/action-page.webp)

## 常見問題與疑難排解

最常被問的 3 個：

- **向量化之前就選好 CJK tokenizer 和嵌入模型，之後不要換。** 之後換其中任何一個，就得從頭重新向量化整個聊天。
- **只在 VectFox 的 Database Browser 裡刪除 collection。** 在 Qdrant 自己的頁面刪掉，會留下 VectFox 的紀錄，之後會造成奇怪的錯誤。
- **VectFox 是給你自己的電腦或信任的網路用的。** Qdrant 和 Similharity 外掛沒有分使用者的存取控制，所以不要跟別人共用。

其他的在 [FAQ and troubleshooting](Doc/getting-started/faq.md)，包括向量化很慢，以及記憶找不回來時要檢查什麼。

## 所有說明頁

這些說明頁都是英文。

| 說明頁 | 內容 |
| --- | --- |
| [Install](Doc/getting-started/install.md) | Qdrant、擴充功能、Similharity 外掛，以及更新 |
| [Qdrant on your own computer](Doc/getting-started/qdrant-local.md) | 在 Windows、Linux 或 macOS 上用 Docker 跑 Qdrant |
| [First setup](Doc/getting-started/first-setup.md) | 設定檔、Core 頁面、第一次向量化，以及自動同步 |
| [FAQ and troubleshooting](Doc/getting-started/faq.md) | 大家常問的問題，以及出問題時要檢查什麼 |
| [Types of memory in SillyTavern](Doc/getting-started/types-of-memory.md) | 一個故事需要的 4 種記憶，以及各由什麼負責 |
| [Writing lorebook entries](Doc/getting-started/writing-lorebook-entries.md) | 每個角色、地點和背景各寫 1 個條目，以及關鍵字條目怎麼進出 prompt |
| [EventBase](Doc/features/eventbase.md) | 事件是怎麼寫出來的，以及為什麼需要向量資料庫 |
| [The search](Doc/features/search.md) | 3 種搜尋路徑、後端，以及 Agent Mode |
| [Recent memory and ghosting](Doc/features/recent-memory.md) | Summarizer Injection 和 Ghosting |
| [Vectorizing a chat](Doc/features/vectorizing.md) | Vectorize Content、自動同步、重讀聊天的一部分，以及 collection |
| [StoryArc](Doc/features/story-arc.md) | 故事線、連結，以及 StoryArc 怎麼回答關於過去的問題 |
| [LoreBase](Doc/features/lorebase.md) | LoreBase 怎麼挑你的世界書條目，以及每一個按鈕 |
| [Entity-Lore](Doc/features/entity-lore.md) | Entity-Lore 寫的 NPC 條目，以及它們怎麼保持最新 |
| [Multi-language support](Doc/features/multi-language.md) | 每種語言的斷詞器和停用詞 |
| [Slash commands](Doc/features/slash-commands.md) | 6 個 `/vf-` 指令，附範例 |
| [Tools on the Action page](Doc/features/action-page-tools.md) | Database Browser、Text Cleaning、Query Tester 和 Summarizer preview |
| [VectFox for extension developers](Doc/developers/public-api.md) | 公開 API、它的事件，以及怎麼呼叫 |

[Doc/technical](Doc/technical) 裡的說明頁，是給改 VectFox 程式碼的人看的筆記。

## 致謝

VectFox 是從 VectHare 分支出來的，VectHare 的原作者是 **Coneja Chibi**。感謝 SillyTavern 社群的回饋和測試。

GPLv3 授權，請看 LICENSE。
