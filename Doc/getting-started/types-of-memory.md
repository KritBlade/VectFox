# Types of memory in SillyTavern

When a story keeps forgetting things, most of the time the memory is kept in the wrong place, or nowhere at all. A human has only 1 memory that takes care of everything. SillyTavern doesn't. It needs 4, and each one is kept by a different tool. Put a memory in the wrong one, and it comes back wrong, or never comes back at all. 

This page explains all 4: what each one is, what keeps it, and what goes wrong when it's missing.

## What's on this page

- [What the AI remembers by itself](#what-the-ai-remembers-by-itself)
- [The 4 at a glance](#the-4-at-a-glance)
- [1. Story-wide history](#1-story-wide-history)
- [2. Location and concept information](#2-location-and-concept-information)
- [3. A character's static information and history](#3-a-characters-static-information-and-history)
- [4. A character's dynamic information](#4-a-characters-dynamic-information)
- [Why 1 tool can't do all 4](#why-1-tool-cant-do-all-4)

## What the AI remembers by itself

Nothing. The AI model doesn't remember your chat from one reply to the next. Before every reply, SillyTavern builds a prompt: your character card, the newest messages of the chat, and whatever your lorebooks and extensions add. The AI reads that prompt, writes 1 reply, and forgets all of it.

The newest messages go in word for word, as many as fit in the context. Everything older falls out of the prompt, and for the AI, it never happened. On a 2,000-message story, that's almost the whole story.

So in SillyTavern, memory means putting the right old information back into the prompt, right when a reply needs it. Each of the 4 kinds below needs a different way to do that.  Most users need to take care of #1, #2, and #3 below to have a functional memory in a chat.  User who play RPG or Love simulation would need #4.   If you don't have anything to take care of point 1 to 3 below, I can assure you 100% you will face memory issue in a chat.

## The 4 at a glance

| | What it is | An example | How often it changes | What keeps it |
| --- | --- | --- | --- | --- |
| 1. Story-wide history | What happened in your story, and when | Wren stayed at Mira's inn and never paid for the room | Grows with every reply | A memory extension, like VectFox |
| 2. Location and concept information | The places and ideas of your world, and their backstory | The Lighthouse of Vell, the Drowned Fleet | Almost never | A lorebook you write |
| 3. A character's static information and history | Who a character is | Mira is blunt and warm underneath, and lost her father with the Drowned Fleet | Rarely | A lorebook: you can write your main cast, or have VectFox's Entity-Lore to do that for you. |
| 4. A character's dynamic information | Where a character stands right now | Mira is angry, wears her apron, and is down in the inn's cellar | Every scene | A tracker, like character card created with mvu-helper or any tracker extension |

## 1. Story-wide history

What happened in your story, in what order, and who was there. The room Wren never paid for, the deal struck 200 replies ago, the fight at the old mill.

This is a memory extension's job. It's also the 1 that grows with every reply, so it's the first to outgrow the context.

VectFox keeps it as events:

- [EventBase](../features/eventbase.md) pulls the events out of every reply, and keeps every single one in a vector database.
- [The search](../features/search.md) brings back the few events each reply needs.
- [StoryArc](../features/story-arc.md) follows a story thread back, and sends the whole chain, from where it started to now.
- [Summarizer Injection](../features/recent-memory.md), once you turn it on, keeps the newest events in every prompt, so the last few turns never have to win a search.

What goes wrong without it: the AI makes up the past. Ask about something from 300 replies ago, and you get a guess that sounds right.

## 2. Location and concept information

The world itself: its places, factions, magic, history and ideas. The Lighthouse of Vell, the Salt War, the Drowned Fleet. They almost never change, and the story leans on them again and again.

This is a lorebook's job, and you have to write these entries yourself. 1 entry per place or concept, with keywords, so it comes in when the story talks about it. [Writing lorebook entries](writing-lorebook-entries.md) shows how.

That goes for backstory too. Anything that happened before your story starts belongs here, not in #1. A memory extension only knows what happened in your chat. If your story never told what the Drowned Fleet was, there's nothing for it to remember.

VectFox doesn't write these entries. Its [LoreBase](../features/lorebase.md) picks which of your entries each reply needs, by what the scene is about instead of by keywords. But it can only pick from what you wrote.

What goes wrong without it: the AI makes up your world, a bit differently every time. The lighthouse has 3 floors today and 10 tomorrow.

## 3. A character's static information and history

Who a character is: their background, personality, how they talk, who they're tied to, and the turning points of their story. By static, I mean something that rarely changes, or never changes at all. Mira is blunt, and she lost her father with the Drowned Fleet. That's true at reply 10, and still true at reply 2,000.

This is a lorebook's job too, with 1 entry per character, so a reply only gets the characters it needs.

- **Your main cast**: recommend to write their entries yourself, before the story starts, although VectFox's [Entity-Lore](../features/entity-lore.md) can pick up these main cast after 10 events tied to the character.   The AI needs them from the very first message. [Writing lorebook entries](writing-lorebook-entries.md#a-character) shows how.
- **Everyone the story adds along the way**: that's VectFox's [Entity-Lore](../features/entity-lore.md). Once a named character shows up in 10 events, it writes their entry from those events. Every 30 more events, it catches the entry up with the turning points since. It skips anyone whose name is already a title or keyword in the chat's lorebooks, so the entries you wrote stay yours. It needs StoryArc mode and LoreBase on.

What goes wrong without it: the character drifts. Mira is blunt today and shy tomorrow, and an NPC from 500 replies ago comes back as a stranger with a brand-new past.

## 4. A character's dynamic information

Where a character stands right now: their mood, today's outfit, where they are this moment, what's in their bag, their HP and stats in an RPG adventure. It changes every scene, sometimes every reply.

This is a tracker's job. A tracker keeps 1 current value for each of these, and changes it the moment the story does. A character card made with my [mvu-helper](https://github.com/KritBlade/mvu-helper) does this, and so do most tracker extensions.

VectFox does NOT track these, on purpose. The next section explains why.

What goes wrong without it: Mira wears 3 outfits in 1 scene, walks back into a room she just left, and the potion you drank 5 replies ago is still in your bag.  However, most chat don't need these information, so you can always skip #4 and it wouldn't affect how the story flows.

## Why 1 tool can't do all 4

Each tool is built for 1 kind, and gets the others wrong:

- **A lorebook can't keep dynamic information.** An entry says the same thing until you edit it. Write "Mira is angry" in her entry, and she stays angry long after she calmed down.
- **A memory extension can't keep it either.** It keeps every event: Mira in a red dress at reply 100, in armor at reply 400, in her apron at reply 900. A search brings back the events that match the scene, not the newest ones, so it can't tell which outfit she's wearing now.
- **A memory extension makes a poor profile.** Ask it about Mira, and it brings back a few events she was in, not who she is. That's why #3 is a lorebook entry, even for the characters VectFox writes.
- **A tracker can't keep history.** It keeps only the current value. When Mira calms down, her anger is gone, and so is why she was angry.

So use all 4, each for its own kind. VectFox handles #1, and #3 for everyone you didn't write yourself. #2 and your main cast which recommend you to write. A tracker like mvu-helper handles #4.

[Back to the README](../../README.md)
