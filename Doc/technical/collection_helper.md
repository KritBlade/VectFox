# Collections, locks and routing

These are my notes on VectFox's collections, for whoever works on its code: how a collection is named and found, which backend a search goes to, how locks say where a collection is read, and which functions do all of that. How EventBase keeps track of what it has read is on [Auto-sync](auto-sync.md).

Read this before you touch collection code. It says what the code does now, and git has every older version.

## What's on this page

- [Call these functions, never your own](#call-these-functions-never-your-own)
- [The 2 forms of a collection's ID](#the-2-forms-of-a-collections-id)
- [Picking the backend](#picking-the-backend)
- [Listing collections](#listing-collections)
- [One collection's locks](#one-collections-locks)
- [The mistakes that look right](#the-mistakes-that-look-right)
- [The pause button](#the-pause-button)
- [What a reply searches](#what-a-reply-searches)
- [The embedding model](#the-embedding-model)
- [Which lock check to call](#which-lock-check-to-call)
- [Scope: chat or character](#scope-chat-or-character)
- [The Database Browser](#the-database-browser)
- [A chat's own collections, and the one in use](#a-chats-own-collections-and-the-one-in-use)
- [Key files](#key-files)
- [Things not to do](#things-not-to-do)

## Call these functions, never your own

Every silent wrong answer I've had with collections came from the same place: somebody wrote their own version of a helper inline instead of importing it. A lock lands under the wrong key, a search goes to the wrong backend, a persona's stamp doesn't match, and nothing throws. The UI just shows that nothing changed.

So these functions are the ONLY way new code lists collections, reads or changes a lock, builds a storage key, or picks a backend. They already handle the backend, which persona owns a collection, the superadmin, and the 2 forms of an ID.

| Function | File | Use it when |
| --- | --- | --- |
| `getCollectionListing(settings)` | [collection-loader.js](../../src/features/collections/collection-loader.js) | You go over every collection: drawing a list, finding matches, adding up a state |
| `collectionInUse(settings, { chatUUID?, chatId? })` | [eventbase-chat-collections.js](../../src/features/eventbase/eventbase-chat-collections.js) | You need THE EventBase collection a chat uses, to read or to write: its own collection locked to it on the backend in use, or why there is none. It's the one route every reader and writer asks (D18 of `InternalProject/Vectfox/plans/executed/vectfox-multi-collection-per-chat.md`, the multi-collection plan). Never find a chat's collection another way, never take `[0]` of a list, and never fall back to a collection that isn't locked |
| `sharedCollectionsLockedHere({ chatUUID?, chatId? })` | [eventbase-chat-collections.js](../../src/features/eventbase/eventbase-chat-collections.js) | You need the collections locked in to be read beside the chat's own: other chats' EventBase collections and chat files' archive collections, each with its pause. Never the chat's own, which is `collectionInUse`'s |
| `getCollectionLocks(key)`, `getCollectionCharacterLocks(key)` | [collection-metadata.js](../../src/features/collections/collection-metadata.js) | You need the chats or characters 1 collection is locked to: the lock dialog, a badge, a tooltip |
| `isCollectionActiveHere(key, { chatId, characterId })` | [collection-metadata.js](../../src/features/collections/collection-metadata.js) | You need to know whether 1 collection is active here, locked to the chat or character open now: a badge, a switch. It's the one check for it: the Active here pill, the lock switch and EventBase's choice of a chat's collection all ask it. EventBase's search checks the pause beside it, see [What a reply searches](#what-a-reply-searches) |
| `setCollectionLock`, `removeCollectionLock`, `clearCollectionLock`, `setCollectionCharacterLock`, `removeCollectionCharacterLock` | [collection-metadata.js](../../src/features/collections/collection-metadata.js) | You change 1 collection's locks, as the user's lock, unlock and clear do. Not to lock one of a chat's own EventBase collections to it: that's `useChatCollection` |
| `useChatCollection(registryKey)`, `lockCollectionToOpenChat(registryKey)` | [eventbase-chat-collections.js](../../src/features/eventbase/eventbase-chat-collections.js) | You lock one of a chat's own EventBase collections to it. It's put in use, and the chat's other own collections are unlocked there, on every backend and persona (`oneInUseLockChanges` in `src/shared/one-in-use-locks.js`). `lockCollectionToOpenChat` is the Database Browser's lock: an own collection goes through `useChatCollection`, another chat's or an archive is locked beside it |
| `buildRegistryKey(collectionId, settings)` | [collection-ids.js](../../src/shared/collection-ids.js) | You have a bare ID and need the registry key, `backend:id`, for any read or write of its record. Never build it by hand |
| `resolveBackendForCollection(input)` | [collection-ids.js](../../src/shared/collection-ids.js) | You have an ID, in either form, and need the backend for it, to search, delete or list. It gives `{ backend, collectionId }`, with the bare ID |

Code outside a feature imports them through the feature's `index.js` (`src/features/collections/index.js`, `src/features/eventbase/index.js`), adding a name there when outside code first needs it. `src/shared/collection-ids.js` is imported directly. `npm test` (`check:import-graph`) refuses a deep import into another feature's files.

## The 2 forms of a collection's ID

Every collection has 2 forms of its ID. The bare ID, like `vf_eventbase_qdrant_wren_...`, and the registry key, which puts the backend in front: `qdrant:vf_eventbase_qdrant_wren_...`.

Everything about a collection is stored under its registry key: its locks, its pause, its auto-sync switch, how far it has read. So reading it with the bare ID doesn't fail. It reads an empty record, and the collection looks unlocked, not paused and off. It's like looking up a friend's number without the area code. You don't get an error, you get a stranger.

That's why every function that reads or writes a record takes the registry key, and none of them works out the registry key of a bare ID for you. A guess would only hide the caller that passed the wrong one. On an object from `findCollectionByKey` or `getCollectionListing`, pass `collection.registryKey || collection.id`.

Locks and the pause follow the same rule: every function reads and writes the record of the key it's given, and a lock or a pause an older VectFox saved under the bare ID doesn't count. Opening the Database Browser deletes such a record anyway, as it belongs to no registered key (`cleanupOrphanedMeta`).

## Picking the backend

A search, a delete or a listing has to go to the backend the collection lives on, which isn't always the one VectFox is set to. After a persona switch or an import across backends, a chat can read a Standard collection and a Qdrant one at the same time.

So never route by the default backend. `resolveBackendForCollection` reads the backend off the ID itself.

<details>
<summary>Technical detail</summary>

```js
import { resolveBackendForCollection } from '../../shared/collection-ids.js';

const { backend, collectionId } = resolveBackendForCollection('qdrant:vf_eventbase_qdrant_wren_harbor_keeper_1f0c...');
// { backend: 'qdrant', collectionId: 'vf_eventbase_qdrant_wren_harbor_keeper_1f0c...' }

const { backend: b2, collectionId: c2 } = resolveBackendForCollection('vf_eventbase_standard_wren_harbor_keeper_uuid');
// { backend: 'standard', collectionId: 'vf_eventbase_standard_wren_harbor_keeper_uuid' }
// No "backend:" in front, so the backend comes from the ID's second segment, where "vectra" reads as "standard"
```

It tries, in this order:

1. The registry key's prefix, `qdrant:`, `vectra:` or `standard:`. That's the usual input.
2. The ID's shape, `vf_<kind>_<backend>_...`, for a bare ID: a record from before registry keys, or a caller that passes bare IDs.
3. Otherwise `{ backend: null, collectionId: <the bare ID> }`, and the caller decides whether to use `settings.vector_backend`, throw or warn.

The `collectionId` it gives back is always the bare ID, because the backends' methods (`StandardBackend.queryCollection`, `QdrantBackend.deleteVectorItems`, the plugin's routes) take bare IDs and route on the backend it names.

Why it matters: routing by `parseRegistryKey(id).backend ?? settings.vector_backend` sends every bare ID to the default backend. With a Standard and a Qdrant EventBase collection locked at once, the Standard one gets searched through Qdrant, the wrong place, and the Qdrant one through Standard, the wrong route. Both give 0 results, and the reply's memory comes only from whatever sits on the default backend. `tests/vector-query-routing.test.js` checks each backend's route.

</details>

## Listing collections

To go over every collection, call `getCollectionListing(settings)` once, and use what it gives back. Each entry already says whether it's this persona's and whether it's active here.

<details>
<summary>Technical detail</summary>

```js
const entries = getCollectionListing(settings);
// Array<{ registryKey, collectionId, backend, meta, isOwn, isActive }>
```

- It reads the registry and parses each `backend:id` key.
- `isOwn` is true for the superadmin, or when `meta.creatorHandle` is the current persona's handle, or, for an entry with no `creatorHandle`, when the bare ID holds `_<handle>_`.
- `isActive` comes from `isCollectionActiveHere(registryKey, ...)`.
- Call it once per render and reuse the array. Don't call `isCollectionActiveHere` for each card in a loop.

</details>

## One collection's locks

A lock says where a collection is read. Lock it to a chat, and that chat reads it. Lock it to a character, and every chat of that character does. Like a name on a lunchbox in the office fridge: whoever's name is on it can take it, and nobody else.

A collection has 2 lists, the chats it's locked to and the characters it's locked to, and its scope says which one counts. More on that in [Scope](#scope-chat-or-character).

<details>
<summary>Reading and changing them</summary>

```js
const key = collection.registryKey || collection.id;

getCollectionLocks(key);            // ['chatId', ...]       the chats it is locked to
getCollectionCharacterLocks(key);   // ['characterId', ...]  the characters it is locked to
isCollectionActiveHere(key, { chatId: getCurrentChatId(), characterId: getContext()?.characterId });
// true when it is locked to the chat open now (scope 'chat') or to its character (scope 'character')

setCollectionLock(key, chatId);         // add a chat lock
removeCollectionLock(key, chatId);      // drop 1 chat lock, the other chats keep theirs
clearCollectionLock(key);               // drop every chat lock
setCollectionCharacterLock(key, String(characterId));
removeCollectionCharacterLock(key, String(characterId));
```

- **The key.** Pass the registry key. They read and write the record of the key given and no other, as [The 2 forms of a collection's ID](#the-2-forms-of-a-collections-id) explains. Given a bare ID, they read only the bare record and miss every lock under the registry key: a wrong reading, not an error.
- **Scope.** `getCollectionMeta` turns every collection's scope into `'chat'` or `'character'` (`getEffectiveScope`: the stored value, else the one its ID gives), and `isCollectionActiveHere` reads the matching list.
- **Whose it is.** The lock functions don't check it. It's checked where collections are listed, by `getCollectionListing`'s `isOwn` and the Database Browser's persona filter, so lock controls show only on the persona's own collections, and on every collection for the superadmin.
- **The account's collections**, of any of its personas: `isCollectionOfAccount(settings, registryKey, accountHandlesOf(accountPersonaNames()))` in [collection-ownership-core.js](../../src/features/collections/collection-ownership-core.js), with the names from `src/sillytavern/user.js`. It's true when the ID names one of the account's persona handles as its maker (`isCollectionIdOfHandle` in `src/shared/collection-ids.js`), or when the record, under either key form, has a `creatorHandle` or a chat lock. Collection discovery registers other accounts' collections too, and a chat imported from another account keeps its chat UUID, so neither the registry nor the UUID says whose a collection is. EventBase's start-up clean-ups of its progress records read it.
- **The reverse index.** The chat-lock writes keep `chat_lock_index` (read by `getChatLockedCollections(chatId)`) in step with `lockedToChatIds`. Deleting a record, by `deleteCollectionMeta` or the Database Browser's sweep of orphaned records (`cleanupOrphanedMeta`), takes its entries out.
- **A chat's rename.** SillyTavern's `CHAT_RENAMED` moves every collection lock on the old chat ID to the name the server saved the file under (`followChatRenameOfCollections` and `moveCollectionChatLocks`, through `renamedChatIds` in `src/shared/renamed-chat.js`, which LoreBase's book locks follow too). It goes through `removeCollectionLock` and `setCollectionLock`, so the index moves with them. SillyTavern opens the renamed chat before it says the chat was renamed, so the pages that show locks were drawn on the old name. Once the collection locks moved, `vectfox:collections-updated` draws the AutoSync page again, and once a book's locks moved, `onLoreBookChatLocksMoved` draws the WorldInfo page's book rows again.
- **Clean up locks**, in the Action page's Stored data (`src/features/settings-panel/lock-cleanup.js`), removes the locks on chats and characters that no longer exist, the collections' (`cleanUpCollectionLocks`) and LoreBase's book locks (`cleanUpLoreBookLocks`), then builds `chat_lock_index` again from the records' chat locks. It asks first, counting each kind. It lists every character's chats through SillyTavern's `/api/characters/chats`, and every group's chats. A chat list it can't read whole leaves every chat lock alone. A collection's character lock is the character's place in SillyTavern's list (D9 of the multi-collection plan), so only a place past the end of the list counts as gone.

</details>

## The mistakes that look right

Each of these looks fine in a review and breaks something without a sound.

| Wrong | Right |
| --- | --- |
| `isCollectionActiveHere(collection.id, ...)` | `isCollectionActiveHere(collection.registryKey \|\| collection.id, ...)` |
| `setCollectionLock(collection.id, chatId)` | `setCollectionLock(collection.registryKey \|\| collection.id, chatId)` |
| Going over the registry and comparing `creatorHandle.toLowerCase() === handle` inline | `getCollectionListing(settings).filter(e => e.isOwn)` |
| Going over collections and calling `isCollectionActiveHere` for each card | `getCollectionListing` once, then `entry.isActive` |
| Reading `extension_settings.vectfox.collections[bare_id]` | `getCollectionMeta(registryKey)`, as the records are stored under `backend:id` |
| Finding the registry key of a bare ID by scanning the registry | The caller passes the right form. There's no scan on purpose, as it would hide a caller passing the wrong one |
| `isCollectionAutoSyncEnabled(collectionId)` with the bare ID: it says `false` while the UI shows the switch on, because the UI writes under the registry key and this reads another record | `isCollectionAutoSyncEnabled(registryKey)`, the form the UI and every write use |
| `` `${getRegistryBackend(settings.vector_backend)}:${collectionId}` `` built at each call site, until one forgets and the bug above shows up | `buildRegistryKey(collectionId, settings)` |
| `queryCollection(collection.collectionId, ...)` with the bare ID: `resolveBackendForCollection` then reads the backend off the ID's shape, and falls back to `settings.vector_backend` only when the shape names none. That works for VectFox's own IDs and sends any other ID to the default backend | `queryCollection(collection.registryKey, ...)`, whose prefix always names the backend |
| `liveCollectionIds: lockedLiveCollections.map(c => c.collectionId)` on the collections a reply reads (the one in use, or `sharedCollectionsLockedHere`'s). They carry both `.collectionId` and `.registryKey`, and `retrieveEvents` and `retrieveEventsForTurn` take the registry key | `liveCollectionIds: lockedLiveCollections.map(c => c.registryKey)` |
| `parseRegistryKey(id).backend ?? 'qdrant'`, or `?? settings.vector_backend`, by hand: it misroutes a bare ID whose backend its shape shows | `resolveBackendForCollection(id)`: the prefix, then the shape, then `null` so the caller knows it failed |

## The pause button

The play and pause button on each collection's row in the Database Browser stops that 1 collection from being read, whatever its locks say. It's a kill switch for 1 collection.

Don't mix it up with VectFox's master switch. It's like unplugging 1 lamp against switching off the house's breaker. Same word, "enabled", but a different scope and a different place in the settings.

<details>
<summary>Technical detail</summary>

- The pause is stored per collection, at `extension_settings.vectfox.collections[registryKey].enabled`, and read by `isCollectionEnabled(registryKey)` in `src/features/collections/collection-metadata.js`, with the registry key.
- Writing it: `setCollectionEnabled(collection.registryKey || collection.id, false)` stores `{ enabled: false }` in that record.
- With no record, it reads `true`.
- The master switch is the top-level `extension_settings.vectfox.enabled`, read by `isVectFoxEnabled()` in [feature-gate.js](../../src/shared/feature-gate.js), and it stops all of VectFox's work: the memory it puts in, auto-sync, LoreBase's picks.
- Every collection uses the registry key. EventBase collections are registered as `${registryBackend}:${collectionId}` in `eventbase-store.js`, and each card's `data-collection-key` is `collection.registryKey || collection.id`.

</details>

## What a reply searches

Before a reply, EventBase searches the chat's collection in use, and the collections locked in beside it: other chats' collections and chat files' archive collections locked to this chat. Each one has to pass 2 checks: it's not paused, and it's locked to this chat.

Only a chat lock counts here. A character lock never makes an event collection read, and no other kind of collection is searched on a reply.

<details>
<summary>Technical detail</summary>

The reply step's EventBase search (`runEventBaseRetrieval` in [eventbase-workflow.js](../../src/features/eventbase/eventbase-workflow.js)) searches the collection in use (`collectionInUse`, which the reply step asks once and hands to the search, Summarizer Injection and ghosting), and `sharedCollectionsLockedHere`'s: other chats' live collections (`vf_eventbase_*`) and chat files' archive collections (`vf_archiveevent_*`) locked to the chat. Both check each one under its registry key:

```
1. Paused                      > skipped    isCollectionEnabled(registryKey) is false
2. Not locked to this chat     > skipped    isCollectionActiveHere(registryKey, { chatId }) is false
3. Both passed                 > searched
```

No `characterId` is passed, which is why a character lock doesn't count.

StoryArc's recipes read only the collection in use (`storyArcCollectionKey`): its events and the links stored on them, never another collection locked here (D18). With none in use, the chat's own events are read nowhere, and the reply step says so once, in red (`showNoCollectionInUse`), naming what was switched on to read them: the search, Summarizer Injection, StoryArc.

</details>

## The embedding model

There's no `settings.model`. The embedding model sits under a field named after the provider, like `embedding_openrouter_model` or `embedding_ollama_model`, or comes from the SillyTavern connection profile embedding runs on. So code that reads `settings.model` gets an empty string, and nothing throws.

That matters more than it sounds, because the model is part of where a collection's vectors live. Vectra keeps them in a folder per model, like a library that shelves its books by language. Store under 1 model name, search under another, and you're in the wrong section: the shelf is empty. That's the "Vectra finds nothing while Qdrant works" bug, as Qdrant doesn't split by model.

So always read it with `getModelFromSettings`.

<details>
<summary>Technical detail</summary>

`getModelFromSettings(settings, fallback?)` in [providers.js](../../src/features/embedding/providers.js) gives the profile's model while embedding runs on a connection profile (`resolveEmbeddingProfile`), as a new install's `custom` provider always does. Otherwise it looks up the field with `getModelField(settings.embedding_provider)`, then reads it:

```js
import { getModelFromSettings } from '../embedding/index.js';

const model = getModelFromSettings(settings);              // 'qwen/qwen3-embedding-8b' on OpenRouter
const modelOrNull = getModelFromSettings(settings, null);  // null when the provider has no model field
```

Every call that sends a `model` to the plugin (`chunks/insert`, `chunks/list`, `chunks/query`, `get-embedding`) is part of where the vectors live. An insert under `model='qwen/qwen3-embedding-8b'` has to be searched under that same value, or Vectra's folder per model gives 0 results.

| Wrong | Right |
| --- | --- |
| `model: settings.model`, always empty | `model: getModelFromSettings(settings)` |
| `settings.model \|\| ''` | `getModelFromSettings(settings)` |
| `settings[getModelField(settings.embedding_provider)] \|\| null` | `getModelFromSettings(settings, null)` |
| `const modelField = getModelField(s.embedding_provider); s[modelField] \|\| ''` | `getModelFromSettings(settings)` |
| A private `getModelFromSettings` of your own | Import this one |

`getModelField(providerId)` gives the field's NAME, like `'embedding_openrouter_model'`, or `null`. Use it only when you need the name itself, to check or show it:

```js
// Does the provider in use still need a model?
const modelField = getModelField(settings.embedding_provider);
if (config.requiresModel && modelField && !settings[modelField]) {
    return { error: 'Model not configured' };
}
```

</details>

## Which lock check to call

Call the widest one that covers what you need. A list of collections asks once for all of them, never once per card.

| Covers | Function | Use it for |
| --- | --- | --- |
| Every collection | `getCollectionListing(settings)` | A list or a total. Read `entry.isActive` and `entry.isOwn`, with no call per card |
| 1 collection | `isCollectionActiveHere(registryKey, { chatId, characterId })` | 1 collection, like the lock switch in Collection Settings (`collection-dialogs.js`) and EventBase choosing a chat's collection (`isLockedHere`). `getCollectionListing` calls it for each entry. Don't call it per card in a loop, and use it instead of spreading `isCollectionLockedToChat` around |
| The lock lists | `getCollectionLocks(registryKey)`, `getCollectionCharacterLocks(registryKey)` | The chats or characters 1 collection is locked to, as Manage locks shows them (`collection-dialogs.js`) |

`isCollectionActiveHere` goes by the scope of the key it's given:

- `'chat'`: the chat's ID is in `lockedToChatIds`.
- `'character'`: the character's ID is in `lockedToCharacterIds`.
- Anything else: `false`. There's no global scope, and a stored `'global'` reads as the scope its ID gives, as below.

## Scope: chat or character

A collection's scope says what it belongs to: 1 chat, or every chat of 1 character. An EventBase collection is a chat's. An old lorebook collection was a character's.

The scope decides which lock the Collection Settings switch writes, which list `isCollectionActiveHere` reads, and what the switch is called. Get it wrong and a lock is saved where nothing reads it. So never branch on a bare `meta.scope`. Read it through `getCollectionMeta`, which always gives a valid one.

<details>
<summary>Technical detail</summary>

```js
// Inside the collections feature. Code outside it imports through '../collections/index.js'.
import { getEffectiveScope, getCollectionMeta } from './collection-metadata.js';

// getCollectionMeta works the scope out on every read, so .scope is always valid:
const meta = getCollectionMeta(registryKey);
if (meta.scope === 'chat') { /* ... */ }

// For a record that didn't come from getCollectionMeta, like an export file, whose scope can't be trusted:
const scope = getEffectiveScope(collectionId, importPayload);
```

`getEffectiveScope` tries, in this order:

1. The stored `meta.scope`, when it's `'chat'` or `'character'`.
2. The ID's shape: `vf_eventbase_*` and `vf_archiveevent_*` are `'chat'`, `vf_lorebook_*` is `'character'`.
3. Otherwise `'character'`, the wider scope.

It only ever gives `'chat'` or `'character'`, never `null`, `undefined` or `'unknown'`. `getCollectionMeta` runs it on every read, which costs 1 string compare when the stored scope is valid and parses the ID only when it isn't. That's what ended the "a bare `meta.scope === 'chat'` misses null" bugs.

The rules:

- Read the scope with `getCollectionMeta()`.
- Call `getEffectiveScope(id, payload)` yourself when the record comes from outside, an export file or a network answer.
- Never set `defaultCollectionMeta.scope` to `'unknown'`. The default is `null`, and the resolver fills it in.
- Never write `'unknown'` to `meta.scope`. When the scope can't be told, leave the field out and let the resolver read it from the ID.
- Don't write another scope helper of the "stored value, else parse the ID, else a default" kind. That's `getEffectiveScope`, and a private copy drifts from it.

A record saved by an older VectFox may hold `scope: 'unknown'`. It keeps working, as `getCollectionMeta` reads it as `'chat'` or `'character'`, and no migration is needed. The stored string stays on disk until something writes a scope, as `setCollectionMeta` keeps every field it isn't given.

**There's no global scope.** `COLLECTION_SCOPES` in `src/shared/collection-ids.js` holds `CHARACTER`, `CHAT` and `UNKNOWN`, the last for an ID that can't be parsed. `parseCollectionId` gives `'character'` for `vf_lorebook_*`, `'chat'` for `vf_eventbase_*` and `vf_archiveevent_*`, and `'unknown'` for anything else, which `getEffectiveScope` turns into `'character'`.

A stored `scope: 'global'` reads like any other value that isn't `'chat'` or `'character'`: `getCollectionMeta` gives the scope its ID says, `'chat'` for an EventBase or archive ID and `'character'` for any other. The value itself stays on disk, and nothing reads it. Never add a `scope === 'global'` branch: route anything that might hold it through `getEffectiveScope`. Such a collection has no lock of its scope's kind, so its switch in Collection Settings shows off until the user turns it on, which for a character's calls `setCollectionCharacterLock(collectionKey, String(currentCharacterId))`.

</details>

## The Database Browser

The Database Browser shows, for each collection, whether it's active here, lets you lock it from Collection Settings, and cleans up a collection that holds repeats.

### The Active here pill

`renderCollections` in `src/features/database-browser/database-browser.js` calls `getCollectionListing(settings)` once and keys each entry's `isActive` by its registry key. The **Active here only** filter and every row read that, and no row calls `isCollectionActiveHere` itself.

An active row shows the **Active here** pill and a line from `activeHereLine` (`activeLockLine` in `collection-settings-core.js`), naming the lock its scope reads, this chat or this character, and how many other chats a chat collection is locked to. Collection Settings' summary and Manage locks read locks the same way: they count and offer the kind the scope reads, and Manage locks lists a lock of the other kind, saved before, as not read, with its Remove.

### The lock switch in Collection Settings

In `src/features/database-browser/collection-dialogs.js`:

| Function | What it does |
| --- | --- |
| `lockAreaView` | The switch's state (`isCollectionActiveHere`), its wording by scope (`lockSwitchState`) and the lock summary (`lockSummary`), the last 2 in `collection-settings-core.js` |
| `editCollectionSettings` | Sets the switch from that view, and again after Manage locks closes |
| `saveCollectionSettings` | Writes the lock on Save, only when the switch was moved |
| `writeLockHere` | The lock it writes, by scope |

What `writeLockHere` writes:

```
scope 'chat'      + on   >  lockCollectionToOpenChat(collectionKey): one of the chat's own EventBase collections put in use (useChatCollection), any other locked beside them
scope 'chat'      + off  >  removeCollectionLock(collectionKey, currentChatId)
scope 'character' + on   >  setCollectionCharacterLock(collectionKey, String(currentCharacterId))
scope 'character' + off  >  removeCollectionCharacterLock(collectionKey, String(currentCharacterId))
```

- The switch shows on when the lock of the collection's scope matches here, and Save writes only when the user moved it.
- Without the chat or character its scope locks to, the switch can't be used, and Manage locks is the way in. Character 0 is a character: only a missing ID means none.
- `collectionKey` is the registry key, as the browser passes `collection.registryKey || collection.id`.
- Each call touches only the lock of the chat or character open now. The others keep theirs, as `removeCollectionLock` drops 1 ID, not the list.

### Compact collection

A button on the row of each EventBase collection, a chat's or a chat file's, when the collection and VectFox both use Qdrant (`canCompactCollection` in `database-browser.js`), since that backend lists every event with its window. It removes what a collection shouldn't hold, after a question that counts it, with no LLM call.

1. **What it removes.** Repeats: the events a window holds from reads before its newest one. Each window keeps its newest read that records `created_at`, and an earlier event goes by the rule of a window read again ([Auto-sync](auto-sync.md#when-a-window-is-read-again)): the same first and last message, a shared message, written before it. A window with no event carrying `created_at` stays as it is, since an `event_id`'s time can differ by a millisecond between the events of 1 read.
2. **Links first.** `compactCollection` in `eventbase-compaction.js` moves the StoryArc links that pointed at a removed event to the first event of its window's newest read (`moveStoryLinks`), then removes the events. A stopped or failed move removes nothing, and pressing the button again finishes it. The removed events' own links go with them.

A new kind of clean-up joins it as its own part of the plan (`planCompaction` in [eventbase-compaction-core.js](../../src/features/eventbase/eventbase-compaction-core.js)), with its own line in `describeCompaction`. Tests: `tests/eventbase-compaction-core.test.js`, `tests/eventbase-compaction.test.js`, and `tests/database-browser-compact.test.js` for the button.

## A chat's own collections, and the one in use

A chat can have several EventBase collections: 1 per persona, a collection made later with New collection, an import. But it reads and writes only 1 of them, the one in use, which is the one locked to it.

Think of a class where you keep several notebooks. Only 1 is open on the desk, and that's the one you read from and write in. `collectionInUse` answers "which notebook is on the desk?". Never grab the first notebook in the bag.

So every reader and writer asks `collectionInUse`, and when the answer is none, nothing reads or writes the chat's events. There's no fallback, on purpose.

<details>
<summary>The functions</summary>

A chat UUID can map to SEVERAL EventBase collections: 1 per persona (`name1`), plus imports registered under another name. Code that assumes 1 collection per backend reads a stale import instead of the one in use, and the lock is what says which one that is. An EventBase ID can end in a suffix after the UUID, the time a later collection of the chat was made (`..._{chatUUID}_mh3k2x1a`), so read the UUID an ID holds with `parseCollectionId(id).chatUUID`, never from the ID's end or its last segment.

The verbs say what a function gives: `resolve...` gives the 1 answer or `null`, `find...` and `list...` give every candidate in an array, `get...` reads a stored value, `is...` and `has...` give a boolean. Pick the verb that matches, so callers don't have to read this page.

| Function | File | Use it when |
| --- | --- | --- |
| `collectionInUse(settings, { chatUUID?, chatId? })` | [eventbase-chat-collections.js](../../src/features/eventbase/eventbase-chat-collections.js) | THE route, for reads and writes alike. Gives `{ collection, reason, collections, lockedElsewhere, backend }`: `collection` is the chat's own collection locked to it on the backend in use, as `chatOwnCollections` lists it (with `isPaused` and `isAutoSyncOn`). Otherwise `null`, and `reason` is `no-chat`, `no-collection` (none of its own on this backend), `none-in-use`, `several-in-use` (locks saved before a chat kept 1 in use) or `other-backend` (`lockedElsewhere` names it). Used by the runs, auto-sync, `getChatAutoSyncStatus`, the AutoSync page's marker, ghosting, Summarizer Injection, Vectorize's question and toasts, Start over and every part of StoryArc |
| `noCollectionInUseText(inUse, consequence, { isWhereToChooseSaid? })`, `showNoCollectionInUse(inUse, consequence)` | eventbase-chat-collections.js | The words for a chat with collections and none in use, why, and where to choose, and the red toast that says them (`preventDuplicates`, so auto-sync's toast per message doesn't stack). Nothing for `no-chat` or `no-collection`. The reply step says it once per reply, naming what was switched on. Auto-sync says it for each message it doesn't write while one of the chat's collections has auto-sync on. So does Regenerate links, which sends nothing. The AutoSync and StoryArc pages say it on the page. `noneInUseHereText(inUse)` gives the AutoSync page and the question their words |
| `sharedCollectionsLockedHere({ chatUUID?, chatId? })` | eventbase-chat-collections.js | `{ otherChats, archives }`: other chats' EventBase collections and chat files' archive collections locked to the chat, on any backend, each with `isPaused`. The search reads them beside the collection in use, unless paused, and the auto-sync switch offers to copy the events of `otherChats` that match this chat ([Auto-sync](auto-sync.md#copying-another-chats-events)). `otherChatsCollectionsText()` says on the AutoSync page and in the question that replies read them and auto-sync can't write to them |
| `isOtherChatsCollection(collectionId, chatUUID?)` | eventbase-chat-collections.js | Whether an ID is another chat's EventBase collection. The Database Browser says read only of one locked here |
| `resolveEventBaseRunTarget(settings, chatUUID)` | eventbase-chat-collections.js | The collection a run on the chat reads into: the collection in use. `null` while the chat has collections of its own on the backend in use but none in use, so the run writes nothing. Otherwise, for a chat with none of its own here, the ID its first run builds with `buildEventBaseCollectionId`. Used by `runEventBaseIngestion` when it's handed no collection, which then throws with the route's words, and by Vectorize Content to read and clear that collection's progress record |
| `chatOwnCollections(settings)` | eventbase-chat-collections.js | The open chat's own collections on the backend in use: each `vf_eventbase_` collection whose chat UUID (`parseCollectionId`) is the chat's, that is this persona's (`getCollectionListing`'s `isOwn`, so every one for the superadmin) or is locked to the chat, each with its name, whether it's locked here (`isLockedHere`, through `isCollectionActiveHere`), paused, and has auto-sync on. What Collection in use here and the question list, and what `collectionInUse` reads |
| `askWhichChatCollection(settings, { canMakeNew? })` | eventbase-chat-collections.js | Before Vectorize, Resume, Sync chat or the auto-sync switch writes a chat with collections but none in use, several locked included: asks which one to use and puts it in use. The first 3 offer New collection last (`canMakeNew`), answered as `NEW_COLLECTION`, which puts nothing in use |
| `startNewChatCollection(settings, { windowSize })`, `nextChatCollection(settings)` | eventbase-chat-collections.js | New collection's collection, and the ID and name alone, making nothing, for a copy of another chat's events: the chat's first ID with the time it was made, in base 36, after it (`newTimeId`), named as the chat's first with the lowest number from 2 its collections leave free (`numberedName`, both in `src/shared/new-group-member.js`), keeping the dialog's window size, scoped to chats and registered. Its run locks it to the chat as it starts, unlocking the chat's others there. It refuses a chat whose UUID is its file name, as the suffix couldn't be told apart from it |
| `emptyEventBaseCollection(registryKey, settings, { windowSize })` | [eventbase-store.js](../../src/features/eventbase/eventbase-store.js) | Start over's emptying: deletes every event of the collection, with the StoryArc links stored on them, listing again after each delete until none is left. Then it clears its windows, failed windows and tip, keeps where auto-sync started, and keeps the window size given. A delete that fails, or leaves an event it was given, throws with the progress record as it was |
| `findEventBaseCollectionsForChat(uuid)` | eventbase-store.js | Every EventBase collection registered for a chat UUID, on every backend and of every account, in registry order, each with its backend: what `collectionInUse` and `useChatCollection` read. NEVER pick one from it, call `collectionInUse`. Gives `[]` before any collection exists |

</details>

<details>
<summary>The one route, with no fallback (D18)</summary>

A chat holds 1 to N collections, so no reader or writer may guess which one it means. Every one of them asks `collectionInUse`, and reads and writes take the same answer:

1. **The chat's own collections:** `vf_eventbase_` collections whose chat UUID, read by `parseCollectionId`, is the chat's (never a substring of the ID), on the backend in use, that are this persona's or are locked here. An imported collection of the chat, or another persona's, counts once it's locked.
2. **The one in use:** the one of them locked to the chat (`isLockedHere`, which asks `isCollectionActiveHere(registryKey, { chatId })`). So a chat lock on a collection scoped to characters counts for nothing.
3. **Otherwise none,** with why: none locked, several locked, or the one locked made on the other backend. Nothing reads or writes the chat's events then, and whatever is switched on says so in red (`showNoCollectionInUse`).

**Another chat's collection locked here** is read by the search beside the chat's own (`sharedCollectionsLockedHere`). That's the supported way to bring an older chat's events into this one. It's never written, never StoryArc's and never the Summarizer's. A chat whose only EventBase collection is a foreign one locked in gets its events searched and reports `no-collection`, as it has nowhere of its own to write yet. Vectorizing then makes it, or turning auto-sync on, which copies the events that match this chat into it.

**Why writes can't follow a foreign lock.** If a run followed that lock, chat B's events would land in chat A's collection, where the 2 chats' `source_window_end` numbers collide in 1 sort frame. `_orderEventsForPresentation` groups by `_sortFrame`, the collection ID, so 1 collection is 1 frame, and the timeline put in the prompt mixes both conversations. `ensureVectorizationTip` would then read A's tip, a message number in A, and skip every window of B.

**Why the collection in use has to be on the backend in use.** Every write passes only the bare `collectionId` to the backend `settings.vector_backend` picks. A `vectra:vf_eventbase_standard_...` collection still locked to the chat after a switch to Qdrant would be made again in Qdrant under its Vectra name. So the route gives `other-backend` instead, naming it, and a chat with none of its own on the new backend is read into a correctly named `vf_eventbase_qdrant_...` first collection.

**1 lock check for every reader and writer.** The route, `sharedCollectionsLockedHere` and what they hand on all go by `isLockedHere`, which asks `isCollectionActiveHere`, the same check as the Database Browser's Active here pill and the lock switch. So a collection in use here always shows the pill, whichever key form its lock sits under.

Group chats are no different: every speaker shares 1 chat UUID, so their collections are the chat's own, whichever `name2` was speaking when the ID was built.

</details>

<details>
<summary>Vectorize Content on a chat that has a collection</summary>

(§2.1 of the multi-collection plan.) Once one is in use, Vectorize asks:

- **Catch up** reads what it hasn't read, at the window size the collection keeps.
- **Start over**, after a red question counting its events, empties it (`emptyEventBaseCollection`) and reads the chat again from the Start from message, at the dialog's window size.
- **New collection** reads the chat from the Start from message into a new collection (`startNewChatCollection`), and says once it's in use that auto-sync is off for it.

Every run ends at the End message when one is set, at the window that holds it.

With **Read windows already read again** on, Vectorize asks none of these. After a red question with what the stretch from Start to End holds, on which models, and what it costs (`describeReadingAgain`), it reads every window of the stretch again into the collection in use, at the window size it keeps. Each window replaces its events, and one whose new read finds none loses them. StoryArc then links the new events and decides again the events whose links went to a replaced one, on the same progress panel (`finishReadingAgain`, `InternalProject/Vectfox/plans/executed/eventbase-read-range-again.md`).

- A chat with no collection of its own is read into its first, asking nothing.
- Resume is the dialog's Catch up. Sync chat and the auto-sync switch's catch-up catch up too.
- The dialog opened on New collection (`openContentVectorizer({ isOnNewCollection: true })`, from Collection in use here or the question's New collection in Sync chat) makes one at Vectorize, asking nothing.
- A chat file's Vectorize reads it from the start into its archive collection, at the dialog's window size, which the collection then keeps, asking first when EventBase read it before. Resume adds only the messages not read yet.

</details>

## Key files

| File | What's in it |
| --- | --- |
| `src/shared/collection-ids.js` | `buildRegistryKey`, `parseRegistryKey`, `resolveBackendForCollection`, `getBackendFromCollectionId`, `remapCollectionIdToBackend`, `normalizeBackendForId`, `KNOWN_BACKEND_LABELS` |
| `src/features/collections/collection-metadata.js` | `isCollectionActiveHere`, `isCollectionEnabled`, `getCollectionLocks`, `getCollectionCharacterLocks`, `setCollectionLock`, `removeCollectionLock`, `clearCollectionLock`, `setCollectionCharacterLock`, `removeCollectionCharacterLock`, `setCollectionAutoSync` |
| `src/features/collections/collection-loader.js` | `loadAllCollections` and `getCollectionListing` |
| `src/features/vector-backend/vector-api.js` | `queryCollection`, the one entry point that routes a search to each collection's backend |
| `src/features/eventbase/eventbase-workflow.js` | `runEventBaseRetrieval`, which reads the collection in use beside `sharedCollectionsLockedHere`'s |
| `src/features/eventbase/eventbase-chat-collections.js` | The one route, `collectionInUse`, and its words (`noCollectionInUseText`, `showNoCollectionInUse`). `chatOwnCollections`, `sharedCollectionsLockedHere`, `useChatCollection`, `askWhichChatCollection`, `resolveEventBaseRunTarget`, `startNewChatCollection` |
| `src/features/database-browser/database-browser.js` | The Active here pill (`activeHereLine`) and Compact collection's button |
| `src/features/database-browser/collection-dialogs.js` | Collection Settings' lock switch (`lockAreaView`, `saveCollectionSettings`, `writeLockHere`) and Manage locks (`manageCollectionLocks`) |

## Things not to do

- Don't write your own copy of `isCollectionActiveHere`, or read 1 record's lock list yourself. If you need it somewhere new, import it.
- Don't write to `lockedToChatIds` or `lockedToCharacterIds` directly. Use `setCollectionLock`, `removeCollectionLock`, `setCollectionCharacterLock` and `removeCollectionCharacterLock`, or `cleanUpCollectionLocks` for every record at once. The chat-lock functions keep the `chat_lock_index` reverse map in step, and `cleanUpCollectionLocks` builds it again. The 1 exception is an import, which takes the chat locks off with `clearCollectionLock`, then writes a fresh record, `lockedToCharacterIds: []` and auto-sync off included, through `setCollectionMeta`.
- Don't add `scope === 'global'` checks. A stored `'global'` already reads as the scope its ID gives, see [Scope](#scope-chat-or-character).
- Don't pass bare IDs to `queryCollection` (`src/features/vector-backend/vector-api.js`). It routes by the backend prefix through `resolveBackendForCollection`, and a bare ID works only when its shape shows the backend. The registry key is the input it expects.
- Don't detect the backend by hand, like `id.includes('_qdrant_') ? 'qdrant' : 'standard'`. Use `resolveBackendForCollection(id)`, which gives the bare ID you need for the backend call anyway.

Basically, a collection has 1 name that counts, its registry key, and 1 answer to "which collection does this chat use", `collectionInUse`. Every bug on this page is a way of not asking for one of the 2.

[Auto-sync](auto-sync.md) · [dev_helper](dev_helper.md) · [Back to the README](../../README.md)
