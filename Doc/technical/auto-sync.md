# Auto-sync, and how EventBase knows what it read

These are my notes on how EventBase keeps track of what it has read in a chat, for whoever works on its code. That record is what lets auto-sync read only the new turn, lets a stopped run pick up where it stopped, and keeps a message from being read twice. [Vectorizing a chat](../features/vectorizing.md) is the user's side of it, and which collection a chat reads is on [Collections, locks and routing](collection_helper.md).

## What's on this page

- [How far a collection has read](#how-far-a-collection-has-read)
- [The window record](#the-window-record)
- [When a window fails](#when-a-window-fails)
- [When a window is read again](#when-a-window-is-read-again)
- [Where the windows start](#where-the-windows-start)
- [Where auto-sync starts](#where-auto-sync-starts)
- [Turning auto-sync on far behind](#turning-auto-sync-on-far-behind)
- [What Sync chat reads](#what-sync-chat-reads)
- [Waiting for the latest turn to settle](#waiting-for-the-latest-turn-to-settle)
- [The 3 layers together](#the-3-layers-together)
- [The count on the page](#the-count-on-the-page)
- [The window size a collection keeps](#the-window-size-a-collection-keeps)
- [What starts a run](#what-starts-a-run)
- [The auto-sync status](#the-auto-sync-status)
- [The switch](#the-switch)
- [Branches and checkpoints](#branches-and-checkpoints)
- [Manual and automatic paths](#manual-and-automatic-paths)
- [Custom events](#custom-events)
- [Key files](#key-files)
- [Things not to do](#things-not-to-do)

## How far a collection has read

Each collection keeps its own pointer: how far EventBase has read its chat into it. It sits in the collection's record, beside its locks, its pause and its auto-sync switch.

It's per collection, not per chat, on purpose. 2 collections of 1 chat, on 2 backends or under 2 personas, never share a pointer, so locking one or the other never moves how far either has read.

<details>
<summary>Technical detail</summary>

The pointer is `eventbaseProgress` in `extension_settings.vectfox.collections[<registry key>]`:

| Part | What it holds |
| --- | --- |
| `vectorizationTip` | 1 past the last message any window read covers (the tip, see [The count on the page](#the-count-on-the-page)) |
| `extractedWindows` | The fingerprints of the windows read that the collection's events don't show ([The window record](#the-window-record)) |
| `isTrimmed` | Set once a load of the collection's events trimmed off the record the windows they show. From then on, the record can't be read without them |
| `isKnownEmpty` | A run saw that the collection holds no event, and none was stored since. Its windows were read and found nothing, as a greeting often does |
| `unfinishedWindows` | The fingerprints of the windows that failed |
| `autoSyncStartMarker` | Where auto-sync starts reading. Its windows start at the turn that message is in ([Where auto-sync starts](#where-auto-sync-starts)) |
| `windowSize` | The window size Vectorize reads it with ([The window size a collection keeps](#the-window-size-a-collection-keeps)) |

- **1 pair of functions** in [eventbase-store.js](../../src/features/eventbase/eventbase-store.js) reads and writes it: `readEventBaseProgress(registryKey)` and `writeEventBaseProgress(registryKey, parts)`, which merges inside `eventbaseProgress`, as `setCollectionMeta` replaces a record's fields whole. Every store function on this page that takes a `registryKey` reads or writes that collection's pointer. A run reads into its collection's key (`buildRegistryKey(collectionId, settings)`). The AutoSync page, Sync chat and ghosting read the pointer of the chat's collection in use (`status.registryKey`, `collectionInUse`).
- **Deleting the collection** deletes its record, the pointer with it, and `clearCachesForDeletedOrImportedCollection` forgets the tip held in memory.
- **An export carries the pointer** in its `settings.eventbaseProgress` (`exportCollection` in [collection-export.js](../../src/features/collections/collection-export.js)), with every window read in its `extractedWindows`, the record's and those the exported events show, and no `isTrimmed`. So the file stands on its own, on any backend (`windowsReadForExport`, which `src/index.js` hands it). An import clears the pointer of the record it writes to, and writes the file's once every chunk is in, keeping only the parts with the right shape. A file with none, and a failed or stopped import, leave none, and the collection's first run then carries on from the furthest window stored (`shouldUseTipFallback`).
- **At start**, [settings-migration-eventbase-progress.js](../../src/app/settings-migration-eventbase-progress.js) copies a pointer an older VectFox kept per chat, in 5 stores keyed by the chat's UUID, onto each of the chat's collections of this account that has none yet, then deletes the stores. An empty registry leaves them for the next start. Then [settings-migration-eventbase-records-of-other-accounts.js](../../src/app/settings-migration-eventbase-records-of-other-accounts.js) deletes the pointer from every EventBase and archive collection that isn't this account's, which an older copy put there. Whose a collection is, `isCollectionOfAccount` says ([Collections, locks and routing](collection_helper.md#one-collections-locks)). Both wait for a start that knows a persona name.
- **Once collection discovery has run**, [eventbase-window-record-cleanup.js](../../src/app/eventbase-window-record-cleanup.js) loads, once, the events of every EventBase and archive collection on the backend in use whose record lists windows, which trims each record, and sets `eventbase_window_records_trimmed` when no listing failed. A listing that came back without its payload counts as done, as there's nothing in it to read. A failed one leaves the setting off, and the next start tries again.

</details>

## The window record

This is what keeps auto-sync cheap. Without it, every trigger would read the whole chat from the top again, so the cost would grow with every single message. With it, auto-sync does only the new work.

A window counts as read when the record holds it, OR when an event read back from the collection carries its message hashes. So the record only has to keep what the events can't show.

It's like the list of chapters you already took notes on. For a chapter whose notes are right there in your notebook, the list doesn't need a line. It needs one only for a chapter that gave no notes, or whose notes you threw away, or one you read since you last opened the notebook.

<details>
<summary>What the record keeps, and when it's trimmed</summary>

The record is the pointer's `extractedWindows`, read through [eventbase-store.js](../../src/features/eventbase/eventbase-store.js). It keeps only what the collection can't show:

- windows read with nothing found,
- every window of a collection whose events come back without their payload, Standard without Similharity,
- windows whose events were removed,
- and the windows read since the events were last loaded (`InternalProject/Vectfox/plans/executed/eventbase-window-record.md`).

Each run, the auto-sync status and a chat file's Vectorize load the collection's events first, once a page load (`loadEventWindows`). That trims off the record each window the events show, by fingerprint, and marks the record `isTrimmed`. A load that fails, stops short of the listing's total, or gets hashes only, proves nothing and trims nothing. A run on a record marked trimmed then stops before reading (`EVENT_WINDOWS_UNREAD`): a manual run says so in a toast, and auto-sync logs it and tries again on the next turn.

A collection that holds no event though its record holds windows, and isn't `isKnownEmpty`, lost its events, so a run starts its record over. A yellow toast says so (`tellOfEmptiedCollection` in [eventbase-workflow.js](../../src/features/eventbase/eventbase-workflow.js)) when the record was trimmed or holds `FAR_BEHIND_WINDOW_COUNT` (5) windows or more. Below that, only the console does, as those few may have found no event.

</details>

<details>
<summary>The functions</summary>

| Function | What it does for auto-sync |
| --- | --- |
| `markWindowExtracted(sourceHashes, registryKey)` | Called by `runEventBaseIngestion` after each window read. Adds the fingerprint to the collection's `extractedWindows`, and takes off its unfinished record the window and every failed window whose messages have all been read now. The settings save is debounced. It survives a reload, and the next load of the events trims it off once an event shows it |
| `loadEventWindows(registryKey, settings)` | Lists the collection's events, page by page, keeps the fingerprints and message hashes of their windows in memory for the page load, and trims the record. Calls during a load share it. A load that began before the collection's windows were forgotten keeps nothing |
| `keepWindowsOfRemovedEvents(collectionId, events, settings)` | Called through `deleteEventPoints` (`eventbase-event-edits.js`) by the Database Browser's delete, compaction and the public API's event delete, once their events are gone: puts the removed events' windows on the record, so the next Catch up doesn't write them again. Not called by a read-again's replacement, whose windows the new events cover, or by Start over, which clears the record |
| `markWindowUnfinished(sourceHashes, registryKey)` | Called by `runEventBaseIngestion` for each window that failed or timed out. Adds the fingerprint to the collection's `unfinishedWindows`. See [When a window fails](#when-a-window-fails) |
| `isWindowAlreadyExtracted(sourceHashes, registryKey)` | The check for each window inside the run: true when the window's fingerprint is on the record or among the windows the loaded events show, or when every message in it is in a window read already, of any size, so no message is read twice (§2.7 of `InternalProject/Vectfox/plans/executed/vectfox-multi-collection-per-chat.md`) |
| `isLastWindowExtracted(messages, windowSize, step, registryKey, hashFn, turnWindowsStart?)` | Auto-sync's quick exit at the top of `runEventBaseIngestion`, and the AutoSync page's status (`isChatFullyVectorized`). When the last possible window for the message count (`lastChatWindowOf`) is on the record, the auto-sync run does nothing, without even building the window list. That's the cheapest "anything new?" there is, for a check that runs every turn. It says nothing about earlier windows, as a run carries on past a failed one. So a manual run doesn't use it: it checks every window of its stretch with `isWindowAlreadyExtracted`, and ends before its progress panel opens when each is read and none is on the unfinished record. The windows after the greeting's count from `turnWindowsStart`, auto-sync's from its start marker (`autoSyncTurnWindowsStart`) |

What the record makes safe:

1. You vectorize a chat at 3 messages: the greeting and 1 turn. Windows `[0]` and `[1-2]` are read, and `markWindowExtracted` records their fingerprints.
2. You reply twice. Now the chat has 7 messages, and windows `[3-4]` and `[5-6]` aren't on the record.
3. You turn on **Auto-sync this chat**. The next trigger calls `runEventBaseIngestion`.
4. You send your next message, which settles the turn before it. `isLastWindowExtracted` checks `[5-6]`: not on the record, so the run goes on.
5. For `[0]` and `[1-2]`, `isWindowAlreadyExtracted` is true, so they're skipped, with no LLM call and no duplicate event. `[3-4]` and `[5-6]` are read, and `markWindowExtracted` records each.
6. The next trigger: `isLastWindowExtracted` finds `[5-6]`, and the run exits at once.

</details>

<details>
<summary>How it's stored, 3 tiers</summary>

| Tier | Where | Shape | When it's built |
| --- | --- | --- | --- |
| Saved | `extension_settings.vectfox.collections[<registry key>].eventbaseProgress.extractedWindows` | A flat `string[]` of fingerprints | A new array each time a window is marked or a load of the events trims it. The settings save is debounced |
| In memory | `_extractedWindowSets` and `_readMessageHashSets`, `WeakMap`s keyed by the array | A `Set` of fingerprints and 1 of message hashes per array | On the first look at an array, and carried to the new array a mark writes |
| Loaded | `_eventWindowsByRegistryKey`, a `Map` keyed by registry key | The fingerprints and message hashes of the windows the collection's events show | Listed once a page load by `loadEventWindows`. Forgotten with the record by `clearWindowCache`, and on a delete or an import |

- The saved array is what survives a reload. The Sets are what make a lookup O(1). `array.includes` would be O(N), and a chat with thousands of windows would slow down. Keyed by the array itself, a Set never outlives it, so a record whose array is replaced, as an import replaces it, is read again.
- **A message's hash** is of its name and its words (`hashSourceMessage`). Every HTML comment and every tag, with its attributes, is set aside, and runs of white space count as 1. So when another extension rewrites markup in an old reply, like a picture or a background you re-roll, the message stays read. The words between tags, like a `<maintext>`'s story, still count. Earlier versions hashed the whole text, markup and all, and their records and events still hold those hashes. So every check takes a message as read under either one (`sourceMessageHashes`), and looks a window up under both fingerprints (`windowFingerprintsOf`). What VectFox writes from now on is the new hash.
- **A fingerprint** is the window's message hashes, sorted and joined by commas, like `"123,456,789"` (`windowFingerprint(hashes)`), 1 hash per message. A fingerprint from window size 2 never equals one from size 4, but `isWindowAlreadyExtracted` also reads each message's hash out of the fingerprints, so a window whose messages were all read in windows of other sizes counts as read. A window holding messages read and unread doesn't, which is why [the start marker](#where-auto-sync-starts) is a second layer.
- **Failed windows:** `getUnfinishedWindowFingerprints(registryKey, windowSize)` reads the windows of 1 size, counting the hashes in each fingerprint, and the greeting's, the 1 window of a single message, at every size.
- **Forgetting it:** `clearWindowCache(registryKey)` drops the collection's window list, its trim mark, its unfinished record and the windows its events showed, a load under way included, so its next run reads every window its events don't show. `clearExtractionCaches` clears them together with the tip, as a chat's first read, Start over and a chat file's Vectorize do before reading. Don't call it on a window size change, which would read the whole chat again. The marker moves on instead (`moveAutoSyncMarkerForward`).
- **Why not `chat_metadata`:** SillyTavern saves `chat_metadata` only when it saves the chat, like when a message is generated. Stop a run halfway and reload, and every fingerprint of that run would be lost. `extension_settings` is saved by `saveSettingsDebounced` moments after each mark, whatever happens to the chat.
- `windowFingerprint` lives in [eventbase-window-record-core.js](../../src/features/eventbase/eventbase-window-record-core.js), with the windows events show, whether a listing holds their payload, and what a record keeps once trimmed. `eventbase-store.js` exports it again. These functions run inside the run's loop. Don't call them from other code, and never write your own version, which breaks the record.

</details>

## When a window fails

A window that fails is only missing from the record, while the windows after it are there. So auto-sync's quick exit and the tip can't see it. That's what the unfinished record is for: a to-do list of the windows that failed, so they get sent again and reported instead of skipped. A manual run checks every window of its stretch, so it also reads a failed window the record doesn't list, like one that failed under VectFox 3.6.17 or earlier, which kept no such record.

<details>
<summary>Technical detail</summary>

1. **The same run.** A window that fails or times out goes on the record, and the run carries on. A provider's refusal, a reply that can't be parsed, a reply the provider cut short, at the token limit or for another reason like a content filter, and a reply with no valid event all count as failing. When every window is through, the run sends the failed ones again, up to 2 more passes, after 5 s and 10 s. It stops early when a pass got nothing through and more than 8 windows failed, as that points at the provider, not at those windows.
2. **Still failing.** The window stays on the record. The progress panel and a sticky toast report it, and the auto-sync status on the AutoSync page names it.
3. **Later runs.** A manual run (Resume, Catch up, `/vf-vectorize`) checks every window of its stretch, so it reaches them. Sync chat and `/vf-sync` count them, and read them once you agree ([What Sync chat reads](#what-sync-chat-reads)). Auto-sync keeps its quick exit and sends them when the next turn commits, but only those at or after its start marker. Neither uses the tip fallback while the record has such windows. A window already on the record when a run begins gets 1 send in that run, so one that always fails doesn't cost 3 calls every time.
4. **Off the record.** A success takes a window off, and so does reading every message in it, in other windows of any size. A manual run also drops windows the chat no longer has, because a message in them was edited or deleted, and `clearExtractionCaches` drops the whole record.

A fatal error, a bad key or a bad model, stops the run with no resend, but its window still goes on the record.

</details>

## When a window is read again

A message whose words were edited after its window was read, or rewritten by a script, gives the window a new fingerprint, so a later run reads it again. Markup rewritten in it doesn't, like a picture re-rolled: [the message's hash](#the-window-record) sets it aside. A window the record lost is read again too, as an older settings file saved by another tab can do.

Then the new events replace the old ones of that window. Without that, the window would hold 2 versions of the same moment. An old event counts as the window's when it shares a message with the new read under either of the message's hashes, so events an earlier version wrote get replaced too.

<details>
<summary>Technical detail</summary>

The events replaced are the stored events of the same window, the same first and last message, that share at least 1 message with the new read and were written before it ([eventbase-window-replacement-core.js](../../src/features/eventbase/eventbase-window-replacement-core.js)).

1. **When.** `createWindowReplacement` in `eventbase-store.js` removes them after each batch is stored. At the end of the run, the StoryArc links that went to them point at the window's first new event.
2. **What it reads.** The collection, once per run, and only when a window can hold earlier events: one before the tip, any window when no tip is known, or any run that reads more than 1 window. A run that reads only the window after the newest, as an ordinary turn does, reads nothing more.
3. **Which window is the same.** A run numbers its windows from the chat's first message: the greeting alone, then full windows from message 1 on ([Where the windows start](#where-the-windows-start)). Auto-sync's start at the turn its start marker is in (`autoSyncReadStart`), whatever window size stamped it. A run from a later message (`startFromMessage` in `runEventBaseIngestion`) keeps the chat's numbering and starts at the window that holds the message. So a window has the same first and last message in every run that numbers it the same way, and the tip and StoryArc's message numbers count from the chat's start.
4. **How messages are counted.** Every run counts the chat's messages the same way, in story order (`storyMessages` in [src/shared/chat-messages.js](../../src/shared/chat-messages.js)): the messages with text, and a summary a message source answers for, as the messages it stands for. So a summarizer that registered one moves no number when it replaces messages or puts them back. At a size above 2, an auto-sync window counted from its marker can have another first and last message than a Vectorize window of that size, as a window at another size has.
5. **What stays.** A window whose new read found no events keeps its earlier ones. A window at another size has another first and last message, and so does every window VectFox 4.1.34 or earlier read, as those counted from the greeting (`[0-1]`, `[2-3]`): one whose messages were all read isn't read at all, and one holding messages read and unread leaves the read messages' events in both windows. So reading a stretch again there keeps the earlier events beside the new ones. Start over reads the whole chat in the current windows. An event of other messages stored under the window's number stays when it shares no message with the new read, as a message deleted or added earlier in the chat can leave them. That check is loose: a message repeated word for word has the same hash wherever it sits.

</details>

## Where the windows start

A chat opens with the character's greeting, and after that you and the AI take turns. So the greeting is a window of its own, and the next window starts at your first message. At 2 messages a window, that's your message with its reply, every time: what you did, and what came of it, in 1 read. Count the greeting into the first pair instead, and every window holds a reply with your NEXT message, so a cause and its result land in 2 different reads.

It's like the title page of a book. It gets its own page, and chapter 1 starts on the next.

<details>
<summary>Technical detail</summary>

`chatWindowsOf` in [eventbase-window-grid-core.js](../../src/features/eventbase/eventbase-window-grid-core.js) builds them, and every run and count uses it. With messages counted from 0: `[0]`, then `[1-2]`, `[3-4]` at size 2, or `[1-4]`, `[5-8]` at size 4.

- **The greeting is read right away**, without waiting for a full window. Vectorize Content on a chat with only its greeting reads it, and auto-sync reads it once you've answered it, as it can be swiped until then.
- **The first message always counts as the greeting**, whoever wrote it. A chat that opens with your message reads that 1 alone.
- **2 messages in a row from the same side shift the pairs** from there on, until another such pair shifts them back. The windows go by message numbers, so a window keeps its first and last message from run to run.
- **An odd window size, or an overlap,** can't hold whole turns every time. The greeting still gets its own window.

</details>

## Where auto-sync starts

The window record skips a window, of any size, once every message in it was read. But a window that holds both read and unread messages is read whole. So after `[1-2]` was read at window size 2, auto-sync at size 4 would read `[1-4]`, messages 1 and 2 a second time.

The start marker catches that. It's where auto-sync was turned on, and auto-sync's windows start at the turn that message is in. So whatever window size stamped the marker, auto-sync never skips a message after it, and reads again at most the 1 before it.

The marker also keeps auto-sync away from an old gap. Messages left unread before it, like the ones Keep up from here skipped, stay unread until you read them yourself, with Catch up or Sync chat.

The marker mostly stays where you turned auto-sync on, and only 3 things move it. A new **Auto-sync window** size moves it on to the first message still unread, and never back, so what you skipped stays skipped. Swipe or edit the message right before it, before auto-sync has read on, and it moves back 1, so the new version gets read. And when the chat gets shorter, like after you delete messages, it comes back with the chat's end.

Like starting a fresh page in your notebook where you turned auto-sync on. Everything before that page is already written up, by whatever means.

<details>
<summary>The functions</summary>

They're in [eventbase-store.js](../../src/features/eventbase/eventbase-store.js), and the marker is the pointer's `autoSyncStartMarker`:

| Function | What it does |
| --- | --- |
| `stampAutoSyncMarker(registryKey, settings, { floor })` | Puts the marker in place, with the chat's collection in use. That's `max(source_window_end) + 1`, or `floor`, a message's place, when that's further. With no event stored, or when they can't be listed, it's the floor. `floor: 'chatLength'` puts it at the chat's length whatever the events. The chat's length counts its messages with text in story order, as a run does. Only the switch calls it, as it turns auto-sync on, with the floor [`catchUpBeforeAutoSync` gives](#turning-auto-sync-on-far-behind) |
| `getAutoSyncMarker(registryKey)` | The marker as stamped. `undefined` when none is: chats from before auto-sync |
| `autoSyncReadStart(registryKey)` | The first message auto-sync reads, by which `runEventBaseIngestion` filters the window list. The marker, or the message before it when the marker is even, as that's a reply and its turn starts with your message. 0, the greeting, with no marker, and when auto-sync was turned on with only the greeting there |
| `autoSyncTurnWindowsStart(registryKey, step)` | Where auto-sync's windows after the greeting's start counting: the place of that first turn among windows of the step, from 1 to `step`. The run's window list and quick exit, and the AutoSync page's status (`isChatFullyVectorized`), count from it, so 1 window starts at that turn |
| `clearAutoSyncMarker(registryKey)` | Called when auto-sync is turned off, so turning it on later works out a fresh marker |
| `moveAutoSyncMarkerForward(registryKey, settings)` | Called by the **Auto-sync window** box when it gets a new size while auto-sync is on, as turning Summarizer Injection on can do. It moves the marker on to the first unread message from `autoSyncReadStart` on, by the messages' hashes, and stores it. So the windows of the new size start after the messages read at the old one, with no unread message left before them, like the turn waiting to settle or one whose window failed. It never moves the marker back, and with nothing unread the marker stays |
| `moveAutoSyncMarkerBack(registryKey, messages, { windowSize, step, hashFn })` | Called by `runEventBaseIngestion` at the start of an auto-sync run, before its quick exit. It moves the marker back and stores it in 2 cases, both below: the message right before it changed since it was read, and the chat got shorter |

The windows come from `chatWindowsOf` in [eventbase-window-grid-core.js](../../src/features/eventbase/eventbase-window-grid-core.js), the greeting's and then full windows only (`start + windowSize <= boundary`), and the filter is in [eventbase-workflow.js](../../src/features/eventbase/eventbase-workflow.js):

```js
const turnWindowsStart = isAutoSync ? autoSyncTurnWindowsStart(registryKey, step) : FIRST_TURN_START;
let windows = chatWindowsOf({ messageCount: messages.length, windowSize, step, turnWindowsStart, boundary: commitBoundary })
    .map(({ start, end }) => ({ start, end, msgs: messages.slice(start, end + 1) }));
// ...
if (isAutoSync) {
    const readStart = autoSyncReadStart(registryKey);
    windows = windows.filter(w => w.start >= readStart);
}
```

- **Why `>=` and not `>`.** A window starts exactly at that turn, so `>` would skip it and leave a gap. TEST 015's phase 3 checks that edge.
- **Why the windows start at the marker's turn.** Counted from message 1, a marker can fall inside a window that starts before it, which the filter drops, so the messages between the marker and the next window would never be read. `max(source_window_end) + 1` from windows of another size, and the chat's length at Keep up from here, both land there.
- **Why an even marker moves back 1.** VectFox 4.1.34 and earlier counted the greeting into the first pair, so the markers those collections hold are even. Keep up from here, pressed between your message and its reply, leaves one too, and so does a swiped reply. Starting at your message reads the turn whole, for 1 message read twice.
- **Why a swipe moves the marker back.** Vectorize a chat up to its latest reply, turn auto-sync on, then swipe that reply. The marker is right after it, so auto-sync would never read the new version. The tip is at the marker too, and that says the reply was read, not skipped. So when a run finds it unread now, the marker goes back to it, and its turn is read again.
- **Where the marker goes when the chat gets shorter,** from deleted messages, or a summary no message source answers for. Left past the chat's end, it would keep auto-sync from reading anything until the chat grew past it again.
  - **The newest message is unread:** after the last message read, among the chat's last `windowSize + step - 1` messages, which is the most auto-sync leaves unread while it keeps up. So the turn it held back is read with the chat's new messages.
  - **The newest message is a reply that's read:** 1 auto-sync window back from the chat's end, when that whole window is read. That reply can still be swiped, and auto-sync skips a window that's read, for free, until a message in it changes.
  - **Anything else:** the chat's end.
- **A marker exactly at the new end** moves only when the newest message is read. When it's unread, the marker stays, as Keep up from here may have put it there.
- **Why the filter can drop the greeting.** With a later marker, message 0 isn't always the greeting: a summarizer with no message source puts its summary there, and auto-sync would read every new summary. The greeting itself was read by the first Vectorize, or skipped by you with Start from message or Keep up from here.
- **Why a manual run ignores the marker.** The filter applies only while `isAutoSync` is true. Vectorize Content's Catch up fills old gaps on purpose, like one Keep up from here left, and the window record keeps it from reading a window whose messages were all read. The marker is a safety for auto-sync, not a "never read this again" for everything.

What it makes safe:

1. You vectorize a chat at window size 2, with 3 messages. Windows `[0]` and `[1-2]` are read, and the last event has `source_window_end=2`.
2. You go on, and now the chat has 11 messages.
3. You change the window size to 4, then turn on auto-sync.
4. `stampAutoSyncMarker` reads the collection: `max(source_window_end)` is 2, so the marker is 3.
5. The next trigger builds windows at size 4 from message 3: `[3-6]`. `[7-10]` waits for your next message, as [the latest turn settles](#waiting-for-the-latest-turn-to-settle) first.
6. The filter keeps `[3-6]`, as 3 is at least 3. Messages 3 to 6 are read, and 0 to 2 aren't read again.
7. Without the marker, the windows would start at 1, and `[1-4]` would read messages 1 and 2 a second time. Counted from 1 WITH the marker, the filter would drop `[1-4]`, and messages 3 and 4 would never be read.

</details>

## Turning auto-sync on far behind

Auto-sync reads every new message left unread, from the tip to now, on its next trigger. It doesn't start from now by default. For a big gap, that next trigger would be a surprise burst of LLM calls, so the switch asks first.

Older messages left unread before the tip never raise the question, as auto-sync skips them on purpose. But once it asks, it counts them too, so you can read them along with the new ones.

<details>
<summary>Technical detail</summary>

The switch's handler ([settings-panel.js](../../src/features/settings-panel/settings-panel.js), the `#VectFox_autosync_enabled` `input` event) hands the chat's status to `catchUpBeforeAutoSync` ([content-vectorizer.js](../../src/features/eventbase/content-vectorizer.js)). That gives the start marker's floor, or `null` to leave auto-sync off:

1. It counts the windows behind: `countWindowsBehind(commitBoundary, vectorizationTip, getAutoSyncWindowSize(settings))`, where `commitBoundary` is the chat's length less the messages held back to settle. Counting only up to it keeps what's left unread on purpose out of the backlog. Below `FAR_BEHIND_WINDOW_COUNT` (5), auto-sync turns on without asking, and reads the small gap on its next trigger.
2. At 5 or more, `unreadBeforeAutoSync` counts what each answer reads, by the same rules as [Sync chat](#what-sync-chat-reads). The calls are the collection's whole windows that hold at least 1 of those messages, plus auto-sync's own windows for the new messages after the last whole one. With a window overlap the run may make fewer, never more, as 1 window can read a message the next one holds too.
3. `choicePopup` asks (`catchUpQuestionOf`), and the catch-up reads what was picked, 1 window at a time, with the progress panel and no dialog.

| Unread | What it asks | Choices |
| --- | --- | --- |
| New only | The new messages and their calls | **Catch up now** reads from the first new message to the end, **Keep up from here** skips them |
| New and older | Both counts, the calls for the new ones, and the calls for both | **New messages only** reads from the first new one to the end, **Everything** from the first older one, **Keep up from here** skips both |

Where the marker goes, and when auto-sync stays off:

- **After a catch-up, and with no question at all,** the floor is the tip as you turned the switch, right after the last message read. A window read with no event in it leaves no `source_window_end`, so without the floor a chat gone quiet since Keep up from here would put the marker back before the gap, and auto-sync would read all of it. With no tip, the floor is 0, so a short chat nobody has read is read from its greeting on.
- **In a chat shorter than what was read,** like after you delete messages, the tip can't tell which ones are new. The floor is the commit boundary then, so auto-sync still leaves the gap alone.
- **Keep up from here** gives `{ floor: 'chatLength' }`.
- **The marker goes in first, and only then is auto-sync on.** The stamp lists the collection, which takes a moment. A message that comes in that moment would start a run with no marker, and that run would read every message you skipped. It works the other way round too: a run that's just starting when you turn auto-sync off finds its marker gone, and reads nothing.
- **A catch-up that's stopped or fails** still turns auto-sync on, which reads the rest on its next trigger.
- **Cancel and Escape** leave auto-sync off. So do 2 failures, each with a toast: the collection's events can't be read, so the count can't be made, and the question itself fails.

The catch-up reads at the collection's window size (`getCollectionWindowSize`), while auto-sync reads at `getAutoSyncWindowSize`. That's safe, because the marker and the tip go by message numbers, and the window record keeps auto-sync from reading a window, of any size, whose messages were all read.

A catch-up can take minutes, and you may open another chat meanwhile. The collection is put in use in the chat the switch was turned on in, not in the one open at the end.

`tests/autosync-switch-catch-up.test.js` drives the switch, the catch-up and the auto-sync after it together. TEST 016's phase 5 checks the `'chatLength'` floor.

</details>

## What Sync chat reads

A manual run reads every old gap on purpose, like the messages Keep up from here skipped. So Sync chat counts what its run would read before it asks, and tells the new messages from the older ones. You never say yes to 10 messages and pay for 800.

<details>
<summary>Technical detail</summary>

`syncOpenChat` ([content-vectorizer.js](../../src/features/eventbase/content-vectorizer.js)) counts through `unreadToSync`. The auto-sync switch's question counts through the same `unreadOfOpenChat` under it, and `/vf-vectorize` counts its stretch through the same `unreadPositionsOf`:

1. `loadEventWindowsBeforeRead` loads the windows the events show, the way a run does. If they can't be read and the record was trimmed to them, a toast says so and nothing is asked, since the count would call the whole chat unread.
2. `unreadMessagePositions` gives the messages no read window holds, of any size. For a collection with no window known at all, like one imported without its pointer, the messages before the tip count as read, as the run takes them (`shouldUseTipFallback`).
3. Only messages in a whole window count, as the run reads no others.
4. `splitUnreadMessages` calls a message new from `newMessagesStartOf` on: the tip, or the start marker when that's further. The auto-sync switch goes by the tip alone, as it's about to place the marker. Both go by message numbers, so a new "Continue." with the words of an old one moves neither. The turn that hasn't settled is always new, even when a manual run read it and you swiped it since. A tip or a marker past the chat's end says nothing, so with neither, everything counts as new.

| Unread | What it asks | What Sync reads |
| --- | --- | --- |
| New only | The count, **Sync** or Cancel | From the first new message to the end |
| New and older | Both counts, **New messages only**, **Everything** or Cancel | From the first new one, or from the first older one, to the end |
| Older only | The count, **Sync** or Cancel, opening on Cancel | From the first older one to the last older one |
| None | Nothing. It says the chat is up to date | Nothing |

On a chat the AutoSync page calls up to date, the newest messages wait for the chat to go on, so only the older ones are asked about.

</details>

## Waiting for the latest turn to settle

Auto-sync fires on a swipe too. Without a wait, every swipe of the latest reply would change its text, so its window's fingerprint, so it would be read again, leaving the events of every reply you threw away.

So auto-sync doesn't read the latest turn while it can still be swiped. It reads the whole turn once you send your next message. A swipe is a draft, and auto-sync files a letter only once it's sent.

<details>
<summary>Technical detail</summary>

The Summarizer makes it worse without the wait, as it sets the window to 1 turn and turns auto-sync on. 1 function says where the committed part ends:

```js
// src/features/eventbase/eventbase-workflow.js
getCommitBoundary(messages, settings)
//  settings.eventbase_autosync_settle_lag === false ? messages.length
//  : the newest message is yours ? messages.length - 1           // holds back that message
//  : max(0, messages.length - getAutoSyncWindowSize(settings))   // holds back 1 auto-sync window
```

- **Your message settles the turn before it.** While a reply is the newest message, 1 auto-sync window is held back. Once you send, only your new message is, so the turn before it is read whole while the reply to it is on its way, and Ghosting can take it out of that very prompt.
- On an auto-sync run (`isAutoSync === true`), `runEventBaseIngestion` cuts its window list AND its quick exit to `messages.slice(0, commitBoundary)`. A manual Vectorize Content or catch-up ignores the wait and covers the whole chat.
- **A reply read by hand, then swiped.** The manual run read the version you had. Auto-sync reads that turn again, in its new words, once your next message settles it ([Where auto-sync starts](#where-auto-sync-starts)), and the old version's events go or stay as for [any window read again](#when-a-window-is-read-again).
- `getChatAutoSyncStatus` checks `isChatFullyVectorized` against the same committed part, so "up to date" means every committed window is read, not the turn still settling. Otherwise the turn left unread on purpose would keep the status on Behind forever.
- The swipes you don't keep only ever live on that last turn, past the boundary, so they never reach the window list, and a thrown-away reply leaves 0 embeddings. When you send the next turn, the one before falls inside the boundary and is read exactly once.
- **It's on by default, and costs nothing in practice.** The turn held back is always the newest message, so it's always in SillyTavern's own context, and a search never needs it. A chat whose end was already read shows no gap, as the tip only grows. The design is in `InternalProject/Vectfox/plans/executed/autosync-settle-lag.md`.
- **On the page**, a chat up to date but with 1 turn unread adds `· the latest turn waits to settle` to its counts, so green with a 1-turn gap reads as meant, not as a backlog. The count of windows behind, when the switch is turned on, stops at `status.commitBoundary`, so the turn held back isn't counted as backlog.
- **The 1 thing it means:** the last turn of a chat that's never continued is never read by auto-sync, as nothing comes after it. It's in the live context anyway, and a manual Vectorize Content reads it if you ever want it.

</details>

## The 3 layers together

| Layer | Function | Catches | When |
| --- | --- | --- | --- |
| 1 | `isLastWindowExtracted`, `isWindowAlreadyExtracted` (the window record) | Reading a window again, or one of any size whose messages were all read | Always |
| 2 | `autoSyncReadStart`, `autoSyncTurnWindowsStart` and `windows.filter(w => w.start >= readStart)` | Reading a window that starts before where auto-sync was turned on, which may hold messages read at another size, and skipping the messages after the marker | Auto-sync runs |
| 3 | `getCommitBoundary`, the wait for the latest turn | Embedding the swipes and regenerates of the turn still open | Auto-sync runs, on by default |

The tests:

- TEST 014 in `tests/Eventbase-test.spec.js`, the window record.
- TEST 015 in the same file, the marker as pure functions: a fresh collection gives `undefined`, a stamp reads back through the getter, the `>= readStart` filter drops the windows before the marker's turn and keeps those from it on, a marker on a reply reads from the message before it, and `clearAutoSyncMarker` removes it cleanly. `tests/eventbase-autosync-marker.test.js` covers the windows built from the marker, its floor, its moves at a new window size and at a swiped reply, the greeting, and a collection VectFox 4.1.34 or earlier read. `tests/eventbase-shorter-chat.test.js` covers its move in a chat that got shorter. `tests/autosync-switch-catch-up.test.js` covers the switch that stamps it, and what auto-sync reads from then on, after a new window size and a swipe too.
- `tests/eventbase-settle-lag.test.js`, the boundary's math, which runs in CI, and TEST 023 in the spec: a swipe on the open turn is never read, and the kept turn is read once a newer message comes.
- `tests/eventbase-progress.test.js` for the pointer itself, `tests/eventbase-window-resend.test.js` for failed windows, `tests/eventbase-window-replacement.test.js` for windows read again, and `tests/eventbase-start-from-message.test.js` for a run from a later message.

## The count on the page

The start marker says where auto-sync starts, not how far it got, so it doesn't move as auto-sync reads. That's why it can't be the "vectorized: N messages" count on the AutoSync page. That count is the tip: 1 past the last message any window read covers, which grows with every window.

<details>
<summary>Technical detail</summary>

The tip is `max(source_window_end) + 1` for the collection. `setVectorizationTip` keeps it in memory and writes it into the pointer's `vectorizationTip`, on any backend, and `getVectorizationTip` warms the memory from the pointer after a reload. When neither has a value, as after deleting the collection or importing a file with no pointer, `ensureVectorizationTip` asks the backend through `listChunks`, which works on Qdrant and on Standard with the plugin. On Standard without the plugin it gives `null`, since SillyTavern's own route returns hashes with no metadata, and the page shows the marker instead until the next run sets the tip.

A saved tip can also be older than its collection. SillyTavern saves the whole settings file from whichever tab saves last, so a tab left open, or a backup put back, brings back an old one. So when `getChatAutoSyncStatus` has a known tip at least `FAR_BEHIND_WINDOW_COUNT` windows behind the sync boundary, it reads it against the backend, once per collection per page load. That's the same line at which turning auto-sync on asks before catching up.

- A higher reach raises the tip and keeps the window record. A window read once stays read however old the record is, and for a window with no event the record is the only thing that says so. Without it, Ghosting would leave those messages in every prompt, and auto-sync would pay to read them again from its start marker on.
- A yellow toast says the saved position went back, and to close or reload the other tabs. Only old settings put back can do that, since a tip never goes down on its own, and the rest of the settings went back with it. A branch can't: it has no collection until it's vectorized, and a tip past a shorter chat's end is `vectorization-ahead`, not behind.
- The check only ever raises. Windows with no events leave nothing in the backend, so it can prove a tip too low, never too high.
- It keeps the tip when the events at the collection's end are older than events below the tip, because that's a Vectorize stopped partway, and Resume has to carry on from there.

| Function | File | Notes |
| --- | --- | --- |
| `getVectorizationTip(registryKey)` | [eventbase-store.js](../../src/features/eventbase/eventbase-store.js) | Gives the tip in memory, else the pointer's, warming the memory, else `undefined`, and the page shows `markerValue` then |
| `setVectorizationTip(registryKey, tip)` | eventbase-store.js | Keeps the larger of the 2, in memory and in the pointer, so a late call can't move it back. `runEventBaseIngestion` calls it after every window read, with `win.end + 1` |
| `clearVectorizationTip(registryKey)` | eventbase-store.js | Clears the tip in memory and the pointer's. `clearExtractionCaches` calls it with the window record |
| `ensureVectorizationTip(registryKey, settings, syncProgress?)` | eventbase-store.js | Gives the known tip at once, unless `syncProgress` (`{ commitBoundary, windowSize }`) shows it far behind, which checks it as above. With no known tip, it reads the collection's events on the backend in use, keeps the result in memory only, and gives it. `null` when the collection has no events, which isn't kept, so the next call reads again. Called by `getChatAutoSyncStatus`, which passes `syncProgress`, and by the run's fast-forward, which doesn't and skips a tip past the chat's end (`vectorization-ahead`, below) |
| `countWindowsBehind(commitBoundary, tip, windowSize)` | eventbase-store.js | The whole auto-sync windows between a tip and the sync boundary, for turning auto-sync on and the far-behind check |

</details>

## The window size a collection keeps

A collection keeps the window size it was first read with, and Catch up reads it at that size from then on. No run changes it afterwards, and nothing asks when the dialog's size differs, because the window record already keeps a run at another size from reading a message twice.

<details>
<summary>Technical detail</summary>

(§2.7 of `InternalProject/Vectfox/plans/executed/vectfox-multi-collection-per-chat.md`.) The pointer's `windowSize` is the Vectorize dialog's Window size at the chat's first read, at New collection and at Start over. Catch up reads the collection with it, and so do Resume, Sync chat and the auto-sync switch's catch-up. A collection that keeps none is read at the dialog's, which it then keeps. A chat file's Vectorize reads it from the start each time, so it sets its archive collection's to the dialog's on every run. Auto-sync reads at its own size (`getAutoSyncWindowSize`). The branch fork carries the parent collection's over to the new one.

| Function | File | Notes |
| --- | --- | --- |
| `getCollectionWindowSize(registryKey)` | [eventbase-store.js](../../src/features/eventbase/eventbase-store.js) | Reads the pointer's `windowSize`, `undefined` when none is kept |
| `setCollectionWindowSize(registryKey, windowSize)` | eventbase-store.js | Set by Vectorize Content at a chat's first read, on a collection that keeps none and on each Vectorize of a chat file, by New collection (`startNewChatCollection`), by Start over (`emptyEventBaseCollection`), and by the fork |

</details>

## What starts a run

2 things run on their own as you chat. `runAutoSync` runs auto-sync after a message. `runEventBaseReplyStep` runs before each reply, for the memory that goes into it. Searching never starts a read. Ghosting does: your message settles the turn before it, which auto-sync held back, so with Ghosting on the reply runs auto-sync beside its search and waits for it before Summarizer Injection, at most the **Retrieval timeout**. Then the turn's events are in the recap, and Ghosting can take the turn out. Both go through `runAutoSync`, 1 run at a time, so the chat is never read twice at once.

<details>
<summary>Technical detail</summary>

| Function | File | What it does |
| --- | --- | --- |
| `runAutoSync(settings, triggerEvent, { run })` | [eventbase-chat-sync.js](../../src/features/eventbase/eventbase-chat-sync.js) | Auto-sync, 1 run at a time: a call while a run goes on joins that run, else it starts one with the private `synchronizeChat`. A run before a reply whose time is up isn't joined, as it only finishes its insert on its way: a new run starts once it ends, and reads what it left |
| `runAutoSyncBeforeReply(settings, timeLimitMs)` | eventbase-chat-sync.js | The reply step's auto-sync, with Ghosting on, in a timed run of its own, "Auto-sync", under `timeLimitMs`, the Retrieval timeout ([timed-run.js](../../src/shared/timed-run.js)). A run going on read the chat without the message just sent, so it waits while one goes on, then runs with no popup and the run, whose steps are each window's extraction call and each batch's insert. The reply waits no longer than the limit (`settleWithinRun`). At the limit or a failed step, the run ends: its calls are cancelled, an insert on its way finishes with its window record, nothing more starts, and the messages it didn't read stay in that prompt. It says why in a yellow toast, once a chat until a run before a reply finishes in time, with every step's time in the console (`tellStopBeforeReply`). A fault outside its steps is logged, and the reply goes on |
| `synchronizeChat(settings, triggerEvent, run)` | eventbase-chat-sync.js | Auto-sync's coordinator. It goes by the collection in use ONLY: `collectionInUse(settings, { chatUUID, chatId })`, then its `isAutoSyncOn`, never a switch left on in another of the chat's collections. With none in use it writes nothing, and while one of the chat's collections has auto-sync on, it says so in red for each message (`showNoCollectionInUse`). Then it calls `runEventBaseIngestion` with `isAutoSync: true`, `collectionIdOverride` set to the collection in use's `collectionId`, `windowSizeOverride: getAutoSyncWindowSize(settings)` and `windowOverlapOverride: 0`, as auto-sync reads its own windows, its turns × 2 with no overlap. The collection override matters: it pins the run to the collection in use, so a group chat doesn't make a new collection per speaker each turn. A model the provider no longer knows turns auto-sync off for the collection in use (`pauseCollectionAutoSync`), also when it ended a run before a reply, which `synchronizeChat` reads from the run's end; any other end of that run its caller tells. `runAutoSync` runs it on SillyTavern's events (`MESSAGE_SENT`, `MESSAGE_RECEIVED` and so on) in [src/index.js](../../src/index.js), which schedule nothing while the master switch is off, and it checks the master switch itself (`isVectFoxEnabled`, [feature-gate.js](../../src/shared/feature-gate.js)) in case it went off during the debounce. `triggerEvent` keeps the popup quiet on `MESSAGE_SENT` and before a reply, during a generation |
| `runEventBaseReplyStep(chat, settings, type)` | [eventbase-reply.js](../../src/features/eventbase/eventbase-reply.js) | The reply step, which SillyTavern's generation interceptor `vectfox_rearrangeChat` in [src/index.js](../../src/index.js) runs before the prompt is built (the manifest's `generate_interceptor`), beside LoreBase's pick. It runs the EventBase search, Summarizer Injection and ghosting, all 3 on the collection in use it asks `collectionInUse` for once, and says once, in red, when the chat has collections and none in use |

More on the reply step:

- Every generation first empties the EventBase and Summarizer blocks (`clearInterceptorPrompts`), so a turn that puts in nothing never sends last turn's memory again.
- Then it returns early on a quiet prompt (`isQuietPrompt` in [src/shared/last-generation-core.js](../../src/shared/last-generation-core.js): a quiet generation that isn't quiet-to-loud, whose caller builds its own prompt, D4 of the public API plan), when the master switch is off (`isVectFoxEnabled`), when no chat is open, or when the chat is shorter than `min_chat_length`. A quiet-to-loud generation, shown as a reply, and an impersonation both run the step.
- With **Search memory on each reply** off (`should_search_eventbase_on_reply === false`), the reply has no search text, so it searches nothing and sends no memory block. Summarizer Injection and ghosting still run.
- With Ghosting on, it starts `runAutoSyncBeforeReply` before the search and waits for it after, at most the Retrieval timeout, as auto-sync's run ends there and tells its own end. Then it lists the windows the events show (`loadMessagesReadForGhosting`, once a page load) and takes which messages EventBase has read (`messagesReadForGhosting`), before Summarizer Injection builds the recap. Ghosting goes by what it took, so a window auto-sync finishes while the recap is built stays in that prompt, as its events may not be in the recap.
- When 10 or more unread messages older than the ones kept word for word stay in the prompt, `warnOfUnreadMessagesKept` ([ghosting-unread-warning.js](../../src/features/eventbase/ghosting-unread-warning.js)) says so in a yellow toast, once per collection per page load, and names their message IDs in the console. It says it again if the count drops below 10 and climbs back.
- SillyTavern passes the interceptor only the type, so `followGenerations` ([src/shared/last-generation.js](../../src/shared/last-generation.js)) keeps what `GENERATION_AFTER_COMMANDS` said of the last generation, for this step and LoreBase's pick.
- The Query Tester runs the search outside this step, through `previewEventBaseRetrieval` with its `testMessage`, so it skips the master switch and debugging still works. It has a reply search's time limit.

</details>

## The auto-sync status

The AutoSync page shows, for the chat open now, whether auto-sync is on and whether it's behind. The collection's auto-sync switch is saved in its record, under the registry key, and everything that reads or writes it has to use that key.

That's the 1 rule here. The switch is read in 1 place, `describeChatCollections` in `eventbase-chat-collections.js`, which hands it on as `collectionInUse`'s `isAutoSyncOn` to the UI mirror (`refreshAutoSyncCheckbox`), the status (`getChatAutoSyncStatus`) and the engine that fires the read (`synchronizeChat`). It's written by the switch's handler, by `pauseCollectionAutoSync`, and by an import, which turns it off. All of them use `backend:id`, from `buildRegistryKey(collectionId, settings)` or `entry.registryKey`. One that wrote under the bare ID would write another record, which nothing reads: the switch would look saved, and still the popup would never fire and nothing would be read.

<details>
<summary>The states</summary>

`async getChatAutoSyncStatus(settings, { shouldProbeBackend = true })` in `src/features/eventbase/eventbase-workflow.js` reads the pointer of the chat's collection in use (`collectionInUse`), and makes 2 kinds of backend call:

- **The events' listing**, `loadEventWindows`, every time. A listing that succeeds with its payload is kept for the page load. One that fails or comes back without payload isn't, so the next status lists again.
- **The tip's probe**, `ensureVectorizationTip`, when no tip is known or the known one is far behind.

`shouldProbeBackend: false` skips both, and `refreshAutoSyncCheckbox` and `/vf-status` pass it while the master switch is off. The status then reads the record, the windows an earlier listing of this page load kept, and the tip in memory. After a reload with VectFox off, that can read behind for a chat that's up to date, which is why the page and `/vf-status` say paused instead.

It gives 1 of:

```
{ state: 'no-chat' }
{ state: 'no-collection' }
{ state: 'none-locked', collections, noneInUseText }
{ state: 'vectorization-ahead', collectionId, registryKey, collectionName, isAutoSyncOn, chatMessageCount, commitBoundary, unfinishedWindowCount, markerValue?, vectorizationTip, readMessageCount }
{ state: 'partial',             collectionId, registryKey, collectionName, isAutoSyncOn, chatMessageCount, commitBoundary, unfinishedWindowCount, markerValue?, vectorizationTip?, readMessageCount }
{ state: 'fully-vectorized',    collectionId, registryKey, collectionName, isAutoSyncOn, chatMessageCount, commitBoundary, unfinishedWindowCount: 0, markerValue?, vectorizationTip?, readMessageCount }
```

`readMessageCount` is the tip when one is known, else the marker, else `null`.

- **Which collection.** It asks `collectionInUse(settings, { chatUUID, chatId })`, the route every reader and writer asks. With none in use, the state is `none-locked`, with the chat's own collections and the route's words for why (`noneInUseText`), for a chat that has some on this backend, else `no-collection`. It walks no UUIDs of its own. A chat whose ONLY EventBase collection is a foreign one locked in reports `no-collection`. In both states, turning the switch on offers to copy another chat's events when they match this chat ([Copying another chat's events](#copying-another-chats-events)).
- **Up to date** is `isChatFullyVectorized(messages, settings, registryKey)`: the last possible window for the message count is read, on the collection's `extractedWindows` or among the windows its events show, and no window of that size is in its `unfinishedWindows`. The status loads the events first (`loadEventWindows`, once a page load, never while VectFox is off), and the check itself is a Set lookup.
- **`vectorizationTip`** is [the tip](#the-count-on-the-page). The status prefers it to `markerValue` for its count, since the marker doesn't move as auto-sync reads.
- **`vectorization-ahead`** is a tip past the chat's message count: the events were read on a longer chat. Messages were deleted after vectorizing, a summarizer with no message source replaced some with a summary, or the user locked a collection read from a longer copy of the chat. The tip then counts nothing in this chat, so nothing trusts it. The run's fast-forward checks each window against the window record instead of taking every window below the tip as read, and Sync chat counts what the record doesn't hold as one number, with no older messages told apart. Ghosting never goes by the tip: on every turn it takes out each older message the window record or the windows the events show hold, by the message's hash, and leaves any other where it is (`applyGhosting` in [summarizer-injection.js](../../src/features/eventbase/summarizer-injection.js)), so a Regenerate or a deleted reply changes nothing for the messages still there. Auto-sync carries on with the chat's new messages, as its run first moves the marker back (`moveAutoSyncMarkerBack`, [Where auto-sync starts](#where-auto-sync-starts)), so the turn it held back is read with them. The page says what happened, so a collection locked by mistake still shows. A summary that leaves the tip inside the chat, or one the chat grows back over before the next auto-sync run, isn't caught here. A summarizer that registers a message source never shortens the chat for EventBase, as each of its summaries reads as the messages it stands for (`chat.registerMessageSource`, Message sources in [public-api.md](../developers/public-api.md)).

</details>

<details>
<summary>When the page is drawn again, and what it shows</summary>

`refreshAutoSyncCheckbox(settings)` runs on:

- a click on the AutoSync tab,
- `CHAT_CHANGED`,
- the first load,
- `vectfox:collections-updated`,
- `vectfox:eventbase-synced`, after a run ends,
- the master switch: off shows the paused status, on comes after the network start-up runs again.

Each refresh also draws **Collection in use here** at the top of the Auto-sync card (`autoSyncCollectionMarkup`, on the in-use switcher): the chat's own collections, the one in use picked as the route gives it (`getChatAutoSyncStatus`'s registry key), "None in use here" while none is, several locked to the chat included, so each one can be picked, then New collection. A chat with no collection gets nothing. A choice puts it in use through `useChatCollection` and draws the page again (`bindCollectionInUse` in `autosync-collection-in-use.js`). New collection opens Vectorize Content on New collection and puts nothing in use. Opening a chat with collections and none in use says nothing: auto-sync says so in red for each message it doesn't write, while one of the chat's collections has it on. Opening a branch with no collection of its own, while its parent uses auto-sync, shows a yellow toast ([Branches and checkpoints](#branches-and-checkpoints)).

While the master switch is off, `refreshAutoSyncCheckbox` passes `shouldProbeBackend: false`, so nothing calls the backend: no listing, no probe. Every state with a collection shows the paused status then, and the counts leave out that the latest turn waits to settle. It still runs on a chat change, so the switch matches the chat, as the Summarizer Injection switch reads it.

`autoSyncStatusMarkup` in [autosync-page-markup.js](../../src/features/settings-panel/autosync-page-markup.js) builds each status from the states:

| State | Auto-sync switch saved | Lock | Switch shows | Tone | Status |
| --- | --- | --- | --- | --- | --- |
| `no-chat` | | | off | warning | "No chat open." |
| `no-collection` | | | off | warning | "Not vectorized yet. Turning auto-sync on starts it." |
| `no-collection`, a branch or a checkpoint | | | off | warning | "This chat is a branch of "*parent*", a new story to VectFox. It isn't vectorized yet, so auto-sync doesn't run here. Turning auto-sync on starts it." ([Branches and checkpoints](#branches-and-checkpoints)) |
| `none-locked` | | none of the chat's in use | off | warning | The route's words (`noneInUseText`), like "No collection is in use in this chat, so EventBase reads and writes nothing here. Choose one above." |
| `no-collection` or `none-locked`, another chat's collection locked here | | that one | off | warning | The state's words, with ""*its name*" is locked here, but it was made from another chat. Replies read it, and auto-sync can't write to it." (`otherChatsCollectionsText`), and what turning auto-sync on does |
| a collection, master switch off | any | any | on if saved and locked | plain | "Paused while VectFox is off." and the counts |
| a collection | off, or no lock | | off | plain | "Off for this chat." and the counts |
| `vectorization-ahead` | on | locked | on | warning | "This chat is shorter than what EventBase read.", the counts, what happened, and what auto-sync, ghosting and Sync chat do now |
| `partial`, with failed windows | on | locked | on | warning | "N windows failed and hold no events. Resume in Vectorize Content sends them again." and the counts |
| `partial` | on | locked | on | warning | "Behind. The next auto-sync catches up." and the counts |
| `fully-vectorized` | on | locked | on | success | "Up to date." and the counts |

The counts line reads `Chat: N messages · vectorized: M messages` when the chat's count is known, the second part when the tip or the marker is, and `Chat: N messages · read: M messages` on `vectorization-ahead`. An up-to-date chat whose newest turn is waiting to settle adds `· the latest turn waits to settle`.

</details>

## The switch

Turning **Auto-sync this chat** on finds the collection first. With none of the chat's own in use, it offers to copy another chat's events when they match this chat, then asks which collection to use. It also asks about the gap when the chat is [far behind](#turning-auto-sync-on-far-behind). Turning it off turns off auto-sync and nothing else. The collection's lock stays, because the lock is what the search reads, and turning off auto-sync must not make the chat forget its memory.

<details>
<summary>Technical detail</summary>

| Action | What happens |
| --- | --- |
| On, no chat | A warning toast, and the switch goes back off |
| On, `none-locked` or `no-collection`, with events of another chat to copy | A popup: **Copy events** runs `forkEventBaseFromSource`, reads the status again and goes on as partial or up to date. **Use another collection** (`none-locked`) or **Vectorize from scratch** (`no-collection`) goes on as below. Closing it, or a copy that fails, leaves the switch off. When another chat was opened meanwhile, auto-sync stays off in both, and a toast says so |
| On, `none-locked`, otherwise | `askWhichChatCollection`: the one chosen is put in use and the status read again, going on as below. Cancel leaves auto-sync off |
| On, `no-collection`, otherwise | An info toast, and Vectorize Content opens (`openContentVectorizer()`). Auto-sync turns on when that run ends |
| On, partial, up to date or `vectorization-ahead` | `catchUpBeforeAutoSync(status)`, which asks in a chat [far behind](#turning-auto-sync-on-far-behind) and can leave auto-sync off. Then the marker's stamp, and only after it `useChatCollection(registryKey, { chatId })` and `setCollectionAutoSync(registryKey, true)` |
| Off | `setCollectionAutoSync(registryKey, false)` and `clearAutoSyncMarker(registryKey)`, and nothing else. It does NOT remove the chat lock. The lock is a separate thing, what the search reads and what the user chose in the Database Browser, and unlocking is the Database Browser's job |

- Every path that leaves auto-sync off also turns Summarizer Injection off, as its newest events would go stale.
- `registryKey` here is `status.registryKey` from `getChatAutoSyncStatus`, the `backend:id` form, the same one this table, `refreshAutoSyncCheckbox`, `synchronizeChat` and `getChatAutoSyncStatus` all read.
- After a change, it sends `vectfox:collections-updated` and runs `refreshAutoSyncCheckbox` again, so the status updates.

</details>

## Branches and checkpoints

A branch or a checkpoint is a new chat file, holding a copy of the story up to the message it was made at. VectFox reads it as a new story: it gets a collection of its own, and it never writes into its parent's. It can't: after the split, the 2 chats' message numbers tell different stories, and events the branch wrote into the parent's collection would be wrong in the parent for good.

So a new branch has no memory, and auto-sync doesn't run in it, until it's vectorized. VectFox says so in 3 places: the AutoSync card, a yellow toast when the branch opens while its parent uses auto-sync, and a question before the first read.

Turning auto-sync on in the branch offers to copy the parent's events for the messages both share, instead of a full read ([Copying another chat's events](#copying-another-chats-events)).

<details>
<summary>Technical detail</summary>

From SillyTavern 1.19.0 on, each new branch and checkpoint gets its own `chat_metadata.integrity` (SillyTavern #5943) and a file name of its own, which VectFox keeps locks under. So `collectionInUse` finds none of its own, and nothing is locked to it. SillyTavern copies the parent's chat metadata into it, with `main_chat` naming the parent's file, which `branchParentChatId()` reads. On an older SillyTavern, a branch keeps its parent's `integrity`: the parent's collection is then the branch's own, with none in use there, and putting it in use makes both chats write into it.

**Saying so**, while the branch has no collection of its own on the backend in use:

- **The AutoSync card:** for `no-collection`, `refreshAutoSyncCheckbox` hands `autoSyncStatusMarkup` the parent's name (`branchOf`), and the status says the chat is a branch of it, a new story that isn't vectorized yet, so auto-sync doesn't run here. The switch shows off, as for any chat with no collection.
- **The toast:** on `CHAT_CHANGED`, with VectFox on, `noticeBranchWithoutCollection` shows a yellow toast when an EventBase collection locked to the parent chat has auto-sync on. Each time the branch opens, until it has a collection.
- **The first read:** `readFirstCollection` in [content-vectorizer.js](../../src/features/eventbase/content-vectorizer.js) asks first (`isNewStoryReadConfirmed`), naming the parent and the message the read starts from, with **Read as a new story** or Cancel. The question opens on Cancel (`isCostly`), as its yes pays for each window. Vectorize and Resume both go through it, and so do Sync chat, `/vf-sync` and `/vf-vectorize`, which open Vectorize Content for a chat with nothing stored.

A collection the user locks into the branch by hand stays locked, until its events are copied. Without reading events, the parent's own collection can't be told from one locked into both chats on purpose.

| Function | File | What it does |
| --- | --- | --- |
| `branchParentChatId()` | [eventbase-chat-collections.js](../../src/features/eventbase/eventbase-chat-collections.js) | The chat the open chat was branched from (`main_chat`), or null for a chat that is no branch |
| `noticeBranchWithoutCollection(settings)` | eventbase-chat-collections.js | The yellow toast on opening a branch with no collection of its own while its parent uses auto-sync |

</details>

## Copying another chat's events

Another chat's collection can hold the very messages you have here: a branch's parent, or a chat you exported and imported again. You can lock such a collection to this chat, and replies read it. But auto-sync can't write to it, as the 2 chats' message numbers would mix.

So turning auto-sync on compares its events with this chat, and offers to copy the ones that match into a collection of this chat's own. The vectors come along, so it makes no model call and no embedding. Then auto-sync goes on from there. Like photocopying the pages of a friend's notebook that tell your story too, then writing on in your own.

Each event is compared on its own. It remembers which messages it was made from, and it's copied when those messages stand together here, in the same order. So 1 message you edited or deleted leaves out only the events made from it. The later ones still come along, and their message numbers are set to this chat's.

<details>
<summary>Technical detail</summary>

**When:** the auto-sync switch is turned on while the chat has no collection of its own in use (`none-in-use`, `no-collection`, or `other-backend`). With several of its own locked, one of those is to be chosen, so nothing is looked for.

**Where from** (`findEventBaseForkSource`), all on the backend in use:

1. **Collections of other chats locked to this chat** (`sharedCollectionsLockedHere`).
2. **For a branch or a checkpoint with no collection of its own**, the current persona's collections of other chats that are locked to its parent chat (`main_chat`).

Each one's events are listed once, without their vectors, and the one with the most events that match is offered. A collection that can't be read, with none that matches, stops the switch with an error, so nobody pays for a full read of events that are there. When a branch's messages are held only by a collection that is neither in use in the parent chat nor locked here, nothing is copied: a red toast names it, and auto-sync stays off.

**What matches** (`matchCollectionToChat`), the 1 rule for both:

- **An event** matches when the messages of its window stand in this chat one after the other, in the same order, by their hashes (`source_message_hashes`), at whatever place. A window the split of a branch falls in doesn't, and neither does one with a message edited, deleted or added inside it since.
- **Its place here** (`placesOfEvents`) is where those messages stand. When the story repeats them, or the window is 1 message, like the greeting, that alone doesn't tell. Then it goes where the nearest window with a certain place before it moved to, else the nearest after it, else to its own number. If its messages stand at none of those, it's left out.
- **The same story** takes 1 event that matches and holds a message of the user's. Every chat with a character starts with the same greeting, so the greeting alone says nothing.
- **After a message deleted or added in the middle**, every later window stands at another place. Its copy takes that place's numbers (`toChunkOfChat`): `source_window_start` and `source_window_end`, `source_message_ids`, `timeline_sort_key` and the point's `index`. The original keeps its own.

**What a copy counts as read:** the windows of the events copied, and those windows of the source's record that no event shows, as they found nothing, and that this chat holds too. A window whose events exist but don't match counts as unread here, whatever the record says. Its events weren't copied, so its messages must stay readable. The question says how many messages that leaves unread, before the last event copied and after it. Auto-sync reads the later ones. The earlier ones it skips, and Sync chat reads them.

**The copy** (`forkEventBaseFromSource`) works out the matching events again from the listing with vectors, and writes them into the chat's first collection, or its next one (`nextChatCollection`) when it has some already. That collection is registered with `scope: 'chat'` and put in use here (`useChatCollection`). The source is unlocked from this chat, as a reply would read each copied event twice, and keeps its events and its other locks. The windows read, the tip, 1 past the last message a copied event holds here, the source's window size and its StoryArc names go with the copy. Turning auto-sync on then goes on as for any collection: the far-behind question, `stampAutoSyncMarker`, `setCollectionAutoSync`.

A failure or a stop during the copy deletes the new collection whole, its registry entry too (`deleteCollection`). The copy refuses when vectors are missing, or when the events were embedded with another provider or model.

| Function | File | What it does |
| --- | --- | --- |
| `findEventBaseForkSource(settings)` | [eventbase-fork.js](../../src/features/eventbase/eventbase-fork.js) | `{ source, problem }`: the collection to copy from, with its counts, or none, with why when another chat's collection holds a branch's messages but may not be copied from |
| `forkEventBaseFromSource(settings, source)` | eventbase-fork.js | The copy and putting it in use, with the progress panel |
| `matchCollectionToChat`, `hasWindowsOfStory`, `copyEventsQuestionOf` | [eventbase-fork-core.js](../../src/features/eventbase/eventbase-fork-core.js) | The pure rules: which events and windows are this chat's, and the question's words |
| `hashSourceMessage(message)`, `sourceMessageHashes(message)` | [eventbase-message-hash.js](../../src/features/eventbase/eventbase-message-hash.js) | The message hash written into `source_message_hashes` and window fingerprints, of the message's words; and with it the hash of its whole text that earlier versions wrote, which this matching and every read check accept |
| `fetchPortableChunks`, `insertChunksWithVectors` | [collection-export.js](../../src/features/collections/collection-export.js) | The export's read and the import's write, which the copy shares |

</details>

## Manual and automatic paths

The UI that mirrors a lock or the auto-sync switch is set 2 ways, and only the user's own actions may change a lock. A refresh only shows what's saved. Otherwise opening the AutoSync page could remove a lock, as a side effect of drawing it.

The auto-sync switch's handler listens on the `input` event, so setting `prop()` never reaches it.

| Trigger | Fires the switch's handler | Changes a lock |
| --- | --- | --- |
| The user turns the auto-sync switch | Yes, the browser's `input` event | Yes, the handler puts the collection in use |
| The user moves the lock switch in Collection Settings | No, it has its own, through Save | Yes, `writeLockHere` |
| `refreshAutoSyncCheckbox` | No, it sets `prop()` directly | No, it only mirrors |
| Collection Settings after Manage locks | No, the switch is set directly | No, it reads again the locks Manage locks set |

So a refresh or an auto-sync path must never fire the handler. The 1 exception is on purpose, and it finishes what the user started: turning auto-sync on in a chat with no collection sends them to Vectorize Content, and when that run ends, the `vectfox:eventbase-synced` listener sets the switch and fires `input` (`.prop('checked', true).trigger('input')`), so the enable goes on as if they'd just turned it on.

## Custom events

| Event | Sent by | Heard by |
| --- | --- | --- |
| `vectfox:collections-updated` | `useChatCollection` when a lock changed, Collection in use here, `editCollectionSettings` on a save or a lock change, the auto-sync switch, `followChatRenameOfCollections` once it moved locks, `pauseCollectionAutoSync`, and the Database Browser's import, StoryArc links import and delete, Compact collection, delete and bulk delete | `refreshAutoSyncCheckbox`, `followCollectionInUse`, and the StoryArc page's links line while it shows |
| `vectfox:eventbase-synced` | `runEventBaseIngestion` at the end of a run | A listener that first finishes an enable the user started before Vectorize Content ([Manual and automatic paths](#manual-and-automatic-paths)), and otherwise runs `refreshAutoSyncCheckbox` |

SillyTavern's `CHAT_CHANGED` runs the same refresh.

These DOM events are VectFox's own signals between its pages. What other extensions hear are the public API's `vectfox_*` events on SillyTavern's `eventSource` ([public-api.md](../developers/public-api.md)). EventBase tells them through the listeners `src/index.js` sets (`eventbase-announcements.js`): each end of a run, finished, stopped or failed (`endRun` in `eventbase-workflow.js`), each removal with its event IDs, and the collection in use whenever `followCollectionInUse` sees it change.

## Key files

| File | What's in it |
| --- | --- |
| `src/features/eventbase/eventbase-store.js` | The pointer (`readEventBaseProgress`, `writeEventBaseProgress`), the window record (`markWindowExtracted`, `markWindowUnfinished`, `getUnfinishedWindowFingerprints`, `forgetUnfinishedWindowsNotInChat`, `isWindowAlreadyExtracted`, `isLastWindowExtracted`, `clearWindowCache`, `loadEventWindows`, `keepWindowsOfRemovedEvents`, and the private `_extractedWindowSets` and `_eventWindowsByRegistryKey`), the marker, the tip and the window size |
| `src/features/eventbase/eventbase-window-record-core.js` | `windowFingerprint`, the windows events show, whether a listing holds their payload, and what a record keeps once trimmed |
| `src/features/eventbase/eventbase-workflow.js` | `runEventBaseIngestion`, which calls `isLastWindowExtracted` first, `isWindowAlreadyExtracted` for each window, `markWindowExtracted` once a window is read, after its events are stored when it found any, and for each window below the tip in its fast-forward, and `markWindowUnfinished` for each that fails. `getCommitBoundary`, `getChatAutoSyncStatus` and `isChatFullyVectorized`, and it sends `vectfox:eventbase-synced` |
| `src/features/eventbase/eventbase-chat-sync.js` | `runAutoSync`, `runAutoSyncBeforeReply` and `synchronizeChat` |
| `src/features/eventbase/content-vectorizer.js`, `content-vectorizer-core.js` | Vectorize Content's runs, Sync chat (`syncOpenChat`), the auto-sync switch's question with its catch-up (`catchUpBeforeAutoSync`), and the count of unread messages both go by |
| `src/features/eventbase/eventbase-reply.js` | `runEventBaseReplyStep` |
| `src/features/eventbase/ghosting-unread-warning.js` | `warnOfUnreadMessagesKept`, the toast for old messages Ghosting left in the prompt unread |
| `src/features/eventbase/eventbase-fork.js`, `eventbase-fork-core.js` | Copying another chat's events, for a branch and for a collection locked in by hand |
| `src/features/settings-panel/settings-panel.js` | `refreshAutoSyncCheckbox`, the handlers of the auto-sync switch and the **Auto-sync window** box, and the event listeners |
| `src/features/settings-panel/autosync-page-markup.js` | The status's words (`autoSyncStatusMarkup`) |

## Things not to do

- Don't fire the auto-sync switch's `input` handler from a refresh or an auto-sync path, beside the 1 case above. Set `prop('checked', x)` and save the settings right there.
- Don't add backend calls to the checks behind a switch's state. `isCollectionActiveHere` reads memory only, and `getChatAutoSyncStatus` already makes 2, the events' listing and the tip's probe.
- Don't call `clearWindowCache` on a window size change, and don't stamp the marker again there, which could put it back before messages you skipped. `moveAutoSyncMarkerForward` moves it on.
- Don't write your own version of the window record's functions. They run inside the run's loop, and a copy breaks the record.

Basically, EventBase reads each message once: the window record says what it read, the marker says where auto-sync starts, and the wait keeps a swipe from ever being read.

[Collections, locks and routing](collection_helper.md) · [dev_helper](dev_helper.md) · [Back to the README](../../README.md)
