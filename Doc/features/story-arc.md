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
  - [Main](#main)
  - [LinkGraph](#linkgraph)
  - [Entity](#entity)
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

The router reads your message and the 2 before it through your **Text Cleaning** first. From the 2 before it, it also takes out thinking blocks and game system blocks, and keeps the first 3,500 characters of each. On my chat that's the whole AI reply 94.4% of the time. I don't send it all, because nobody knows how long a reply can get, and a reply the size of a bible would break the call in the first place.

While the router decides, StoryArc already lists the chat's events and runs the recipe's search, so a question about the past doesn't wait for those after the router answers. The normal search runs at the same time too, for the turns that drop back to it.

## Links: how StoryArc knows the threads

Every event gets links to the earlier events it belongs with, or none when it starts a thread of its own, like your chat's very first event. There are 3 kinds:

- **continues**: this is the next step of the same thread.
- **caused_by**: that earlier event made this one happen.
- **reveals**: this event ties an earlier matter to a bigger plot.

The link model writes them. Once a collection has had its links written, its new events get linked as they're read, as you play. A collection that has none yet, like a chat you already had before turning StoryArc on, waits for **Regenerate links** on the StoryArc page. It shows the cost first, then links the whole chat once.

Before the first event, it also sorts your story's names, so StoryArc knows that Rudeus is a name and "Master" is a word anyone can be called by. [Everyday words](#everyday-words) explains what that's for. A chat of 1,355 events had 487 names to sort, 60 to a call, and that cost about $0.015 and took half a minute.

My chat has 1,822 events, and linking them cost about $0.70 on GPT-6 Luna and took 16 to 24 minutes. **Events at once** sets how many events the link model decides at the same time, from 1 to 8, 3 by default. More is faster, but risks your provider's rate limits.

Use a link model that thinks. A cheap one links too loosely to help.

## How big the block is

**Block size** sets how much of the story a block reads and keeps, from 0.4 to 1.0, 0.5 by default. Both grow with the square root of your story's events, so a bigger story reads more, but not twice as much for twice the events.

![The Block size slider on the StoryArc page](../../image/story-arc-block-size.webp)

**Rule of thumb:** when your story has just started, under 500 messages, just keep the default 0.5. As you slowly get more messages, you can raise it. I use 0.7 at 2,500 replies. Please note that the higher the value, the more events will be sent to the AI, so the cost will be higher. You can always keep it at 0.5 if you want. It just means that when a thread has hundreds of steps from step 1 to now, it will only find the more relevant steps, not all of them.

At 1,800 events, 0.5 keeps 28 lines from 53 windows, 0.7 keeps 40 lines from 75, and 1.0 keeps 40 lines from 100.

It's a ceiling, not a target. The cut keeps the lines that answer your question. When that's fewer than its seats, the free seats go to the lines right around the ones it kept. So a short answer still gets a short block, with its neighbors around it. "What happened in the duel at the old mill?" is 1 scene, and on my chat the cut kept 4 lines for a question like that. "How did Elena become queen?" runs across the whole chat, and it fills all 40.

Each line ends with when and where it happened, as far as the event says, like `(when: 1203-04-02T18:00, the second evening of the siege; where: Old Mill)`. A full block of 40 lines is about 10,000 tokens, and it holds way more of the story than 10 full events would.

## What it costs

Most of the time, a reply costs about $0.0005 on GPT-6 Luna. Almost all of your prose and replies are just playing, the `scene` shape, and those make no AI call after the router, except linking the new event. A question about the past costs more, and how much depends on its shape:

| Your message | AI calls | Cost per reply |
| --- | --- | --- |
| Just playing (`scene`), or where things stand now (`current`) | The router, and the link model for the new event | about $0.0005 |
| The first or last time something happened (`first_time`, `last_time`) | The same, plus the cut | about $0.0028 |
| How, why, or a bigger plot (`chain`, `why`, `bigger_plot`) | The same, plus the thread pick before the cut | about $0.0052 |

Each call on its own: the router about $0.0001, linking a new event about $0.0004 (Regenerate links cost $0.70 for 1,822 events), the cut about $0.0023, and the thread pick about $0.0024. When a new event brings a name your story didn't have yet, 1 more call sorts it, about $0.0002.

- **The wait:** a question about the past waits about 13 to 20 seconds on my chat, 17 on average. A normal turn waits about 2 seconds more than without StoryArc.
- **The tokens:** the longer the thread, the more goes into the prompt. A thread across 500+ replies can send 8,000+ tokens. On a story of 2,500+ messages, that's tiny next to the story, but it's not free.

The router follows **Turn off model thinking**, on the **Core** page. With it on, the router asks for no reasoning, and GPT-6 Luna answers in about 1 second. The thread pick and the cut always ask for low reasoning, since with none the cut keeps way fewer lines.

## The StoryArc page

It has 3 tabs: **Main** for the switch and the settings, **LinkGraph** to see your story's threads, and **Entity** to keep your characters' names in order. Here's LinkGraph, with every event of a 1,822-event chat and the links between them:

![The LinkGraph tab, showing every event of a chat as a dot and every link as a line](../../image/story-arc-linkgraph.webp)

### Main

**Main** holds the switch and the settings:

![The StoryArc mode card](../../image/story-arc.webp)

- **Enable StoryArc mode**: the switch. It adds 1 small LLM call per message, on the link model, and needs Qdrant. While it's on, Agent Mode doesn't run. StoryArc answers questions about the past way better, and running both would only cost more.
- **Regenerate links**, and **Events at once**, above. Its question also offers **Sort names only**, which links nothing. Once every name is sorted, that button reads **Sort names again**, for when you changed to a better link model. The words you switched yourself, on the **Entity** tab, stay as you set them. The line under the button says how many of this chat's events the link model has decided, and how many of them got links. Once every event is decided, the line turns green and the links are done, even if some events got no link. The **Database Browser** shows the same count under each chat's collection, and can export each chat's links to a file and import them back, so you never pay to link the same chat twice.
- **Block size**, above.
- **Max tokens**: the most each call on the link model may write, thinking included, from 1,000 to 32,000, 9,000 by default. Raise it when a thinking model runs out of tokens before its answer.
- **API connection**: the link model, which writes the links, routes each message, picks threads and cuts the blocks.

To see what StoryArc did and why, set **Verbosity** on the **Action** page. **Lifecycle** logs each turn's route and how long its search took, **Verbose** adds what the router asked for and the block it got, and **Trace** adds the text it searched with.

### LinkGraph

**LinkGraph** shows the **Story web**. Every event is a dot, and every link is a line between 2 dots. A dot's colour says how many links it has, and a line's colour says what kind of link it is: **Continues**, **Caused by** or **Reveals**. It's how you see whether your chat's threads make sense.

- Hover near a dot, and the web stops and lights that dot, its links and the events they lead to.
- Click a dot to go into it: you see that event and the events linked to it, with the event itself written out under the web. Click another one to go on from there, and **Go back** undoes a step.
- Type a question and press **Find links**. It rings the events closest to your question, and lights every event along their links. Searching here calls no LLM. **Show all** brings the whole web back.
- **Pause** stops the web from floating, and **Resume** starts it again.

### Entity

**Entity** lists the names in your events: the people, the locations and the concepts, with how many events name each, the most named first. The dropdown at the top opens on **All**. Pick **People**, **Locations** or **Concepts** to see just those, and search for a name beside it.

People are listed by their names. Someone the story never names, like a guard or an old man in the street, gets no row: the event's summary says who they were. Someone the story only knows by a title, like the Demon King, gets no row either, though the event still names them by that title, for the search and the AI. Events written before VectFox 4.0.0 can still list such a role as if it were a name. **Hide this name from the list** takes those rows off.

A concept is a term your story has of its own, like a guild, a rank or a spell. Events written before VectFox 4.0.0 have themes there instead, like trust or courage, so **Concepts** leaves those out. It says how many events that is, and which messages to [read again](vectorizing.md#reading-part-of-a-chat-again) if you want your story's own terms from that part too.

The AI model that reads your chat can put a name in the wrong category. It tags a kingdom as a person, for example. **Change category** on its row puts it where it belongs, and there only. **As its events tag it**, in the same panel, takes that back.

This tab needs you from time to time. StoryArc follows a person by their name, and over a long story the events often call the same person by different names: "Rudeus", "Rudeus Greyrat", "Rudy". To StoryArc, those are 3 different people. So when you ask about Rudeus Greyrat, it can miss the events that only say Rudeus. Names that differ only in upper and lower case are already 1 name. Everything else is up to you.

Merge them, and StoryArc reads them as 1 person. A question with any of the names searches with all of them, and the events go to the AI under the 1 name you kept.

Words inside quotation marks are the exception. They stay exactly as the event wrote them, because that's what someone said. So when an event says she now calls Rudeus "Rudy", the AI still reads "Rudy", even with Rudy merged into Rudeus. It works for "", “”, 「」 and 『』.

Some languages change a name inside a sentence. In Russian, "I'm waiting for Ян" says Яна, and in Arabic the word "and" sticks to the front of a name. StoryArc still finds those events, but it leaves that word as the event wrote it. Яна is also a girl's name, and you don't want her to turn into him.

What about a word anyone can be called by, like Master, boss or I? You can merge those too. They work in their own way, in [Everyday words](#everyday-words) below.

Here's the Entity tab on a Mushoku Tensei chat. "Rudeus" and "Rudeus Greyrat" are still 2 rows, and the **Merge into another name** panel is open under "Rudeus Greyrat", with "Rudeus" typed in as the name to keep. Pressing **Merge** there would make them 1:

![The Entity tab, with the Merge panel open under "Rudeus Greyrat"](../../image/story-arc-entity.webp)

To merge:

1. Find the name to fold in, like "Rudeus Greyrat", and press **Merge into another name** on its row.
2. Pick or type the name to keep, like "Rudeus", and press **Merge**.
3. The row of the name you kept now says **Also known as**, with the other names, and counts the events of all of them.

Merged the wrong name? **Split a name off** lists every name merged into that row, and **Split** takes one back out.

**Hide this name from the list** keeps a name you already checked off the list, and StoryArc still reads it. [Entity-Lore](entity-lore.md#who-gets-an-entry) leaves it out too. **Show hidden** lists those names, and **Show again** puts one back. [Start over](vectorizing.md), which reads the chat's events again, shows every hidden name again and keeps your merges. **Regenerate links** changes neither of them.

Nothing stored changes. A merge only changes how StoryArc reads the events, so it's free, and you can always split it again.

What you set on this tab is kept with the chat's collection: your merges, your categories, your hidden names, and which words are [everyday words](#everyday-words). So its export in the Database Browser carries all of it, and its import puts it back as it is. A branch that copies this chat's events gets it too.

When a collection with the same ID is already here, the import first lists everything it replaces, with how many names of each. A file from an older VectFox can lack some of it, and then the collection keeps yours.

Check the list now and then, and every time someone in your story picks up a new name or title. With Entity-Lore on, a merge also gives that person 1 entry, written from the events of every name. [Entity-Lore](entity-lore.md#keeping-it-up-to-date) explains when it writes again.

#### Everyday words

Think of the word "Mom". In your house, everybody knows who that is. Next door, it's somebody else.

Your story has words like that too: Master, boss, I, home, kitchen. You can't just leave them alone, because some events never say Rudeus. They say "Master opens the door", and without a merge, StoryArc misses that event when you ask about him. But it can't write Rudeus over every "Master" either, because the shop has a master too, and he is NOT Rudeus.

So StoryArc keeps the 2 apart:

- **A name**, like Rudeus or Rudy. Merge it, and the events read with the name you kept.
- **An everyday word**, like Master. Merge it, and it only helps to FIND the events. The text stays exactly as written, and the AI is told "Master usually means Rudeus here."

That way Rudeus gets all of his events, and the shop's master stays the shop's master. The worst that can happen is that an event about that shop counts as his.

A place works the same, with 1 difference. A story says "home" about everybody's home. So with "home" merged into Rudeus's house, StoryArc only takes the events tagged as happening at home, not every event with the word in it.

And when is a place a name? When you know where it is from the name alone. "School garden" and "Rudeus's room" are names. "Hallway" isn't, because it could be any hallway.

You don't sort any of this by hand. The link model does it, once for each name, when you press **Regenerate links**, and then for every new name as you play. There's no word list behind it. It goes by what the word means in its own language, so a story in Spanish or Chinese works the same as one in English.

Until that's done, every word you merge reads as a name, and the **Entity** tab says so above the list. So for a chat you already had, press **Regenerate links** and pick **Sort names only**. It also fixes the merges you made before.

Once your names are sorted, the everyday words leave the list. They're not characters or places of your story, so they'd only be in your way there. **Show everyday words** opens a list of their own. Here it is on the same Mushoku Tensei chat, with the **Merge into another name** panel open under "Master", and "Rudeus" typed in as the name to keep:

![The list of everyday words on the Entity tab, with the Merge panel open under "Master"](../../image/story-arc-everyday-words.webp)

Merge the words that mostly mean 1 person or 1 place in your story. The row you merged "Master" into then says **Everyday words: Master**, right under **Also known as**. Leave the rest alone. Nobody is called "hallway", so there's nothing to merge.

The model can get a word wrong. Say your story has a dog, and his name is Boss. Press **This is a name** beside "Boss", and he's back on the list with everybody else.

It works the other way too. **This is an everyday word**, on a name's row, takes that name off the list. And for a word you already merged, **Split a name off** has the same button beside each word.

Your word wins. When you sort the names again, VectFox keeps what you said.

## When a step breaks

When a step fails, StoryArc drops back to the normal search, or to a simpler version of its recipe. The reply still goes out.

When a memory search still fails after its retry, or the router fails, a yellow toast tells you the memory is missing or incomplete, with the error, so you can regenerate. If it keeps saying the router timed out, raise **Planner timeout** on the AgentMode page, in the **Advanced** view, or pick a faster link model.

Basically, StoryArc is the normal search for "what's going on right now", and a storyteller for "how did we get here". You don't pick between them, the router does, every message.

[Back to the README](../../README.md)
