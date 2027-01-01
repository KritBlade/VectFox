# Dev notes

These are my notes on the parts of VectFox's code that don't have a page of their own, for whoever works on it. 3 subjects do:

- [Collections, locks and routing](collection_helper.md): how a collection is named and found, which backend a search goes to, and the functions to call for all of it.
- [Auto-sync](auto-sync.md): how EventBase keeps track of what it read, the window record, the start marker and the auto-sync switch.
- [Hybrid search: the 3 paths](hybrid-backend-comparison.md): A1, A2 and A3, and which setting reaches which.

## What's on this page

- [EventBase is the only memory path](#eventbase-is-the-only-memory-path)
- [LoreBase, beside it](#lorebase-beside-it)
- [Collections deleted at start](#collections-deleted-at-start)
- [Chat files](#chat-files)
- [Where each setting sits](#where-each-setting-sits)
- [How Similharity embeds 1 insert](#how-similharity-embeds-1-insert)
- [Reading and storing at once](#reading-and-storing-at-once)
- [Embedding calls that don't get stuck](#embedding-calls-that-dont-get-stuck)
- [Calls that wait their turn](#calls-that-wait-their-turn)
- [Tokenizing any language](#tokenizing-any-language)
- [Agent Mode](#agent-mode)
- [The Similharity plugin](#the-similharity-plugin)
- [The e2e tests in 3 setups](#the-e2e-tests-in-3-setups)
- [Reading the values in the console](#reading-the-values-in-the-console)

## EventBase is the only memory path

EventBase is the only thing VectFox vectorizes and searches for a chat's memory. A live chat and a chat file you upload both go through EventBase's run, into a collection of events, and the reply step searches those. Nothing else of a chat is vectorized or searched. The only other vectors VectFox writes are LoreBase's, for lorebook entries, below.

<details>
<summary>Technical detail</summary>

- The run is `runEventBaseIngestion` in `eventbase-workflow.js`. It writes `vf_eventbase_*` collections for a live chat and `vf_archiveevent_*` for a chat file.
- The reply step is `runEventBaseReplyStep` in `eventbase-reply.js`. It searches them through `eventbase-workflow.js` and `eventbase-retrieval.js`.

</details>

## LoreBase, beside it

Lorebooks aren't part of EventBase. While **Use LoreBase** is on, on the WorldInfo page, LoreBase picks the entries a reply needs and hands them to SillyTavern's own World Info scan, each in a `<VectLorebook>` block of its own. On Fast and Cheap [Jev], it searches its entries' vectors on every reply first. It never runs beside the World Info search of SillyTavern's Vector Storage.

SillyTavern's World Info budget pays for its own entries first, then for the picks, the most needed first. The most needed one goes in even when nothing is left. [SillyTavern's own budget](../features/lorebase.md#sillytaverns-own-budget) has the example.

Each question LoreBase answers has 1 route that every caller asks. So a fix in one place reaches every page that shows the answer.

<details>
<summary>The routes</summary>

- **Which entries it decides:** `isDecidedEntry` in `lorebase-reply-core.js`, and on the selection screen's rows `isDecidedRow`.
- **How many of a book's selected entries it decides,** the "N selected" every page shows: `decidedCountOf` in `lorebase-books.js`.
- **Whether an entry is ready,** with its keys and its vectors from the embedding model set now. Those are the only entries a reply sends, and the ones every page counts: `isEntryReady` in `lorebase-readiness.js`.
- **Whether keys or vectors can be written,** and the model card's setup line: `writingProblem` and `loreBaseSetupProblem` in `lorebase-setup.js`.
- **Which selection of a book a chat uses:** `selectionInUseHere` in `lorebase-chat-books.js`. It's the one locked to the chat, else the one locked to the character the chat loads the book through (`whereFor`). In a group chat it's the member drafted for the reply, and between replies the member whose lorebook it is, so the WorldInfo page lists every member's books. A book with none in use fires by its keys there.

</details>

<details>
<summary>How the scan takes the picks</summary>

SillyTavern's scan runs in loops. The first one takes the constant entries and the ones the chat fires, and each later one takes the ones the last loop's entries woke. Every loop ends with `WORLDINFO_SCAN_DONE`, where a listener can ask for 1 more loop. That's how the picks get a loop of their own, after all the others.

- **Before the scan**, at `WORLDINFO_ENTRIES_LOADED`, every entry LoreBase decides loses its keys in the scan's copy of the books (`armScan` in `lorebase-delivery-core.js`). A pick stays the scan's own entry, with its block as its text and no inclusion group or chance. With no key, the scan skips it until its turn.
- **Once SillyTavern's own scan would end**, the picks get their turn (`givePicksTheirTurn`). By then it has judged everything of its own: what recursion wakes, what waits for a recursion, and what Min Activations looks further back for. The picks turn constant, SillyTavern's own entries leave the scan's list for that 1 loop, and the budget is charged for everything that's in. Then SillyTavern takes or leaves each pick by that entry's own character filter, generation triggers, delay and Ignore budget.
- **Which pick it judges first** goes by Order, list by list. So the picks go to the end of the list it reads last (`loreListReadLast` in `src/sillytavern/world-info.js`), on Orders below every other entry's, the most needed on the highest. The end of the list counts as much as the Order. If just 1 entry in it has no Order, SillyTavern's sort goes wrong, and only what's already last stays last.
- **At the end of that loop**, the picks are settled (`settlePicksScan`). SillyTavern's own entries go back in the list, the most needed pick its filters let past goes in if the budget cut it, and each pick gets its entry's own Order back, which is what places it in the prompt. Another extension can still take a pick out after that.
- **The order of the listeners** matters, because other extensions work at `WORLDINFO_SCAN_DONE` too. MagVarUpdate looks for its own entry in the scan's list, takes entries out, and rewrites the text SillyTavern counts. So VectFox settles as the first listener, which puts the list back before anyone else reads it, and gives the picks their turn as the last one, after everyone else is done.
- **Max Recursion Steps** caps the loops. When SillyTavern's own entries still aren't through 1 loop before the cap, the picks join the last loop, after them by Order. At 1 step, that's the first loop, so the picks are constant from the start.
- **A pick as big as the whole budget** is never sent, and takes no room in the Lore budget (`pickSizes` in `lorebase-reply-core.js`). SillyTavern's budget is read in 1 place, `worldInfoBudget` in `src/sillytavern/world-info.js`.
- **The toast** for cut picks shows once per chat, and again when the budget changes (`tellCutPicks` in `lorebase-delivery.js`). The console names them on every reply.
- **The limits.** An entry that only a pick's text wakes is judged after the picks, in the loop after theirs. SillyTavern before 1.15.0 has no `WORLDINFO_SCAN_DONE`, so the picks are constant from the start there and nothing is settled: every entry recursion wakes comes after them, the most needed pick can be cut, and the picks stand first at their position.

</details>

<details>
<summary>Where its keys and vectors live</summary>

- The vectors are written by VectFox's embedding model, 1 point per part, through `insertVectorItems` (`lorebase-vectors.js`). What this session read of them is kept per Qdrant collection.
- A book's record holds its selections (`lorebase-books.js`), each with its own selected entries and its locks, to chats and to characters (`LoreSelection` in `lorebase-selections-core.js`). Keys and vectors are per entry, shared by every selection, so writes and prunes cover every entry any selection holds.
- Every book of a SillyTavern account is a tenant of 1 Qdrant collection, by its `vf_lorebase_qdrant_<account>_...` ID: `vectfox_main` while One shared collection is on, else `vf_lorebase_<account>`.
- Collection discovery and the registry skip every `vf_lorebase_` ID (`getCollectionFilterReason` in `collection-loader.js`), so no LoreBase tenant is ever a collection there.
- The Database Browser draws each book's keys and vectors as LoreBase rows from Similharity's own listing, `/lorebase/books`, which LoreBase's storage module reads in 1 place (`listLoreBaseStorage` in `lorebase-storage.js`). It exports, imports and deletes them a row at a time through that module, and the WorldInfo page's books card writes and deletes them through it too. A tenant is deleted only by `deleteTenantPoints`, Delete all's included. The whole `vf_lorebase_<account>` collection is deleted only by `deleteAccountVectorCollection`, never `vectfox_main`.
- **Vectors of another size** than the embedding model makes: Qdrant refuses the insert, and `qdrant.js` puts the collection and both sizes on the error (`vectorSizeMismatch`). Every entry's failure says where and the way out (`vectorSizeMismatchDetail` in `lorebase-vector-size-core.js`). In `vf_lorebase_<account>`, a run keeps it instead of raising the sticky popup, and once the run ends `lorebase-vector-size.js` asks, with counts, to delete that collection and write every selected entry's vectors again (`deleteVectorsAndWriteAgain` in the storage module). In `vectfox_main` the popup tells the user to switch back to the model they used. The keys live in Similharity's `vectfox_lorebase_keys`, which holds no vectors, so no model change touches them.
- **A lorebook file**, from Export on a book's row (`exportLoreBook`), holds the whole book: SillyTavern's lorebook, its keys file, its vectors file and its selections without locks (`lorebookFileOf` in `lorebase-files-core.js`). Import a collection takes it (`planLoreBookImport`, `writeLoreBookImport`): the lorebook saved over the one of its name, never deleted first, so its links stay (`saveWholeLorebook` in `src/sillytavern/world-info.js`), then its selections added locked nowhere, the file's one selection then locked to the open chat when that chat loads the book and uses none of its selections (`importLockPlace` in `lorebase-chat-books.js`), then its keys and its vectors, as their own imports write them. The book's saves start no edit refresh until it ends (`withBookEditsHeld` in `lorebase-vectors.js`), then 1 refresh deletes what the removed entries held.
- **Remove from LoreBase**, on a lorebook's row of the browser's list and on the books card's row of each book LoreBase holds anything of (`hasLoreBaseHoldings`: a record, keys, or vectors in the collection read now), deletes a book's vectors, keys and record, its selections with their selected entries and locks. Both go through 1 question and 1 removal (`removeLoreBookAfterConfirm` in `lorebase-removal.js`, over `loreBookHoldings` and `removeLoreBook` in the storage module). The books card's leaves the book in the chat.
- **Unlink**, on the books card's row of a book the chat loads through its Chat Lorebook, its characters' Additional Lorebooks, SillyTavern's global list or LoreBase's own Add to this chat, runs the same question and removal, then unlinks the book from those (`unlinkLoreBookFromChat` in `lorebase-chat-books.js`). A book only the character's own lorebook or the persona's loads has no Unlink, as those reach other chats.
- **The trash on a book row** whose dropdown shows 1 of its 2 or more selections in use here deletes that selection alone, through the same selection delete as Choose entries' Delete (`deleteLoreSelectionAfterConfirm` in `lorebase-removal.js`, which prunes the vectors no other selection holds).
- Its calls to Similharity's key and storage routes go through `lorebase-routes.js`, which gets Similharity's Qdrant connection ready first, as Similharity holds none after a SillyTavern restart until a VectFox sends one. Jev's call, `/lorebase/decisions`, fetches on its own (`lorebase-jev.js`).
- Its tester (`lorebase-tester.js`) keeps a report of each reply in page memory, for the WorldInfo page's tester card. What SillyTavern's scan did with a pick is read by its book and uid, at the end of the loop that judges the picks (`pickOutcomeOf` in `lorebase-delivery.js`). It's never read from the pick's text, because SillyTavern replaces the macros in it.

</details>

## Collections deleted at start

2 kinds of collection that nothing searches anymore are deleted once, at start. That's once collection discovery has filled the registry and SillyTavern has loaded. 1 notice covers both, and a collection that couldn't be deleted is tried again at the next start.

<details>
<summary>Technical detail</summary>

`deleteRetiredCollections` in `src/app/retired-collections.js`, which the network start-up runs, deletes both and shows the notice with both parts' lines.

- **Old lorebook collections**, `vf_lorebook_*`, vectorized before LoreBase (`lorebase-old-collections.js`). Each one's chat and character locks move to the first selection of its book, which its ID names. The notice names the books, says LoreBase writes its own keys and vectors for the entries chosen, and gives the steps to have LoreBase decide a book's entries, ending with Write keys and vectors, which locks the book to the chat.
- **Collections of sources Vectorize Content doesn't read** (`retired-content-collections.js`): `vf_character_*`, `vf_document_*`, and any other collection whose stored `contentType` names a character card, a document, a web page, a wiki or YouTube (`retiredContentKindOf` in `retired-content-collections-core.js`). The notice counts them, and `validateImportData` refuses an export of one.

</details>

## Chat files

A chat file picked as Vectorize Content's Source is read the same way as a live chat, into a `vf_archiveevent_*` collection. Its events have the same shape as a live chat's, and they're searched beside the live collection, by the same ranking.

An archive collection isn't locked to any chat after it's read. To use it in a chat, turn on **Active for this chat** in its Collection Settings, or lock it with **Manage locks**.

## Where each setting sits

A few settings look like they matter for EventBase and barely do, or the other way round. Here's what each one really does.

| Setting | Where | For EventBase? | What it does |
| --- | --- | --- | --- |
| **Insert batch size** (`insert_batch_size`, 50) | Core, Embedding | Yes, barely | The most texts per insert request for an API embedding source ([How Similharity embeds 1 insert](#how-similharity-embeds-1-insert)), for every `insertVectorItems` caller: EventBase's run, LoreBase's vectors, Chunk Visualizer saves and collection imports. Local Transformers, Ollama, llama.cpp and KoboldCpp always send 1 text per request. Lower it when a provider struggles ([Embedding calls that don't get stuck](#embedding-calls-that-dont-get-stuck)). EventBase inserts small batches, 2 to 10 events a window, so it rarely splits one |
| **Skip visible events** (`deduplication_depth`, 0 is off) | Core | Yes | Read in `eventbase-retrieval.js`. Drops the events whose window falls in the last N messages of the chat, which are in the prompt already |
| **Keyword scoring** card (Method, BM25 k1 and b, Fusion, RRF K) | Core, Keyword scoring | A1 and A2 only | Standard's controls. On Qdrant, hybrid is always A3, and these do nothing. Method (`keyword_scoring_method`) picks A1 or A2 for the Database Browser's search only, as EventBase uses `eventbase_keyword_scoring_method`. See [Which setting reaches which path](hybrid-backend-comparison.md#which-setting-reaches-which-path) |
| **Query keyword budget** (`hybrid_keyword_level`) | Core, Keyword scoring | Yes, on Standard | Read only by A1's `scoreResults()` and A2's `hybridSearch()`, so it caps the query keywords EventBase's search scores on Standard. A3 doesn't use it, as its sparse encoder takes the whole query |

## How Similharity embeds 1 insert

1 insert request carries several texts. How long it takes depends on how the plugin sends them to the embedding provider: some providers take a whole batch in 1 call, others get 1 call per text, one after another.

So the same batch can cost about 1 embedding call's time, or 50 of them in a row.

<details>
<summary>Technical detail</summary>

In the plugin, `getVectorsForSource(...)` in Similharity's `index.js` decides. 1 insert request carries N texts, and T is 1 embedding call:

| Source | How the N texts are embedded | Time for 1 request |
| --- | --- | --- |
| `openai`, `openrouter`, `togetherai`, `mistral`, `electronhub` | 1 batched `/embeddings` call per 100 texts (`getOpenAIBatchVector`) | About T |
| `custom`, a Custom profile's own server | 1 batched `/embeddings` call per 32 texts (`openai-style-embedding.js`) | About T |
| `vllm` | 1 batched `/v1/embeddings` call per 32 texts (`vllm-embedding.js`) | About T |
| `nomicai`, `cohere` | N calls of 1 text, all at once (`Promise.all`) | About T, but N calls against the provider's limits |
| Every other source, the local `transformers`, `ollama`, `llamacpp` and `koboldcpp` included | One after another | About N × T |

On VectFox's side (`insertVectorItems` in `src/features/vector-backend/vector-api.js`):

- The local GPU sources, `transformers`, `ollama`, `llamacpp` and `koboldcpp`, always send 1 item per insert request. So the 120 s request timeout bounds 1 embedding, and an item that fails to embed fails only its own request. `insert_batch_size` and the embedding API rate limit (`rate_limit_calls`, `rate_limit_interval`) don't apply to them.
- API sources, `custom` included, send up to `insert_batch_size` items per request, 1 request at a time, each 1 call toward the embedding API rate limit.

</details>

## Reading and storing at once

A run does 2 kinds of work for each batch of windows: the LLM reads them into events, then the events are embedded and stored. Those 2 use different servers, so there's no reason to wait for one before starting the other.

It's like a laundromat. While 1 load dries, the next one washes. Waiting for the dryer before you start the next wash just doubles the time.

So the run overlaps them: while batch N is being stored, batch N+1 is already being read. On a 2,382-message chat, that's about 25 minutes instead of 40.

<details>
<summary>How it works</summary>

The design is in `InternalProject/Vectfox/plans/executed/eventbase-extract-insert-pipeline.md`.

`runEventBaseIngestion` in `src/features/eventbase/eventbase-workflow.js` runs a coordinator with 1 slot each: at any moment, at most 1 read batch AND 1 store batch are in flight. When batch N's read is done, its result is queued, and in the same step the coordinator starts batch N's store AND batch N+1's read, which run at the same time. So a steady cycle takes the longer of the 2 phases, not their sum.

A batch is as many windows as run at once (`CONCURRENCY`, `min(8, parallelWindows)`): **Windows at once** on Vectorize Content's Chat page for a manual run, 1 to 8, and 3 for auto-sync, which rarely has more than 1 window waiting.

5 private helpers inside `runEventBaseIngestion` hold the logic, with no separate module and no exported API:

| Helper | What it does |
| --- | --- |
| `_runOneExtractBatch(windowsSlice)` | The read of the batch's windows, 1 LLM call each, all at once (`Promise.allSettled`), as a black box the coordinator calls. Gives `{ allEvents, hashesToMark, endsExtracted, batchResults, ... }`. In auto-sync before a reply's run, each call is a step of the run, on the step's signal |
| `_insertWithRetry(events, batchFirstIdx)` | `insertEvents` with up to 3 attempts, 5 s then 10 s apart. An attempt takes no abort signal: once sent it finishes, as Similharity writes it anyway and the window record follows its answer, while no attempt starts after Stop or a run's end, and the wait before one ends at once. A configuration error, like a collection holding another vector size, fails the same way every time, so it stops the run at once as an `EventBaseFatalError` with `code: 'invalid_model_config'`, which pauses auto-sync. When the attempts run out it throws one with `code: 'insert_failed_max_retries'`, carrying Qdrant's error text, which the catch in `runEventBaseBackfill` (`src/features/eventbase/content-vectorizer.js`) shows in a `noticePopup` |
| `_recordUnfinishedWindow(win, wasTimedOut, tally)` | Puts a window that failed or timed out on the unfinished record (`markWindowUnfinished`) and counts it |
| `_finalizeBatch(extractResult)` | Calls `_insertWithRetry`, then `markWindowExtracted` and `setVectorizationTip` in that order, then replaces the earlier events of the windows read again, and adds up the tally. That order is what keeps the state sound: a window is never marked read before its events are safely in Qdrant |
| `_updateProgressAfterFinalize(extractResult)` | Draws the progress once a batch is stored, which the coordinator calls |

The coordinator has 4 variables: `nextBatchFirstIdx`, the cursor, `pendingExtract`, `pendingInsert` and `queuedResult`. Their order matters:

```js
while (true) {
    // Start the STORE first, so queuedResult clears, then start the READ against the new state.
    // The other order has queuedResult block the new read in the same step the store is about to take it.
    if (!pendingInsert && queuedResult !== null) { /* start the store */ }
    if (!pendingExtract && nextBatchFirstIdx < windows.length) { /* start the read */ }
    if (!pendingExtract && !pendingInsert) break;

    const winner = await Promise.race([extractKey, insertKey].filter(Boolean));
    // a read finished: set queuedResult
    // a store finished: add up the tally, run _updateProgressAfterFinalize
}
```

Store first is what makes it work. Checking whether a read can start against the `queuedResult` from before the step blocks the new read on the result the store is about to take, and the pipeline quietly turns serial again: 22-second batches instead of 12. A new read still waits while a result is queued, and in serial mode while a store runs. When every window is through, the loop sends the failed ones again, up to 2 more passes ([When a window fails](auto-sync.md#when-a-window-fails)).

**Speed.** An LLM read takes about 10 to 12 s per window at the median, up to about 22 s at the 99th percentile, and a store about 5 to 8 s. So each store hides under the next read, and a whole run takes about 35% less time than a serial loop. If reads were faster than stores, the stores would set the pace instead. Either way a steady cycle is the longer of the 2 phases.

**What it doesn't do, on purpose:**

- **No queue deeper than 1.** 1 slot gets the whole steady gain. A deeper queue would only add memory and make stopping harder, as the slow phase sets the pace whatever the buffer.
- **No second copy of a slow LLM call.** With perfect overlap, 1 window of 22 s in a batch still holds the batch to 22 s. Racing a duplicate request after a while is the next lever if speed matters more, at the cost of tokens on the slow windows.
- **No store per window.** That breaks the plugin's embedding batches and runs N times slower, so stores stay grouped per batch.
- **No change to the data.** The pipeline doesn't touch EventBase's schema, Qdrant's payload or what a search returns.

**Stopping.** Stop waits for the store in flight to finish, about 6 s, then ends with `progressTracker.complete(false, 'Stopped by user')`. The store takes no abort signal, so it isn't cancelled halfway: Similharity would write it anyway, and a cancelled one left its events stored with no window record, so the next run stored them again. A read in flight is awaited and thrown away, as its events were never stored, and so is a `queuedResult`. The next run reads those windows again from a clean state, since the window record never got them. That's the same rule again: nothing is marked read before it's stored. Auto-sync before a reply stops the same way when its run ends, its calls cancelled rather than awaited (`run` of `runEventBaseIngestion`).

**Who runs it.** All 3 callers, auto-sync through `synchronizeChat`, a manual run through `runEventBaseOnOpenChat`, and a chat file's upload, use the same function and get the overlap. They pass different flags (`isAutoSync`, `suppressAutoSyncPopup`, `parallelWindows`, `collectionIdOverride`), and none of those touches the order of reads and stores.

Key files: `src/features/eventbase/eventbase-workflow.js` for the coordinator and its helpers, `content-vectorizer.js` (`runEventBaseBackfill`) for the `insert_failed_max_retries` popup, and the plan above for the edge cases.

</details>

## Embedding calls that don't get stuck

2 switches and a slider keep a long run going when the embedding provider has a bad day:

- **Hedge slow calls**, on the Core page's Embedding card, sends a call again on a fresh connection when it goes silent for 15 seconds.
- **Insert batch size**, on the same card, is how many texts go in 1 request, 50 by default. Lower it when a provider struggles: a smaller request comes back sooner, and a text that fails takes fewer others with it.
- **Wait for each batch**, on the ChatHistory page, turns off [reading and storing at once](#reading-and-storing-at-once).

The hedge is the clever one. It's like waiting for a taxi. When the first one doesn't show after 15 minutes, you call a second one, and you take whichever comes first. A stuck connection usually stays stuck, but a new one goes through right away.

<details>
<summary>The 3 settings</summary>

They sit in `insertVectorItems` ([vector-api.js](../../src/features/vector-backend/vector-api.js)) and EventBase's coordinator ([eventbase-workflow.js](../../src/features/eventbase/eventbase-workflow.js)). Hedge and Insert batch size reach every caller of `insertVectorItems`: EventBase's run, LoreBase's vectors, Chunk Visualizer saves and collection imports. Wait for each batch reaches only EventBase's run, as it switches the coordinator.

| Setting | Key | Default | On the wire |
| --- | --- | --- | --- |
| Hedge slow calls | `vector_hedge_after_ms` | On (`15000`) | A copy at 15 s when the first call stalls |
| Insert batch size | `insert_batch_size` | 50, from 10 to 100 | Up to 50 texts in 1 POST |
| Wait for each batch | `eventbase_disable_pipeline` | Off (`false`) | Reads and stores overlap |

**A batch goes in 1 POST,** 1 at a time: Similharity's `/chunks/insert` on Qdrant and on Standard with the plugin, SillyTavern's `/api/vector/insert` on Standard without it. Similharity embeds it in 1 provider call on OpenRouter, vLLM and a Custom profile ([How Similharity embeds 1 insert](#how-similharity-embeds-1-insert)). That's few calls, little for the hedge to cover, and 1 connection per batch, a small target when the provider's gateway routes by connection. The catch: 1 stuck text holds up its batch until the hedge fires, and 1 failing text fails it.

- **A smaller batch is the rescue on a bad day.** At 10, its minimum, a request comes back sooner, inside the hedge's 15 s and SillyTavern's 120 s, and a failing text takes 9 others with it instead of 49. 500 texts are then 50 requests, still under the default rate limit. LoreBase sizes its own batches by the same setting and marks a failed batch's entries failed together, so a smaller size also means fewer of those. EventBase inserts small batches anyway, 2 to 10 events a window.
- **1 request per text isn't offered.** Similharity measured 8 texts as 8 requests at about 22 s and as 1 request at 3 to 5 s, each request also takes 1 call of the rate limit, and a batch of 10 holds a failing text in almost as well.
- **The rate limit counts every POST as 1 call,** in the embedding connection's queue ([Calls that wait their turn](#calls-that-wait-their-turn)), 60 calls every 60 s by default (`rate_limit_calls`, `rate_limit_interval`). A wait for it ends at once when the run is stopped. Local providers send 1 text per request whatever the batch size, and skip the limit. It's independent of the hedge, see the table below.

**Hedge slow calls,** on at 15,000 ms: when an embedding POST hasn't answered in 15 s, the same request goes out again on a fresh HTTP connection, and the first answer wins. It helps gateways with many upstreams, OpenRouter, or SiliconFlow behind the `vllm` slot, get past a stalled route in seconds instead of SillyTavern's 120 s timeout. Off is 0 ms, and the insert goes out with no hedge around it.

- It skips the local GPU sources (`localGpuSources`: Ollama, Transformers, llama.cpp, KoboldCpp) whatever the setting, as a new connection to a single local server routes nowhere new, and hedges every other source: OpenRouter, vLLM and a Custom profile's server, as the switch's text says.
- **The attempt that lost must NOT write late.** It carries the same texts, so it writes the same points, but after the caller has moved on. If the caller deleted or edited one of them meanwhile, that late write brings it back ([GitHub issue #25](https://github.com/KritBlade/VectFox/issues/25)). So `callWithHedge` gives every attempt a signal and aborts it the moment the race ends.
- **On Standard, a copy is never sent once its race is over.** A collection there takes 1 insert at a time (`_queuedInsert` in [standard.js](../../src/features/vector-backend/standard.js)), so a copy always waits behind the attempt it copies. A waiting call starts 1 task after the call before it ends, so by the time it checks its signal, the race is already decided. That covers Standard without the plugin too, where SillyTavern's own `/api/vector/insert` keeps no order of its own.
- **An attempt already in flight is cancelled in the browser, but the server may still write it.** That's why Similharity 3.4.17 and later orders a collection's writes: a delete, edit or purge that arrives after an insert takes its points out of that insert, and an insert sent after the delete still writes.

**Wait for each batch,** off by default, overlaps the reads and stores, about 35% less time when reads take longer than stores, the usual case. On, each batch is embedded before the next is read, which gets slightly more events on a very bursty cloud API, where overlapping can make 1 key fight itself. It reads `settings?.eventbase_disable_pipeline === true` in `runEventBaseIngestion`, so only an explicit `true` turns it serial.

</details>

<details>
<summary>Where the hedge fires, and why not on a search</summary>

There's exactly 1 call of `callWithHedge`, inside `insertVectorItems`, the embedding WRITE. Everything that stores goes through it and gets the hedge for free:

| What | Hedged | Path |
| --- | --- | --- |
| Vectorize Content, chat to EventBase | Yes | `content-vectorizer.js` > `runEventBaseIngestion` > `insertEvents` > `insertVectorItems` |
| Auto-sync | Yes | `synchronizeChat` > `runEventBaseIngestion({ isAutoSync: true })` > `insertEvents` > `insertVectorItems` |
| A search before a reply | No | `queryCollection` > `getQueryVector`, which embeds the query once, with 1 retry on a failure, and every route and fallback reuses that vector |
| Agent Mode | No | `agentic-retrieval.js` only searches, through `getQueryVector`, `searchEventCollection` and `retrieveEvents`. It never stores, so it never meets the hedge |

Auto-sync isn't a path of its own. It's the same `runEventBaseIngestion` > `insertVectorItems` chain as the button, called with `isAutoSync: true`, so a stalled write hurts the same whether the user pressed the button or a message started it.

Why searches aren't hedged:

1. **A write meets a stall way more often.** A run sends hundreds of embedding POSTs over minutes, so at least 1 landing on a stuck worker is likely, and 1 stall freezes the whole run until SillyTavern's 120 s timeout. A search embeds 1 or 2 short texts, the last message and the search text, and answers well under 15 s.
2. **15 s is longer than a healthy search.** The hedge fires only after 15 s of silence, so it would almost never fire on a search. It would be dead weight on the hot path.
3. **A stalled search costs little. A stalled run costs a lot.** A hung search costs 1 turn with less or no memory, and the next message fixes it. A hung run wastes minutes of a long batch and leaves the user watching a frozen progress bar.
4. **Only a write is safe to send twice.** A second write is a no-op, as it writes the same point with the same data. A second query isn't harmful, but it buys nothing on a path that's fast already. Agent Mode sends up to 6 searches at once already, so hedging each one would multiply its cost for no gain.

**The read side's own limit.** A search has a time limit per turn instead. The hedge's machinery, 4 attempts over 60 s, its fatal escape, Continue to resume, is built for long write batches and would be too much for 1 read. Each read of a turn runs in a timed run of its own, through `runWithinTimeLimit()` ([timed-run.js](../../src/shared/timed-run.js)), in `runEventBaseReplyStep()` ([eventbase-reply.js](../../src/features/eventbase/eventbase-reply.js)): the EventBase search (`runEventBaseRetrieval`), Summarizer Injection and Ghosting's listing. That's the step the generation interceptor `vectfox_rearrangeChat` in `src/index.js`, the manifest's `generate_interceptor`, runs beside LoreBase's pick.

- Every request of a read is a step of its run (`run.step`): each query embedding, each collection's search, each listing, Agent Mode's planner call and each of its searches, and StoryArc's router, recipe reads, thread pick and block cut. A step hands its signal to its `fetch`, so when the run ends, the browser cancels the requests still running. A step never starts once its run has ended, so nothing behind a late or failed step is sent.
- A model call takes its step's signal beside its own time limit (`postChatCompletion`'s `signal`, joined in `ownRequestSignal` in [llm-call-report.js](../../src/features/llm-provider/llm-call-report.js)), on a manual connection and on a profile, whose request SillyTavern hands the signal to. A call its run cancelled raises no toast, and its report says `cancelled`, not `timed-out`. SillyTavern's chat route stops its request to the provider when the browser's closes, but the provider may still bill what it had started.
- Each step says what its failure does (`onFailure`): end the run, continue without its result, or a function of the error that picks one of the two. The EventBase search needs both its texts, the user's last message and the recent messages, so a failed embedding, or a failed search of the chat's own collection, ends the run, and the turn gets no EventBase memory. A search of another chat's collection locked here, or of an archive, continues: it costs only its own events, and the turn says its memory is incomplete.
- The reply goes without a read that misses its limit, and the read publishes nothing when it settles: it checks `run.isCurrent()` before it sets its block or shows a toast of what it found.
- The toast names the step still running when the limit passed, or the step that failed, and what to change for that kind of step (`describeRunEnd`). It holds no times, so a provider that's always slow says it once a session; the console line gives every step's time. A step that failed on a wrong setup, like a deleted embedding profile, gets the sticky configuration popup instead.
- Ghosting's listing is shared by every reader of the collection's windows, once a page load, so its run's end doesn't cancel it: the reply stops waiting, and the listing finishes for the next turn.
- Auto-sync before a reply, with Ghosting on, runs in a timed run of its own too, "Auto-sync", under the Retrieval timeout (`runAutoSyncBeforeReply` in [eventbase-chat-sync.js](../../src/features/eventbase/eventbase-chat-sync.js)): each window's extraction call and each batch's insert are its steps. Its end, at the limit or a failed step, cancels the calls running and starts nothing more, while an insert on its way finishes with its window record (`shouldFinishAfterRunEnd`). A yellow toast says why, once a chat until a run before a reply finishes in time, and the auto-sync after the reply reads what it left. A cancelled call is sent again then, so the provider may bill both.
- From 4.0.2, Similharity stops its own requests when the browser cancels: Qdrant's reads, Jev's request, and the query embeddings it sends itself (Custom, llama.cpp, KoboldCPP, and vLLM or Ollama with a key in the request). An embedding it sends through SillyTavern's own functions, like OpenAI's or OpenRouter's, still reaches the provider and runs to its end, but nothing is sent after it. Similharity 4.0.1 and older let every cancelled request run to its end.
- LoreBase's pick runs beside them in a timed run of its own, with its own limit (see below).
- The searches outside a reply, `/vf-search`, `eventBase.search()` and the Query Tester, run the same search in a timed run of their own, with the EventBase search's limit below (`previewEventBaseRetrieval` in [eventbase-workflow.js](../../src/features/eventbase/eventbase-workflow.js)). They wait through `settleWithinRun`, so nothing the search awaits holds them past it. They show no toast: their answer's `failureMessage` says why, and the console line gives every step's time.
- The limit is `retrieval_timeout_ms`, on the Core page under Retrieval, read through `resolveRetrievalTimeoutMs()` ([retrieval-budget.js](../../src/shared/retrieval-budget.js)). Its default, `RETRIEVAL_TIMEOUT_DEFAULT_MS = 15000` ([constants.js](../../src/shared/constants.js)), matches the hedge's 15 s, for 1 "too slow" number. EventBase adds more on top on Qdrant (`retrievalModeExtraBudgetMs`, through `resolveEventBaseRetrievalTimeoutMs()`): Agent Mode's planner timeout and search timeout, or with StoryArc mode on, 3 planner timeouts and 1 search timeout.
- A stall isn't retried. 1 limited try is the right trade, as a stalled search costs 1 turn and fixes itself on the next. A query embedding that FAILS, like a provider's 429 "The engine is currently overloaded", is different: it fails fast, so `getQueryVector` ([vector-api.js](../../src/features/vector-backend/vector-api.js)) tries it once more, then fails the search. Once its signal fires there's no retry, and the 1 s pause before one ends with it. That's the only retry on EventBase's read side, as the query is embedded once and every route and fallback reuses the vector. LoreBase's search embeds its texts the same way, with the same 1 retry (`getQueryVectors`).

StoryArc's router, thread pick and block cut each keep their own limit, the planner timeout, and wait for their turn on the link model's connection before their step, like Agent Mode's planner (`_askStoryLlm` in [agentic-retrieval.js](../../src/features/eventbase/agentic-retrieval.js)). Its recipe reads, the listing and each search's embedding and search, each get the search timeout, and a search's embedding and search share 1 between them ([story-arc-retrieval.js](../../src/features/eventbase/story-arc-retrieval.js)). A failure goes on as before: without the router, the turn keeps the normal search, and a router that failed, or answered with no shape it knows, counts as a failed search, so the yellow toast says the memory is incomplete, as for Agent Mode's planner; without the thread pick, the recipe runs without it; without the block cut, the fixed rule cuts the block; without the listing, the turn keeps the normal search; and a failed search costs its hits, counted for the yellow toast. The recipe reads start beside the router, so a turn that keeps the normal search leaves them unread, and the run's end cancels them.

LoreBase's pick, a reply's or Try a pick's, runs in a timed run of its own, `LoreBase's pick`, under the Retrieval timeout plus the Pick timeout (`pickRunTimeLimitMs` in [lorebase-reply.js](../../src/features/lorebase/lorebase-reply.js)), as the reply waits for it (`prepareLoreBesideRetrieval`). The Pick timeout is the last row of the LoreBase model card, in the Standard view: `lorebase_pick_timeout_seconds`, 30 s by default, 10 to 300 s (`pickTimeoutSecondsOf` in [lorebase-reply-core.js](../../src/features/lorebase/lorebase-reply-core.js)), for a slow model on the user's own machine. Its steps are reading the books' keys, listing the vectors of the books this session hasn't read, on Fast and Cheap [Jev] above 100 entries the search's embedding (`getQueryVectors`) and each text's search over every book (`searchCollectionsTogether`), and Jev's call or the LoreBase model's. Either call goes through 1 step, `callStep`, with the Pick timeout as the step's own limit, and its request has no time limit of its own (`timeoutMs: null` to `postChatCompletion` and `askJev`, so the step's signal alone ends it). So a call past it ends the run as slow, "took longer than its 30.0 s limit", with the advice to raise the Pick timeout, and is reported `timed-out`. Similharity's decisions route still gives Jev's own request its 30 s, which Jev's under-a-second answers never come near. The pick can't go on without any of its steps, so a failed step ends the run. The pick tells its own end, with the run's message for its details, so it waits for its work with `settleWithinRun` ([timed-run.js](../../src/shared/timed-run.js)) rather than `runWithinTimeLimit`: a reply's in LoreBase's yellow toast and the tester's report, and Try a pick's in the tester's report and in its answer, worded for a try (`couldNotPickMessage`), which the tester card shows in its own toast, whether the run ended before the pick or in it. The LoreBase model's answer is read after its call's step (`askOnLoreBase`'s `asStep`), so an answer it can't read is told as before. Its picks are held for SillyTavern's World Info scan once both halves are done.

1 hedge rescues a whole batch, so a bigger batch gets more out of each hedge.

</details>

<details>
<summary>When every attempt fails</summary>

When the race went past its first slot, 15 s, and every attempt failed or hung, `callWithHedge` throws an error with `name === 'HedgeFatalError'` and `isHedgeFatal === true`. `RETRY_CONFIG.shouldRetry` and `_insertWithRetry`, EventBase's outer retry in `eventbase-workflow.js`, both check that flag and don't retry, as more retries would only start another round of hedging against the same stalled provider. The user presses Continue later to resume, and the window record keeps it free of duplicates, with Qdrant writing the same points again.

2 failures never become fatal, as a fresh connection sent at once can't beat them:

- A **rate limit**, a 429, or "rate limit" or "too many requests" in the error, as Similharity carries a provider's 429 inside a 500, ends the race at once with that error.
- 4 attempts that **all fail inside the first slot** end it with the last error.

Either way the provider's error reaches the retries, which wait. `RETRY_CONFIG` retries a rate limit, a timeout, and the network words and 502, 503 and 504, up to 4 attempts, 5 s, 8 s and 8 s apart. A bare 500 is retried only when its message holds another of those words. `_insertWithRetry` runs all that 3 times, 5 s and 10 s apart, before EventBase stops. So a rate limit that lasts costs 12 requests over about 80 s, instead of ending the run in 2 s. Neither retries a configuration error, which fails the same way every time.

| Layer | With the hedge on |
| --- | --- |
| The coordinator, overlapping or serial | A hedge-fatal comes up as fatal, the windows stay unmarked, and the user resumes with Continue |
| `_insertWithRetry`, the outer retry, in both modes | Retries anything but an `AbortError`, a hedge-fatal and a configuration error, 3 attempts 5 s and 10 s apart. A hedge-fatal escapes its 3 attempts, and a configuration error stops the run at once |
| `retry` in `src/shared/retry.js`, the inner one | `shouldRetry` is false for a hedge-fatal and a configuration error. Otherwise it retries a `TimeoutError`, a rate limit and the words in `RETRY_CONFIG.shouldRetry`, up to 4 attempts, 5 s, 8 s and 8 s apart |
| The hedge, `callWithHedge` | The first call at 0, copies at 15 s, 30 s and 45 s, and a failed attempt starts the next at once. A hard stop at 60 s. An `AbortError`, a configuration error and a rate limit end the race at once with that error. Attempts that all fail inside the first slot end it with the last one, not as hedge-fatal |
| `insertVectorItems` on the backend, Similharity to SillyTavern to the provider to Qdrant | 1 call per hedge attempt |

</details>

<details>
<summary>The Standard backend, which can't take many calls at once</summary>

The Standard backend, SillyTavern's Vectra through the plugin, can't take many HTTP calls at once: the plugin's answers break under load. 12 parallel POSTs with the hedge gave 2.1 MB 500s of cut-off JSON from the plugin (`[similharity] chunks/insert error: SyntaxError: Unexpected non-whitespace character after JSON at position 2140978`), and a broken Vectra index on disk, most likely from HTTP/2 mixing the answers.

So [standard.js](../../src/features/vector-backend/standard.js) queues its writes: each `insertVectorItems` call is 1 POST, and it waits for the one in flight for its collection, in that collection's `CallQueue` (`_vectraWriteQueues: Map<collectionId, CallQueue>`). That covers a run's batches, a hedge copy 15 s after the first call, which would race it otherwise, and callers writing at once. The queue is keyed by `collectionId`, so different collections still run in parallel, and `insertVectorItems`'s callers never see it. So a Standard user can keep every one of these settings at its default without hitting the plugin's bug.

</details>

<details>
<summary>Key files</summary>

- [vector-api.js](../../src/features/vector-backend/vector-api.js): `callWithHedge`, the `shouldRetry` filter, the `makeProcessBatch` wiring and the `AbortError` short cut
- [eventbase-workflow.js](../../src/features/eventbase/eventbase-workflow.js): `_insertWithRetry`, which lets a hedge-fatal through, and where `eventbase_disable_pipeline` is read
- [standard.js](../../src/features/vector-backend/standard.js): the write queue per collection
- [core-page-markup.js](../../src/features/settings-panel/core-page-markup.js): the Core page's Embedding card, Hedge and Insert batch size, wired in [settings-panel.js](../../src/features/settings-panel/settings-panel.js), which also wires the ChatHistory page's Wait for each batch, drawn by [chathistory-page-markup.js](../../src/features/settings-panel/chathistory-page-markup.js)
- [src/index.js](../../src/index.js): the defaults
- `InternalProject/Vectfox/plans/executed/embedding-resilience-hedge-and-diagnostics.md`: the design, the failures seen and the acceptance criteria

</details>

## Calls that wait their turn

Every queue of calls in VectFox is 1 class, `CallQueue` in [call-queue.js](../../src/shared/call-queue.js). It starts calls first come, first served, so a call that waits is never passed over, however many calls come after it. An urgent call goes ahead of every waiting call that isn't. Each queue sets its own limits:

| Queue | Its limit | Where |
| --- | --- | --- |
| Each model connection's calls: EventBase's extraction, Agent Mode's planner, StoryArc's router, thread pick, block cut, links and name check, LoreBase's pick, by Jev or its model, and its keys, and Entity-Lore's entries | **Rate limit** on Core's EventBase model card, `generation_rate_limit_calls` every `generation_rate_limit_interval` s, off by default, 4 places of it kept for a reply's calls | `modelCallQueueOf` in [model-call-queue.js](../../src/features/llm-provider/model-call-queue.js) |
| Each embedding connection's inserts | **Rate limit** on Core's Embedding card, 60 calls every 60 s by default | `embeddingCallQueueOf` in [vector-api.js](../../src/features/vector-backend/vector-api.js) |
| A StoryArc link pass, and the name check before it | **Events at once**, 1 to 8: events in the one, calls of up to 60 names in the other | `workThroughItems` in [story-arc-jobs.js](../../src/features/eventbase/story-arc-jobs.js) |
| Links put back from a file, or deleted | 8 at once | `_storeLinksOnEvents` in [story-arc-links.js](../../src/features/eventbase/story-arc-links.js) |
| LoreBase's keys | **Entries at once**, 1 to 8, read again as each call ends | [lorebase-keys.js](../../src/features/lorebase/lorebase-keys.js) |
| Entity-Lore's entries | 3 at once | `writeOnPanel` in [entity-lore.js](../../src/features/entity-lore/entity-lore.js) |
| Entity-Lore's saves of its book, and its changes to a chat's record | 1 at a time | same file |
| EventBase's writes to 1 collection | Field writes together, a text edit alone | [eventbase-write-turns.js](../../src/features/eventbase/eventbase-write-turns.js) |
| Standard's inserts into 1 collection | 1 at a time, a task between calls | `_queuedInsert` in [standard.js](../../src/features/vector-backend/standard.js) |
| Lock cleanup's reads of the characters' chat lists | 6 at once | [lock-cleanup.js](../../src/features/settings-panel/lock-cleanup.js) |
| The public API's questions | 1 at a time | [public-api-questions-core.js](../../src/features/public-api/public-api-questions-core.js) |

- **A connection is what a model card picks:** a SillyTavern connection profile, OpenRouter, whose 1 key all of VectFox's manual OpenRouter calls send, or a vLLM or Custom server at its URL. Every feature's calls on 1 connection count in its window together, and calls on another connection never wait for them. An embedding connection is the embedding provider, with its profile when it has one. Local embedding providers wait for no turn.
- **A full window** starts its first waiting call as soon as enough calls leave it, and the calls behind it wait behind it. No call is woken to race another for a free place.
- **A reply's model calls are urgent.** Every call of a timed run is: auto-sync before a reply's extraction, Agent Mode's planner, StoryArc's router, thread pick and block cut, and LoreBase's pick, Jev's rating or its model's, in a reply or in a search you run. They go ahead of the calls waiting that no one waits on, and those leave 4 places of each window free for them, never more than half the window (`CALLS_KEPT_FOR_REPLIES`, `callsKeptForUrgent`). 4 is the most model calls 1 reply makes on 1 connection: auto-sync's extraction of a new window, then StoryArc's router, thread pick and block cut. A turn without StoryArc makes 2, its extraction and Agent Mode's planner. A reply 1 place short waits until the calls filling the window leave it, 30 to 50 s at a 20-call limit in a simulation with a links pass running, past its memory search's 15 s; with as many places as calls, it never waited. Each place kept costs the work no one waits on 1 call a window: a links pass at a 20-call limit runs 16 calls a minute. LoreBase's pick would be a 5th call on the same connection, but Jev's rating goes on Jev's own profile, and High Accuracy is meant for a local model on its own connection.
- **A stop** ends a waiting call's wait at once, and refuses a call that comes after it. Either rejects with a `StoppedWaitingError`, named `AbortError`, takes no place in the window and sends nothing. A call that started runs on, on its own request's signal.
- **Every job's model calls wait with its run's signal** ([timed-run.js](../../src/shared/timed-run.js)), so once the run ends, no call of the job starts, a retry or its next call included. A reply's read has a time limit, and its end cancels the calls it sent. Its calls wait before their step, so their own time limit starts with the call. A job with a Stop button, a StoryArc link pass or name check, a LoreBase writing run or an Entity-Lore run, has no time limit and no steps. Its Stop ends the run, and so does an invalid model, a run of failures, a chat change or a failed save of the lorebook, each where the job stops for it. A call it sent before then finishes and its answer is kept: links stored, keys written, an entry saved. A call it kept from starting counts as stopped, not failed.
- **The limits are read each time a call may start,** so a setting changed during a run applies to the calls still waiting.

## Tokenizing any language

The keyword side of the search cuts text into words, at insert and at query time. It doesn't care about the language. A language with spaces is split on its words, and a language without spaces, like Chinese or Japanese, goes through the browser's own word segmenter.

Insert and query share 1 set of building blocks, so the 2 can never cut the same text differently.

<details>
<summary>Technical detail</summary>

| Part | What |
| --- | --- |
| The shared building blocks | `src/features/keyword-search/script-segmentation.js`: `CJK_SPAN_RE`, `CJK_CHAR_RE`, `KANA_RE`, `LATIN_TOKEN_RE`, `NON_WORD_RE`, `localeForSpan()`, `getSegmenter()` |
| Insert | `src/features/keyword-search/bm25-scorer.js`: `tokenize()`, which `encodeSparseVector()` in `src/features/vector-backend/sparse-vector-encoder.js` calls |
| Query | `src/features/keyword-search/query-keyword-extractor.js`: `extractQueryKeywords()` and `isCJKToken()` |
| Stop words | Picked per mode through `src/features/keyword-search/language-modes.js` (`LANGUAGE_MODES`) and `isStopWord()` in `stop-words.js`. Each CJK tokenizer mode names its `stopLocales`, like `korean` with `['en','ko']`, and only those lists are read. English is always on |

- **Scripts with spaces**, Latin, Cyrillic, Greek, Arabic and so on, are split by Unicode-aware patterns: `LATIN_TOKEN_RE` (`\p{L}...`) for query keywords, `NON_WORD_RE` (`[^\p{L}\p{M}\p{N}_\s]`) for BM25. Accents stay, so `café`, `niño` and `résumé` stay whole.
- **Scripts without spaces**, CJK Han, Kana, Hangul, Thai, Lao, Myanmar and Khmer, are matched by `CJK_SPAN_RE`, sent to the right `Intl.Segmenter` locale by `localeForSpan()`, and split into pairs of characters when that API isn't there.
- **Adding a language** is 1 Unicode range in `CJK_SPAN_RE` and `CJK_CHAR_RE`, and 1 `[/range/, 'locale']` line in `SCRIPT_LOCALE_MAP`. Nothing else changes.
- **Combining marks** (`\p{M}`) stay in `LATIN_TOKEN_RE` and `NON_WORD_RE`, so Indic words, with their matras and virama, and Arabic ones, with their harakat, stay whole instead of falling apart.

**Stop words follow the CJK tokenizer dropdown,** not 1 list of everything. `language-modes.js` holds 1 record per mode with its `stopLocales`, and `tokenize()` at insert and `extractQueryKeywords()` at query both filter with `isStopWord(token, stopLocalesForMode(mode))`. A Korean collection reads `['en','ko']` only, never the Chinese list. Traditional and Simplified are told apart only by the `jieba_tw` and `jieba` modes.

- **Adding a language's stop list** is an `ITS_STOP_WORDS` array, 1 `xx: ITS_STOP_WORDS` line in `STOP_WORDS_BY_LOCALE` (`stop-words.js`), and 1 record in `LANGUAGE_MODES`. The dropdown, the enum and the choice all come from that array.
- **A stop list only adds.** A mode whose `stopLocales` name no list just skips the filter, and its text still tokenizes, indexes and searches.
- **Qdrant collections vectorized under the old single list,** A3 only: their sparse vectors may still hold other languages' stop words, while queries filter per mode, always a subset. The only words that can differ are another language's stop words inside this collection's text, which the different alphabets make rare. It's not a crash or lost data, and dense search isn't affected. Vectorizing again lines it up, and nothing forces it. A1 and A2 work out BM25 at query time, so they aren't affected.

**What's supported.** Officially, CJK and English. Accented Latin (Spanish, French, Vietnamese...), Cyrillic, Greek, Arabic, Thai and others tokenize correctly for BM25, but have no stemmer of their own (Porter is English only, and skipped for CJK) and no stop words beyond English and CJK. They work, they're not tuned.

This is about the keyword side only. Dense search was always language-neutral, as the embedding model does it. `query-keyword-extractor.js` picks the query keywords A1 and A2 score. A3's sparse query vector is `encodeSparseQuery`, which runs `tokenize()` over the whole query in the browser and is sent to the server as `sparseQueryVector`.

</details>

## Agent Mode

Agent Mode is a small planner model that runs beside EventBase's normal search. It reads the recent chat, not the normal search's hits, and writes up to 6 more searches from other angles, which run at once against Qdrant.

It only ever adds. The normal search keeps every seat it won, and the planner's searches add up to 5 events from outside its results. It needs Qdrant, and it doesn't run in StoryArc mode, whose router, thread pick and block cut use the link model instead. [The search](../features/search.md#agent-mode) is the user's side.

<details>
<summary>The files and the flow</summary>

| File | What it does |
| --- | --- |
| [prompts-i18n.js](../../src/features/eventbase/prompts-i18n.js) | The planner's system prompt per language mode (`_PLANNER_PROMPTS`, read through `getAgenticPlannerPrompt(mode)`), and its user message (`buildPlannerUserMessage`: the recent chat and the current message) |
| [agentic-retrieval.js](../../src/features/eventbase/agentic-retrieval.js) | `retrieveEventsForTurn(params)`, the search's 1 entry point, which picks a turn's path: StoryArc mode, Agent Mode or the plain search. Runs the planner beside the normal search and sends out its searches. `_resolveAgenticLLMConfig()` takes what the planner inherits from the `chat_*` fields |
| [planner-seats-core.js](../../src/features/eventbase/planner-seats-core.js) | `seatPlannerHits`, the pure rule for the seats the planner's searches add |
| [eventbase-workflow.js](../../src/features/eventbase/eventbase-workflow.js) | Calls `retrieveEventsForTurn` on every turn |
| [agentmode-page-markup.js](../../src/features/settings-panel/agentmode-page-markup.js) | The AgentMode page's cards: Agent Mode (the switch, searches per reply, chat turns read), Planner model (provider and model inheritance, URL, keys, token cap) and Timeouts. [settings-panel.js](../../src/features/settings-panel/settings-panel.js) wires them |

```
retrieveEventsForTurn(params)
 ├─ StoryArc mode on > router, recipe, or the plain search. No planner
 ├─ Agent Mode off, or not Qdrant > the plain search
 └─ _retrieveWithPlanner(params)
      ├─ retrieveEvents(params)                     (the normal search, as it is)
      ├─ _searchPlannedQueries(params), beside it
      │    LLM input: the last N turns and the current user message
      │    LLM output: { queries: string[], rationale: string }
      │    per planner query: its embedding, then searchEventCollection per collection
      └─ seatPlannerHits(...)                       (up to 5 events from outside the normal search's pool)
```

The result is the normal search's events, then the added ones, with no second ranking. An added event passes the same minimum importance, context filter and duplicate rule as the normal search's.

The planner's call, each query's embedding and each of its searches are steps of the EventBase search's timed run (see The read side's own limit, under Embedding calls that don't get stuck): the planner's call keeps its own limit, `agentic_retrieval_timeout_ms`, and a query's embedding and searches share one `agentic_retrieval_query_timeout_ms` between them, as the run's budget holds 1 search timeout for them. Each failure continues, and the run's end cancels them all. The wait for its turn on the planner's connection ([Calls that wait their turn](#calls-that-wait-their-turn)) runs before the planner's step, so it ends with the run but isn't a step.

</details>

<details>
<summary>The settings</summary>

All in `src/index.js`'s defaults:

```js
agentic_retrieval_enabled                false       // the switch
agent_provider                           ''          // '' is Same as EventBase model: chat_provider and chat_vllm_url, or its profile
agent_connection_profile_id              ''          // the SillyTavern connection profile, read only while agent_provider is 'connection_profile'
agent_model                              ''          // '' is chat_model, whichever provider runs the planner
agent_vllm_url                           ''          // read only while agent_provider is 'vllm' ('' is chat_vllm_url)
agentic_retrieval_chat_depth             3           // past chat turns sent to the planner (slider 1 to 10)
agentic_retrieval_max_queries            6           // the most searches the planner writes (slider 1 to 6)
agentic_retrieval_timeout_ms             30000       // the planner's LLM call
agentic_retrieval_query_timeout_ms       10000       // each search, its embedding and searches together; a straggler is cancelled and dropped
agentic_retrieval_max_tokens             2000        // the planner's output token cap
```

- **Keys are SillyTavern's own secrets.** Manual OpenRouter and vLLM send the active key of `SECRET_KEYS.OPENROUTER`, or of `CUSTOM` or `VLLM` for vLLM, and a connection profile sends the key it names, which SillyTavern adds on its server ([connection-profiles.js](../../src/sillytavern/connection-profiles.js)). VectFox has no key settings.
- Both timeouts run inside the EventBase search's bound and are added to it.
- **Inheritance is 1 rule,** `resolveInheritedConnection` in [inherited-connection.js](../../src/features/llm-provider/inherited-connection.js), and Agent Mode is the one model that inherits. Same as EventBase model takes the EventBase model's provider and Base URL, or its profile. A blank model takes its model on any provider. The page's own Base URL counts only while the page picks vLLM itself. While the EventBase model runs on a profile, its hidden Model and Base URL are never read, so a blank box fails with a reason. `_resolveAgenticLLMConfig(settings)` is its 1 caller for the planner.
- Each LLM model's Profile dropdown, Jev's included, opens on **Disabled**, which can be picked and stores an empty profile ID: the state with no profile chosen, which each model's check already refuses (`profileSelectOptions` with `pickableEmptyText` in [connection-rows-core.js](../../src/features/settings-panel/connection-rows-core.js)). Embedding's opens on **Choose a profile**, which can't be picked.

</details>

<details>
<summary>The log, the failures and the debug fields</summary>

Its lines go through `log.domain('agent', level, ...)` with the `[VectFox-Agentic]` prefix, so they're easy to grep and apart from `[EventBase]` and `[Qdrant]`. Steps 1, 2, 4, 10 and 11 log at `lifecycle`, the rest at `verbose`, and step 3's snippets and step 9's lines per search at `trace`. Each round logs, in order:

1. `mode=ON  trigger=user_message_len=<N>`, with 2 spaces after `ON`
2. `Chat turns read: <depth>`
3. `Narrative context preview`: a snippet of about 50 words per turn, what the planner really sees, as many as `agentic_retrieval_chat_depth`
4. `LLM prompt size: system+user approx <T> tokens (<a>+<b> chars)`: the size only, not the prompt. The fixed system prompt is in `prompts-i18n.js`, and step 3 shows the part that changes
5. `LLM call complete: <ms>ms`, with the prompt, completion and total tokens when the provider gives them
6. `Planner output:` and the LLM's whole JSON answer, its searches and rationale
7. `Qdrant fanout: <N> queries × <M> collection(s) = <X> parallel calls`
8. `Qdrant fanout complete: <ms>ms`
9. `Per-query hits:`, 1 line per search and collection, with its top score
10. `Final: <pre> pre-search seats + <added> added from <hits> planner hits`
11. `Total wall-clock: <ms>ms (LLM=<ms>ms, fanout=<ms>ms)`

The times: the LLM call around its connection queue's `run`, so the wait for its turn counts in it, the searches around their `Promise.all`, and the total from the start of `_retrieveWithPlanner` until its seats are chosen, the normal search included. Each step's own time, each search's embedding included, is in the run's console line (`Steps:`), which logs at `verbose`, and whenever the run ends early.

Every failure falls back to the normal search:

| Failure | What happens |
| --- | --- |
| `agentic_retrieval_enabled = false` | No planner, the same as the plain search |
| `vector_backend !== 'qdrant'` | No planner and no log line. A sticky warning titled `VectFox — Agent Mode not running` says it needs Qdrant, once a page load (`notifySetupIncomplete`), and the plain search runs |
| No model, OpenRouter key or vLLM URL (a vLLM key is optional), an unknown provider, or a profile it can't use | Skipped, warning `mode=SKIPPED reason=<the problem>`: `missing_model`, `missing_openrouter_api_key`, `missing_vllm_url`, `unknown_provider_<name>`, or the profile's problem in a sentence. The same sticky warning says what to fix |
| The planner's LLM call throws, times out or answers bad JSON | A warning, and the normal search alone |
| The planner gives 0 valid searches, after `_validateAndTrimQueries` | Logged, and the normal search alone |
| 1 of the N searches fails or passes `agentic_retrieval_query_timeout_ms` | Its request is cancelled, that search adds `[]` with a warning, and the others still seat |
| Every search fails | No seats added, and the normal search's events stay |
| `liveCollectionIds` is empty | No searches, and the normal search alone |
| The EventBase search's run ends while the planner or a search runs, at its time limit or as the normal search failed | Their requests are cancelled, and the turn gets no EventBase memory, as the normal search's run ended |

**The rule:** Agent Mode must NEVER give a worse result than the plain search. `retrieveEventsForTurn` is built so that on any failure it gives the events `retrieveEvents` would have. Its `debug` object then gains `failedSearchCount` and `searchFailureMessage`, and the turn shows the toast that its memory search failed. An invalid model shows the sticky invalid-model popup instead.

When it runs, the `debug` object it gives back gains these, for benchmarks and diagnostics:

```js
{
  agenticMode: true,
  agenticQueries: string[],     // the planner's searches that ran, after the check
  agenticRationale: string,     // the planner's 1-sentence rationale
  agenticLLMMs: number,
  agenticFanoutMs: number,
  agenticTotalMs: number,
  agenticHitCount: number,      // hits across the planner's searches, before the seats
  agenticAddedSeats: number,    // events added beside the normal search's
}
```

</details>

## The Similharity plugin

Similharity is VectFox's server plugin. On Qdrant it's required, as every insert, search and listing goes through it. On Standard it's an upgrade: Standard has to work fully without it, and with it gets the keywords, importance and real scores the plugin stores and gives back.

<details>
<summary>The version check</summary>

VectFox warns when the installed plugin is older than it needs. The code is `checkSimilharityVersion()` in `src/app/network-startup.js`, which the network start-up runs:

- The floor is `similharity_minimum_version` in VectFox's `manifest.json`, its 1 place. It's a floor, not an exact match (`isSimilharityVersionBehind` in `src/shared/similharity-plugin.js`), so a newer plugin passes. Raise it only when VectFox needs a newer plugin feature.
- The installed version comes from the `/health` probe `checkPluginAvailable()` already made (`similharityStanding()`), so every plugin build reports one, at no extra request.
- Below the floor, or with no version, it logs a `log.warn(...)` and shows a `toastr.warning` telling the user to restart SillyTavern so it updates the plugin, or to install it again with git when it came from a ZIP. It's a soft warning, and start-up carries on. Embedding on a llama.cpp, KoboldCPP or Custom profile is the exception: below the floor it stops before any request, see the rule below.
- No plugin installed says nothing, since that's a supported setup, except for embedding on those 3 kinds of profile.

To find it, grep `similharity_minimum_version`.

</details>

<details>
<summary>Built for 1 user on 1 machine</summary>

VectFox with Similharity is built for 1 person's SillyTavern, on their own machine or private LAN. It's NOT built for the open internet, for several users who don't trust each other sharing 1 SillyTavern, or for hostile input. That's on purpose.

1 thing a reviewer might flag, and how I think about it: there's no SSRF guard on the plugin's embedding routes. Routes like `getVectorsForSource` take the URLs the user set (`apiUrl`, `ollama_url`, `vllm_url`) and fetch them on the server, with no list of allowed hosts. Those URLs are meant to be `127.0.0.1` or LAN addresses, for a self-hosted embedding server. A list of allowed hosts would either break that, or only look like security at the plugin, as anyone on the same LAN who can reach Qdrant's port already has the same read and write access whatever the plugin does.

The bigger picture is that this whole project is for personal use, not for many users. Even Qdrant's open-source build ships without users and passwords by default, and doing several users properly takes role-based access control, which is way overkill for someone who just wants a SillyTavern memory on their PC or closed LAN. Requiring it would defeat the whole "runs out of the box for personal use" point. A setup that can't trust everyone on its network needs that access control AND a list of allowed hosts in the plugin, neither alone is enough, and I'm aiming at the simpler case on purpose.

If you do run SillyTavern for several people, know VectFox's limits. SillyTavern itself keeps each user's data apart with `enableUserAccounts = true` (a folder per user, `vectors/` included, passwords, SSO). But Qdrant has no users by default, so a shared Qdrant has no idea who owns which collection, and 2 SillyTavern users on 1 Qdrant can read and write each other's VectFox collections. Give each user their own Qdrant, or a container each, if that matters to you.

The full reasoning is in `InternalProject/Vectfox/plans/executed/review-fix.md` §H-4, and the plugin's header (`index.js` in Similharity) says the same.

</details>

<details>
<summary>When the plugin is needed</summary>

| Backend | The plugin |
| --- | --- |
| Qdrant | Required. Every insert, search, chunk listing and management goes through it |
| Standard (Vectra), embedding on Transformers, Ollama (by hand or on a profile), OpenRouter or vLLM | Optional, an upgrade only. Standard has to work fully without it |
| Standard (Vectra), embedding on a llama.cpp, KoboldCPP or Custom profile | Required, at the floor or later. SillyTavern's own `/api/vector/*` routes take no key ID and would send the slot's active key, so insert, search and the search over several collections stop before any request without the plugin (`refuseSillyTavernEmbeddingRoute`), and below the floor (`resolveProviderApiUrl`) |

What it adds on Standard, when it's installed:

| | Without the plugin | With it |
| --- | --- | --- |
| Insert | SillyTavern's `/api/vector/insert` | The plugin's `/chunks/insert`, which adds keywords and importance |
| Search | SillyTavern's `/api/vector/query` | The plugin's `/chunks/query`, which gives the metadata with the results |
| Chunk listing (View Chunks) | Not possible | The plugin's `/chunks/list`, with the whole text and metadata |
| Chunk editing, text and metadata | Not possible | The plugin's `/chunks/{hash}/text` and `/metadata` |
| Stats | The count of hashes only | The plugin's `/chunks/stats`, with more |
| Finding collections | The registry only | The plugin's `/collections`, which scans the folders |

The search over several collections uses SillyTavern's `/api/vector/query-multi` with or without the plugin. On a llama.cpp, KoboldCPP or Custom profile the "without" column doesn't apply: those refuse there, and the search over several collections embeds the text once and searches each collection through the plugin's `/chunks/query`.

The rules for new code:

- **The Standard backend** (`src/features/vector-backend/standard.js`): every plugin call MUST check `this.pluginAvailable`, and every such call MUST have a fallback to SillyTavern's own API, except on a llama.cpp, KoboldCPP or Custom profile, where the fallback is `refuseSillyTavernEmbeddingRoute`, never SillyTavern's own route. No plugin call without the check.
- **The UI and other modules**, outside `src/features/vector-backend/`: check `browserState.pluginAvailable` in the UI, or make a health check, before calling the plugin, and show a plain message when it's not there, never an unhandled error.
- **Import, export and the fork** (`src/features/collections/collection-export.js`): `insertChunksWithVectors`, the write of an import and of a branch's fork, goes through the backend's own `insertVectorItems`, the route every live write takes. On Standard that's the plugin's `/chunks/insert` when it's installed, which stores the vectors and the payload as they come, and SillyTavern's own route with the provider's fields when it's not. So a copy works wherever a live write works, and fails only where every write fails. Each copied point keeps the hash it was exported with, as EventBase finds an event by its event ID's hash (`eventPointHash`); an import gives a chunk with no hash its text's. An export reads through the plugin's `/chunks/list`, so a file with vectors comes from an install that has the plugin.

Why a copy takes the live route: SillyTavern's own `/api/vector/insert` uses vectors already made (its `embeddings` map) only on WebLLM and KoboldCpp. On every other provider it embeds each text again, from the provider fields the request carries, and it stores only the hash, text and index. A copy sent there on a route of its own, without those fields, failed on vLLM with `Invalid URL: undefined/v1/embeddings`, and lost its events' payload where it got through.

</details>

## The e2e tests in 3 setups

`tests/Eventbase-test.spec.js` runs against a live SillyTavern, and VectFox runs in 3 setups: no plugin, the plugin without Qdrant, and the plugin with Qdrant. Each setup can run some tests and not others.

A test that can't run in your setup skips softly instead of failing. That matters because the suite runs in serial mode, where 1 hard failure stops every test after it. Without the soft skip, a user with no plugin would stop at the first Qdrant test, TEST 002, and never reach the Standard tests that do work for them. So in every setup, `npm run test:e2e` runs clean.

<details>
<summary>The setups and the tests</summary>

| # | Setup | The plugin's probe | Qdrant settings | Backend | Who runs it |
| --- | --- | --- | --- | --- | --- |
| 1 | No plugin | `/api/plugins/similharity/health` gives no JSON | | Standard, SillyTavern's own API only | A fresh SillyTavern, the least that works |
| 2 | Plugin, no Qdrant | `/health` gives `{status: 'ok'}` | `qdrant_url` and `qdrant_host` empty | Standard, with the plugin | Someone with the plugin for its metadata and scores, without Qdrant |
| 3 | Plugin and Qdrant | `/health` gives `{status: 'ok'}` | `qdrant_url` or `qdrant_host` set, and Qdrant reachable | Qdrant, the whole A3 path | The full setup, with everything |

| Test | What it checks | Setup 1 | Setup 2 | Setup 3 |
| --- | --- | --- | --- | --- |
| 000 | Every VectFox file loads from the deployed copy | Runs | Runs | Runs |
| 002 | Qdrant EventBase | Skips, no plugin | Skips, no Qdrant | Runs |
| 003 | Qdrant end to end: a locked EventBase collection gives results | Skips, no plugin | Skips, no Qdrant | Runs |
| 004 | The Database Browser on Qdrant, an EventBase collection | Skips, no plugin | Skips, no Qdrant | Runs |
| 006 | Standard EventBase and `parseEmbedText` | Runs | Runs, the plugin helps | Runs, the plugin helps |
| 007 | Standard end to end: a locked EventBase collection gives results | Runs | Runs, the plugin helps | Runs, the plugin helps |
| 008 | The Database Browser on Standard with the plugin | Skips, no plugin | Runs | Runs |
| 009 | The Database Browser on Standard, the path without the plugin | Runs | Runs, forcing `pluginAvailable=false` | Runs, forcing `pluginAvailable=false` |
| 012 | Import across backends, Qdrant and Standard | Skips, no plugin | Skips, no Qdrant | Runs |
| 013 | A made-up Qdrant round trip of EventBase | Skips, no plugin | Skips, no Qdrant | Runs |
| 014 | Auto-sync catching up: the window record keeps windows from being read twice | Runs | Runs | Runs |
| 015 | Auto-sync after a window size change: the start marker drops the old windows | Runs | Runs | Runs |
| 016 | `stampAutoSyncMarker`'s placement (branch A's early exit, B with no collection and C with an empty one, both at the floor, a new stamp writing over, and `'chatLength'`) | Runs | Runs | Runs |
| 017 | Pause (`enabled=false`) keeps a locked EventBase collection out of the search, and Resume brings it back with its lock | Runs | Runs | Runs |
| 019 | The AutoSync refresh only mirrors: locks, auto-sync and the pause are the same after 3 calls | Runs | Runs | Runs |
| 023 | Waiting for the latest turn: a swipe on the open turn is never read | Runs | Runs | Runs |
| 024 | EventBase's LLM read, a real provider round trip, skipping softly without a chat model | Runs | Runs | Runs |
| In all | | 11 pass, 6 skip | 12 pass, 5 skip | 17 pass, 0 skip |

"The plugin helps" means the test runs the same either way, but the plugin upgrades the path underneath: a real `vectorScore` and metadata, instead of SillyTavern's own route ([Standard, with and without Similharity](hybrid-backend-comparison.md#standard-with-and-without-similharity)).

</details>

<details>
<summary>What skips them, and why a Qdrant that's down only skips</summary>

| Helper | Used by | Skips when |
| --- | --- | --- |
| `skipIfQdrantUnavailable()` | TEST 002 to 004, 012 and 013 | The plugin's probe fails, OR `qdrant_url` and `qdrant_host` aren't set in `extension_settings.vectfox`, OR Qdrant is set but can't be reached, which puts a WARNING in the skip reason |
| `skipIfNoPlugin()` | TEST 008 | The plugin's probe fails |
| none | TEST 000, 006, 007, 009, 014 to 017, 019, 023 and 024 | They run in every setup |

What the ones with no helper check:

- **000**: every VectFox file loads from the deployed copy.
- **006 and 007**: real backend round trips, Standard's embedding and a search through a chat lock, on SillyTavern's own path too, so they aren't "skip without the plugin".
- **009**: forces `pluginAvailable = false` on the shared backend, whatever is installed, to run the path without the plugin even on a machine that has everything.
- **014 to 016**: pure functions of auto-sync, the window record, the start marker and `stampAutoSyncMarker`. See [Auto-sync](auto-sync.md#the-3-layers-together).
- **017**: a Standard round trip. A paused collection's event stays out of EventBase's memory though it's locked, and Resume keeps the lock.
- **019**: a contract in memory. The refresh leaves the locks, auto-sync and the pause as they were. See [Manual and automatic paths](auto-sync.md#manual-and-automatic-paths).
- **023**: the wait for the latest turn.
- **024**: a real LLM round trip, which logs `[SKIP]` when no model is set.
- 014 to 016 and 019 need no plugin and no backend, as they work on `extension_settings.vectfox` and the registry directly.

**A Qdrant that's set but down** is a soft skip with a WARNING in its reason, NOT a failure:

- A common setup-2 user installed Qdrant once, took it down, and kept VectFox's settings. They're a Standard user now.
- Failing the Qdrant tests on them would confuse them, as nothing is wrong with their setup. They just don't use Qdrant.
- In serial mode, 1 failure stops the rest, the exact thing we don't want for a user whose TEST 006 to 009 would all pass.

If Qdrant IS broken, for the wrong reason, and you care, the WARNING in the skip is the sign. The plugin's probe (`/health`) and Qdrant's (`/backend/init/qdrant`) are separate, so the test says which one failed.

**How the skip works:**

- A spec-level `test.skip(condition, reason)` in [tests/Eventbase-test.spec.js](../../tests/Eventbase-test.spec.js), through `skipIfQdrantUnavailable()` and `skipIfNoPlugin()`, marks the test skipped in the Playwright report.
- Checks inside the page log `[SKIP]` lines, which `assertPassed()` takes as a soft pass, with no `[FAIL]` and no `[PASS]` needed. That's a second net for any case the spec-level check misses.
- The plugin's probe, `/api/plugins/similharity/health`, is cached in the spec's `_pluginAvailableCache`, so the suite asks it at most once.

</details>

## Reading the values in the console

A few lines to paste in Chrome's console to see what EventBase names a chat by: the chat's UUID, the persona's handle and the character's name.

```js
const ctx = SillyTavern.getContext();
const chatUUID = ctx.chatMetadata?.integrity || ctx.chatId;
const handleId = (ctx.name1 || 'user').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_|_$/g, '').substring(0, 30) || 'user';
const charName = (ctx.name2 || 'chat').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_|_$/g, '').substring(0, 30) || 'chat';
console.log({ chatUUID, handleId, charName });

// The chat's integrity, and the chat file it falls back to without one
(() => {
const md = SillyTavern.getContext().chatMetadata;
return {
integrity: md?.integrity || '(missing, using the chatId instead)',
chatFile: SillyTavern.getContext().chatId,
};
})()
```

Basically, VectFox reads a chat into events once, searches them before every reply, and every safety net on this page is there so a slow provider or a missing plugin costs a turn, never the run.

[Collections, locks and routing](collection_helper.md) · [Auto-sync](auto-sync.md) · [Hybrid search](hybrid-backend-comparison.md) · [Back to the README](../../README.md)
