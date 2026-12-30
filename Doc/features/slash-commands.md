# Slash commands

VectFox has 6 slash commands, so a Quick Reply or a script can do what VectFox's buttons do. The one most people want is `/vf-search`. It gets the memories EventBase would give the AI, for any text you choose, and hands them to a variable you can put anywhere.

## A few SillyTavern words first

You don't need to know STscript to use these. But 4 words come up a lot, so here's what I mean by each.

- **A slash command** is a `/` command. You type it in the chat box, or a script runs it. `/echo hi` shows a toast that says "hi".
- **A script** is slash commands chained with `|`. What one command gives back goes to the next one, and SillyTavern calls that **the pipe**. `/vf-search Mira | /setvar key=memories` searches, then keeps what it found in a variable.
- **A Quick Reply** is a button that runs a script. You make them in SillyTavern's Quick Reply extension. It runs when you click it, or by itself, like on every message you send.
- **A macro** is a `{{...}}` placeholder that SillyTavern fills in when it sends the text, like `{{user}}`. `{{getvar::memories}}` turns into whatever the variable `memories` holds.

`/help slash` lists every slash command, VectFox's 6 included, each with what it takes.

## What's on this page

- [Memories in your Author's Note](#memories-in-your-authors-note): the one most people want, step by step
- [/vf-search](#vf-search): the memories for a text
- [/vf-status](#vf-status): where the chat stands
- [/vf-enable](#vf-enable): VectFox on or off
- [/vf-sync](#vf-sync): read what EventBase hasn't read yet
- [/vf-vectorize](#vf-vectorize): read a range of messages
- [/vf-browser](#vf-browser): open the Database Browser
- [Things that trip people up](#things-that-trip-people-up)

## Memories in your Author's Note

VectFox puts EventBase's memories in every reply by itself, at the spot the Core page's **Injection** card says. That's fine for most people. But maybe you want them inside your Author's Note, next to your own notes, in your own words around them. Here's how.

**1. Turn off Search memory on each reply.** Pick the **Advanced** view, and it's the first switch on the Core page's **Retrieval** card. Off, a reply searches nothing and sends no memory block, because your Quick Reply does the search instead. Skip this step, and the AI gets the same memories twice, and you pay for the search twice.

**2. Make a Quick Reply** with this script:

```
/vf-search {{lastUserMessage}} | /setvar key=memories
```

Open its editor, and under **Auto-Execute**, tick **Execute on user message**. Tick **Invisible (auto-execute only)** too if you don't want a button for it.

**3. Put the macro in your Author's Note**, wherever you want the memories:

```
[What happened before, from the story's memory:]
{{getvar::memories}}
```

That's it. Say you send "Mira, did you find the compass?". The Quick Reply runs, VectFox searches with your message, and the memories go in the variable. Then SillyTavern builds the prompt, and your Author's Note puts them right where you wrote the macro.

Why is it always the right memories? Because SillyTavern finishes the Quick Reply BEFORE it builds the prompt. So the memories are the ones for the message you just sent, not the one before it.

A swipe or a regenerate sends no new message, so the Quick Reply doesn't run again. That's fine. The variable still holds the memories for your last message, and that's the same message the AI is answering again.

Two things keep running on their own switches. Summarizer Injection still sends the latest events, where the Injection card says. And ghosting still takes out the messages EventBase has read, since the memories stand in for them. With this setup, it's the memories in your Author's Note that stand in for them... so keep the Quick Reply on while ghosting is on.

## /vf-search

`/vf-search [return=…] [text]`

It gives you the text VectFox would inject from EventBase for the text you give it. It searches the same way a reply does: the collection in use, the re-rank, and StoryArc and Agent Mode as you set them. Nothing goes in the prompt by itself. The text goes to the pipe, and you decide where it ends up.

```
/vf-search Where did Mira hide the compass? | /setvar key=memories
```

With no text, it searches with what a reply would: the chat's last messages, as many as the Core page's **Query depth**, in the **Advanced** view, says.

```
/vf-search | /setvar key=memories
```

Want to see what it gives? Send it to a popup:

```
/vf-search {{lastUserMessage}} | /popup
```

Nothing found gives an empty text. With no chat open, or no collection to search, a toast says so and it gives nothing. A search that fails stops the script with an error, so the variable keeps what it held before. So does a search that takes longer than a reply's search may: the **Retrieval timeout** on the **Core** page, in the **Advanced** view, plus Agent Mode's or StoryArc's timeouts when one is on. Its error names the step that was still running, so a slow embedding provider never holds your script.

A search costs the same as a reply's search. That's an embedding call, plus the LLM calls your modes make on a reply. With StoryArc mode on, that's its router's call, and up to 2 more for a question about the story's past. With StoryArc mode off and Agent Mode on, it's the planner's call. That's why step 1 above matters: with **Search memory on each reply** still on, every message pays for 2 searches.

`/vf-search` works whatever **Search memory on each reply** says. That switch only decides whether a reply searches by itself.

`return=object` gives you the events as JSON instead of the text. Each one has `eventId`, `summary`, `cause`, `result`, `characters`, `locations`, `importance`, `storyTime`, `sceneTime`, `windowStart`, `windowEnd` and `cursor`, in the order the search ranked them. [Doc/developers/public-api.md](../developers/public-api.md) says what each field holds. This one shows the first event's summary in a toast:

```
/vf-search return=object Mira's compass | /setvar key=found |
/getvar key=found index=0 | /setvar key=first |
/getvar key=first index=summary | /echo
```

It also takes SillyTavern's usual `return=` choices, like `toast-text` or `console`.

## /vf-status

`/vf-status [return=…]`

Where the open chat stands, the same as the AutoSync page shows it. Typed alone, it shows one line in a toast:

> VectFox is on. Collection in use: Mira's tavern, auto-sync on. Chat: 412 messages, read: 410, not read: 2, failed windows: 0. Up to date. The latest turn waits to settle.

`return=object` gives a script the same thing as JSON, and `return=pipe` gives it the line as text.

| Field | What it is |
|---|---|
| `isVectFoxOn` | `true` or `false` |
| `state` | Where the chat stands, one of the words below |
| `collectionName` | The collection in use |
| `isAutoSyncOn` | Whether auto-sync is on for it |
| `messageCount` | The chat's messages, as EventBase counts them |
| `readMessageCount` | How many EventBase has read |
| `unreadMessageCount` | How many it hasn't |
| `failedWindowCount` | Windows that failed, which the next read tries again |

The `state` is one of these:

- `no-chat`: no chat is open.
- `not-vectorized`: nothing is stored for this chat yet.
- `none-in-use`: the chat has collections, but none of them is in use here.
- `behind`: messages are waiting to be read.
- `up-to-date`: EventBase has read everything it can.
- `read-past-chat-end`: EventBase read further than the chat goes now, like after you deleted messages.
- `paused`: VectFox is off, so EventBase reads nothing. The counts are what it knew last.

Every field from `collectionName` down is `null` when no collection is in use. The counts are `null` too before EventBase is known to have read anything. So check a count isn't `null` before you compare it with a number, or SillyTavern's `/if` stops the script.

Here's one that does that. Run it on each AI message (**Execute on AI message**), and it syncs once 20 messages are waiting:

```
/vf-status return=object | /setvar key=vf |
/getvar key=vf index=unreadMessageCount | /setvar key=vfUnread |
/if left=vfUnread right=null rule=neq {:
    /if left=vfUnread rule=gte right=20 {: /vf-sync :}
:}
```

`/vf-sync` asks first, with the count. So a Quick Reply that runs by itself never spends a model call you didn't say yes to.

## /vf-enable

`/vf-enable [return=…] [on|off|toggle]`

Turns VectFox on or off, the same as the master switch on the Action page. Off takes every VectFox block out of the prompt at once and stops auto-sync. On does again what it skipped while it was off.

```
/vf-enable off
```

It takes `on`, `off` and `toggle`. With no word, it only tells you whether VectFox is on, in a toast: "VectFox is on." It says the same after it switches.

`return=object` gives a script `true` or `false`, and `/vf-enable` takes those back as on and off. So a script can turn VectFox off for a while, then put it back the way it was:

```
/vf-enable return=object | /setvar key=wasOn |
/vf-enable off |
/echo VectFox is off for this part. |
/vf-enable {{getvar::wasOn}}
```

## /vf-sync

`/vf-sync`

Reads what EventBase hasn't read of the open chat, the same as **Sync chat** on the Action page. It asks first, with how many messages are waiting, then reads under the progress bar, where Stop ends the run. If older messages are unread too, like ones you skipped, it counts them apart, and you pick **New messages only** or **Everything**.

A chat that's up to date says so and reads nothing. A chat with nothing stored yet opens Vectorize Content instead, since a first read needs its choices.

It answers once the run ends, in one word:

| Word | What happened |
|---|---|
| `read` | It read, and finished |
| `up-to-date` | Nothing to read |
| `cancelled` | You pressed Cancel |
| `stopped` | You pressed Stop |
| `failed` | The run couldn't start, or left windows unread, and it said why |
| `busy` | Another read was already running |
| `no-chat` | No chat is open |
| `no-collection` | Nothing is stored yet, so Vectorize Content opened for the first read |
| `new-collection` | You picked New collection, so Vectorize Content opened on it |
| `no-model` | The EventBase model isn't set up, and a red toast says what's missing |

```
/vf-sync | /echo Sync: {{pipe}}
```

Typed in the chat box, the box waits until the run ends, because SillyTavern sends nothing while a typed command is still running. A Quick Reply doesn't hold the box.

## /vf-vectorize

`/vf-vectorize start=<ID> end=<ID> [again=true]`

Reads the open chat from one message to another, by the IDs SillyTavern shows on each message, the same ones `/hide` takes. It reads only the windows that hold them which EventBase hasn't read, after a question like Sync's, with how many messages are waiting.

```
/vf-vectorize start=10 end=20
```

`{{lastMessageId}}` is the chat's last message, so this one reads from #10 to the end:

```
/vf-vectorize start=10 end={{lastMessageId}}
```

EventBase reads a chat in windows, a few messages at a time, and only once a window is full. It's like eggs sold by the carton. Ask for eggs 5 to 9, and you get every carton those eggs are in. So each end snaps outward to the whole window that holds it, and a range no full window holds yet says so and reads nothing.

`again=true` reads every window of the range AGAIN, each one replacing its events. That's for a part that was read badly, like with a bad model, or with a status panel taken for story. It asks Vectorize Content's red question first, which opens on Cancel, with the windows, the events they hold now, and what it costs.

```
/vf-vectorize again=true start=10 end=20
```

IDs it can't read stop the script with an error, and nothing is read: a `start` or `end` left out, one that isn't a whole number, an end before the start, or an end past the chat's last message.

It answers once the run ends, in the same words as `/vf-sync`.

## /vf-browser

`/vf-browser`

Opens the Database Browser, the same as its button on the Action page. Handy as a Quick Reply button.

## Things that trip people up

**`return=` goes first.** SillyTavern reads the named arguments before the text. `/vf-search return=object Mira` works. `/vf-search Mira return=object` searches for "Mira return=object". And `/vf-enable off return=object` stops the script, since "off return=object" isn't a word it knows.

**Typed alone, a command's answer is thrown away.** SillyTavern drops whatever a command typed in the chat box gives back. So `/vf-search` typed alone searches and shows you nothing. Pipe it somewhere instead, like `/vf-search Mira | /popup`. `/vf-status` and `/vf-enable` show a toast, so those two work fine typed alone.

**VectFox off.** `/vf-sync` and `/vf-vectorize` still work while VectFox is off, the same as their buttons. The master switch stops VectFox's own work, not what you ask it for.

So, in short: VectFox still does the work, and the commands let you decide when it runs and where its memories go.
