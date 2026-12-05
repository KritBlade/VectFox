# EventBase

EventBase is how VectFox remembers. It reads your chat a few messages at a time, pulls out the events that actually happened, and keeps each one as its own record in the vector database. Before each reply, it brings back the few that matter for it. 

## What's on this page

- [Events, not summaries](#events-not-summaries)
- [Why a real vector database](#why-a-real-vector-database)
- [Next to the other ways to remember](#next-to-the-other-ways-to-remember)
- [What goes into the prompt](#what-goes-into-the-prompt)
- [The settings](#the-settings)

## Events, not summaries

Most memory extensions take each reply, or a few of them, and summarize it into 1 blob of text. That sounds fine until you look at what's in a reply:

- A 100-sentence reply might hold 5 real events, a fight, a discovery, a promise, an item swap and a relationship beat, buried in 95 sentences of dialogue and chit-chat.
- Another reply might hold no event at all, just banter.
- A third might pack 1 event into 1,000 words.

A summary per reply turns all 3 into 1 blob each. It loses where one event ends and the next starts, it mixes the important beats with the filler, and it looks the exact same whether anything happened or not.

EventBase reads a window of messages, and pulls out 0, 1 or a few events, depending on what actually happened. Each event is its own record, with who was there, where, what items, and how important it was.

Say Wren spends 100 sentences shopping with Mira, with 3 more people talking around them. EventBase keeps 1 event:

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

300 replies later, you ask "remember the shopping trip?", and the search finds this event. Not 100 raw sentences, and not a blurry summary that mixed the shopping with the banter around it.

And because the fields are there, a question like "armor for the dungeon" finds it through its keywords and open threads, while "Mira 80 gold" finds it through its characters, items and keywords.

<details>
<summary>What each field means</summary>

| Field | What it holds |
| --- | --- |
| `event_type` | What kind of event it is, like `item_acquired` |
| `importance` | How much it matters to the story, from 1 to 10, as the model rated it |
| `summary` | What happened, in the chat's own language |
| `DateTime` | When it happened in the story, as far as the story says |
| `cause`, `result` | What made it happen, and what it changed |
| `characters`, `locations`, `items` | Who, where, and what things. People and places only when the story names them, and a place only where the event happens |
| `concepts` | The other named things of the story's world it mentions, like a guild, a race, a kind of magic or a war |
| `sub_tags` | Marks on a name. `title` marks someone the story only knows by a title, like the Tide Queen. StoryArc's [Entity](story-arc.md#entity) tab and [Entity-Lore](entity-lore.md#who-gets-an-entry) leave them out of the people |
| `keywords` | The words to find it by |
| `open_threads` | What it leaves unresolved, for later |
| `should_persist` | Whether the model thinks it matters for a long time, which gives it a small bonus in the ranking |

</details>

## Why a real vector database

If all you keep is a summary per reply, you don't really need a vector database. You get about 1 blob per reply, always the same shape, and a text file would do. That's exactly why a lot of older memory extensions never bothered with one.

Events change that. 2,000 replies can give 1,000 to 3,000 events, since some replies give a few and some give none. Each one has all those fields. And before every reply, you need to find the 5 to 10 that matter, by meaning, by keyword and by those fields, while you wait.

That's the exact job a vector database like Qdrant is built for: lots of small records, searched by meaning and by keyword at once, with filters, over the whole collection. A flat file of summaries would mean reading every line every time, with no keyword index and no filters, and no way past a few hundred entries.

You don't have to run Qdrant. The Standard backend runs EventBase on SillyTavern's own vector storage. But once a chat passes a few hundred events, Qdrant is the storage that was actually built for this. [The search](search.md) explains the difference.

## Next to the other ways to remember

Most memory extensions do 1 of 2 things, and both lose detail as the chat grows:

| | Rolling summary, most memory extensions | Raw chunks, older vector extensions | EventBase |
| --- | --- | --- | --- |
| What it stores | 1 summary that keeps growing | Every message, cut into raw pieces | Events, each with its fields |
| At message 100 | Mostly fine | Fine | Fine |
| At message 200 | Squeezed hard. Names, numbers and one-off details drift or vanish | Too many tokens. Older pieces get dropped | Fine. Old events are still in the database |
| At message 1,000+ | A blur | Noisy, since raw pieces are mostly filler | Fine. Only the few events this scene needs come back |
| What squeezing does | Summarizes the summary again and again, losing a bit each time | Nothing squeezes, but nothing sums up either | Happens once, when the event is written: the filler goes, the event keeps its detail |
| What goes in the prompt | The whole summary, every single time | A few raw messages that look close | Only the events that matter for this message |

So a rolling summary loses detail because it throws old content away to make room. Raw chunks lose it because the search breaks at scale. EventBase keeps every event forever, and the search decides which few the AI gets to see right now. Detail isn't squeezed. Only what doesn't matter right now is left out.

The 1 thing a rolling summary gets right is that it always keeps the latest turns in front of the AI. VectFox does that too, with Summarizer Injection, without squeezing anything. [Recent memory and ghosting](recent-memory.md) explains it.

## What goes into the prompt

Before each reply, VectFox searches with your recent messages, ranks what it finds, and puts the best events into the prompt. It searches with them as your **Text Cleaning** leaves them, so the junk it strips doesn't steer the search. Where they go is set on the **Core** page, under **Injection**.

The **RAG** page sets the text around them. **Context prompt** goes before the events, like "The following may be relevant to your conversation with {{user}}", and macros work there. **XML tag** wraps them in a tag, so the AI can tell them apart from the rest of the prompt.

**Injection format**, on the **ChatHistory** page, sets how each event is written there:

- **DenseText** writes compact lines, the default.
- **JSONArray** writes every field.
- **Summary only** writes the least.

To see exactly what a message would bring back, press **Test a query** on the **Action** page. It runs the search for any text you type, and shows the block without sending anything.

## The settings

Most people never touch these. They're on the **ChatHistory** page.

<details>
<summary>How the events get written</summary>

The **EventBase extraction** card, all but **Wait for each batch** in the **Advanced** view:

- **Min importance to store**: events the model rates below this are dropped before they're stored.
- **Max events per window**: the most events 1 window can give. A filler scene gives fewer, or none.
- **Temperature**, sent only while **Send temperature** is on, under **Core**, then **EventBase model**.
- **Max output tokens**: raise it when extraction fails with "used its entire token limit without answering".
- **Extraction timeout**: how long 1 window's call can take.
- **Wait for each batch**: slower, each batch is stored before the next one is read. Off is the faster default.

The **EventBase extraction prompt** card holds the prompt itself, if you really want to change it.

</details>

<details>
<summary>Which events come back</summary>

The **EventBase retrieval** card, all but **Injection format** in the **Advanced** view:

- **Events per reply**: how many go into the prompt for each reply, after the ranking.
- **Min importance to retrieve**: events rated below this never come back.
- **Similarity threshold**: events less similar to the search than this are dropped. 0 keeps them all.
- **Injection format**, above.

The **EventBase re-rank weights** card, in the **Advanced** view, sets how each event scores. The 4 weights add up to 1:

- **Cosine**: how close the event is to the search.
- **Importance**: the importance the model gave it.
- **Persist**: a bonus for events the model expects to matter later.
- **Recency**: newer events score higher.

On the **Core** page, the **Retrieval** card has a few more: **Query depth**, how many recent messages make up the search text, and in the **Advanced** view **Start after**, how long a chat has to be before memories go in, and **Skip visible events**, which drops events from the last few messages, since the AI still reads those itself.

</details>

Next: [The search](search.md), for how the right events are found.

[Back to the README](../../README.md)
