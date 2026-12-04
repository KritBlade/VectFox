# VectFox

> 이 페이지만 번역되어 있습니다. 다른 설명 페이지는 모두 영어입니다.

VectFox는 SillyTavern용 메모리 익스텐션으로, 긴 스토리를 위해 만들었습니다. 모든 응답에서 이벤트를 뽑아내 하나하나 벡터 데이터베이스에 저장하고, 다음 응답에 필요한 것들을 AI 모델에 건네줍니다.

![License](https://img.shields.io/badge/license-GPLv3-blue) ![Status](https://img.shields.io/badge/status-Active-brightgreen)

**Languages:** [English](README.md) | [繁體中文](README_ZH.md) | [日本語](README_JP.md) | **한국어**

![vectfox-banner](image/vectfox_banner.jpg)

## 목차

- [VectFox란](#vectfox란)
- [SillyTavern의 기억 종류](#sillytavern의-기억-종류)
- [적을수록 좋다: EventBase](#적을수록-좋다-eventbase)
- [VectFox가 아닌 것](#vectfox가-아닌-것)
- [기능](#기능)
  - [StoryArc](#storyarc)
  - [LoreBase](#lorebase)
  - [Entity-Lore, 대신 써 주는 NPC 항목](#entity-lore-대신-써-주는-npc-항목)
  - [최근 기억과 고스팅](#최근-기억과-고스팅)
  - [Agent Mode](#agent-mode)
  - [진짜 다국어 지원](#진짜-다국어-지원)
  - [SillyTavern 연결 프로필](#sillytavern-연결-프로필)
  - [슬래시 명령어](#슬래시-명령어)
  - [Action 페이지의 도구](#action-페이지의-도구)
  - [공개 API](#공개-api)
  - [GUI](#gui)
- [설치](#설치)
- [첫 설정](#첫-설정)
- [자주 묻는 질문과 문제 해결](#자주-묻는-질문과-문제-해결)
- [모든 페이지](#모든-페이지)
- [크레딧](#크레딧)

## VectFox란

VectFox는 초장편 스토리를 위해 만든 메모리 익스텐션입니다. 300개 미만의 메시지는 VectFox에게 아주 짧은 스토리입니다. **300개부터 5000개 이상의 메시지까지 잘 동작합니다.**

짧은 채팅에서도 쓸 수 있습니다. 하지만 짧은 채팅이라면 벡터 데이터베이스가 필요 없는 훌륭한 대안이 많이 있습니다. VectFox는 Qdrant가 필요합니다. Qdrant가 없어도 SillyTavern 자체의 벡터 저장소로 동작하지만, 고급 기능은 대부분 쓸 수 없습니다. 그리고 Qdrant를 직접 돌릴 필요는 없습니다. 무료 클라우드 버전이 있습니다([설치](#설치) 참고).

VectFox는 원래 훌륭한 익스텐션인 VectHare에서 갈라져 나왔습니다. 그때 저는 영어가 아닌 스토리에서도 동작하는 벡터 익스텐션이 필요했습니다. 영어가 아닌 스토리에서 희소 벡터와 밀집 벡터로 제대로 검색하는 익스텐션은 사실상 없었습니다. 지금은 거의 절반을 다시 썼습니다. 물론 영어 스토리에서도 아무 문제 없이 동작합니다.

그럼 왜 벡터일까요? SillyTavern의 컨텍스트는 한정되어 있습니다. 2000개 이상의 메시지로 된 스토리를 거기에 밀어 넣으려는 메모리 익스텐션은 결국 요약을 압축할 수밖에 없고, 남기고 싶던 디테일을 잃게 됩니다. 벡터를 쓰면 모든 메시지를 저장해 두고, 응답 내용과 스토리 상황에 맞춰 필요할 때 기억을 꺼낼 수 있습니다. 단점은, 저장된 것이 잡담으로 가득하면 찾는 것을 못 찾을 수도 있다는 점입니다. VectFox는 EventBase로 이 문제에 대응합니다. 이제는 LoreBase에서 [Jev](https://typesafe.ai/)도 씁니다.

## 이전 버전에서 v4로 업그레이드하는 분께

아래 [SillyTavern 연결 프로필](#sillytavern-연결-프로필)을 읽어 주세요. 바꿔야 하는 건 그것 하나뿐입니다. [로어북](Doc/features/lorebase.md)은 크게 바뀌었기 때문에 벡터화를 다시 해야 합니다. 그리고 Auto-sync, Summarizer, Ghosting을 켜고 기본 설정을 그대로 쓰세요. EventBase 컬렉션을 다시 벡터화할 필요는 없을 겁니다. 다만 다시 벡터화하면 DB의 예전 태그가 정리되니, 해도 손해는 없습니다. SillyTavern 서버를 재시작해서 최신 서버 플러그인으로 업데이트되게 하는 것을 잊지 마세요. 이제 서버 플러그인은 필수입니다. 물론 새 기능은 원한다면 얼마든지 켜도 됩니다.

- **StoryArc**, **StoryArc** 페이지에서: **Enable StoryArc mode**를 켜고, 링크 모델을 고르고, 전부터 있던 채팅은 **Regenerate links**를 1번 누릅니다. [StoryArc](Doc/features/story-arc.md). (기억을 불러올 때 VectFox가 완전한 이벤트 사슬을 돌려줄 수 있게 됩니다)
- **LoreBase**, **WorldInfo** 페이지에서: **LoreBase model** 카드를 설정하고, **Choose entries**를 누르고, **Use LoreBase**를 켭니다. [LoreBase](Doc/features/lorebase.md). (VectFox가 지금 스토리 상황에 맞춰 로어북 항목을 넣을 수 있게 됩니다)
- **Entity-Lore**, **WorldInfo** 페이지의 **Entity-Lore** 탭에서. StoryArc와 LoreBase가 둘 다 돌아가고 있어야 합니다. [Entity-Lore](Doc/features/entity-lore.md). (VectFox가 새 NPC의 로어북 항목을 자동으로 만들 수 있게 됩니다)

## 너무 길어서 안 읽은 분께

VectFox가 무엇을 하는지는 관심 없고 그냥 돌리고 싶다면, [Install](Doc/getting-started/install.md)로 가서 [First setup](Doc/getting-started/first-setup.md)을 따라 하세요.

## SillyTavern의 기억 종류

스토리에서 늘 기억 문제가 생기나요? 먼저 SillyTavern에서 기억이 어떻게 작동하는지 이해해야 합니다. 사람은 기억 하나로 모든 것을 해냅니다. 반면 SillyTavern은 같은 일을 하려면 4가지 기억이 필요합니다.

1. **스토리 전체의 역사**: 스토리에서 무슨 일이 언제 있었는지. 이건 기억 익스텐션이 맡습니다.
2. **장소와 개념 정보**: 세계의 장소와 개념, 그리고 그 배경. 이건 로어북이 맡습니다.
3. **캐릭터의 정적인 정보와 이력**: 정적이라는 건 거의 바뀌지 않거나 전혀 바뀌지 않는 것을 말합니다. NPC의 배경, 이력, 성격 같은 것들입니다. 이건 로어북이 맡습니다.
4. **캐릭터의 동적인 정보**: 계속 바뀌는 모든 것입니다. 캐릭터의 기분, 오늘의 옷차림, 지금 있는 곳, RPG 모험에서의 스탯 같은 것들입니다. 이건 트래커 익스텐션이 맡습니다.

VectFox는 #1과 #3을 맡습니다. [mvu-helper](https://github.com/KritBlade/mvu-helper)로 만든 캐릭터 카드는 #4를 맡고, 대부분의 트래커 익스텐션도 마찬가지입니다. #2는 로어북 항목을 직접 써야 합니다. 더 자세한 설명은 [Types of memory in SillyTavern](Doc/getting-started/types-of-memory.md)을 읽어 주세요.

## 적을수록 좋다: EventBase

VectFox는 채팅을 요약하지 않습니다. 모든 응답에서 중요한 이벤트만 뽑아내서, 그것만 저장합니다. 이것이 EventBase입니다.

600단어짜리 응답을 생각해 보세요. 대부분의 스토리에서 그중 500단어 이상은 기억을 떠올릴 때 아무 쓸모가 없는 잡담입니다. 그리고 저장한 것은 언젠가 반드시 기억을 떠올릴 때 돌아옵니다. 그러니 쓰레기를 많이 저장할수록, 돌아오는 쓰레기도 많아집니다. 가장 좋은 벡터 요약 컬렉션은, 가치 있는 이벤트는 모두 남기면서 항목 수는 **가장 적은** 것입니다.

일기와 같습니다. 저녁 식사에서 한 말을 한마디 한마디 다 적지는 않습니다. "Mira와 저녁 식사. 그녀는 금요일에 Vell을 떠난다."라고 적습니다. 이것이 이벤트이고, EventBase가 남기는 것은 이것뿐입니다.

그래서 VectFox의 원칙은 하나뿐입니다. 적을수록 좋다. 기억이 적고 깔끔할수록, 검색은 찾는 것을 훨씬 더 자주 찾아냅니다.

<details>
<summary>이벤트 하나의 모습</summary>

Wren이 Mira와 100문장 동안 쇼핑을 하고, 주변에서는 3명이 더 떠들고 있습니다. EventBase는 이벤트 1개만 남깁니다:

```
event_type:     item_acquired
importance:     6
summary:        Wren과 Mira가 Vell의 항구 시장에서 갑옷을 샀다. Mira는 가격을 비웃었다.
                Wren은 80골드에 가죽 흉갑을 샀다.
DateTime:       1203-04-02T14:00:00
cause:          Wren은 오래된 물레방앗간으로 떠나기 전에 더 좋은 갑옷이 필요했다
result:         Wren은 이제 가죽 흉갑을 입고 있고, 파티 지갑에서 80골드가 나갔다
characters:     [Wren, Mira]
locations:      [Vell]
items:          [가죽 흉갑, 80골드]
concepts:       []
sub_tags:       {}
keywords:       [갑옷, 가죽, 흉갑, 골드, 쇼핑]
open_threads:   [오래된 물레방앗간으로 가는 여정]
should_persist: false
```

300개의 응답 뒤에 "그때 쇼핑한 거 기억나?"라고 물으면, 검색은 이 이벤트를 찾아냅니다. 원문 100문장도 아니고, 그날 저녁 전체를 뭉뚱그린 흐릿한 요약도 아닙니다. 이벤트는 채팅 자체의 언어로 쓰이므로, 한국어 스토리라면 한국어 이벤트가 됩니다.

</details>

[EventBase](Doc/features/eventbase.md)에서 이벤트가 어떻게 쓰이는지, 왜 벡터 데이터베이스가 필요한지 설명합니다. [The search](Doc/features/search.md)에서 맞는 이벤트가 어떻게 돌아오는지 설명합니다.

## VectFox가 아닌 것

VectFox는 트래커가 아닙니다. 스탯, 위치, 복장처럼 계속 바뀌는 것은 추적하지 않습니다. 스토리를 위한 기억 시스템입니다.

추적은 제 다른 프로젝트인 [mvu-helper](https://github.com/KritBlade/mvu-helper)가 맡고 있습니다. 캐릭터 단위로 추적하고, 이미지도 자동으로 생성합니다.

"적을수록 좋다"는 구호가 아니라 제가 설계하는 방식입니다. VectFox는 한 번 설정하면 신경 쓰지 않아도 되는 도구이고, 그건 의도한 것입니다. 만질 설정이 별로 없는 이유는, 저는 도구를 가지고 노는 것보다 SillyTavern에서 노는 게 더 좋기 때문입니다.

## 기능

### StoryArc

![LinkGraph 탭. 채팅의 모든 이벤트를 점으로, 모든 링크를 선으로 보여 준다](image/story-arc-linkgraph.webp)

보통의 기억 검색은 메시지와 가장 가까워 보이는 이벤트 10개를 찾습니다. StoryArc는 그 대신 스토리의 흐름을 따라갑니다.

모든 이벤트는 자신이 속한 더 이전의 이벤트들과 연결됩니다. 그래서 검색이 이벤트 1개를 찾으면, StoryArc는 그 사슬을 따라 첫 걸음부터 지금까지 전부 걸어갈 수 있습니다.

예를 들어 저는 이렇게 입력했습니다: "베라와 그녀의 아버지 '섀도우 윙'의 이야기를, 우리가 아틀란티스로 떠난 때부터 처음부터 전부 이야기하기 시작했다."

돌아온 글이 아래의 이야기입니다. 아래 이야기가 AI가 그 자리에서 지어낸 게 아니라는 걸 알 수 있는 건, 제가 입력한 한 문장에 비해 너무 자세하기 때문입니다. 전부 스토리에서 실제로 일어난 이벤트들입니다. 제가 응답했을 때, 아래의 이벤트 사슬은 컨텍스트에 전혀 없었습니다. 아래 이야기의 디테일은 500개가 넘는 메시지에 흩어진 개별 이벤트들에서 온 것이고, StoryArc가 없는 예전 VectFox로는 한 번의 기억 회상으로 이 디테일을 전부 가져오는 게 절대 불가능합니다. StoryArc는 제가 아틀란티스로 떠난 때부터 지금까지, 500개가 넘는 메시지에 걸친 이벤트 사슬 전체를 정확히 찾아냅니다.

![story-arc-example](image/story-arc-example.jpg)

단점은요? 사슬이 길수록 보내는 양도 늘어납니다. 500개 이상의 응답에 걸친 사슬은 8,000개 이상의 토큰을 보낼 수 있습니다. 2,500개 이상의 메시지로 된 스토리에서는 적은 양이지만, 공짜는 아닙니다. 그리고 롤링 요약(rolling summary) 방식보다는 확실히 낫습니다. 20k 토큰짜리 원문 창에는 2,500개가 넘는 메시지의 스토리가 물리적으로 들어갈 수 없고, 각 이벤트의 세세한 내용은 말할 것도 없습니다.

StoryArc에는 Qdrant가 필요하고, 링크 모델이 메시지마다 작은 LLM 호출을 1번 더 합니다. 자세한 내용은 [StoryArc](Doc/features/story-arc.md)에 있습니다.

켜려면 **StoryArc** 페이지에서 **Enable StoryArc mode**를 켭니다. 전부터 있던 채팅은 **Regenerate links**를 1번 눌러서 예전 이벤트도 연결해 줍니다. 시작하기 전에 비용을 먼저 보여 줍니다. **Events at once**는 AI 모델에 동시에 보내는 LLM 호출 수입니다. OpenRouter를 쓴다면 8까지 쭉 올려서 링크 생성을 빠르게 할 수 있습니다. 로컬 모델이라면 1로 낮추세요.

![StoryArc 페이지](image/story-arc.webp)

### LoreBase

LoreBase는 키로 발동시키는 대신, 각 응답에 필요한 로어북 항목을 골라냅니다. 어떤 항목을 맡길지는 여러분이 정합니다. 나머지 항목은 그대로 SillyTavern의 것이고, 늘 하던 대로 키로 발동합니다.

기본 SillyTavern에서는 키가 단어 하나만 압니다. 예를 들어 로어북에 1,500토큰짜리 항목 Lighthouse of Vell이 있고, 키가 "lighthouse"라고 해 봅시다. 누군가 "lighthouse"라고 말할 때마다 SillyTavern은 1,500토큰을 통째로 넣습니다. Wren이 "I can see the lighthouse from here"라고만 말해도 그렇습니다. LoreBase는 장면이 무엇에 관한 것인지 보고, 장면이 정말 필요로 할 때만 그 항목을 보냅니다.

처음부터 새로 만들었기 때문에, VectHare나 예전 VectFox의 로어북 벡터는 이어지지 않습니다. 만들기 전에 다른 익스텐션과 제품들이 로어를 어떻게 고르는지 많이 살펴봤고, Obsidian, Graphiti, Hindsight 같은 기성 제품도 봤습니다. 그리고 그것들과 제 것을 공정하게 비교할 방법이 필요했습니다. 그래서 WorldsApart라는 다른 익스텐션의 벤치마크를 써서, 300개 이상, 400개 이상, 1000개 이상의 항목을 가진 로어북 3개로 40번 넘게 테스트했습니다. LoreBase는 더 적은 항목으로도 같거나 더 관련성 높은 결과를 내고, 더 싸게, 응답당 빠르면 1초 만에 보냅니다. 자세한 기술 벤치마크는 [여기](Doc/technical/benchmarking.md)에 있습니다.

고르는 방식은 2가지입니다:

- **Fast and Cheap [Jev]**, 기본값. 벡터 검색이 큰 로어북을 항목 100개로 좁히고, Jev(예/아니오로만 답하는 작은 모델)가 그 하나하나에 점수를 매깁니다. 빠르고, 정말 쌉니다.
- **High Accuracy**. LoreBase 모델이 항목 목록을 읽고 Jev 없이 직접 고릅니다. 더 느리지만, 더 잘 고릅니다. 로컬 모델이라면 이쪽입니다.

어느 쪽이든, 고른 항목은 통째로, 가장 필요한 것부터, **Lore budget**이 찰 때까지 들어갑니다. 채팅 하나에 로어북을 여러 개 쓸 수 있어서, 같은 채팅에서 책을 섞어 쓸 수 있습니다. 그리고 SillyTavern 전송 칸 옆의 마법 지팡이 메뉴에 있는 **Last reply's lore**에서, 최근 응답에 들어간 항목을 전부 볼 수 있습니다.

![SillyTavern 마법 지팡이 메뉴 속의 VectFox](image/wand-menu.webp)

LoreBase에는 Qdrant가 필요합니다. [LoreBase](Doc/features/lorebase.md)에서 고르는 방식, 드는 비용, 모든 버튼을 설명합니다.

설정하려면 VectFox의 **WorldInfo** 페이지를 엽니다. **LoreBase model** 카드의 **Accuracy**에서 고르는 방식을 정합니다: Fast and Cheap [Jev](Jev 프로필도 필요합니다) 또는 High Accuracy. 그다음 **Choose entries**를 눌러 LoreBase가 정할 항목을 고르고, **Use LoreBase**를 켭니다.

![WorldInfo 페이지의 LoreBase model 카드](image/lorebase.webp)

그리고 캐릭터 카드 하나에 여러 캐릭터를 넣기 위해 로어북을 제대로 쓰는 법을 모르는 분이 많은 것 같습니다. 한 채팅에 여러 캐릭터를 두는 데 그룹 채팅은 **필요 없습니다**. 주연과 조연이 10명이 넘는 큰 애니메이션 작품을 플레이하고 싶다면, 그룹 채팅은 악몽입니다. [Writing lorebook entries](Doc/getting-started/writing-lorebook-entries.md)를 읽고, 스토리가 기억 면에서 더 일관되도록 로어북을 제대로 쓰는 법을 알아 두세요. 아래 기능이 도움이 되지만, 그것이 어떻게 작동해야 하는지는 여전히 이해하고 있어야 합니다.

### Entity-Lore, 대신 써 주는 NPC 항목

StoryArc는 각 캐릭터가 몇 개의 이벤트에 나오는지 정확히 알고 있습니다. 덕분에 NPC 로어북 항목을 덤으로 얻을 수 있습니다.

이름이 있는 캐릭터가 이벤트 10개에 나오면, Entity-Lore는 LoreBase 모델에게 그 이벤트들로 그 캐릭터의 항목을 쓰게 합니다. 그 뒤로 이벤트가 30개 늘 때마다 항목을 최신 내용으로 따라잡게 합니다. 예를 들어 여관 주인 Mira가 10번째 이벤트쯤에서 항목을 얻었다고 해 봅시다. 300개의 응답 뒤에 Wren이 그녀의 여관에 돌아와도, AI는 그가 방값을 한 번도 안 냈다는 것을 기억합니다...

게임 마스터가 플레이어들이 만난 모든 NPC에 대해 적어 둔 메모 같은 것입니다. 3세션이 지나면 아무도 여관 주인의 이름을 기억하지 못합니다. 하지만 메모는 기억합니다.

그리고 이것도 트래커가 아닙니다. 항목에는 캐릭터에 대해 변하지 않는 것만 남깁니다. 누구인지, 성격, 과거, 스토리의 전환점, 누구와 이어져 있는지. 지금 어디에 있는지, 무엇을 입었는지, 기분이 어떤지, 스탯이나 복장처럼 바뀌는 것은 남기지 않습니다. 그래야 AI가 각 NPC가 어떻게 행동해야 하는지, 무엇을 알고 무엇을 몰라야 하는지 알 수 있습니다.

Entity-Lore는 StoryArc mode와 LoreBase가 둘 다 켜져 있을 때 동작합니다. 자세한 내용은 [Entity-Lore](Doc/features/entity-lore.md)에 있습니다.

VectFox **WorldInfo** 페이지의 **Entity-Lore** 탭에 있습니다. **Use Entity-Lore**로 켜고, 모든 채팅에 적용됩니다. **Write at**은 캐릭터가 첫 항목을 받기까지 필요한 이벤트 수로, 기본값은 10입니다. **Catch up every**는 항목이 따라잡기까지 더 필요한 이벤트 수로, 기본값은 30입니다. **Run now**는 쓸 때가 된 항목을 바로 전부 쓰고, 쓰기 전에 먼저 물어봅니다.

![Entity-Lore 탭](image/entity-lore.webp)

### 최근 기억과 고스팅

**거의 모든 설치 환경에서 Auto-sync, Summarizer, Ghosting을 기본 설정으로 켜 두세요. 토큰을 크게 아낄 수 있습니다.**

검색이 답하는 것은 "이 메시지에 관련된 옛 이벤트는 무엇인가?"입니다. 하지만 응답에는 최근 몇 턴 동안 무슨 일이 있었는지도 필요하고, 그것이 검색에서 이겨야만 들어갈 수 있어서는 안 됩니다.

그래서 **Summarizer Injection**은 최신 이벤트(기본 15개)를 스토리 순서대로 모든 프롬프트에 넣습니다. 그리고 그것들이 들어가 있다면, 옛 메시지의 원문은 두 번 돈을 내는 셈입니다. **Ghosting**은 EventBase가 이미 읽은 옛 메시지를 프롬프트에서 빼고, 그 이벤트들이 대신하게 합니다. 채팅 파일은 전혀 건드리지 않습니다.

한마디로, 2,000개 메시지의 스토리도 200개 메시지의 스토리와 거의 같은 수의 원문 메시지를 보냅니다. 둘 다 [Recent memory and ghosting](Doc/features/recent-memory.md)에서 설명합니다.

둘 다 **AutoSync** 페이지에 있고, 기본값은 둘 다 꺼짐입니다. **Inject recent events**로 Summarizer Injection을 켜고, **Events to inject**로 넣을 이벤트 수를 정합니다. 기본값은 15입니다. **Ghost vectorized messages**로 Ghosting을 켜고(Summarizer Injection이 켜져 있어야 합니다), **Messages kept verbatim**으로 원문 그대로 남길 최신 메시지 수를 정합니다. 기본값은 1입니다.

![AutoSync 페이지의 Summarizer Injection과 Ghosting](image/recent-memory.webp)

### Agent Mode

보통의 검색은 문자 그대로 입력한 것만 찾을 수 있습니다. Agent Mode는 작은 플래너 모델을 더합니다. 최근 채팅을 읽고, 무엇이 계기였는지, 그때 누가 있었는지 같은 다른 각도에서 검색을 몇 개 더 씁니다. 그렇게 보통의 검색이 놓친 이벤트를 최대 5개 더합니다.

Qdrant가 필요하고, StoryArc mode가 켜져 있는 동안에는 동작하지 않습니다. 그 일은 StoryArc가 더 잘하기 때문입니다. 자세한 내용은 [The search](Doc/features/search.md#agent-mode)에 있습니다. StoryArc를 쓰고 있다면 Agent Mode를 켤 필요가 **없습니다**. StoryArc는 Agent Mode의 상위 버전입니다.

### 진짜 다국어 지원

다른 벡터 익스텐션은 거의 전부, 심지어 SillyTavern 같은 앱조차 어딘가에 영어를 하드코딩해 두었습니다. 여기엔 트리거 단어, 저기엔 정규식, 이런 식으로요. VectFox는 그렇지 않습니다. 많은 언어는 영어와 구조가 완전히 다르기 때문에, 영어를 전제로 만든 검색은 그런 언어에서 깨지기 아주 쉽습니다. 그것이 제가 처음 VectFox를 만든 이유입니다.

어떤 언어에서든 돌아가는 코드라고 해서, 결과가 말이 된다는 보장은 없습니다. 개발하면서 알게 된 것은, 검색 결과가 말이 되는지 AI는 전혀 판단하지 못한다는 것이었습니다. 그래서 영어가 아닌 스토리의 검색 결과를 제 눈으로 직접, 아주 많이 읽었습니다. 그래서 EventBase의 검색도 LoreBase의 선택도, 영어에서나 구조가 완전히 다른 언어에서나 똑같이 동작합니다.

**완전히 새로운 것을 가져왔습니다.** 영어로 플레이하면서 중국어 로어북을 쓸 수도 있고, 그 반대도 됩니다. 기본 SillyTavern의 키는 언어가 바뀌면 빗나갑니다. LoreBase는 빗나가지 않습니다. 토크나이저와 불용어는 [Multi-language support](Doc/features/multi-language.md)에 있습니다.

### SillyTavern 연결 프로필

VectFox는 SillyTavern 자체의 연결 프로필(connection profile)로 모든 AI 업체와 모델에 연결합니다. OpenAI 호환 커스텀 엔드포인트, Ollama, KoboldCpp, llama.cpp도 포함됩니다. 키는 SillyTavern에 남고, VectFox는 어떤 프로필을 골랐는지만 기억합니다.

**예전의 수동 OpenRouter와 vLLM 연결은, 프로필을 도입한 릴리스로부터 3개월 뒤에 사라집니다.** 아직 쓰고 있다면 프로필로 옮겨 주세요. VectFox가 한 번 알려 주고, 옮겨야 할 드롭다운을 전부 보여 줍니다. 방법은 [First setup](Doc/getting-started/first-setup.md)에 있습니다.

### 슬래시 명령어

몇 개의 `/vf-` 명령어로 VectFox의 버튼이 하는 일을 Quick Reply나 스크립트에서 할 수 있습니다. 가장 많이 찾는 것은 `/vf-search`입니다. 원하는 아무 텍스트에 대해 EventBase가 AI에게 줄 기억을 가져와 변수에 담아 주므로, Author's Note 같은 원하는 곳에 둘 수 있습니다. 모든 명령어와 예시는 [Slash commands](Doc/features/slash-commands.md)에 있습니다.

### Action 페이지의 도구

**Action** 페이지에는 VectFox 속을 들여다보는 도구가 4개 있습니다. **Database Browser**는 무엇을 저장했는지 보여 주고, **Text Cleaning**은 메시지에서 무엇을 걷어 낼지 정하고, **Query Tester**와 **Summarizer preview**는 프롬프트에 무엇을 넣을지 보여 줍니다. 각각은 [Tools on the Action page](Doc/features/action-page-tools.md)에서 설명합니다.

### 공개 API

세상에는 VectFox의 브랜치가 꽤 많습니다. 그 작성자들이 VectFox 코드를 고치는 수고를 덜 수 있도록, mvu-helper처럼 VectFox에도 공개 API가 있습니다. 다른 익스텐션은 포크하지 않고도 EventBase와 LoreBase를 읽고, 검색하고, VectFox와 함께 동작할 수 있습니다. 예를 들어 InlineSummary 같은 요약 도구라면, 자기 쪽에 짧은 코드만 더해서 자신의 요약이 어떤 메시지를 대신하는지 VectFox에 알려 줄 수 있습니다.

VectFox가 LoreBase 항목을 보여 주는 방식이 밋밋하다고요? API 위에 여러분만의 목록을 만들면 됩니다. 전부 [VectFox for extension developers](Doc/developers/public-api.md)에 있습니다.

### GUI

GUI는 mvu-helper에 맞춰, 같은 디자인 프로토콜로 완전히 새로 만들었습니다. 그래서 코드 구조도 VectHare의 구조에서 mvu-helper와 비슷한 구조로 바뀌었습니다. VectFox를 브랜치해서 쓰고 있다면 조금 손봐야 할 텐데, 공개 API가 그 수고를 덜어 주면 좋겠습니다.

![VectFox 설정 패널](image/settings-panel.webp)

## 설치

필요한 것은 3가지입니다:

1. **Qdrant.** 가장 쉬운 것은 [qdrant.tech](https://qdrant.tech/)의 무료 클라우드 버전입니다. 가입한 뒤 그 URL과 키를 VectFox에 붙여 넣습니다. 내 컴퓨터에서 돌릴 수도 있고, 그쪽이 더 빠릅니다: [Qdrant on your own computer](Doc/getting-started/qdrant-local.md).

2. **익스텐션.** SillyTavern의 **Extensions** 패널에서 **Install Extension**을 누르고 `https://github.com/KritBlade/VectFox`를 붙여 넣습니다.

3. **Similharity 플러그인.** 어떤 백엔드와 임베딩 프로필을 고르든, VectFox에는 꼭 필요합니다:

   ```bash
   cd SillyTavern/plugins
   git clone -b Similharity-Plugin https://github.com/KritBlade/VectFox.git similharity
   cd similharity
   npm install
   ```

   그다음 SillyTavern의 `config.yaml`에서 `enableServerPlugins: true`로 설정하고, SillyTavern을 다시 시작합니다.

모든 단계, Windows에서의 Git과 Node.js, VectFox와 플러그인의 업데이트는 [Install](Doc/getting-started/install.md)에 있습니다.

## 첫 설정

1. SillyTavern에서 연결 프로필을 2개 만듭니다. 하나는 임베딩(embedding)용, 하나는 이벤트를 쓰는 모델용입니다.
2. VectFox를 열고, **Core** 페이지에서 백엔드와 프로필 2개를 고르고, **CJK tokenizer**에서 스토리의 언어를 고릅니다.
3. 채팅을 열고, **Action** 페이지에서 **Vectorize content**를 누른 다음 **Vectorize**를 누릅니다. 첫 데이터베이스를 만들기 위해 이건 반드시 한 번 해야 합니다.
4. **AutoSync** 페이지에서 **Auto-sync this chat**을 켜면, 그 뒤로는 VectFox가 채팅을 따라갑니다.

그다음 원하는 것을 켜면 됩니다: StoryArc, LoreBase, Entity-Lore, Summarizer Injection. [First setup](Doc/getting-started/first-setup.md)에서 제가 추천하는 모델과 함께 한 단계씩 설명합니다.

3단계의 **Vectorize content**는 **Action** 페이지의 **Memory** 카드에 있습니다. 같은 카드에는 EventBase가 아직 읽지 않은 메시지를 읽는 **Sync chat**, 그리고 [Tools on the Action page](Doc/features/action-page-tools.md)에서 설명하는 **Database Browser**와 **Text Cleaning**도 있습니다.

![Action 페이지의 Memory 카드](image/action-page.webp)

## 자주 묻는 질문과 문제 해결

가장 많이 나오는 3가지입니다:

- **CJK tokenizer와 임베딩 모델은 벡터화하기 전에 고르고, 바꾸지 마세요.** 나중에 둘 중 하나라도 바꾸면 채팅을 처음부터 다시 벡터화해야 합니다.
- **컬렉션 삭제는 반드시 VectFox의 Database Browser에서 하세요.** Qdrant 자체 페이지에서 지우면 VectFox의 기록이 남아서, 나중에 이상한 오류가 생깁니다.
- **VectFox는 내 컴퓨터나 믿을 수 있는 네트워크에서 쓰는 것입니다.** Qdrant와 Similharity 플러그인에는 사용자별 접근 제어가 없으니, 공유하지 마세요.

나머지는 [FAQ and troubleshooting](Doc/getting-started/faq.md)에 있습니다. 벡터화가 느릴 때, 기억이 돌아오지 않을 때 확인할 것도 있습니다.

## 모든 페이지

이 페이지들은 모두 영어입니다.

| 페이지 | 내용 |
| --- | --- |
| [Install](Doc/getting-started/install.md) | Qdrant, 익스텐션, Similharity 플러그인, 업데이트 |
| [Qdrant on your own computer](Doc/getting-started/qdrant-local.md) | Windows, Linux, macOS의 Docker로 Qdrant 돌리기 |
| [First setup](Doc/getting-started/first-setup.md) | 프로필, Core 페이지, 첫 벡터화, 자동 동기화 |
| [FAQ and troubleshooting](Doc/getting-started/faq.md) | 자주 묻는 질문, 문제가 생겼을 때 확인할 것 |
| [Types of memory in SillyTavern](Doc/getting-started/types-of-memory.md) | 스토리에 필요한 4가지 기억과, 각각을 무엇이 맡는지 |
| [Writing lorebook entries](Doc/getting-started/writing-lorebook-entries.md) | 캐릭터, 장소, 배경마다 항목 1개, 그리고 키워드 항목이 어떻게 들어오고 빠지는지 |
| [EventBase](Doc/features/eventbase.md) | 이벤트가 쓰이는 방식과, 벡터 데이터베이스가 필요한 이유 |
| [The search](Doc/features/search.md) | 3가지 검색 경로, 백엔드, Agent Mode |
| [Recent memory and ghosting](Doc/features/recent-memory.md) | Summarizer Injection과 Ghosting |
| [Vectorizing a chat](Doc/features/vectorizing.md) | Vectorize Content, 자동 동기화, 채팅 일부 다시 읽기, 컬렉션 |
| [StoryArc](Doc/features/story-arc.md) | 스토리의 흐름, 링크, 과거에 대한 질문에 StoryArc가 답하는 방식 |
| [LoreBase](Doc/features/lorebase.md) | LoreBase가 로어북 항목을 고르는 방식과 모든 버튼 |
| [Entity-Lore](Doc/features/entity-lore.md) | Entity-Lore가 쓰고 최신으로 유지하는 NPC 항목 |
| [Multi-language support](Doc/features/multi-language.md) | 언어별 토크나이저와 불용어 |
| [Slash commands](Doc/features/slash-commands.md) | 6개의 `/vf-` 명령어와 예시 |
| [Tools on the Action page](Doc/features/action-page-tools.md) | Database Browser, Text Cleaning, Query Tester, Summarizer preview |
| [VectFox for extension developers](Doc/developers/public-api.md) | 공개 API, 그 이벤트, 호출하는 방법 |

[Doc/technical](Doc/technical)의 페이지는 VectFox 코드를 다루는 사람을 위한 메모입니다.

## 크레딧

VectFox는 **Coneja Chibi**님이 만든 VectHare에서 갈라져 나왔습니다. 피드백과 테스트를 해 준 SillyTavern 커뮤니티에 감사합니다.

GPLv3 License, LICENSE를 참고하세요.
