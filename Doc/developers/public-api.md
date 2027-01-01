# VectFox for extension developers

This page is for you if you write a SillyTavern extension and want it to work with VectFox. VectFox gives you one object, `globalThis.VectFox`, and its own events. Use those, and you never have to fork VectFox or import its files.

Why does that matter? Because a fork falls behind every time I push an update, and its owner has to merge it back in, over and over again. An extension that only talks to the object keeps working through every update, as long as the API's major version stays the same (see Versions below).

And why not just import the files? Because files move. When I reorganize VectFox, an extension that imports one of its files by path breaks on that update. So does one that expects VectFox's folder to be called `VectFox`. The object stays at the same name no matter where the files go, and no matter which folder VectFox is installed in.

Before you start, pick the **Advanced** view at the foot of VectFox's page list, or on a phone in the row under the page tabs. Some settings this page names, like **Search memory on each reply** and the Retrieval timeout, show only there.

## What's on this page

- [Words this page uses](#words-this-page-uses): EventBase, events, collections, windows, runs and summarizers
- [Getting the object](#getting-the-object): `globalThis.VectFox`, when it's ready, and what's on it
- [Versions](#versions): what a new version can change, and what it can't
- [When a call says no](#when-a-call-says-no): `{ ok: false, reason }` and every reason
- [Events](#events): what VectFox tells you, and when
- [The chat, its collection and the settings](#the-chat-its-collection-and-the-settings): what VectFox sees right now
- [Reading EventBase](#reading-eventbase): a chat's events, then only what changed
- [Searching EventBase](#searching-eventbase): what a reply would get from EventBase, for a text you choose
- [Reading LoreBase](#reading-lorebase): the lorebooks LoreBase picks entries from, and where each entry stands
- [Reading Entity-Lore](#reading-entity-lore): the open chat's characters, and where each one's entry stands
- [Writing to VectFox](#writing-to-vectfox): editing events, LoreBase's selections, locks and keys, and Entity-Lore's entries, after the user says yes
- [Message sources](#message-sources): for summarizers, so VectFox still reads the story right
- [What VectFox does on each generation](#what-vectfox-does-on-each-generation): replies, quiet generations and slash commands
- [VectFox's own LLM calls](#vectfoxs-own-llm-calls): for usage trackers
- [What you don't need the API for](#what-you-dont-need-the-api-for): what VectFox already does on its own

## Words this page uses

A few words come up a lot, so here's what I mean by each.

- **EventBase**: the part of VectFox that reads a chat and writes down what happened in it, like "Mira promised Oren she'd find the compass". Each of those is an **event**.
- **A `vectfox_*` event**: something VectFox tells you on SillyTavern's `eventSource`, like `vectfox_ready`. It's the other kind of event, so I always give its name.
- **A collection**: where EventBase stores a chat's events. A chat can have several, and uses one at a time.
- **A window**: the few messages EventBase reads in one go. It reads a chat window by window.
- **A run**: EventBase reading a chat, window by window, until it's done or stopped. Auto-sync starts one as the chat grows, and so does Vectorize Content on the Action page.
- **A summarizer**: another extension that swaps old messages for a summary. VectFox's own Summarizer Injection is something else. It sends EventBase's latest events every turn, and it never touches the chat.
- **LoreBase**: the part of VectFox that picks which lorebook entries each reply gets, out of the entries selected for it.
- **A selection**: the entries of one lorebook selected for LoreBase, on its selection screen or through `setSelection`, with its locks. A book can have several.
- **Entity-Lore**: the part of VectFox that writes a lorebook entry for each person the story names often, into the chat's own lorebook, and catches it up as their story grows. This page calls each of those people a **character**, which isn't SillyTavern's character card.

## Getting the object

VectFox puts the object on `globalThis.VectFox` as soon as its code loads, which is BEFORE it finishes starting up. So the object can be there and not ready yet.

Think of a shop that unlocks the door at 8:55 but opens the till at 9:00. You can walk in, but you can't pay yet. `isReady()` tells you whether the till is open.

Your extension may load before VectFox, or after it. This one piece of code covers both:

```js
const { eventSource } = SillyTavern.getContext();

function startWithVectFox(VectFox) {
    console.log(`VectFox ${VectFox.extensionVersion}, API ${VectFox.apiVersion}`);
}

if (globalThis.VectFox?.isReady()) {
    startWithVectFox(globalThis.VectFox);
} else {
    eventSource.on('vectfox_ready', () => startWithVectFox(globalThis.VectFox));
}
```

If VectFox is already ready, you start right away. If not, because it hasn't loaded yet or is still starting up, you wait for `vectfox_ready`, which VectFox sends once. You listen on SillyTavern's own `eventSource` here, because the VectFox object may not exist yet.

Once you have the object, `await VectFox.whenReady()` does the same wait as a promise.

### What's on it

| Name | What it gives you |
|---|---|
| `apiVersion` | The API's version, like `'1.6.0'`. See Versions below |
| `extensionVersion` | VectFox's own version from its manifest, like `'3.6.249'`, once VectFox is ready. `null` before that, or when VectFox could not read its manifest (the console says why) |
| `isReady()` | `true` once VectFox has finished starting up |
| `whenReady()` | A promise that resolves when VectFox has finished starting up. It's the same promise every time you ask |
| `capabilities` | The groups of the API this VectFox serves, like `['events', 'chat', 'settings', 'eventbase.read', 'chat.messageSource', 'eventbase.collections', 'eventbase.write', 'lorebase.read', 'lorebase.write', 'entitylore.read', 'entitylore.write']` |
| `on(name, handler)` | Calls your handler every time VectFox sends that event. Returns a function that stops it |
| `off(name, handler)` | Stops calling your handler for that event |
| `chat` | The open chat: `chat.getChatId()` and `chat.getCollectionInUse()`, see The chat, its collection and the settings below. And `chat.registerMessageSource()`, for a summarizer, see Message sources below |
| `getSettingsSnapshot()` | A frozen copy of the settings that decide what VectFox does to the prompt, whether it marks its LLM requests, and whether other extensions' writes ask the user. Also below |
| `eventBase` | The events VectFox reads out of a chat: `eventBase.listEvents()`, see Reading EventBase below. The open chat's collections: `eventBase.listCollections()`. What a reply would get from them: `eventBase.search()`, see Searching EventBase below. And `eventBase.updateEvent()` and `eventBase.deleteEvents()`, see Writing to VectFox below |
| `loreBase` | The lorebooks LoreBase picks entries from: `loreBase.listBooks()` and `loreBase.readBook()`, see Reading LoreBase below. And their selections, locks and keys: `loreBase.setSelection()` and the other calls of Changing LoreBase below |
| `entityLore` | The open chat's characters, as Entity-Lore's card on the WorldInfo page lists them: `entityLore.listCharacters()`, see Reading Entity-Lore below. And their locks and entries: `entityLore.lock()` and the other calls of Changing Entity-Lore below |

The object is frozen, so you can't change it or add to it.

If VectFox fails to start, `isReady()` stays `false` and `whenReady()` never resolves. So don't hold up your own extension waiting for it.

### Capabilities

Each group of the API puts its name in `capabilities` when it ships. Check the name once, instead of checking every method you want to call:

```js
if (VectFox.capabilities.includes('eventbase.read')) {
    const answer = await VectFox.eventBase.listEvents();
    if (answer.ok) console.log(`${answer.events.length} events in ${answer.collectionId}`);
}
```

## Versions

`apiVersion` follows semver, and the rule is simple:
- A new minor version, 1.0 to 1.1, only ADDS things: a method, an event, a field, a reason. Nothing you use is removed, renamed or changed. So an extension written for 1.0 works with any 1.x.
- A new major version, 1.x to 2.0, means something was removed, renamed or changed. The old name is gone right away. No code keeps it working on the side.

Think of a phone charger. A newer phone can add wireless charging, and your old cable still fits. That's a minor version. When the plug itself changes shape, your old cable doesn't fit anymore, and that's a major version.

So compare the major version only:

```js
const [major] = VectFox.apiVersion.split('.').map(Number);
if (major !== 1) {
    console.warn(`My extension was written for VectFox API 1, and this VectFox has API ${VectFox.apiVersion}`);
}
```

EventBase's events have a version of their own, `schemaVersion`, which every `listEvents` answer carries, like `'1.4'`. It follows the exact same rule, so you compare its major only too. A new field on an event is a new minor version, and nothing you read changes.

`schemaVersion` and `apiVersion` are 2 separate numbers, and each one rises for its own changes. So if you read events, check both majors.

When a release raises the major version, VectFox's release notes say so.

## When a call says no

A call to VectFox never throws for something that can just happen, like no chat being open. It answers you. `{ ok: true, ... }` when it has what you asked for, `{ ok: false, reason }` when it doesn't, and `reason` says why.

Think of calling a shop. "Sold out" and "we're closed" are normal answers, not a fire alarm. You hear which one it is, and you carry on.

| `reason` | What it means |
|---|---|
| `'not-ready'` | VectFox hasn't finished starting up. Every call but `on`, `off` and `registerMessageSource` says this until `vectfox_ready`, so wait for it and ask again |
| `'no-chat'` | No chat is open. From `listEvents`, `listCollections` and `search`, it can also mean the chat you named isn't the open one, and from an `entityLore` call, that another chat opened while it waited |
| `'no-collection'` | A chat is open, but it uses no EventBase collection. From `listEvents`, it can also mean the collection you named isn't the chat's you named, and from `search`, that the chat has none to search, of its own or locked to it |
| `'backend-unsupported'` | The chat's events live somewhere with no change numbers, so there's no feed to read, `updateEvent` and `deleteEvents` don't write there, and `search` doesn't search there either. See Reading EventBase. From the `loreBase` calls, it means VectFox isn't on Qdrant, the one place LoreBase keeps its keys and vectors |
| `'read-failed'` | The read didn't get through, like Qdrant being down or SillyTavern having just restarted. From `search`, a search that failed, like the embedding provider failing, or that ran past a reply search's time limit. The console says why. Ask again in a bit |
| `'declined'` | The user said no to this write, or to your extension's writes this page load. See Writing to VectFox |
| `'no-event'` | The collection holds no event with the `eventId` you named. It may have gone since you read it, so read the feed again |
| `'write-failed'` | The write didn't get through, like Qdrant being down, the embedding provider failing, LoreBase's model not set yet, or an Entity-Lore run that couldn't save the chat's lorebook. The console says why. Ask again in a bit |
| `'no-book'` | SillyTavern has no lorebook with the `bookName` you named. `listBooks` lists every book LoreBase has a record of, so it can name one SillyTavern no longer has |
| `'busy'` | LoreBase is writing keys or vectors right now, or the user has the selection screen open on that book. Ask again once it's done |
| `'no-selection'` | The book has no selection with the `selectionId` you named. Read `listBooks` again |
| `'no-entry'` | The book has no entry with the `uid` you named. Read the book again |
| `'entry-changed'` | The entry with that `uid` now has another title, so it's most likely another entry. Read the book again |
| `'last-selection'` | You asked to delete a book's only selection. Remove from LoreBase, on VectFox's pages, removes a whole book |
| `'entitylore-blocked'` | Entity-Lore can't do it now: it's off, or something it needs is, like StoryArc mode, a run of it is writing, or the character's state doesn't take that call. The console says which. See Changing Entity-Lore |
| `'no-character'` | Entity-Lore counts no character by the `name` you gave in the open chat, or it's a word anyone can be called by, like Master, or the user hid that name on StoryArc's Entity tab, or put it in another category there. Read `listCharacters` again |

```js
const answer = VectFox.chat.getChatId();
if (answer.ok) {
    console.log(`The open chat is ${answer.chatId}`);
} else if (answer.reason === 'no-chat') {
    console.log('No chat is open');
}
```

Every answer is frozen, so you can read it but not change it. A new minor version can add a reason, so treat one you don't know as a plain no.

## Events

VectFox sends its events on SillyTavern's `eventSource`, and every name starts with `vectfox_`. You listen with `VectFox.on(name, handler)`, or with `eventSource.on(name, handler)` when the VectFox object doesn't exist yet.

```js
const stop = VectFox.on('vectfox_eventbase_synced', ({ eventsAdded }) => {
    console.log(`EventBase stored ${eventsAdded} new events`);
});
// Later, when you no longer want it:
stop();
```

`vectfox_ready` comes only once, so it's no use once you hold a ready object. Listen for it the way Getting the object does, before you start.

| Event | Payload | When |
|---|---|---|
| `vectfox_ready` | `{ apiVersion }` | Once, when VectFox has finished starting up |
| `vectfox_eventbase_synced` | `{ chatId, collectionId, eventsAdded, windowsProcessed }` | Every time an EventBase run ends, finished, stopped or failed |
| `vectfox_eventbase_events_deleted` | `{ chatId, collectionId, eventIds }` | Events were removed from an EventBase collection in this tab |
| `vectfox_eventbase_collection_changed` | `{ chatId, collectionId }` | The collection the open chat uses changed, or another chat opened |
| `vectfox_llm_call_finished` | `{ feature, connection, profileName, provider, model, durationMs, outcome, usage }` | One of VectFox's own LLM calls ended. See VectFox's own LLM calls below |
| `vectfox_lorebase_book_changed` | `{ bookName }` | A lorebook's selections, locks or keys changed in this tab. See The one about LoreBase below |
| `vectfox_entitylore_changed` | `{ chatId }` | A chat's Entity-Lore changed in this tab: a run ended, or a character's lock or record changed. See The one about Entity-Lore below |

### The ones about EventBase

These 3 tell you when what you read from EventBase changed.

`chatId` is the ID VectFox keys a chat's collections by, the chat's `chat_metadata.integrity`. In `vectfox_eventbase_synced` and `vectfox_eventbase_events_deleted` it's the chat the collection belongs to, which isn't always the open one: a run started on one chat can end after you opened another. For an archive, a chat file read in through Vectorize Content, it's the file's own ID: its `chat_metadata.integrity`, or a hash of the whole file when it has none. In `vectfox_eventbase_collection_changed` it's the open chat, and `null` when no chat is open.

`vectfox_eventbase_synced` comes at the end of EVERY run, not just the ones that finish. Say I stop a run after 10 windows: those 10 windows' events are stored, so you hear about them. `eventsAdded` is how many events the run stored, and `windowsProcessed` how many windows it read. A run that read windows but stored nothing still says so, with `eventsAdded: 0`. Auto-sync checking a chat and finding nothing new to read isn't a run, so that says nothing.

When you hear it, read the feed from your cursor (Reading EventBase below). That gives you exactly what the run changed, and a read with nothing new answers fast, with nothing in it.

`vectfox_eventbase_events_deleted` comes when events go: a window read again replacing its old events, Compact collection, Start over, a delete in the Database Browser or through `deleteEvents`, a deleted collection, or an import over one. `eventIds` lists the events removed, or is `null` when the whole collection was emptied. You only hear it in the tab that removed them. A removal that fails part way says nothing, so treat this event as "read again", not as the full list of what's gone.

`vectfox_eventbase_collection_changed` comes when the chat starts using another collection, stops using one, or you open another chat. `collectionId` is `null` when the chat uses none. Think of it like a TV that switched channel: whatever you were following, you're now watching something else, so start following the new one. It never comes for a change that left everything where it was.

### The one about LoreBase

`vectfox_lorebase_book_changed` comes when a lorebook's LoreBase record or its entries' keys changed: a selection's entries or locks, a selection made, renamed or deleted, a book removed from LoreBase, or keys written, edited, deleted or starting to be written. It comes for changes on VectFox's own pages AND through the API, yours included, about a second after the last change of a burst. So a key run over 300 entries doesn't send 300 events back to back, and a `setSelection`, a `setLock` and a `renameSelection` one after another send one.

When you hear it, read again what you show: `listBooks` for the selections, `readBook` for the entries. Vectors being written don't send it, so read the book again once a `writeMissing` answers. Like the EventBase ones, you only hear it in the tab that made the change.

### The one about Entity-Lore

`vectfox_entitylore_changed` comes when an Entity-Lore run ends, whatever it wrote, and when a character's record changes outside a run: a Lock or Unlock, an Allow again, or names merged or split on StoryArc's Entity tab. It comes for changes on VectFox's own pages AND through the API, yours included.

`chatId` is the chat's `chat_metadata.integrity`, as in the EventBase ones. For a run, it's the chat the run started in, which isn't always the open one: a run started on one chat can end after you opened another. For the rest, it's the open chat.

When you hear it for the open chat, read `listCharacters` again. A run writes into the chat's lorebook and its LoreBase selection too, so you also hear `vectfox_lorebase_book_changed` for that book. Like the others, you only hear it in the tab that made the change.

### How VectFox sends them

VectFox never waits for your handler. It sends the event and moves on, so a slow handler can't slow down a reply. BUT SillyTavern's `eventSource` runs the handlers of one event one after another, and waits for each. So a handler that takes long still holds up the OTHER extensions listening to the same event. Keep your handler short, and start any slow work without returning its promise.

Every payload is frozen, so your handler sees exactly what VectFox sent, whatever another handler does.

If you call `on()` with an event this VectFox doesn't send, maybe a newer one, it subscribes nothing, says so in the console, and still gives you a stop function, which does nothing. A handler that isn't a function throws a `TypeError`, as that's a bug in the calling code.

## The chat, its collection and the settings

These calls tell you what VectFox sees right now. `capabilities` has `'chat'` and `'settings'` when this VectFox has them.

### Which chat, and which collection

`chat.getChatId()` answers `{ ok: true, chatId }`. That's the ID VectFox keys the open chat's EventBase collections by, the chat's `chat_metadata.integrity`, and the same `chatId` the events carry. With no chat open, the answer is `'no-chat'`.

`chat.getCollectionInUse()` answers `{ ok: true, collectionId }`, the EventBase collection the open chat uses. A chat can have several, but it uses ONE at a time, and VectFox's own reads ask the exact same question. So your answer is always the collection VectFox itself reads and writes. With no chat open it says `'no-chat'`, and with a chat that uses no collection, `'no-collection'`.

Both answer for the moment you ask. You don't have to ask in a loop: `vectfox_eventbase_collection_changed` tells you when the answer changes.

```js
VectFox.on('vectfox_eventbase_collection_changed', () => {
    const answer = VectFox.chat.getCollectionInUse();
    console.log(answer.ok ? `Now reading ${answer.collectionId}` : `No collection: ${answer.reason}`);
});
```

### All of the chat's collections

`eventBase.listCollections()` answers `{ ok: true, chatId, collections }`: every EventBase collection of the open chat, the same list as Collection in use here on the AutoSync page. Each one is `{ collectionId, name, isInUse }`. `name` is what the Database Browser calls it, and `isInUse` is `true` for the one the chat uses right now. `capabilities` has `'eventbase.collections'` when this VectFox has it.

It only answers for the open chat. VectFox remembers which collection a chat uses by its chat file, and it only knows that file for the chat that's open. So you can pass `{ chatId }` as a safety check, and you get `'no-chat'` when another chat is open, or none.

```js
const answer = VectFox.eventBase.listCollections();
if (answer.ok) {
    for (const { name, isInUse } of answer.collections) console.log(isInUse ? `${name} (in use)` : name);
}
```

### The settings snapshot

`getSettingsSnapshot()` answers `{ ok: true, settings }`. It's a frozen copy of the settings that decide what VectFox does to the prompt, how often it reads the chat, whether it marks its LLM requests, and whether other extensions' writes ask the user first.

It's a copy of the moment you ask, and the user can change a setting any time. So ask again for every request instead of keeping one. It's like checking the weather in the morning instead of trusting last week's forecast.

| Setting | What it is |
|---|---|
| `enabled` | VectFox's own on/off switch. Off, VectFox adds nothing to the prompt, takes nothing out and doesn't auto-sync |
| `ghostingEnabled` | Ghosting: VectFox takes the old messages it has already read into events out of the prompt it sends, and the events stand in for them. The chat itself stays as it is. It only acts while `summarizerInjectionEnabled` is on too |
| `ghostingKeepRecent` | How many of the latest messages ghosting always keeps |
| `ghostingBatchSize` | How many messages ghosting takes out at a time. Above 1, the start of the prompt stays the same for a while, which keeps a provider's prompt cache working |
| `summarizerInjectionEnabled` | Summarizer Injection: VectFox sends the most recent events every turn |
| `summarizerInjectionCount` | How many of the most recent events it sends |
| `summarizerInjectionFullDetail` | `true` sends each event with its details, `false` its summary only |
| `summarizerInjectionMaxChars` | The most characters that block may take, `0` for no limit |
| `autoSyncWindowTurns` | How many turns auto-sync reads at a time. While Summarizer Injection is on, it's held at 1 |
| `autoSyncSettleLag` | `true` when auto-sync waits for a turn to stop being swipeable before it reads it |
| `requestMarkEnabled` | `true` when VectFox puts its mark on its LLM requests (see VectFox's own LLM calls). It's the user's switch, so you can read it, but nothing in the API changes it |
| `writeQuestionsSuppressed` | `true` when the user has Suppress all warnings on, so other extensions' writes go through with no question, deletes included (see Writing to VectFox). It's the user's setting too, and nothing in the API changes it |

```js
const answer = VectFox.getSettingsSnapshot();
if (answer.ok && answer.settings.enabled && answer.settings.ghostingEnabled && answer.settings.summarizerInjectionEnabled) {
    console.log(`VectFox keeps the latest ${answer.settings.ghostingKeepRecent} messages and takes out the rest it has read`);
}
```

A setting keeps its name here even when I rename it inside VectFox, so you never have to read `extension_settings.vectfox` yourself. There's no key and no key ID in it, ever.

Auto-sync itself is switched on and off per collection, so it's not in the snapshot.

## Reading EventBase

`eventBase.listEvents()` gives you the events VectFox read out of a chat. The first time you ask, you get all of them. After that, you only ask for what changed since your last read: the events stored or edited, and the ones removed. `capabilities` has `'eventbase.read'` when this VectFox has it.

### Change numbers, not chat positions

Every time VectFox stores, edits or removes an event, the server gives that change the next number. That number is the `cursor`. You keep the last `cursor` you read, and next time you ask for everything after it.

Think of your bank. It doesn't send you your whole history every morning. Every payment gets the next number, and your next statement starts right after the last one. So nothing slips between two statements, no matter how many payments came in.

So why not just ask for "everything after message 500"? Because chat positions move. A summarizer swaps 50 messages for one summary, and message 500 is now message 451. A reader that follows positions sees the next events at 451, thinks it already has them... and skips them for good. A change number never moves, whatever happens to the chat.

```js
const kept = new Map();   // eventId -> event
let cursor;               // undefined until the first read

async function catchUp() {
    let answer;
    do {
        answer = await VectFox.eventBase.listEvents({ after: cursor });
        if (!answer.ok) return console.log(`Nothing read: ${answer.reason}`);
        if (answer.emptied) kept.clear();
        for (const eventId of answer.removedEventIds) kept.delete(eventId);
        for (const event of answer.events) kept.set(event.eventId, event);
        cursor = answer.cursor;
    } while (answer.hasMore);
    console.log(`${kept.size} events, read up to ${cursor}`);
}
```

That's the whole loop for one collection: drop what was emptied or removed, keep what came in, and remember where you stopped. With no `collectionId`, it reads the collection the open chat uses. The cursor belongs to that collection, so when the chat moves to another one, don't carry it over (see One cursor per collection below).

### What you get back

`listEvents` is async, so `await` it. It answers `{ ok: true, ... }` with these, or `{ ok: false, reason }` like every other call.

| Field | What it is |
|---|---|
| `schemaVersion` | The version of EventBase's events, like `'1.4'`. See Versions above |
| `collectionId` | The collection this answer read |
| `events` | The events stored or edited since `after`, oldest change first. With no `after`, every event the collection holds |
| `removedEventIds` | The `eventId` of each event removed since `after` |
| `emptied` | `true` when the whole collection was emptied since `after`. Throw away what you kept from it first, then take `events` |
| `cursor` | Where this answer stopped. Pass it as `after` next time |
| `hasMore` | `true` when there's more to read. Ask again right away, from the new `cursor` |

One answer holds up to 100 changes, which is what `hasMore` is for. A full read, with no `after`, always comes in one answer.

### Each event

| Field | What it is |
|---|---|
| `eventId` | The event's ID. It never changes, so keep events by it |
| `summary` | One line on what happened |
| `cause` | What led to it, `''` when the event has none |
| `result` | What came out of it, `''` when none |
| `characters` | Who was in it |
| `locations` | Where it happened |
| `importance` | How much it matters to the story, from 1 to 10 |
| `storyTime` | When it happened in the story, as an ISO date and time, `null` when the story gave no date |
| `sceneTime` | The same moment in the story's own words, like `'the third night of the harvest festival'`, `''` when none |
| `windowStart` / `windowEnd` | The first and last message VectFox read it from, by EventBase's own message number. That's not the chat's index: EventBase counts only the messages whose text isn't empty, hidden ones included, from 0, and a summary as the messages it stands for (see Message sources below) |
| `cursor` | The change number it was stored or last edited under, `0` when it was stored before change numbers existed |

Everything in an answer is frozen.

So to find the chat message an event came from, go through the chat from the start and count only the messages whose text isn't empty, hidden ones too. With a summarizer, a summary counts as the messages it stands for.

### An event can come again

An edit gives an event a new number. So an event you already have can show up again with a higher `cursor`: StoryArc linking it to another event, the user fixing it in the Database Browser, or an extension's `updateEvent`. Some edits change a field you don't get, so it can look exactly the same. That's why you keep events by `eventId` and just replace your copy.

### Start with a full read

Events VectFox stored before change numbers existed have `cursor` `0`. Only a full read, with no `after`, gives you those. `after: 0` skips them. So your first read of a collection is always without `after`.

### Removed and emptied

`removedEventIds` comes from a window read again replacing its old events, Compact collection merging events, a delete in the Database Browser, or an extension's `deleteEvents`. Drop each of them.

`emptied` comes from Start over, a deleted collection, or an import over one. You throw away everything you kept from that collection, then take `events`, which is only what came after.

A deleted collection's ID still works in `listEvents`. Read it from your cursor and it answers `emptied`, with nothing after it.

### One cursor per collection

A chat can have several EventBase collections, and uses one at a time. The numbers belong to a collection, so keep one cursor per collection. When `vectfox_eventbase_collection_changed` says the chat moved to another collection, read that one from ITS cursor, or with a full read when you never read it.

```js
const collections = {};   // collectionId -> { cursor, events }

async function catchUpWith(collectionId) {
    const kept = (collections[collectionId] ??= { cursor: undefined, events: new Map() });
    let answer;
    do {
        answer = await VectFox.eventBase.listEvents({ collectionId, after: kept.cursor });
        if (!answer.ok) return console.log(`Nothing read from ${collectionId}: ${answer.reason}`);
        if (answer.emptied) kept.events.clear();
        for (const eventId of answer.removedEventIds) kept.events.delete(eventId);
        for (const event of answer.events) kept.events.set(event.eventId, event);
        kept.cursor = answer.cursor;
    } while (answer.hasMore);
}

const inUse = VectFox.chat.getCollectionInUse();
if (inUse.ok) catchUpWith(inUse.collectionId);
VectFox.on('vectfox_eventbase_collection_changed', ({ collectionId }) => { if (collectionId) catchUpWith(collectionId); });
VectFox.on('vectfox_eventbase_synced', ({ collectionId }) => { catchUpWith(collectionId); });
VectFox.on('vectfox_eventbase_events_deleted', ({ collectionId }) => { catchUpWith(collectionId); });
```

The handlers start the read and don't return it, so they never hold up the other extensions listening.

[`tools/public-api-sample/event-reader.js`](../../tools/public-api-sample/event-reader.js) is this reader whole, ready to copy into your extension. It also waits for one read of a collection to end before it starts the next, so 2 events close together never read the same changes twice.

### Another tab, another device

The numbers live on the server, in the Similharity plugin, not in your page. So a reader in another tab, or on your phone, catches up the exact same way: it remembers its cursor and asks for what came after.

`vectfox_eventbase_synced` and `vectfox_eventbase_events_deleted` only come in the tab that did the work. So treat them as a nudge to read now, and the feed as the full story. In any other tab, read when you need the events. A chat opening there is a good time, as it sends `vectfox_eventbase_collection_changed` in that tab, and so is right before your own job runs. A read with nothing new answers fast.

### Which collection it reads

- No `collectionId`: the collection the open chat uses, the same one `chat.getCollectionInUse()` gives. With no chat open you get `'no-chat'`, and with none in use `'no-collection'`.
- `collectionId`: that collection, from any chat, even with no chat open. Use the IDs VectFox gives you: `eventBase.listCollections()` lists the open chat's, and `chat.getCollectionInUse()` and the events' payloads give them too. For a chat that isn't open, keep the IDs you hear.
- `chatId`: the chat the read is about, a safety check for when the user switches chats between your decision and your call. Without `collectionId`, that chat has to be the open one, or you get `'no-chat'`. With `collectionId`, the collection has to be that chat's, or you get `'no-collection'`.

### When it says no

`'backend-unsupported'` means the chat's events live where there are no change numbers. That's the Standard backend, SillyTavern's own vector store, or the Qdrant backend with a Similharity plugin older than 3.4.19, or a Qdrant older than 1.8. Nothing changes that until the user moves to Qdrant or updates.

`'read-failed'` means the read didn't get through, like Qdrant being down, or SillyTavern having just restarted. The console says why, and asking again in a bit usually works.

`listEvents` only rejects for a call that can't be right, with a `TypeError`: a request that's there but isn't an object, a `collectionId` that isn't shaped like an EventBase collection's ID, a `chatId` that's empty or isn't a string, or an `after` that isn't a whole number of 0 or more. Leaving any of them out is fine, and so is `undefined`, which is how the first read passes `after`.

## Searching EventBase

`eventBase.search()` gives you what VectFox would inject from EventBase on a reply, for a text you choose. It runs the reply's own search on the open chat: the collection in use, the re-rank, the thresholds, StoryArc and Agent Mode, all as the user set them. Nothing reaches the prompt. `capabilities` has `'eventbase.search'` when this VectFox has it.

Think of asking a librarian which books they'd pull for a question, without checking any out. You see what a reply would get, and the reply itself is untouched.

```js
const answer = await VectFox.eventBase.search({ text: 'Where did Mira hide the compass?' });
if (answer.ok) {
    console.log(answer.injectionText || 'Nothing found');
    for (const event of answer.events) console.log(event.summary);
}
```

### What a search gives back

`search` is async, so `await` it. It answers `{ ok: true, ... }` with these, or `{ ok: false, reason }` like every other call.

| Field | What it is |
|---|---|
| `chatId` | The chat it searched, the open one |
| `injectionText` | The block a reply would get, as the model would read it: the events in the form the user picked, with the RAG page's context prompt and XML tag around them. `''` when nothing was found |
| `events` | The events in that block, each with the fields `listEvents` gives (see Each event above), in the order the search ranked them |

Everything in an answer is frozen.

### What you can pass

- `text`: what to search with. Leave it out, and it searches with what a reply would: the chat's last messages.
- `chatId`: the chat the search is about, a safety check like `listCollections`'s. It has to be the open one, or you get `'no-chat'`.

### What a search costs

The same as a reply's search. That's an embedding call for the text, more for a long one, and the LLM calls the user's modes make on a reply. With StoryArc mode on, that's its router's call, plus up to two more for a question about the story's past: picking its threads and cutting a long block. With StoryArc mode off and Agent Mode on, it's the planner's call. So search when you need the answer, not on every keystroke. The retrieval popups the user switched on are for replies, so a search shows none of them.

### When a search says no

- `'no-chat'`: no chat is open, or the one you named isn't.
- `'backend-unsupported'`: VectFox isn't on Qdrant, where events keep the IDs and change numbers `events` gives.
- `'no-collection'`: the open chat has no collection to search, of its own or locked to it.
- `'read-failed'`: a search didn't get through, like the embedding provider or Qdrant failing. Or it took longer than a reply's search may: the Retrieval timeout on the Core page, in the Advanced view, plus Agent Mode's or StoryArc's timeouts when one is on. Then it stops there, so your `await` never waits longer, and its requests still running are cancelled. The console says why, naming the step that failed or was too slow. Ask again in a bit.

`search` only rejects for a call that can't be right, with a `TypeError`: a request that's there but isn't an object, a `text` that isn't a string, or a `chatId` that's empty or isn't a string.

## Reading LoreBase

`loreBase.listBooks()` gives you the lorebooks LoreBase knows, with their selections. `loreBase.readBook()` gives you one book's entries, and where each one stands. `capabilities` has `'lorebase.read'` when this VectFox has them.

Both read what VectFox's own pages read, the books card on the WorldInfo page and the selection screen. So an extension that sorts or groups entries counts the exact same thing the user sees there. Reading asks the user nothing.

### The books and their selections

`loreBase.listBooks()` answers `{ ok: true, books }`, one for each lorebook LoreBase has a record of. That's every book the user ever selected or locked something in, or opened in the selection screen, and every book an extension changed through the calls of Changing LoreBase below. Each book is `{ bookName, selections }`.

A book can have several selections, and a chat uses ONE of them: the one locked to the chat, or else the one locked to its character. Think of an album with 2 playlists, one for the gym and one for the car. Same songs to pick from, and the car plays the car one.

| Field | What it is |
|---|---|
| `selectionId` | The selection's ID, never used twice in its book |
| `name` | What VectFox's pages call it |
| `entryUids` | The `uid` of each entry selected in it |
| `lockedToChatFileNames` | The chats it's locked to, each by SillyTavern's chat file name, as `SillyTavern.getContext().getCurrentChatId()` gives it. That's NOT the `chatId` the rest of this page uses, which is the chat's `chat_metadata.integrity` |
| `lockedToCharacterAvatars` | The characters it's locked to, each by its avatar file name, like `'Mira.png'` |
| `isInUse` | `true` for the one the open chat uses right now, the same one the WorldInfo page shows. With no chat open, none is |

`entryUids` is the selection as it was saved, by the selection screen or a `setSelection`. An entry deleted since can still be in it, until the selection screen opens that book again or a `setSelection` sets the whole list. `listBooks` isn't async, as it only reads VectFox's settings.

```js
const answer = VectFox.loreBase.listBooks();
if (answer.ok) {
    for (const { bookName, selections } of answer.books) {
        const inUse = selections.find(selection => selection.isInUse);
        console.log(`${bookName}: ${selections.length} selections, ${inUse ? `${inUse.name} in use here` : 'none in use here'}`);
    }
}
```

### One book's entries

`loreBase.readBook({ bookName })` answers `{ ok: true, bookName, entries }`: every entry of the book as SillyTavern loads it now, selected or not, in the book's own order. It's async, so `await` it.

| Field | What it is |
|---|---|
| `uid` | The entry's `uid` in SillyTavern's book |
| `title` | The entry's title, the way LoreBase keys it: its comment, without a category prefix like `[Places]`. An entry with no comment is `'entry 4'` |
| `isDecided` | `true` when LoreBase picks for it in at least one selection: it's selected there, SillyTavern has it switched on, and it's an entry LoreBase can pick. Constant, sticky and cooldown entries, ones with an `@@activate` or `@@dont_activate` decorator, and empty ones are left to SillyTavern |
| `keys` | The keys LoreBase stored for it, `[]` with none |
| `keyState` | Where its keys stand, see below |
| `vectorState` | Where its vectors stand, see below |
| `isReady` | `true` when it has its keys AND its vectors from the embedding model set now. A reply only sends ready entries |

| `keyState` | What it means |
|---|---|
| `'ready'` | Its keys are stored. `keys` can still be `[]`: the model found nothing in the entry to key, and LoreBase doesn't ask again |
| `'writing'` | LoreBase is writing its keys right now |
| `'failed'` | Writing its keys failed this page load. The selection screen says why |
| `'missing'` | It has no keys |

| `vectorState` | What it means |
|---|---|
| `'ready'` | Every part of it is stored, by the embedding model set now |
| `'writing'` | LoreBase is writing its vectors right now |
| `'failed'` | Writing its vectors failed this page load. The selection screen says why |
| `'other-model'` | Its vectors were made by another embedding model, so they don't count until they're made again |
| `'missing'` | It has no vectors |
| `'unknown'` | VectFox let go of its read of the book's vectors as it answered, like when the book was edited right then. Read the book again |

`readBook` reads the keys and vectors fresh every time, as the selection screen does when it opens a book. So each call is a Similharity request and a Qdrant listing of the whole book. Read a book when you need it, not in a loop. And `'writing'` and `'failed'` are this tab's own, since a write runs in the tab that started it.

```js
const answer = await VectFox.loreBase.readBook({ bookName: 'Harbor Atlas' });
if (answer.ok) {
    const waiting = answer.entries.filter(entry => entry.isDecided && !entry.isReady);
    console.log(`${waiting.length} entries of ${answer.bookName} are selected but not ready yet`);
}
```

### When a read says no

Both say `'backend-unsupported'` when VectFox isn't on Qdrant, as LoreBase keeps its keys and vectors there only. `readBook` says `'no-book'` when SillyTavern has no lorebook by that name, and `'read-failed'` when the book, its keys or its vectors couldn't be read, like Similharity being down. The console says why.

`readBook` only rejects for a call that can't be right, with a `TypeError`: a request that isn't an object, or a `bookName` that's empty or isn't a string.

## Reading Entity-Lore

`entityLore.listCharacters()` gives you the open chat's characters, as the Entity-Lore card on the WorldInfo page lists them: the people StoryArc counts in the chat's events, each with where their entry stands. A name the user hid on StoryArc's Entity tab, or put in another category than People there, isn't listed, as Entity-Lore leaves it alone. Neither is a word anyone can be called by, like Master, once StoryArc has sorted the chat's names. `capabilities` has `'entitylore.read'` when this VectFox has it. Reading asks the user nothing.

It answers `{ ok: true, chatId, bookName, isBookMade, characters }`. `chatId` is the open chat's `chat_metadata.integrity`, `bookName` the chat's own lorebook, the one Entity-Lore writes into, and `isBookMade` is `false` until its first entry makes it. The most events first, each character is:

| Field | What it is |
|---|---|
| `name` | The name most of its events tag it by, the one Entity-Lore keeps it under |
| `otherNames` | Its other names, as StoryArc's Entity tab merged them. A word anyone can be called by, like Master, isn't one of them, even when it's merged |
| `eventCount` | How many of the chat's events name it |
| `state` | Where its entry stands, see below |
| `isLocked` | `true` when the user locked it, so Entity-Lore leaves its entry as it is |
| `entry` | Its entry, `{ bookName, uid }`: the one Entity-Lore wrote in the chat's lorebook, or the one of another lorebook that already holds this character. `null` with none |

| `state` | What it means |
|---|---|
| `'waiting'` | Too few events name it yet to write its entry |
| `'due'` | Its first entry is due |
| `'written'` | Its entry is written |
| `'catch-up-due'` | Enough new events name it that its entry is due to catch up |
| `'rewrite-due'` | Its names changed, so its entry is due to be written again |
| `'edited-by-user'` | The user edited its entry, so Entity-Lore leaves it alone unless asked |
| `'deleted-by-user'` | The user deleted its entry |
| `'not-named'` | Entity-Lore's model found it isn't a named character |
| `'same-as'` | It's another name of another character in the list |
| `'in-lorebook'` | It's another name of a character whose entry is in another lorebook |
| `'excluded'` | Left out: it's the chat's own character, the persona, already in a lorebook, or in the character card |
| `'locked'` | The user locked it |

```js
const answer = await VectFox.entityLore.listCharacters();
if (answer.ok) {
    const due = answer.characters.filter(character => character.state === 'due');
    console.log(`${due.length} characters are due their first entry in ${answer.bookName}`);
}
```

It reads the chat's stored events every time, as the card does when it opens, so read it when you need it, not in a loop.

### When it says no

It says `'no-chat'` with no chat open, and `'entitylore-blocked'` while Entity-Lore can't run, like StoryArc mode or LoreBase being off, or when the chat can't be read for it yet, like a chat with no stored events. The console says why. `'read-failed'` means the read didn't get through, so ask again in a bit.

## Writing to VectFox

Your extension can change what VectFox keeps too. `eventBase.updateEvent()` edits an event, and `eventBase.deleteEvents()` deletes events: `capabilities` has `'eventbase.write'` when this VectFox has them. The `loreBase` calls change LoreBase's selections, locks and keys, and write what selected entries lack, see Changing LoreBase below: `capabilities` has `'lorebase.write'` when this VectFox has them. The `entityLore` calls lock characters, allow them again, and write their entries, see Changing Entity-Lore below: `capabilities` has `'entitylore.write'` when this VectFox has them.

Each write goes through the exact same code as VectFox's own pages: the Database Browser's Save and Delete for an event, the selection screen's for LoreBase, and the Entity-Lore card's buttons for Entity-Lore. So VectFox's own pages see your change. Every reader of the feed gets an event's edit with a new `cursor`, in every tab. A LoreBase change sends `vectfox_lorebase_book_changed`, and an Entity-Lore one `vectfox_entitylore_changed`.

### The user says yes first

SillyTavern gives every extension the same access, so VectFox can't tell your extension from any other one. What it can do is ask the user. The first time your extension writes, VectFox opens its own question:

> Lore Organizer wants to change your EventBase events.
>
> It can change them until you reload SillyTavern.
>
> Allow lets it. Deny refuses this change and the next ones.

VectFox asks once for each kind of change. There are 3, and here's how the question names each one:
- EventBase's events: "your EventBase events".
- LoreBase's selections, locks and keys: "your LoreBase selections, locks and keys".
- Entity-Lore's characters and entries: "your Entity-Lore characters and their entries".

So the user can let your extension sort lorebook entries and still say no to its event edits.

Allow, and every later write of that kind from your extension goes through with no question, until SillyTavern reloads or the user turns it off on VectFox's PublicAPI page (see below). Deny, or closing the question, and that write and every later one of that kind answers `{ ok: false, reason: 'declined' }` right away, with no question. A reload forgets every answer, so after one, your next write asks again.

Think of a hotel key card. Reception checks you in once, and the card opens your door for the whole stay. When you check out, the card stops working, and next time you go to reception again.

The user can change an answer without a reload too. VectFox's PublicAPI page, under Development, lists every extension that asked since SillyTavern loaded, with a switch for each kind of change it asked for: on after Allow, off after Deny. Turning a switch off is a Deny right away, so your next write of that kind answers `'declined'`. Turning it back on asks the question again.

`owner` is the name the question shows, so give your extension's real name, the same in every call. Every write needs it, and the console says which `owner` made each write and what it changed.

The question waits as long as the user does, and so does your promise. Questions open one at a time, in the order the writes came, so 2 extensions writing at once never stack 2 questions.

SillyTavern's popups sit in the browser's top layer, so the question opens over everything already open, your own popups too. But a popup you open AFTER the write, while it still waits, opens over the question, and the user can't click the question until yours closes. So open your own popup only once the write has answered.

A GUI in its own browser window never shows the question, as the question opens in SillyTavern's tab. So write only when your user just did something, and the question never comes out of nowhere.

### Some calls ask every time

Some calls ask every single time, even after Allow:
- `deleteEvents`, because a delete can't be undone. Its question names how many events go, from which collection, and the first 3 by their summaries.
- `loreBase.deleteSelection`, for the same reason. It names the book, then asks in the words the selection screen's own Delete uses.
- `loreBase.writeMissing`, because it can send hundreds of calls to the user's model. Its question names the books, how many calls go to LoreBase's model, and how many entries the embedding model writes vectors for.
- `entityLore.runNow`, because it writes an entry for every character due, each a few calls to the user's model. Its question names who asks, then asks the Run now question of Entity-Lore's card, with how many entries it writes, catches up and rewrites.
- `entityLore.writeNow`, because it writes a whole entry from every event naming the character, so the more events, the more it costs on the user's model. Its question names who asks, the character, how many events the entry is written from, the lorebook and the calls it takes, and says so when it writes over an entry the user edited. `entityLore.catchUp` only asks once for its kind of change, as it adds just the events since the entry was last written, to an entry the user edited too.

The user's answer counts for that one call. And after a Deny of that kind of change, each of them answers `'declined'` right away too, with no question.

### Suppress all warnings

VectFox has one setting that switches every one of these questions off, deletes, `writeMissing`, `runNow` and `writeNow` included: Suppress all warnings. It's on the PublicAPI page too, OFF until the user turns it on, and turning it on asks first, as it lets every extension delete with no question. It's a setting, not an answer, so it stays on across reloads.

While it's on, every write goes through with no question. A Deny the user already gave still holds, as that's an answer, not a question. Turning that extension's switch back on then lets it through with no question.

`getSettingsSnapshot()` gives it as `writeQuestionsSuppressed`. So if it's on, you can tell your users that nothing stands between your extension and their events, lorebook selections and Entity-Lore entries but your own code.

### Editing an event

`eventBase.updateEvent({ owner, collectionId, eventId, changes })` changes some of an event's fields. `changes` takes any of `summary`, `cause`, `result`, `characters`, `locations`, `importance`, `storyTime` and `sceneTime`, by the names `listEvents` gives them, and nothing else.

```js
const answer = await VectFox.eventBase.updateEvent({
    owner: 'Lore Organizer',
    collectionId,
    eventId: 'evt-compass',
    changes: { summary: 'Mira promised Oren she would find the brass compass', importance: 8 },
});
if (!answer.ok) console.log(`Not changed: ${answer.reason}`);
```

It answers `{ ok: true }` once the change is stored. Every field but `importance` is part of the event's text, the text EventBase searches by. So a change to one of them builds that text again and embeds it, 1 call to the user's embedding model, and the event keeps its `eventId`. A change to `importance` alone is just stored, with no embedding call.

VectFox stores your values the way EventBase stores the ones it reads itself: text trimmed, names without blanks or repeats, and `storyTime` as an ISO date and time, or `null` to clear it.

A call that can't be right rejects with a `TypeError`: no `owner`, a `collectionId` that isn't shaped like an EventBase collection's ID, no `eventId`, a field it doesn't take, an `importance` that isn't a whole number from 1 to 10, an empty `summary`, a line break in a text field or a name, or a `sceneTime` over 100 characters. Each field is a line of the event's text, which is why a line break can't go in.

Your edit leaves StoryArc's links between events exactly as they are. This version doesn't show them to you, and `updateEvent` never writes them.

### Deleting events

`eventBase.deleteEvents({ owner, collectionId, eventIds })` deletes 1 to 100 events. Every event you name has to be in the collection, or nothing is deleted and you get `'no-event'`.

The windows those events were read from stay read, so EventBase doesn't read them back in on its next run. And `vectfox_eventbase_events_deleted` gives their IDs, like any other delete.

A call that can't be right rejects with a `TypeError`: no `owner`, a `collectionId` that isn't shaped like an EventBase collection's ID, or `eventIds` that isn't a list of 1 to 100 IDs.

### Changing LoreBase

Every `loreBase` write takes `owner` and the book's `bookName`, as `listBooks` gives it, and answers `{ ok: true }`, with more where the table says, or one of the reasons below.

| Call | What it does |
|---|---|
| `setSelection({ owner, bookName, selectionId, entries })` | Sets the entries a selection holds: `entries` is the whole list, `[]` for none |
| `setLock({ owner, bookName, selectionId, chatFileName, isLocked })` | Locks a selection to a chat, or unlocks it with `isLocked: false`. Give `characterAvatar` in place of `chatFileName` for a character |
| `newSelection({ owner, bookName, fromSelectionId })` | Makes a copy of a selection, its entries but none of its locks, and answers `{ ok: true, selectionId, name }` |
| `renameSelection({ owner, bookName, selectionId, name })` | Renames a selection |
| `deleteSelection({ owner, bookName, selectionId })` | Deletes a selection, with its entries and locks. Asks every time |
| `setKeys({ owner, bookName, uid, title, keys })` | Stores an entry's keys in place of the ones it had, keeps its description, and answers `{ ok: true, keys }` |
| `regenerateKeys({ owner, bookName, uid, title })` | Has LoreBase's model write an entry's keys and its description anew, 1 call, stores both, and answers `{ ok: true, keys }` |
| `writeMissing({ owner, bookNames })` | Writes the keys, then the vectors, the selected entries of those books lack. Asks every time |

```js
const answer = await VectFox.loreBase.setSelection({
    owner: 'Lore Organizer',
    bookName: 'Harbor Atlas',
    selectionId,
    entries: [{ uid: 0, title: 'Lighthouse' }, { uid: 2, title: 'Tide clock' }],
});
if (!answer.ok) console.log(`Not changed: ${answer.reason}`);
```

An entry is named by its `uid` AND its `title`, both as `readBook` gives them: in `setSelection`'s `entries`, and in `setKeys` and `regenerateKeys`. Why both? SillyTavern gives a new entry the first free `uid`, often a deleted entry's. So a `uid` alone could name another entry than the one you read, and a title that doesn't match answers `'entry-changed'` and changes nothing.

A selection only selects. The entries you add have no keys or vectors until `writeMissing` writes them, so a reply leaves them out until then, and `readBook` shows them not ready. The entries a `setSelection` leaves out lose their vectors once no selection of the book holds them, as when the selection screen closes, but they keep their keys, so selecting them again only needs their vectors. An entry LoreBase can't pick, like a constant one, stays in the selection and stays undecided, see `isDecided`.

A chat uses the selection locked to it, or else the one locked to its character, and locking a selection to a chat or a character takes that lock off the book's other selections. `chatFileName` is SillyTavern's chat file name, as `SillyTavern.getContext().getCurrentChatId()` gives it, and `characterAvatar` the character's avatar file name, like `'Mira.png'`. `newSelection` locks its copy nowhere, so `setLock` puts it in use. Leave `fromSelectionId` out and it copies the book's first selection, and on a book with no selection yet it makes the first one, named after the book, with nothing in it.

`setKeys` takes 1 to 200 keys of at most 300 characters each, each on one line, and stores them trimmed and each once, as the edit dialog's Save keys does. `regenerateKeys` can answer `keys: []` when the model found nothing in the entry to key, and stores that, so `writeMissing` won't ask the model for it again.

Each entry also has a description, one line its model writes with the keys, saying what the entry is and when a reply needs it. High Accuracy's pick reads it after the entry's title and keys. Neither call answers it, and `setKeys` never changes it: `regenerateKeys` writes it anew, and a user edits it in the entry's keys dialog.

`writeMissing` runs on VectFox's progress panel, with its Stop, as the WorldInfo page's Generate all does, and answers once the run ends: `{ ok: true, keysWritten, vectorsWritten, failed, stopped }`, each entry counted once. With nothing missing, it asks nothing and answers zeros. It locks no book anywhere, as `setLock` does that. A run over 300 entries takes a while, so don't hold your own UI waiting for it.

A call that can't be right rejects with a `TypeError`: no `owner` or `bookName`, an entry without a whole-number `uid` and a `title`, a list that isn't a list of strings, a line break in a name or a key, both or neither of `chatFileName` and `characterAvatar`, an `isLocked` that isn't `true` or `false`, a `name` with nothing in it, keys Similharity wouldn't store, or a `writeMissing` that names no book.

Another tab of SillyTavern holding older settings can save over your change, as it can over the user's own edits on VectFox's pages. So change LoreBase from the tab your user works in.

### Changing Entity-Lore

Every `entityLore` write takes `owner`, works on the open chat only, and names a character by its `name`, as `listCharacters` gives it, in any case. Each does what the same button of the Entity-Lore card does, and only for a character whose row shows that button: for any other, it answers `'entitylore-blocked'` and changes nothing.

| Call | What it does | The card's button | The states it takes |
|---|---|---|---|
| `lock({ owner, name, isLocked })` | Locks a character, so Entity-Lore leaves its entry as it is, or unlocks it with `isLocked: false` | Lock | `'waiting'`, `'due'`, `'written'`, `'catch-up-due'`, `'rewrite-due'`, `'edited-by-user'` and `'locked'` |
| `allowAgain({ owner, name })` | Forgets what Entity-Lore decided about the name, so it's counted as new. On `'not-named'` it marks the name a named character instead, so its entry is written with no name check, until the card's Disallow again takes that back | Allow again | `'deleted-by-user'`, `'not-named'`, `'same-as'` and `'in-lorebook'` |
| `writeNow({ owner, name })` | Writes a due character's first entry, or writes a written one again from every event naming it. Asks every time | Write now, Rewrite now, Rewrite anyway | `'due'`, `'written'`, `'catch-up-due'`, `'rewrite-due'` and `'edited-by-user'` |
| `catchUp({ owner, name })` | Catches a written entry up from the events since it was last written | Catch up now, Catch up anyway | `'written'`, `'catch-up-due'` and `'edited-by-user'` |
| `runNow({ owner })` | Writes every entry due: new ones, catch-ups and rewrites. Asks every time | Run now | Any |

`lock` and `allowAgain` answer `{ ok: true }`. `writeNow`, `catchUp` and `runNow` answer once their run ends, with what it did: `{ ok: true, written, caughtUp, rewritten, failed }`, each a count of entries. `written` counts new entries, and `failed` the entries whose call to the model failed, the console saying why. A due character's first entry starts with the model checking that the name is a character to write, so a `writeNow` can end with `written: 0` and `failed: 0`: read its `state` in `listCharacters`. `runNow` with nothing due asks nothing and answers zeros.

```js
const answer = await VectFox.entityLore.catchUp({ owner: 'Lore Organizer', name: 'Mira' });
if (answer.ok) console.log(`${answer.caughtUp} entry caught up`);
else console.log(`Not caught up: ${answer.reason}`);
```

Each entry costs calls to LoreBase's model: the entry itself, more for a long story, and LoreBase's keys for it, then the embedding for its vectors. A run writes into the chat's lorebook, which the first entry makes and adds to the chat, so it changes LoreBase too, and you hear `vectfox_lorebase_book_changed` for that book. A run shows on VectFox's progress panel, where the user can stop it: what it wrote by then is counted, the rest isn't.

One run goes at a time, so every `entityLore` write answers `'entitylore-blocked'` while one writes, and so do `writeNow`, `catchUp` and `runNow` while Entity-Lore is off or something it needs is. `lock` and `allowAgain` still go through then, as the card's buttons do. `catchUp` answers `'entitylore-blocked'` too when no event names the character since its entry was last written, and asks the model nothing.

A question waits as long as the user does. So a write answers `'no-chat'` when another chat opened meanwhile, and refuses again if what it was about changed: a character gone answers `'no-character'`, and a `writeNow` whose entry changed while its question waited, like the user editing it, answers `'entitylore-blocked'`, so it never writes what the user didn't say yes to. Call it again, and its question says what it does now.

A call that can't be right rejects with a `TypeError`: no `owner`, a `name` that isn't a name on one line, or an `isLocked` that isn't `true` or `false`.

Entity-Lore keeps its record in VectFox's settings, so as with LoreBase, change it from the tab your user works in.

### When a write says no

Every `eventBase` and `loreBase` write works on Qdrant only, where the feed is and where LoreBase keeps its keys and vectors, and answers `'backend-unsupported'` anywhere else. An `entityLore` write answers `'entitylore-blocked'` there, as Entity-Lore runs on LoreBase and StoryArc. `'no-event'` means the event isn't there anymore, maybe because another tab deleted it, so read the feed again. `'write-failed'` means it didn't get through, like Qdrant being down, the embedding provider failing on an edit, LoreBase's model not being set yet for keys, or an Entity-Lore run that couldn't save the chat's lorebook. The console says why, and asking again in a bit usually works.

A LoreBase write answers `'busy'`, with no question, while LoreBase writes keys or vectors, so 2 writings never cross. A change to a book's selections answers `'busy'` too while the user has the selection screen open on that book: the screen saves its own view of the selection at the user's next click, and that would undo yours. Keys aren't held back by the screen, as it shows new keys as they come. Ask again once the screen closes or the run ends. `'no-book'`, `'no-selection'`, `'no-entry'` and `'entry-changed'` mean what you named isn't there as you read it, so read again. `'last-selection'` means you asked to delete a book's only selection.

An `entityLore` write answers `'entitylore-blocked'` when Entity-Lore can't do it now, see Changing Entity-Lore, and `'no-character'` when the open chat counts no character by that name, when it's a word anyone can be called by, like Master, or when the user hid it on StoryArc's Entity tab or put it in another category there, so read `listCharacters` again.

### What the question doesn't stop

The question gives the user a say over what a well-meaning extension changes. It doesn't stop one that means harm. Any extension can call the Similharity plugin itself, or pass another extension's `owner`. SillyTavern trusts every extension the same, and VectFox can't change that.

## Message sources

A summarizer swaps a stretch of messages for one summary. A message source tells VectFox which messages that summary stands for, so VectFox keeps reading the chat as the story it was. `capabilities` has `'chat.messageSource'` when this VectFox has it.

Why does VectFox care? Because EventBase numbers the messages it reads. Say EventBase has read messages 0 to 99, and a summarizer swaps messages 0 to 49 for one summary. Without a source, VectFox now sees 51 messages where it read 100. It takes the summary for a new message, and reads the same story out of it a second time.

Think of a book where someone tore out pages 30 to 211 and put a one-page recap in their place. Your notes say "page 212", but that page is now page 31. A message source is the sticky note on the recap that says "this stands for pages 30 to 211", so every note still lands on the right page.

### Registering one

`chat.registerMessageSource({ owner, originalsOf })` registers your function, and gives you back a function that unregisters it. `owner` names your extension, and the console uses that name if your function ever fails. You can register any time, before VectFox is ready too, and it counts from VectFox's next read. It stays registered for every chat until you unregister it, so register once, when your extension loads.

```js
const stop = VectFox.chat.registerMessageSource({
    owner: 'Hearth Summaries',
    originalsOf: (message) => message.extra?.hearth?.replaced ?? null,
});
// Later, when your extension turns off:
stop();
```

A call that can't be right throws a `TypeError`: no object, an `owner` that isn't a name, or an `originalsOf` that isn't a function.

### What originalsOf answers

VectFox calls `originalsOf(message, { chatMetadata })` for every message it reads. `chatMetadata` is the chat's `chat_metadata` as it is right now. Your function answers one of 3 things:

| Answer | What VectFox does |
|---|---|
| `null` | It's an ordinary message, so VectFox reads it as itself |
| A list of messages | It's a summary of those. VectFox reads them in its place, in that order, and asks you about each of them too, so a summary inside a summary works |
| `[]` | It's a summary of messages still in the chat, or of nothing. VectFox skips it |

Use `[]` when your summarizer hides the old messages and adds a summary. The hidden messages are still in the chat and VectFox reads them anyway, so reading them through the summary would read them twice.

The messages in your list are message objects like the chat's, with `name`, `is_user` and `mes`. VectFox reads them exactly the way it reads the chat's.

### The rules

Your function runs every single time VectFox reads the chat, once per message. So keep it to 4 rules:
- Answer at once, no promise and no `await`.
- Give the same answer as long as the message and `chatMetadata` stay the same.
- Read your answer from the message itself, or from `chatMetadata`, never by keeping the message object, like as a `WeakMap` key. SillyTavern makes new message objects every time it loads a chat, and InlineSummary reloads the chat after every summary.
- Change nothing you're handed, not the message and not `chatMetadata`.

If your function throws, or answers anything but `null` or a list of messages, VectFox reads that message as an ordinary one and says so in the console, once.

With several sources registered, VectFox asks them in the order they registered, and the first one that answers with a list decides. A source that throws counts as `null`, so the next one still gets asked.

VectFox opens summaries 64 levels deep. A summary deeper than that, or one whose list holds a summary it sits inside, is read as itself, and the console says so.

### What VectFox does with it

Everything that reads the chat into EventBase reads it in story order, each summary as its messages: auto-sync, Vectorize Content, a branch's copied events, and the message counts on VectFox's pages. So the message numbers stay put. Summarize 50 messages, and message 500 is still message 500 to EventBase. Restore them, and nothing moves either. `windowStart` and `windowEnd` count the same way.

The search text, LoreBase's scene and Agent Mode's planner read the chat as the model does, the summary as itself. That's what the model is about to read, so that's what they search with.

Ghosting never takes a summary out. It takes out the messages EventBase has read on both sides of it, and the summary stays where it is. So beside a summarizer whose summaries open the chat, the model gets the summaries first, then the latest messages, and VectFox's memory covers the read messages in between.

A chat that was summarized and read into EventBase BEFORE your source registered was read from the summary's text. Read it again once: open Vectorize Content on the Action page, press Vectorize, and pick Start over, or New collection to keep the old events. From then on it's right.

### Checking that it works

You don't need code for this. Open a chat EventBase has already read, and look at what VectFox's AutoSync page says under its status, like `Chat: 13 messages`. Then summarize a few of the older messages, ones EventBase has read, and look again:
- Your source works: it still says 13 messages, and the status is the same as before.
- It doesn't: the count drops, and the page says "This chat is shorter than what EventBase read."

If your function throws, or answers something it shouldn't, the console says so too, once, under the `owner` you gave.

### A worked example: InlineSummary

[`tools/public-api-sample/message-source.js`](../../tools/public-api-sample/message-source.js) is a message source for InlineSummary. InlineSummary swaps a range of messages for one summary and keeps the originals in one of 3 places, and the sample reads all 3:
- On the summary itself, `ILS_Data.OriginalMessages`, since InlineSummary 1.2.0.
- In the summary's `extra`, before 1.2.0.
- In brasen56's fork, in `chat_metadata.ILS_Originals`, under the `Ref` the summary holds.

```js
export function inlineSummaryOriginals(message, { chatMetadata }) {
    const data = message.ILS_Data ?? message.extra?.ILS_Data;
    if (!data) return null;                                 // an ordinary message
    if (Array.isArray(data.OriginalMessages)) return data.OriginalMessages;
    const kept = chatMetadata?.ILS_Originals?.[data.Ref];   // brasen56's fork keeps them here
    return Array.isArray(kept) ? kept : null;               // originals gone: read the summary as it is
}
```

When the originals are gone, like after a fork's Flatten deleted them, it answers `null`, and VectFox reads the summary as it is.

That makes the chat shorter than what EventBase read, and VectFox copes. Auto-sync goes on with the new messages and reads none of the old ones twice. Ghosting keeps the summary where it is, since EventBase never read it, and takes out the messages EventBase read on both sides of it. And the events read before keep the message numbers they had.

`registerInlineSummarySource()` in the same file registers it, right away when VectFox's object is there, or on `vectfox_ready` when VectFox loads after it. Put it in InlineSummary itself, in a fork of it, or in a small extension of your own that runs beside it. As its own extension it keeps working even while InlineSummary is off, so a summarized chat still reads right. InlineSummary loads after VectFox, so inside InlineSummary it registers right away.

Copy the file into your extension, and don't import it from VectFox's folder. Like every other file of VectFox's, its path isn't part of the API, so it can move.

I checked it with InlineSummary 1.2.3 on a real chat: a summary, a summary holding another one, and Restore, one level at a time. Every EventBase message number stayed where it was, and ghosting kept each summary in the prompt.

## What VectFox does on each generation

VectFox does its work in a generation interceptor, the step SillyTavern runs right before it builds a prompt. What it does there depends on the kind of generation.

| Generation | EventBase memory | LoreBase lore |
|---|---|---|
| A reply: a normal send, a swipe, a regenerate or a continue | Yes | Yes |
| A quiet-to-loud generation, which shows in the chat as a reply | Yes | Yes |
| An impersonation | Yes | No |
| A quiet generation, like another extension's background job | No | No |
| A send of slash commands only | Nothing runs | Nothing runs |

EventBase memory is the search, Summarizer Injection and ghosting, each one when the user has it on. The search has its own switch, **Search memory on each reply** on the Core page, in the Advanced view, for a user who places `/vf-search`'s memory in the prompt themselves. LoreBase lore is LoreBase's pick from the lorebook entries selected for it.

A reply gets everything. VectFox searches the chat's events, sends the most recent ones, takes out the messages it has already read, and LoreBase picks the lore for the scene.

A quiet generation gets NOTHING. That's what an extension runs with `generateQuietPrompt()` for a job of its own, like a summary, an emotion, an image prompt or a background worker. VectFox searches nothing, takes nothing out and sends none of its blocks, not even the ones from the last reply. And the lorebook entries selected for LoreBase stay out of its World Info scan, as only LoreBase ever sends those.

Why? Because whoever runs a quiet generation builds its own prompt for its own job. Think of a prompter in a theater. They whisper the lines to the actor on stage, not to the crew moving the set behind it. The crew has its own job, and the lines would only get in the way.

```js
const { generateQuietPrompt } = SillyTavern.getContext();
// VectFox adds none of its memory to this one, and LoreBase picks nothing for it.
const mood = await generateQuietPrompt({ quietPrompt: 'In one word, how does Mira feel right now?' });
```

A quiet-to-loud generation counts as a reply, because the user sees it in the chat as one. That's `generateQuietPrompt({ quietPrompt, quietToLoud: true })`, and it gets everything a reply gets.

An impersonation, where the AI writes the user's next message, gets EventBase's memory but no LoreBase pick, so the entries selected for LoreBase stay out of it too. I only tested LoreBase's pick on replies, so I keep it there.

A send that's only slash commands, like `/echo hi`, runs nothing at all. SillyTavern stops before it gets to the interceptors, so VectFox never even sees it.

### If you run background jobs

VectFox's blocks are SillyTavern extension prompts, and those are global. So when your quiet generation starts while a reply is still being built, VectFox empties its blocks for your job, and that reply can go out without VectFox's memory and LoreBase's picks.

So start your background jobs once the reply is done, like on SillyTavern's `GENERATION_ENDED`.

If you need VectFox's memory in a quiet generation of your own, there's no switch for that yet. Tell me what you need on [GitHub](https://github.com/KritBlade/VectFox/issues), and I'll look at it.

## VectFox's own LLM calls

VectFox makes its own LLM calls: EventBase reading the chat, Agent Mode planning a search, StoryArc linking events, LoreBase picking lore and writing keys, and Entity-Lore writing its entries. To SillyTavern, a lot of them look just like the story reply. So if you track what a chat costs, you need to tell my calls apart, and VectFox gives you 2 ways: an event after every call, and a mark on each call's request once the user switches it on.

### The event after every call

`vectfox_llm_call_finished` comes once for every call VectFox sent, Test connection included, and never for one a setting stopped before it left.

| Field | What it is |
|---|---|
| `feature` | Who made the call: `'eventbase'`, `'lorebase'`, `'storyarc'` or `'agent'`. Entity-Lore runs on LoreBase's model, so its calls are `'lorebase'` too, your `writeNow`, `catchUp` and `runNow` included |
| `connection` | `'profile'`, a SillyTavern connection profile, or `'manual'`, a provider set in VectFox itself |
| `profileName` | The profile's name, `null` on a manual connection |
| `provider` | The provider, like `'openrouter'` or `'custom'` |
| `model` | The model, `null` when none is named |
| `durationMs` | From sending the request to its end, in milliseconds |
| `outcome` | `'ok'` for a reply with text, `'timed-out'` when its time limit passed first, `'cancelled'` when VectFox stopped it as the search or pick it was part of ended, like a reply's memory search or LoreBase's pick at its time limit, `'failed'` for anything else. A cancelled call may still be billed for what the provider had started |
| `usage` | `{ promptTokens, completionTokens, totalTokens, cachedTokens }`, only when the reply reported its tokens. A reply that came back with no text can still carry them, since those tokens were spent |

There's no key and no key ID in it, ever.

```js
VectFox.on('vectfox_llm_call_finished', ({ feature, model, usage }) => {
    if (usage) console.log(`VectFox ${feature} on ${model}: ${usage.totalTokens} tokens`);
});
```

### The mark on VectFox's requests

The event comes AFTER the call. If your tracker watches `fetch`, you want to know whose request it is while it's going out. That's what the mark is for.

Think of the envelopes a company mails out. Each one has the company's stamp in the corner, so the post office knows who sent it without opening it. The mark is that stamp, and it never changes what's inside the envelope.

The mark is OFF until the user turns it on. It's on VectFox's PublicAPI page, under Development: **Mark VectFox's LLM requests**. Most people never run a tracker, so VectFox leaves their requests alone. If your tracker reads the mark, tell your users to switch it on. It counts from the next call.

Your tracker can read that switch, but not flip it. `getSettingsSnapshot()` gives it as `requestMarkEnabled`, and if it's `false`, ask the user to turn it on. Nothing in the API changes it, so please don't reach into VectFox's settings to do it either.

VectFox puts the mark on the request's signal, the AbortSignal in the `init` that `fetch` gets. It's under `Symbol.for('vectfox.internal-request')`, and the value is `{ label: 'VectFox storyarc' }`: `VectFox`, then the call's `feature`, the same name the event gives. It's frozen and not enumerable, and the request's body and headers are exactly what they would be without it.

It works the same on every connection. Sometimes VectFox calls `fetch` itself. On a SillyTavern connection profile (`connection: 'profile'`), SillyTavern builds the request and calls `fetch`, and it passes along the signal VectFox handed it, as is. Either way the mark goes out with the request.

```js
const VECTFOX_MARK = Symbol.for('vectfox.internal-request');
const originalFetch = window.fetch;
window.fetch = function (input, init) {
    const mark = init?.signal?.[VECTFOX_MARK];
    if (mark) console.log(`${mark.label} is calling a model`);
    return originalFetch.apply(this, arguments);
};
```

Read it right off `init.signal`, the signal you're handed. A new signal made from it, like `AbortSignal.any([init.signal])`, doesn't carry it.

The mark tells you whose request is going out, and the event is the full record. With the switch off, or if a SillyTavern update ever stops passing the signal along as is, a request goes out with no mark, but the event still reports the call.

So a tracker uses both, for 2 different jobs. The mark keeps VectFox's requests out of the chat's own count as they go out. The event is VectFox's own count, one per call, with its tokens. Nothing ties a request to its event, so count them apart, and don't try to pair them up.

[`tools/public-api-sample/usage-tracker.js`](../../tools/public-api-sample/usage-tracker.js) does both in one small tracker, ready to copy into your extension.

## What you don't need the API for

A lot of what people forked VectFox for, it already does on its own. So before you write code against the API, check this list. What you need may already be a setting.

### Lorebook entries SillyTavern switched off stay off

LoreBase only touches the lorebook entries selected for it, and NEVER one that SillyTavern has disabled. So if your extension keeps its own entries switched off and sends the ones it picks itself, VectFox won't send them behind your back.

For a book whose entries are all disabled, LoreBase writes no entry keys and stores no vectors, and its selection screen marks each of those entries Disabled.

### Lorebook edits get picked up on their own

When your extension changes a lorebook, save it the way SillyTavern does:

```js
const { loadWorldInfo, saveWorldInfo } = SillyTavern.getContext();
const book = await loadWorldInfo('Harbor Town');
const entry = Object.values(book.entries)[0];
entry.content = 'Oren keeps the lighthouse, and he never sleeps.';
await saveWorldInfo('Harbor Town', book);
```

`saveWorldInfo` sends SillyTavern's `WORLDINFO_UPDATED`. 2 seconds after a book's saves stop, LoreBase rewrites the vectors it holds for the entries that changed, and drops what no entry holds anymore. And it reads every book fresh from SillyTavern on every reply anyway. So there's no "re-index" call to make.

### VectFox's interceptor runs at loading_order 101

SillyTavern runs the extensions' generation interceptors by `loading_order`, lowest first, and by `display_name` when 2 are the same. Each extension sets both in its own `manifest.json`. VectFox's `loading_order` is 101. So an extension of yours at 100 or below runs BEFORE VectFox, and VectFox works on the chat your extension left. One above 101 runs after VectFox, and one at 101 goes by its name against `VectFox`. Nothing in the API moves VectFox's 101.

VectFox changes one thing in the chat array the interceptors share: ghosting takes out the messages EventBase has read. Everything else VectFox adds goes in as SillyTavern extension prompts and World Info, never as messages. So an interceptor that runs after VectFox gets a shorter array, and each message in it still carries the `index` SillyTavern gave it.

### The extraction prompt is the user's

EventBase reads events out of the chat with one prompt, and the whole prompt is on the ChatHistory page, in the EventBase extraction prompt card. The box shows the built-in prompt until you edit it, and Reset to default puts it back. `{{text}}` marks where the chat goes, and `{{maxCount}}` the most events one window may give. Empty sends the built-in prompt.

So if your setup needs EventBase to look for different things, give your users a prompt to paste in there. No fork needed. Start from the built-in one, and keep its OUTPUT SCHEMA part as it is. The model has to answer with that JSON array of events, or EventBase can't read the reply, and that window fails.

### Each feature can have its own connection

VectFox's 4 LLM features each pick their own connection: EventBase on the Core page, Agent Mode on the AgentMode page, StoryArc on the StoryArc page, and LoreBase on the WorldInfo page. A connection is a SillyTavern connection profile, or a provider set in VectFox itself, and Agent Mode can also just use EventBase's. Embedding has its own, on the Core page too.

Every key stays in SillyTavern's own secret store: a connection profile's, and the ones typed into VectFox's key boxes too. SillyTavern's server reads them there when a call goes out, and VectFox never keeps a key in its own settings. So with connection profiles, each feature can run on another vendor with another key, like a fast cheap model for EventBase and a smarter one for LoreBase.

### Text Cleaning setups travel as a file

Text Cleaning strips markup and noise from messages before VectFox reads them. On the Action page, open Text Cleaning with Edit patterns, and the Import and export card has both buttons. Export writes the preset, the ticked built-ins and your own patterns into one file, and Import reads it back.

So if your extension's messages carry markup VectFox shouldn't read, like a status panel, ship a setup file and tell your users to import it.

### A shorter prompt, with or without a summarizer

A long chat doesn't need a summarizer that hides old messages just to keep the prompt small. On the AutoSync page, auto-sync, Summarizer Injection and ghosting do it together: VectFox reads each turn as it comes, sends the most recent events every turn, and takes out the messages it has already read. So the prompt holds the latest messages, and the events stand in for everything older.

And if your users run a summarizer anyway, a message source makes the two work together (see Message sources above).

Basically, check `isReady()`, wait for `vectfox_ready` if you have to, and from there everything goes through the one object, your writes too, after the user says yes. The mark is the only thing outside it: your users switch it on, and you read it right off the request's signal. And before you write any of it, look at the list right above... what you need may already be a setting.
