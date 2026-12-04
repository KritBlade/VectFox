# VectFox

VectFox is a memory extension for SillyTavern, made for long stories. It pulls the events out of every reply, keeps every single one of them in a vector database, and gives the AI model the ones your next reply needs.

![License](https://img.shields.io/badge/license-GPLv3-blue) ![Status](https://img.shields.io/badge/status-Active-brightgreen)

**Languages:** **English** | [繁體中文](README_ZH.md) | [日本語](README_JP.md) | [한국어](README_KR.md)

![vectfox-banner](image/vectfox_banner.jpg)

## Contents

- [What is VectFox?](#what-is-vectfox)
- [Types of memory in SillyTavern](#types-of-memory-in-sillytavern)
- [Less is more: EventBase](#less-is-more-eventbase)
- [What VectFox is NOT](#what-vectfox-is-not)
- [Features](#features)
  - [StoryArc](#storyarc)
  - [LoreBase](#lorebase)
  - [Entity-Lore, NPC entries written for you](#entity-lore-npc-entries-written-for-you)
  - [Recent memory and ghosting](#recent-memory-and-ghosting)
  - [Agent Mode](#agent-mode)
  - [True multi-language support](#true-multi-language-support)
  - [SillyTavern connection profiles](#sillytavern-connection-profiles)
  - [Slash commands](#slash-commands)
  - [Tools on the Action page](#tools-on-the-action-page)
  - [Public API](#public-api)
  - [The GUI](#the-gui)
- [Install](#install)
- [First setup](#first-setup)
- [FAQ and troubleshooting](#faq-and-troubleshooting)
- [Every page](#every-page)
- [Credits](#credits)

## What is VectFox?

VectFox is a memory extension that is built for super long stories. Anything under 300 messages is tiny to VectFox. **It works well from 300 to 5000+ messages and retrieve results back to Sillytavern in 3 seconds.**

It still works on a short chat. But for those, there are a lot of awesome alternatives that don't need a vector database. VectFox does: it wants Qdrant. Without Qdrant it still runs on SillyTavern's own vector storage, but most of the advanced features are not there. And you don't have to run Qdrant yourself, there's a free cloud version (see [Install](#install)).

VectFox started as a branch of VectHare, an awesome extension. Back then I needed a vector extension that works in non-English stories.  There was pretty much no extension that search vector with sparse and dense vector in non-English story correctly.  Today it's close to half a rewrite.  Of course it works with English story just fine.

So why vectors? SillyTavern's context is limited. Any memory extension that tries to stuff a 2000+ message story into it has to compress its summary one way or another, and you lose the details you wanted to keep. With vectors, every single message goes into storage, and the memory comes back on demand, based on your reply and where the story is. The catch: when that storage is full of chit-chat, it may not find what you are looking for.  Vectfox use Eventbase to counter this problem.  Vectfox now also make use of [Jev](https://typesafe.ai/) on Lorebase.

## For people who upgrade to v4 from previous version

Read section SillyTavern connection profiles below, that is the only thing you need to change.  Vectorization of [Lorebook](Doc/features/lorebase.md) have to do it again because major changes has been done.  And turn on Auto-sync, summerizer and ghosting and use the default setting.  You shouldn't need to re-vectorize your Eventbase collection again, but re-vectorize will retire older tags in the DB, which is no harm.  Remember to restart the Sillytavern server so that it will upgrade to the newest server plugin.  The server plugin is now mandatory. Of course any new features, you can enable it if you would like.

- **StoryArc**, on the **StoryArc** page: turn on **Enable StoryArc mode**, pick a link model, and press **Regenerate links** once for a chat you already have. [StoryArc](Doc/features/story-arc.md).   (It allows Vectfox to hand you back a complete event chain on memory recall)
- **LoreBase**, on the **WorldInfo** page: set up the **LoreBase model** card, press **Choose entries**, and turn on **Use LoreBase**. [LoreBase](Doc/features/lorebase.md).   (It allows Vectfox to inject your lorebook entry based on current story status)
- **Entity-Lore**, on the **WorldInfo** page's **Entity-Lore** tab, once StoryArc and LoreBase both run. [Entity-Lore](Doc/features/entity-lore.md).  (It allows Vectfox to automatically create lorebook entry for new NPC)

## Too long didn't read

If you don't care what VectFox does and just want to run it, head to [Install](Doc/getting-started/install.md) and then [First setup](Doc/getting-started/first-setup.md).

## Types of memory in SillyTavern

Do you always have memory issues in your story? First you need to understand how memory works in SillyTavern. A human has only 1 memory that takes care of everything. SillyTavern, on the other hand, needs 4 to do the same job:

1. **Story-wide history**: what happened in your story, and when. This is handled by a memory extension.
2. **Location and concept information**: the places and ideas of your world, and their backstory. This is handled by a lorebook.
3. **A character's static information and history**: by static, I mean something that rarely changes, or never changes at all, like an NPC's background, history or personality. This is handled by a lorebook.
4. **A character's dynamic information**: anything that changes all the time, like a character's mood, today's outfit, where they are right now, or their stats in an RPG adventure. This is handled by a tracker extension.

VectFox handles #1 and #3. A character card made with [mvu-helper](https://github.com/KritBlade/mvu-helper) handles #4, and so do most tracker extensions. For #2, you have to write the lorebook entries yourself. For a more detailed explanation, please read [Types of memory in SillyTavern](Doc/getting-started/types-of-memory.md).

## Less is more: EventBase

VectFox does NOT summarize your chat. It ONLY pulls the important events out of every reply, and keeps those. That's EventBase.

Think about a 600-word reply. In most stories, more than 500 of those words are chit-chat that serves no purpose when you recall a memory. And everything you store comes back on recall someday. So the more junk you store, the more junk you get back.  The best vector summary collection is to have the **LEAST number of entries** while still keeping all the events that is worthwhile.

It's like keeping a diary. You don't write down every word said at dinner. You write "Had dinner with Mira. She's leaving Vell on Friday." That's an event, and that's all EventBase keeps.

So VectFox has only 1 principle: less is more. Fewer, cleaner memories, and the search finds what you're looking for way more often.

<details>
<summary>What one event looks like</summary>

Wren spends 100 sentences shopping with Mira, with 3 more people talking around them. EventBase keeps 1 event:

```
event_type:     item_acquired
importance:     6
summary:        Wren and Mira shopped for armor in the Vell harbor market. Mira mocked the prices.
                Wren bought a leather chestpiece for 80 gold.
DateTime:       1203-04-02T14:00:00
cause:          Wren needed better armor before the trip to the old mill
result:         Wren now wears the leather chestpiece, and 80 gold left the party's purse
characters:     [Wren, Mira]
locations:      [Vell]
items:          [leather chestpiece, 80 gold]
concepts:       []
sub_tags:       {}
keywords:       [armor, leather, chestpiece, gold, shopping]
open_threads:   [the trip to the old mill]
should_persist: false
```

When you ask "remember the shopping trip?" 300 replies later, the search finds this event. Not 100 raw sentences, and not a blurry summary of the whole evening.

</details>

[EventBase](Doc/features/eventbase.md) explains how the events get written and why they need a vector database. [The search](Doc/features/search.md) explains how the right ones come back.

## What VectFox is NOT

VectFox is not a tracker. It won't track things that change all the time, like stats, location or outfit. It's a memory system for the story.

The tracking is done by my other project, [mvu-helper](https://github.com/KritBlade/mvu-helper). It tracks things at the character level, and it generates images automatically too.

"Less is more" is not a slogan, it's how I design. VectFox is a set it and forget it kind of tool, and that's on purpose. There's not much to tweak, because I would rather play SillyTavern than its tools.

## Features

### StoryArc

![The LinkGraph tab, showing every event of a chat as a dot and every link as a line](image/story-arc-linkgraph.webp)

A normal memory search finds the 10 events that look the closest to your message. StoryArc follows the story's threads instead.

Every event gets linked to the earlier events it belongs with. So when the search finds 1 event, StoryArc can walk the whole chain, from step 1 all the way to now.

For example, I typed: "I began to recount the whole story regarding Vera and her father, 'Shadow Wing', starting from the time we set off for Atlantis."

The prose actually showed me the following story.  You know the story below is not made up by AI on the spot because it's just too detailed for the reply I typed; these are actual events that happened in the story.   The event chain below is completely out of context when I replied.  The details in the story below come from scattered individual events spanning across 500+ messages, and there is no way older version of Vectfox without Story-Arc would be able to get all these details in one single memory recall.  The Story-Arc is able to pinpoint the complete event chain from how I set off for Atlantis all the way to the present, which spans across 500+ messages.

![story-arc-example](image/story-arc-example.jpg)

The catch? The longer the chain, the more it sends. A chain across 500+ replies can send 8,000+ tokens. On a story of 2,500+ messages that's tiny, but it's not free. And it's definitely better than a rolling summary style. A 20k token verbatim window can't physically hold a 2,500+ message story, let alone all the details of each event.

StoryArc needs Qdrant, and its link model adds 1 small LLM call per message. [StoryArc](Doc/features/story-arc.md) has the details.  The cost is $0.0001 to $0.0024 per reply depends on query type.

To turn it on, open the **StoryArc** page and switch on **Enable StoryArc mode**. For a chat you already had, press **Regenerate links** once, so its old events get linked too. It shows you the cost before it starts. **Events at once** is how many LLM calls are sent to the AI model at the same time. If you are using OpenRouter, you can crank it all the way up to 8 to speed up the link generation. If you are on a local model, you should lower it to 1.

![The StoryArc page](image/story-arc.webp)

### LoreBase

LoreBase picks the lorebook entries each reply needs, instead of letting their keys fire them. You choose which entries it decides. Every other entry stays SillyTavern's, and fires by its keys like it always did.

In stock SillyTavern, a key only knows a word. Say your book has a 1,500-token entry, Lighthouse of Vell, keyed "lighthouse". Every time someone says "lighthouse", SillyTavern puts all 1,500 tokens in, even when Wren only says "I can see the lighthouse from here". LoreBase looks at what the scene is about instead, and sends that entry only when the scene actually needs it.

I built it from the ground up, so if you used the lorebook vectors of VectHare or an older VectFox, they don't carry over. Before I built it, I read how a lot of other extensions and products pick lore, and other off the shelf product like Obsidian, Graphiti, Hindsight, etc, and I needed a fair way to score them against mine. So I used a benchmark from another extension called WorldsApart, and ran 40+ tests on 3 lorebooks of 300+, 400+ and 1000+ entries. LoreBase sends fewer entries that giving same or better relevant results, for less money, in as low as 1 second a reply.  Extensive technical benchmark can be found [here](Doc/technical/benchmarking.md).

There are 2 ways it picks:

- **Fast and Cheap [Jev]**, the default. A vector search narrows a big book down to 100 entries, and Jev, a small model that only answers yes or no, rates every one of them. Fast, and really cheap.
- **High Accuracy**. The LoreBase model reads the list of entries and picks them itself, with no Jev. Slower, and it picks better. This is the one for a local model.

Either way, the picks go in whole, the most needed first, until the **Lore budget** is full. A chat can use more than 1 lorebook, so you can mix and match books in the same chat. And **Last reply's lore**, in SillyTavern's wand menu by the send box, shows every entry that went into the latest reply.

![VectFox in SillyTavern's wand menu](image/wand-menu.webp)

LoreBase needs Qdrant. [LoreBase](Doc/features/lorebase.md) explains how it picks, what it costs, and every button.

To set it up, open VectFox's **WorldInfo** page. On the **LoreBase model** card, pick how it picks under **Accuracy**: Fast and Cheap [Jev], which needs a Jev profile too, or High Accuracy. Then press **Choose entries** to choose the entries LoreBase decides, and turn on **Use LoreBase**.

![The LoreBase model card on the WorldInfo page](image/lorebase.webp)

Moreover, it seems a lot of people don't know how to properly use a lorebook to have more than one character in a character card. You do NOT need a group chat to have more than one character in a chat. It will be a nightmare if you want to play any major anime series with 10+ main and supporting cast members in a group chat. Please read [Writing lorebook entries](Doc/getting-started/writing-lorebook-entries.md) to understand how to write a proper lorebook that makes your story more consistent for memory. The feature below helps, but you still have to understand how it should work.

### Entity-Lore, NPC entries written for you

StoryArc knows exactly how many events name each character. That gives us a free ride on NPC lorebook entries.

Once a named character shows up in 10 events, Entity-Lore has the LoreBase model write an entry about them from those events. Every 30 more events, it catches the entry up. So say your innkeeper Mira gets her entry around her 10th event. 300 replies later, Wren walks back into her inn, and the AI still knows he never paid for that room...

It's like a game master's notes on every NPC the players ever met. Nobody remembers the innkeeper's name 3 sessions later. The notes do.

And it's still not a tracker. An entry keeps what stays true about a character: who they are, their personality, their past, the turning points of their story and who they're tied to. Never where they are now, what they wear or how they feel or anything dynamic like stats and outfit. That way the AI knows how each NPC should act, and what they should know or not know.

Entity-Lore runs while StoryArc mode and LoreBase are both on. [Entity-Lore](Doc/features/entity-lore.md) has the details.

It's on the **Entity-Lore** tab of VectFox's **WorldInfo** page. **Use Entity-Lore** turns it on, for all your chats. **Write at** is how many events a character needs before their first entry, 10 by default, and **Catch up every** is how many more events before the entry catches up, 30 by default. **Run now** writes every entry that's due right away, and asks you first.

![The Entity-Lore tab](image/entity-lore.webp)

### Recent memory and ghosting

**For almost ALL installation, you should turn on auto sync, summarizer and ghosting in default setting.  It will save a lot of token.**

The search answers "which old event matters for this message?". But a reply also needs to know what just happened over the last few turns, and that shouldn't have to win a search to get in.

So **Summarizer Injection** puts the newest events, 15 by default, into every prompt, in story order. And once those are there, the raw text of the older messages is just paid for twice. **Ghosting** takes the older messages EventBase already read out of the prompt, and their events stand in for them. Your chat file is never touched.

Basically, a 2,000-message story sends about the same number of raw messages as a 200-message one. [Recent memory and ghosting](Doc/features/recent-memory.md) explains both.

Both are on the **AutoSync** page, and both are off by default. **Inject recent events** turns on Summarizer Injection, and **Events to inject** sets how many go in, 15 by default. **Ghost vectorized messages** turns on Ghosting, which needs Summarizer Injection on, and **Messages kept verbatim** sets how many of the newest messages stay word for word, 1 by default.

![Summarizer Injection and Ghosting on the AutoSync page](image/recent-memory.webp)

### Agent Mode

Plain search can only look for what you literally typed. Agent Mode adds a small planner model that reads your recent chat and writes a few more searches from other angles, like what led up to it, or who else was there. Those add up to 5 events the normal search missed.

It needs Qdrant, and it doesn't run while StoryArc mode is on, since StoryArc does that job better. [The search](Doc/features/search.md#agent-mode) has the details.  Please note that you **do not** need Agent mode enable if you are using Story-Arc.  Story-Arc is a step up of Agent mode.

### True multi-language support

Pretty much every other vector extension and even Sillytavern like app hardcodes English somewhere, a trigger word here, a regex there. VectFox does NOT. A lot of languages work completely differently from English, so a search built with English in mind has a very high chance to break in them. That's why I made VectFox in the first place.

Even code that works with any language doesn't promise the results make sense. During development I found that AI has no clue whether the results of a search make sense or not. So I read query results in non-English stories myself, by hand, a LOT of them. That's how EventBase's search and LoreBase's picks work the same in English and in languages with a completely different structure.

**I bring something completely new to the table.**  You can play in English with a Chinese lorebook, or the other way around. Stock Sillytavern keys trigger miss across languages. LoreBase doesn't. [Multi-language support](Doc/features/multi-language.md) has the tokenizers and stop words.

### SillyTavern connection profiles

VectFox uses SillyTavern's own connection profiles to reach every AI vendor and model. That includes any OpenAI-compatible custom endpoint, Ollama, KoboldCpp and llama.cpp. Your key stays in SillyTavern, and VectFox only remembers which profile you picked.

**The old manual OpenRouter and vLLM connections retire 3 months after the release that brought profiles.**  If you still use one, move it to a profile. VectFox tells you once, with every dropdown to move. [First setup](Doc/getting-started/first-setup.md) shows how.

### Slash commands

A couple of `/vf-` commands do what VectFox's buttons do, from a Quick Reply or a script. The one most people want is `/vf-search`: it gets the memories EventBase would give the AI, for any text you choose, into a variable you can put anywhere, like your Author's Note. [Slash commands](Doc/features/slash-commands.md) has every command, with examples.

### Tools on the Action page

4 tools on the **Action** page let you look inside VectFox. The **Database Browser** shows what it stored, **Text Cleaning** sets what it cleans out of your messages, and the **Query Tester** and **Summarizer preview** show what it would put in the prompt. [Tools on the Action page](Doc/features/action-page-tools.md) explains each one.

### Public API

There are quite a few branches of VectFox out there. To save their owners the pain of hacking VectFox's code, VectFox has a public API, the same way mvu-helper does. Another extension can read EventBase and LoreBase, search, and work with VectFox without a fork. For example, a summarizer like InlineSummary can tell VectFox which messages its summaries stand for, with a short snippet on its side.

Think the way VectFox lists LoreBase entries is not fancy enough? Build your own list on top of the API. [VectFox for extension developers](Doc/developers/public-api.md) has it all.

### The GUI

The GUI is completely overhauled to match mvu-helper, on the same design protocol. Because of that, the code moved from VectHare's structure to an mvu-helper-like one. If you branched VectFox, your branch will need a bit of tinkering, and I hope the public API eases the pain.

![VectFox's settings panel](image/settings-panel.webp)

## Install

You need 3 things:

1. **Qdrant.** The free cloud version at [qdrant.tech](https://qdrant.tech/) is the easiest: register, and paste its URL and key into VectFox. Or run it on your own computer, which is faster: [Qdrant on your own computer](Doc/getting-started/qdrant-local.md).

2. **The extension.** In SillyTavern's **Extensions** panel, press **Install Extension** and paste `https://github.com/KritBlade/VectFox`.

3. **The Similharity plugin.** VectFox needs it, whatever backend and embedding profile you pick:

   ```bash
   cd SillyTavern/plugins
   git clone -b Similharity-Plugin https://github.com/KritBlade/VectFox.git similharity
   cd similharity
   npm install
   ```

   Then set `enableServerPlugins: true` in SillyTavern's `config.yaml`, and restart SillyTavern.

[Install](Doc/getting-started/install.md) has every step, Git and Node.js on Windows, and how VectFox and the plugin stay up to date.

## First setup

1. Make 2 connection profiles in SillyTavern: one for embedding, one for the model that writes the events.
2. Open VectFox, and on the **Core** page pick the backend, the 2 profiles, and your story's language under **CJK tokenizer**.
3. Open your chat, and on the **Action** page press **Vectorize content**, then **Vectorize**. You HAVE to do this once, to build the first database.
4. Turn on **Auto-sync this chat** on the **AutoSync** page, and VectFox keeps up with the chat from there.

Then turn on what you want: StoryArc, LoreBase, Entity-Lore, Summarizer Injection. [First setup](Doc/getting-started/first-setup.md) walks through each step, with the models I recommend.

Step 3's **Vectorize content** is on the **Memory** card of the **Action** page. The same card has **Sync chat**, which reads the messages EventBase hasn't read yet, and the **Database Browser** and **Text Cleaning**, which [Tools on the Action page](Doc/features/action-page-tools.md) explains.

![The Memory card on the Action page](image/action-page.webp)

## FAQ and troubleshooting

The 3 that come up the most:

- **Pick your CJK tokenizer and embedding model before you vectorize, and stick with them.** Change either one later, and you vectorize the chat again from scratch.
- **Delete a collection only in VectFox's Database Browser.** Deleting it in Qdrant's own page leaves VectFox's records behind, and that causes strange errors later.
- **VectFox is for your own computer or a trusted network.** Qdrant and the Similharity plugin have no per-user access control, so don't share them.

[FAQ and troubleshooting](Doc/getting-started/faq.md) has the rest, including slow vectorizing and what to check when memories don't come back.

## Every page

| Page | What it covers |
| --- | --- |
| [Install](Doc/getting-started/install.md) | Qdrant, the extension, the Similharity plugin, and updates |
| [Qdrant on your own computer](Doc/getting-started/qdrant-local.md) | Running Qdrant in Docker on Windows, Linux or macOS |
| [First setup](Doc/getting-started/first-setup.md) | Profiles, the Core page, the first vectorize, and auto-sync |
| [FAQ and troubleshooting](Doc/getting-started/faq.md) | The questions people ask, and what to check when something breaks |
| [Types of memory in SillyTavern](Doc/getting-started/types-of-memory.md) | The 4 kinds of memory a story needs, and what keeps each one |
| [Writing lorebook entries](Doc/getting-started/writing-lorebook-entries.md) | 1 entry per character, place and backstory, and how a keyword entry comes and goes |
| [EventBase](Doc/features/eventbase.md) | How the events get written, and why they need a vector database |
| [The search](Doc/features/search.md) | The 3 search paths, the backends, and Agent Mode |
| [Recent memory and ghosting](Doc/features/recent-memory.md) | Summarizer Injection and Ghosting |
| [Vectorizing a chat](Doc/features/vectorizing.md) | Vectorize Content, auto-sync, reading part of a chat again, and collections |
| [StoryArc](Doc/features/story-arc.md) | Threads, links, and what StoryArc does with a question about the past |
| [LoreBase](Doc/features/lorebase.md) | How LoreBase picks your lorebook entries, and every button |
| [Entity-Lore](Doc/features/entity-lore.md) | The NPC entries Entity-Lore writes and keeps up to date |
| [Multi-language support](Doc/features/multi-language.md) | Tokenizers and stop words for each language |
| [Slash commands](Doc/features/slash-commands.md) | The 6 `/vf-` commands, with examples |
| [Tools on the Action page](Doc/features/action-page-tools.md) | The Database Browser, Text Cleaning, the Query Tester and Summarizer preview |
| [VectFox for extension developers](Doc/developers/public-api.md) | The public API, its events, and how to call it |

The pages in [Doc/technical](Doc/technical) are notes for whoever works on VectFox's code.

## Credits

VectFox is branched from VectHare, originally created by **Coneja Chibi**. Thanks to the SillyTavern community for the feedback and the testing.

GPLv3 License, see LICENSE.
