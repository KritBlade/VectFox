# Recent memory and ghosting

The search answers 1 question: "which old event matters for this message?". But every reply needs a second one answered too: "what just happened over the last few turns?". Who's in the room, the deal struck 2 replies ago, the thread you're in the middle of.

That shouldn't have to win a search to get in. It should just always be there. So VectFox has 2 things for it, both on the **AutoSync** page and both off by default: **Summarizer Injection** keeps the latest events in every prompt, and **Ghosting** then takes the old raw messages out.

## What's on this page

- [Summarizer Injection](#summarizer-injection)
- [Ghosting](#ghosting)
- [What each setting does](#what-each-setting-does)

## Summarizer Injection

Every turn, Summarizer Injection takes the newest events from EventBase, 15 by default, and puts them into the prompt in story order. Each one says how far back it is:

```
<VectFoxSummarizer>
(3 turns ago) Kai agreed to walk Yuki to the harbor before dawn.
(2 turns ago) They were ambushed in the alley, and Yuki took a knife wound to the arm.
(latest turn) Kai carried her into the apothecary and demanded a healer.
</VectFoxSummarizer>
```

It sits next to the search, in a slot of its own, so the 2 never get in each other's way. The search still brings back the old events that matter. Summarizer Injection makes sure the recent ones are always there, whatever they'd score.

With **Full event detail** on, the default, each line also carries the event's fields: the cause, the result, who, where, what items, when, and the open threads. So it's a "last 15 events" recap, rebuilt fresh from the database every turn. It's never summarized again on top of itself.

Basically, it's the 1 useful thing a rolling summary does, always reminding the AI what just happened, but built on events, so nothing gets squeezed away.

A few things to know:

- **It turns auto-sync on, and holds its window at 1 turn.** "The newest events" only means something when the database is current. Auto-sync reads a turn once you've sent the message after it, so a swipe you throw away is never read. That read runs while the reply is written, and those messages are still in the prompt word for word, so nothing is missed. With Ghosting on, the reply waits for the read, as below.
- **A size cap keeps it in check.** **Max size**, in the **Advanced** view, 10,000 characters by default, caps the block. When the events run over, the oldest are left out and the newest stay. 0 means no cap.
- **[Summarizer preview](action-page-tools.md#summarizer-preview)**, on the **Action** page, shows the exact block it would put in, without putting it in.

## Ghosting

Once Summarizer Injection keeps the recent thread in the prompt, the raw text of the older messages is just paid for twice. Those turns already live in EventBase, and the recap covers the recent ones.

So Ghosting keeps the newest messages word for word, and takes the older messages EventBase already read out of the prompt. The AI leans on the memories instead, the injection plus the search, and you stop paying for the same history 2 times.

- **Your reply waits for the read.** Ghosting only takes out what EventBase has read, and EventBase reads a turn once you've sent the message after it. So when you send, the turn before your message gets read, and your reply waits for that before its prompt is built, so the recap holds its events and Ghosting takes it out. The latest turn always stays word for word, as it isn't read yet. The wait is at most the **Retrieval timeout**, on the **Core** page in the **Advanced** view. If the read takes longer, or a request of it fails, the read stops there: your reply goes ahead with that turn word for word, and EventBase reads it once the reply is in. A yellow toast says what was too slow or failed, like the EventBase model reading a stretch of messages, and what to change. It shows once a chat, until a read before a reply gets done in time. A call stopped this way is sent again after the reply, and your provider may bill both, so with an EventBase model slower than the Retrieval timeout, pick a faster one or raise the timeout.
- **Nothing is deleted.** Ghosting only takes messages out of the prompt being sent. Your chat and its saved file stay untouched, and it starts fresh every turn, so there's nothing to undo and branches are safe.
- **It scales to any length.** "Keep the last N" means a 2,000-message chat sends about the same number of raw messages as a 200-message one. Everything older comes from memory. So the cost stops growing with the chat.
- **The memory is the dial.** The fewer raw messages you keep, the more the AI relies on what the search brings back. So check how well it remembers as you keep fewer, and stop where the AI still follows the scene well.
- **World Info is safe.** Ghosting never takes out a message World Info still needs to scan, and it waits while World Info can scan the whole chat. So keyword triggers keep firing at any setting.
- **Edited messages stay.** Edit the words of a message after EventBase read it, and it stays in the prompt word for word, since its events no longer say what it says. It goes once EventBase reads it again: in **Vectorize Content**, set **Start from message** and **End at message** around it and turn on **Read windows already read again**. Re-rolling a picture or a background doesn't count as an edit, as VectFox looks at the words, not the markup around them. The 1 exception is a message an earlier version of VectFox read and you re-rolled since: read that part again once.
- **Old messages left in get a warning.** Ghosting can only take out what VectFox knows EventBase read. If 10 or more old messages stay in the prompt because nothing says they were read, a yellow toast tells you how many, and how many characters they add. It shows once a chat, until you reload the page. **Resume** in **Vectorize Content** reads them, and that calls your EventBase model. You'll see it if you turned auto-sync on late and picked **Keep up from here**. But if those messages were read before, then a SillyTavern tab you left open somewhere probably saved its old settings over the new ones. So close or reload your other tabs first, or it can happen again. VectFox also tells you in a yellow toast when it sees that its own saved position went back like that, or that a collection it read your chat into is suddenly empty.
- **A memory left out gets a warning.** With **Position** on the **Core** page at **In chat, at a depth**, VectFox's blocks sit in the chat history, and SillyTavern leaves out whatever doesn't fit your context. If that leaves out the memory or the recap, the AI sees neither the old messages nor what stood in for them. So a yellow toast tells you the **Context Size** that turn needed, with some room to spare, rounded up. Set it, then regenerate. Save your preset too: switching to a connection profile loads the preset's saved values, so a Context Size you never saved goes back to the old one. And if your model can't take that much, the toast also names the setting to lower. The [FAQ](../getting-started/faq.md#my-model-only-has-4k-to-8k-of-context-what-should-i-turn-on) says what to turn on when your context is small.
- **Summaries stay.** When a summarizer tells VectFox which messages its summaries stand for, Ghosting never takes a summary out. It takes out the messages EventBase read around it, so you keep the summarizer's recap and still save the raw turns after it. That's done through the public API, in [VectFox for extension developers](../developers/public-api.md).

Ghosting needs Summarizer Injection on, and it's right under it on the **AutoSync** page.

### Batches, for prompt caching

Some providers, like DeepSeek and OpenAI, bill the start of a prompt as cached when it's the exact same as last time. Ghosting changes the start of the prompt every turn, so it breaks that.

**Take out in batches of**, in the **Advanced** view, fixes it. Set it above 1, and Ghosting waits until that many messages can go, then takes them out together. So the start of the prompt stays the exact same for a few turns, and gets billed as cached.

Think of a bus that leaves when it's full, not every time 1 person gets on. The cost is that up to the batch size minus 1 extra messages stay word for word until the next batch, so your context has to fit them. At 1, the default, Ghosting takes messages out every turn.

## What each setting does

All of these are on the **AutoSync** page. **Max size (chars)** and **Take out in batches of** show only in the **Advanced** view, so the picture, the **Standard** view, leaves them out.

![Summarizer Injection and Ghosting on the AutoSync page, in the Standard view](../../image/recent-memory.webp)

| Setting | What it does |
| --- | --- |
| **Inject recent events** | Turns Summarizer Injection on. It also turns auto-sync on, and holds its window at 1 turn while on |
| **Events to inject** | How many of the newest events go in, from 1 to 50, 15 by default |
| **Max size (chars)** | In the **Advanced** view. The most characters the block may hold, 10,000 by default. Over it, the oldest events are left out. 0 means no cap |
| **Full event detail** | Adds each event's fields to its line. On by default |
| **Ghost vectorized messages** | Turns Ghosting on. Needs Summarizer Injection |
| **Messages kept verbatim** | How many of the newest messages stay word for word, from 1 to 50, 1 by default. The latest turn stays too, as it isn't read yet, and so do the messages World Info scans. Lower saves more tokens |
| **Take out in batches of** | In the **Advanced** view. Above 1, waits to take that many messages out together, for prompt caching. 1 by default |

[Back to the README](../../README.md)
