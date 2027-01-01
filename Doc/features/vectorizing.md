# Vectorizing a chat

Vectorizing is how a chat gets into EventBase. VectFox reads the chat in windows of a few messages, the EventBase model writes the events of each window, and the embedding model turns them into vectors for the database.

The greeting is read by itself. After it, each window is your message with its reply, so what you did and what came of it are read together.

## What's on this page

- [The first time](#the-first-time)
- [Windows at once](#windows-at-once)
- [Keeping up as you play](#keeping-up-as-you-play)
- [Reading part of a chat again](#reading-part-of-a-chat-again)
- [Built to finish](#built-to-finish)
- [Collections, and which ones a chat reads](#collections-and-which-ones-a-chat-reads)
- [Branches and checkpoints](#branches-and-checkpoints)

## The first time

![The Memory card on the Action page](../../image/action-page.webp)

Open the chat, go to the **Action** page, and press **Vectorize content**. Keep **This chat** as the **Source**, or pick **A chat file** to vectorize an exported chat, and press **Vectorize**.

If the chat was vectorized before, VectFox asks what to do first:

- **Catch up** reads only the messages it hasn't read yet.
- **Start over** deletes the collection's events, with their StoryArc links, and reads the chat again from the start. You pay for every window again. Names you hid on StoryArc's Entity tab come back, as they were hidden from the events it deleted. Your merges stay, and so does the sorting of names and [everyday words](story-arc.md#everyday-words).
- **New collection** keeps those events, and reads the chat into a new collection instead.

A progress panel shows each window as it's read. Hide it, and **Show progress** on the **Action** page brings it back. **Stop** keeps what's done, and **Resume** adds only what isn't read yet.

**Start from message** lets you skip the start of a long chat. 2000 starts at the window that holds message 2000.

<details>
<summary>The other settings on the page</summary>

- **Window size**, in the **Advanced** view: how many messages make 1 window, 2 by default, which is 1 turn: your message and its reply. An even number keeps turns whole. Each window is 1 call on the EventBase model.
- **Window overlap**, in the **Advanced** view: how many messages 2 windows share, 0 by default, so an event at a window's edge isn't cut in half.
- **Text cleaning**: the patterns that strip markup and noise from each message before EventBase reads it. **Edit patterns**, on the **Action** page, changes them.

</details>

## Windows at once

Vectorizing a long chat one window at a time means a lot of waiting: send window 1, wait, embed, send window 2, wait, embed, and so on. On a 2,000-message chat that adds up.

**Windows at once**, on Vectorize Content's Chat page, reads up to 8 windows at the same time. While window 1 is being read, windows 2 to 8 are already in flight. It starts at 3 each time the page opens.

| Windows at once | What it means |
| --- | --- |
| 1 | One at a time. The gentlest on your provider, and the slowest |
| 2 to 4 | A good middle for most providers |
| 5 to 8 | The fastest, for a paid cloud provider with high rate limits. A free tier may hit its limits |

So use 1 on a strict free tier or a single local GPU. Go to 8 on a paid cloud provider, and a 2,000-message chat is in within minutes instead of an hour.

**Regenerate links**, on the **StoryArc** page, has the same kind of slider, **Events at once**: how many events its link model decides at the same time, from 1 to 8.

## Keeping up as you play

Once a chat is vectorized, it has to keep up with the new messages. 2 ways:

- **Auto-sync this chat**, on the **AutoSync** page, reads each new turn as you play. **Turns** sets how many turns go into 1 read, and a turn is your message and its reply.
- **Sync chat**, on the **Action** page, reads what EventBase hasn't read yet, after you confirm the count. That's for when auto-sync is off.

Turn auto-sync on in a chat that's 5 reads or more behind, and it asks first. Each read is a call you pay for, and you don't want 50 of them going out with your next message. So it shows how many new messages are unread, and about how many calls they take:

- **Catch up now** reads them right away, with a progress bar you can stop.
- **Keep up from here** skips them, and auto-sync reads only what comes next.
- **Cancel** leaves auto-sync off.

Auto-sync leaves older messages alone, like the ones you skipped with **Keep up from here**. You can still read them later. When some are unread, that question and Sync chat's both count them apart from the new ones and let you pick. **New messages only** leaves the older ones unread. **Everything** reads both, and you pay for each window.

Auto-sync waits for the latest turn to settle before it reads it, which is when you send your next message. So a swipe or a regenerate doesn't leave the old reply's events behind. And if you vectorized that turn yourself and swipe it after, auto-sync reads the new version once you go on.

**Toast on extraction** shows a toast each time auto-sync starts a window. **Progress window** shows the progress panel while it runs, which is off by default, so auto-sync stays quiet.

## Reading part of a chat again

2 people writing the same story on 2 branches. A stretch read with a bad model. A status panel the model took for story. Whatever it was, you can read just that part again.

In Vectorize Content, set **Start from message** and **End at message**, turn on **Read windows already read again**, and press **Vectorize**. Each end snaps to the whole window that holds it.

Before anything runs, a question shows what it's about to do: the messages it reads, the windows, which are 1 EventBase call each, the events those windows hold now, and both models. It opens on **Cancel**. It shows a price only where VectFox can read the model's price, which is a model on OpenRouter picked by hand. On a connection profile it shows no price, since you can run any model there.

Each window's events are replaced by what the new read finds, and a window that now finds nothing loses its old events. A window whose read fails keeps its events. With StoryArc on, its links follow on the same progress panel: the new events get linked, and every event whose links pointed into that stretch is decided again. Stop, or an error, keeps what's done, and the StoryArc page's **Regenerate links** picks up any event left.

`/vf-vectorize` does the same from a Quick Reply or a script. [Slash commands](slash-commands.md#vf-vectorize) shows how.

## Built to finish

Long stories on bad connections are where a simple vectorizer dies. One stuck embedding call, one flaky timeout, and a 2,000-message run is wrecked halfway. So VectFox has 3 safety nets, and each one catches a different kind of trouble.

- **It remembers every window it read.** Each event carries the messages it came from, and VectFox keeps a record of the windows it read. So a run that stops, for whatever reason, picks up exactly where it stopped, even after you close the browser.
- **Hedge slow calls.** A call that goes silent for 15 seconds is sent again on a fresh connection, and the first answer wins. A single stuck worker doesn't freeze the whole run anymore. It's on by default, for OpenRouter, vLLM and a Custom profile. It's skipped for Transformers, Ollama, llama.cpp and KoboldCpp, where a second connection lands on the same server anyway.
- **Reading and storing at once.** While 1 batch of events is being stored, the next one is already being read, so the run never waits on 1 slow step. **Wait for each batch**, on the **ChatHistory** page, turns that off, if your backend needs it.

Basically, the worse it gets, a longer story, a flakier connection, a slower provider, the harder they work. The run recovers and finishes instead of stalling.

When your provider has a bad day, also lower **Insert batch size**, under **Core**, then **Embedding**, in the **Advanced** view, to 10. Smaller requests come back sooner, and a text that fails takes fewer others with it.

The [FAQ](../getting-started/faq.md#vectorizing-is-slow) has more on speed, the rate limit, and the 2 embedding settings above.

## Collections, and which ones a chat reads

A collection is where a chat's events live. Vectorizing a chat makes its collection, and locks it to that chat, so the chat reads it from then on.

A collection reads in a reply only when every one of these is true:

1. **It's not paused.** The pause button on its row in the **Database Browser** stops it from being read.
2. **It's active for this chat.** Its lock says it belongs here. A collection not locked to this chat is never read.

So the switch that turns a collection on is **Active for this chat**, in its settings in the **Database Browser**. A collection made from a chat file is locked to no chat at first. Switch it on in each chat that should read it.

You can also lock in a collection made from another chat. Replies read it here, but auto-sync never writes to it, because the 2 chats number their messages separately, and new events would land in the wrong place. The **Database Browser** says so on its row: read only, made from another chat.

What if it's really the same story, say a chat you exported and imported again? Turn **Auto-sync this chat** on. VectFox compares every event with this chat, message by message, and offers to copy the ones that match into a collection of this chat's own, with no model calls. If you edited or deleted a message since, only the events made from it stay behind. **Sync chat** can read that part again.

The **Database Browser**, on the **Action** page, lists every collection, with what it holds, where it's stored and when it's used. [Tools on the Action page](action-page-tools.md#database-browser) has everything else it does.

Delete collections only in the Database Browser. The [FAQ](../getting-started/faq.md#how-do-i-delete-a-collection-safely) explains why.

**One shared collection**, on the **Core** page, puts every chat into 1 collection, kept apart by filters. Off, which is the default, each chat gets its own.

## Branches and checkpoints

A branch or a checkpoint in SillyTavern is a new chat file, with a copy of your story up to the message you branched at. To VectFox it's a new story. It gets a collection of its own, and it never writes into the parent's. That's on purpose: if a branch wrote into the parent's collection, the parent's memory would be wrong for good once you went back to it.

So a new branch has no memory yet, and auto-sync doesn't run in it until you vectorize it. VectFox tells you so:

- The **AutoSync** page says the chat is a branch, and isn't vectorized yet.
- Opening the branch shows a yellow toast, when the parent chat uses auto-sync.
- The first **Vectorize** or **Resume** asks before it reads the branch as a new story. You pay for each window, as in any chat.

Turning **Auto-sync this chat** on in the branch can save you most of that bill. It offers to copy the parent's events for the messages both chats share, the same way, then reads only what's new in the branch.

Don't lock the parent's collection to the branch in the **Database Browser**. Replies there would read the parent's whole story, including what happened after the branch point.

On a SillyTavern older than 1.19.0, a branch keeps its parent's ID, so VectFox can't tell the 2 apart. There, pick **New collection** in the branch, never the parent's collection.

[Back to the README](../../README.md)
