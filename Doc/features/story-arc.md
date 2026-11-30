# StoryArc

StoryArc answers questions about your story's past by following the story's threads, instead of grabbing the 10 events that look the closest to your question.

Think about asking a friend "how did you two end up together?". They don't hand you 10 random photos from their phone. They start from the day they met and walk you through it, step by step. The normal search is the photos. StoryArc is your friend telling the story.

This matters MOST on a long chat. On a 2,000+ message story, "how did Elena become queen?" has its answer spread over 20 or 30 scenes across the whole chat. A normal search finds the few scenes that sound the most like your question, and the AI model fills the rest with guesses. StoryArc finds the whole thread, from where it started to where it is now.  So, there is no need to have open and close thread because the whole chain is given to the AI.  AI can read the whole chain and see if it is still open or closed.

StoryArc needs Qdrant, and it's on its own **StoryArc** page.

## What's on this page

- [What happens on every message](#what-happens-on-every-message)
- [Links: how StoryArc knows the threads](#links-how-storyarc-knows-the-threads)
- [How big the block is](#how-big-the-block-is)
- [What it costs](#what-it-costs)
- [The StoryArc page](#the-storyarc-page)
- [When a step breaks](#when-a-step-breaks)

## What happens on every message

A small AI call, the router, reads your message and the 2 messages before it. It decides 1 thing: are you just playing, or are you asking about the past?

It's like the front desk at a library. You say what you're looking for, and it sends you to the right shelf. It never reads the books.

**If you're just playing**, you get a StoryArc block with no more AI calls. A fixed rule picks its lines, and the closest line of each window gets a seat first. On my chat that's about 19 lines, in place of the normal search's 10 full events, and it gives a bit more of the timeline.

**If you're asking about the past**, StoryArc picks a recipe for that kind of question, and follows the links between events to gather the whole thread. Then a second AI call, the cut, keeps only the lines that answer your question. That block goes into the prompt in time order, each line with its message number, so the AI can tell the story in the right order.

<details>
<summary>The 7 kinds of question, and what StoryArc does with each</summary>

The router answers with a shape, which is the kind of question, and a subject, which is who or what it's about. 1 shape per message.

| Shape | Your question asks | Example | What StoryArc does |
| --- | --- | --- | --- |
| `scene` | Nothing about the past. You're just playing, even if you mention something that happened before | "I walk into the tavern and order a beer." | The `chain` recipe with no AI call after the router. A fixed rule cuts it, the closest line of each window first. A chat with too few links gets the normal search |
| `first_time` | The first time someone showed up, or something happened | "Hana, do you remember when we first met?" | Starts from the first 5 events naming the subject, and walks back to where that scene starts. The cut keeps the earliest scene that fits, and what comes right after it |
| `last_time` | The last time something that happens more than once happened | "When did I last talk to Captain Rook?" | The same from the other end: the last 5 events, walking forward. It also adds the 10 closest hits, in case the name changed later |
| `chain` | How something came to be, step by step. Also 1 past fight or scene, and any question about the past that fits no other shape | "How did Elena become queen?" | An AI call picks the story's threads first, by their labels. Then it walks back along every link from the 10 closest hits, and forward along `continues`. The cut keeps where it starts, the steps, and where it ended up |
| `why` | Why something happened | "Why does the river guild hate Oskar?" | The thread pick runs first, as on `chain`. Then it walks back along `caused_by` and `continues`. The cut keeps the event, what directly caused it, and the earlier causes behind that |
| `bigger_plot` | How 1 matter ties into a bigger plot | "How does the stolen map tie into the war?" | The thread pick runs first. Then it walks back along every link, from the closest hits and the hits naming the subject. The cut keeps where it starts, what connects it to the plot, and the latest on that plot |
| `current` | Where things stand now | "Where is Hana's father now?" | Walks forward to the thread's 10 newest events, plus the 10 closest hits. Short enough that it needs no cut |

</details>

The router reads the 2 messages before yours through your **Text Cleaning** first, with thinking blocks and game system blocks taken out, and keeps the first 3,500 characters of each. On my chat that's the whole AI reply 94.4% of the time. I don't send it all, because nobody knows how long a reply can get, and a reply the size of a bible would break the call in the first place.

While the router decides, StoryArc already lists the chat's events and runs the recipe's search, so a question about the past doesn't wait for those after the router answers. The normal search runs at the same time too, for the turns that drop back to it.

## Links: how StoryArc knows the threads

Every event gets links to the earlier events it belongs with. There are 3 kinds:

- **continues**: this is the next step of the same thread.
- **caused_by**: that earlier event made this one happen.
- **reveals**: this event ties an earlier matter to a bigger plot.

The link model writes them. Once a collection has had its links written, its new events get linked as they're read, as you play. A collection that has none yet, like a chat you already had before turning StoryArc on, waits for **Regenerate links** on the StoryArc page. It shows the cost first, then links the whole chat once.

My chat has 1,822 events, and that cost about $0.70 on GPT-6 Luna and took 16 to 24 minutes. **Events at once** sets how many events the link model decides at the same time, from 1 to 8, 3 by default. More is faster, but risks your provider's rate limits.

Use a link model that thinks. A cheap one links too loosely to help.

## How big the block is

**Block size** sets how much of the story a block reads and keeps, from 0.4 to 1.0, 0.5 by default. Both grow with the square root of your story's events, so a bigger story reads more, but not twice as much for twice the events.

![The Block size slider on the StoryArc page](../../image/story-arc-block-size.webp)

**Rule of thumb:** when your story has just started, under 500 messages, just keep the default 0.5. As you slowly get more messages, you can raise it. I use 0.7 at 2,500 replies. Please note that the higher the value, the more events will be sent to the AI, so the cost will be higher. You can always keep it at 0.5 if you want. It just means that when a thread has hundreds of steps from step 1 to now, it will only find the more relevant steps, not all of them.

At 1,800 events, 0.5 keeps 28 lines from 53 windows, 0.7 keeps 40 lines from 75, and 1.0 keeps 40 lines from 100.

It's a ceiling, not a target. The cut keeps the lines that answer your question. When that's fewer than its seats, the free seats go to the lines right around the ones it kept. So a short answer still gets a short block, with its neighbors around it. "What happened in the duel at the old mill?" is 1 scene, and on my chat the cut kept 4 lines for a question like that. "How did Elena become queen?" runs across the whole chat, and it fills all 40.

Each line ends with when and where it happened, as far as the event says, like `(when: 1203-04-02T18:00, the second evening of the siege; where: Old Mill)`. A full block of 40 lines is about 10,000 tokens, and it holds way more of the story than 10 full events would.

## What it costs

- **Every message:** the router, about $0.0001 on GPT-6 Luna.
- **A question about the past:** the cut and the thread pick, about $0.005 together.
- **The wait:** a question about the past waits about 13 to 20 seconds on my chat, 17 on average. A normal turn waits about 2 seconds more than without StoryArc.
- **The tokens:** the longer the thread, the more goes into the prompt. A thread across 500+ replies can send 8,000+ tokens. On a story of 2,500+ messages, that's tiny next to the story, but it's not free.

The router follows **Turn off model thinking**, on the **Core** page. With it on, the router asks for no reasoning, and GPT-6 Luna answers in about 1 second. The thread pick and the cut always ask for low reasoning, since with none the cut keeps way fewer lines.

## The StoryArc page

It has 3 tabs.

**Main** holds the switch and the settings:

![The StoryArc mode card](../../image/story-arc.webp)

- **Enable StoryArc mode**: the switch. It adds 1 small LLM call per message, on the link model, and needs Qdrant.
- **Regenerate links**, and **Events at once**, above. The line under it says how far this chat's collection is linked.
- **Block size**, above.
- **Max tokens**: the most each call on the link model may write, thinking included, from 1,000 to 32,000, 9,000 by default. Raise it when a thinking model runs out of tokens before its answer.
- **Route rules**, under **Debug**: logs each turn's route, so you can see what StoryArc did and why.
- **API connection**: the link model, which writes the links, routes each message, picks threads and cuts the blocks.

**LinkGraph** shows the **Story web**: every event and its links, as a map you can search. Searching there calls no LLM. **Find links** searches it, **Show all** brings everything back, and **Go back** undoes a step.

**Entity** lists the people, places and factions the events name, with how many events name each. **Merge** puts 2 names of 1 person together, like "Reyes" and "Captain Reyes", so StoryArc reads them as 1. **Split** undoes it, and hiding a name keeps it off the list. Nothing stored changes, only how StoryArc reads it. [Entity-Lore](entity-lore.md) uses these counts to write NPC entries.

The **Database Browser** can export each chat's links to a file and import them back, so you never pay to link the same chat twice.

While StoryArc mode is on, Agent Mode doesn't run. StoryArc answers questions about the past way better, and running both would only cost more.

## When a step breaks

When a step fails, StoryArc drops back to the normal search, or to a simpler version of its recipe. The reply still goes out.

When a memory search still fails after its retry, a yellow toast tells you the memory is missing or incomplete, with the error, so you can regenerate.

Basically, StoryArc is the normal search for "what's going on right now", and a storyteller for "how did we get here". You don't pick between them, the router does, every message.

[Back to the README](../../README.md)
