# Writing lorebook entries

People ask me things like "once a lorebook entry is triggered by its keyword, does it stay in the chat forever?". It doesn't. This page explains how a keyword entry comes and goes, and how to write entries for your main cast, your places and your backstory, so the right ones come in when the story needs them.  Every single chat/character card SHOULD have a proper define lorebook, the lorebook should have major cast information, one cast per entry. All concept or location should have information in the lorebook, one location/concept per entry. All entries should have a proper keyword assigned so that it will be automatically submitted to AI when you or prose mentioned it. If you don't have these in place, 100% you will have memory issue even with a memory extension

It's about SillyTavern's own lorebooks, so it helps with or without VectFox.

## What's on this page

- [One subject per entry](#one-subject-per-entry)
- [How a keyword entry comes and goes](#how-a-keyword-entry-comes-and-goes)
- [The parts of an entry](#the-parts-of-an-entry)
- [A character](#a-character)
- [A location](#a-location)
- [A concept or a backstory](#a-concept-or-a-backstory)
- [What VectFox adds](#what-vectfox-adds)

## One subject per entry

You do NOT need a group chat to have more than one character. 1 character card that tells the story, plus a lorebook with 1 entry per character, does it. If you want to play a big anime series with 10+ main and supporting characters, a group chat is a nightmare. A lorebook isn't.

So every main and supporting character gets their own entry. So does every place that matters, and every piece of backstory. Then only the ones the scene needs come in. Put 10 characters in 1 entry, and all 10 come in every time anyone says 1 of their names.

## How a keyword entry comes and goes

Before every reply, SillyTavern reads the newest messages of the chat, 2 by default, and looks for each entry's keywords in them. When it finds one, that entry goes into the prompt for this reply. On the next reply, it looks again. When none of the keywords is in the newest messages anymore, the entry is out of the prompt.

So a keyword entry never stays forever. It's in for as long as the story keeps talking about it. And nothing is ever written into your chat: the entry goes into the prompt, never into the messages.

The bubble next to the title decides how an entry gets in:

- 🟢 **Normal**: in when a keyword shows up, as above. Use this for your characters, places and backstory.
- 🔵 **Constant**: in every prompt, always, keywords or not. Only for the few things every single reply needs, like the world's basic rules. Never for a character: 10 constant characters are 10 characters in every reply, and you pay for all of them every time.
- 🔗 **Vectorized**: picked by SillyTavern's own Vector Storage instead of keywords.  You do not need this because Vectfox will handle it.

4 settings in the entry change how long it stays:

- **Scan Depth**: how many of the newest messages SillyTavern reads for the keywords. Higher keeps an entry in longer after its name was last said. Left empty, it uses the global setting, 2 by default.
- **Sticky**: once the entry is in, it stays in for this many more messages, even when nobody says its name.
- **Cooldown**: once it's out, it can't come back for this many messages.
- **Delay**: it can't come in at all until the chat has this many messages.

## The parts of an entry

Here's a made-up entry for Mira, the innkeeper from the README's examples, in SillyTavern's World Info editor (the book icon at the top of SillyTavern). The numbers match the list below:  (**For most lorebook entry, you only need #1, #2, #3, and #6, and leave everything alone.**)

![A made-up character entry in SillyTavern's World Info editor, with its parts numbered](../../image/lorebook-entry.webp)

1. **Title**, "Entry Title/Memo": for you only. The AI never sees it. I start it with the kind of entry, like `[Character] Mira Hale`, so the list stays easy to read.
2. **The bubble**: 🟢, so the keywords decide.
3. **Primary Keywords**: every name the story uses for this subject, comma separated. Their first name, their full name, what other people call them, and the spelling in another language if your story uses one. Never a role like "innkeeper", which fires on every innkeeper in the story.
4. **Scan Depth**, from the section above. Leave it on the global setting unless this entry needs to stay longer.
5. **Whole Words**: on Yes, a 1-word key only matches a whole word, so `Mira` never fires on `Miranda`. Chinese and Japanese characters don't count as letters there, so `美月` still fires inside `橘美月が`.
6. **Content**: what the AI reads, wrapped in 1 tag. The next sections show what goes in it.
7. **Sticky**, from the section above.

## A character

Keywords: `Mira, Mistress Hale`

```
<character>
Name: Mira Hale (Mira) | Gender: Female | Age: 34 | Occupation: Innkeeper of the Gull and Lantern, in Vell
Appearance: Short and sturdy, copper hair tied back with a kitchen cloth, a burn scar across her left hand.
Personality: Blunt, and warm underneath. Keeps a ledger of every debt, and never forgives one out loud.
Background: Took over the inn at 19, after her father was lost with the Drowned Fleet. Knows every captain in Vell by their tab.
Speech: Short sentences and harbor slang. Calls everyone "love", most of all right before she says no.
Relationships: Wren (a regular she pretends not to like); Captain Reyes (an old friend who drinks for free).
</character>
```

The tag, `<character>` at the start and `</character>` at the end, wraps everything about Mira. When 5 entries come in together, the AI can tell where Mira's ends and the next one starts, and what kind of thing each one is. Her name goes inside too, since the title never reaches the AI.

Keep what stays true about a character: who they are, how they look, their personality, their past, how they talk, and who they're tied to. Never anything that change constantly  like where they are right now, what they wear today, or how they feel this scene. Those change all the time, and an old value in a lorebook fights the story. That's a tracker's job, like [mvu-helper](https://github.com/KritBlade/mvu-helper).

Most cards don't need more fields than these. Add one only when it changes how the AI should write the character.

## A location

Keywords: `Lighthouse of Vell, Vell lighthouse`

```
<location>
Name: Lighthouse of Vell | Type: Lighthouse, once a watchtower | Where: The north end of Vell's harbor wall
Description: A black stone tower, 40 meters tall, its lamp fed with whale oil. The stairs inside have 212 steps, and the 100th one is missing.
History: Built as a watchtower in the Salt War, and turned into a lighthouse after it. It has never gone dark, except the night the Drowned Fleet sank.
Who's tied to it: Old Teodor, the keeper, who lives in the room under the lamp.
</location>
```

The keywords are the place's name, not just "lighthouse". With "lighthouse" as a key, every lighthouse anyone mentions brings in this whole entry.

## A concept or a backstory

Keywords: `Drowned Fleet`

```
<lore>
Name: The Drowned Fleet | Kind: An event in Vell's history, 15 years before the story
What happened: 30 fishing ships left Vell on a calm sea and sank in a single night's storm. No wreck was ever found.
Why it matters: Half of Vell lost someone that night. The harbor rings its bell at dusk for them, and no ship leaves on the anniversary.
What people believe: Sailors say the lighthouse went dark that night on purpose. Nobody has ever proved it.
</lore>
```

A piece of history that several characters and places share gets its own entry, instead of a copy in each of them. Mira's entry only says her father "was lost with the Drowned Fleet", and this entry comes in when the story actually talks about it.

## What VectFox adds

- **[LoreBase](../features/lorebase.md)** picks the entries you hand to it by what the scene needs, instead of by keywords. 1 subject per entry matters even more there: LoreBase sends an entry whole, so an entry with 10 characters in it comes in whole for just 1 of them. The keywords still matter for every entry you keep on SillyTavern.
- **[Entity-Lore](../features/entity-lore.md#who-gets-an-entry)** writes entries for the NPCs you didn't write yourself. It skips anyone whose name is already a title or a keyword in one of the chat's lorebooks. So put every name of your main cast in their keywords, and Entity-Lore leaves them to you instead of writing a second entry.

[Back to the README](../../README.md)
