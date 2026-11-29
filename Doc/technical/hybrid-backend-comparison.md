# Hybrid search: the 3 paths, inside

These are my notes on how VectFox's search really runs, for whoever works on its code. [The search](../features/search.md) explains A1, A2 and A3 in plain words. This page is the inside: which path a search takes, where each step runs, and which setting reaches which path.

## What's on this page

- [Which path a search takes](#which-path-a-search-takes)
- [A1: BM25 re-rank](#a1-bm25-re-rank)
- [A2: hybrid in the browser](#a2-hybrid-in-the-browser)
- [A3: Qdrant's own hybrid](#a3-qdrants-own-hybrid)
- [The tokenizer lock](#the-tokenizer-lock)
- [EventBase's ranking, on the server](#eventbases-ranking-on-the-server)
- [Standard, with and without Similharity](#standard-with-and-without-similharity)
- [Collection-wide word rarity](#collection-wide-word-rarity)
- [Which setting reaches which path](#which-setting-reaches-which-path)
- [What isn't wired](#what-isnt-wired)
- [When A1 or A2 is good enough](#when-a1-or-a2-is-good-enough)
- [Key files](#key-files)

## Which path a search takes

Almost every search goes through 1 function, `queryCollection` in `src/features/vector-backend/vector-api.js`. It picks the path from 2 things: the backend, and the keyword scoring method. The exception is EventBase on Qdrant with its ranking on the server, the default, which asks Qdrant directly ([EventBase's ranking, on the server](#eventbases-ranking-on-the-server)).

```
Qdrant?
  yes > hybrid_native_prefer not false (default true)?
          yes > A3
          no  > keyword_scoring_method is 'hybrid'? A2 : A1
  no, Standard > keyword_scoring_method is 'hybrid'? A2 : A1
```

So on Qdrant it's A3, and there's no switch for it in the UI. `hybrid_native_prefer` has no control of its own: changing the Vector backend sets it, true on Qdrant and false on Standard. Set false by hand in settings.json while on Qdrant, it sends Qdrant's searches to A1 or A2, for testing, and turns EventBase's ranking on the server off too.

Which method counts depends on who's searching. EventBase never reads the **Method** on the Core page. Every event search builds its settings with `eventSearchSettings()`, which swaps in `eventbase_keyword_scoring_method`, `'bm25'` by default and not in the UI. So EventBase on Standard is A1, whatever the Core page says, and the Method steers only the Database Browser's search.

<details>
<summary>Technical detail</summary>

- `queryCollection` embeds the query once (`getQueryVector`, through Similharity's `/get-embedding`), and every path and every fallback reuses that vector. A failed embedding is tried once more after 1 second, unless the configuration is wrong. That's the only retry on the read side.
- The test is `(backend.supportsHybridSearch() && hybrid_native_prefer !== false) || keyword_scoring_method === 'hybrid'`. The Standard backend keeps the base class's `supportsHybridSearch()`, which is false. Qdrant's is true. So with `hybrid_native_prefer` false on Qdrant, EventBase, whose method is `'bm25'`, gets A1.
- `applyBackendHybridDefaults` in `settings-panel.js` writes `hybrid_native_prefer` on every change of the Vector backend, and fills in `keyword_scoring_method` and `hybrid_fusion_method` when they're empty, without touching the values a user tuned.
- `hybridSearch` in `src/features/vector-backend/hybrid-search.js` then runs Qdrant's hybrid or the browser's. It's the ONE place the hybrid path falls back: when Qdrant's request fails, it runs the browser's fusion once. `QdrantBackend.hybridQuery` throws instead of degrading on its own. The exception is a vector size mismatch, which returns nothing with a warning, as every path would fail the same.
- `queryMultipleCollections`, the Database Browser's search over several collections, routes the same way.
- EventBase's searches build their settings with `eventSearchSettings()` in `src/features/eventbase/eventbase-search.js`, which `eventbase-retrieval.js`, `agentic-retrieval.js`, `story-arc-retrieval.js` and `story-arc-links.js` reach directly or through `searchEventCollection()`:

```js
export function eventSearchSettings(settings, threshold = settings.eventbase_score_threshold ?? 0) {
    return { ...settings, keyword_scoring_method: settings.eventbase_keyword_scoring_method || 'bm25', score_threshold: threshold };
}
```

- The Database Browser's search passes the settings as they are (`queryMultipleCollections` in `database-browser.js`), so the Method reaches it.
- Don't call `hybridSearch()` from EventBase code. It works at the backend level and returns raw `{ hashes, metadata }`, so it skips `queryCollection`'s routing, the store's schema and the fields EventBase fills in (`score`, `importance`).

</details>

## A1: BM25 re-rank

A1 is a vector search with a second opinion. It takes what the vector search found, scores each one again by its words, and blends the 2 scores. It can reorder those results, but it can't add one the vector search missed.

<details>
<summary>Technical detail</summary>

- Runs in the browser. The vector search fetches `getOverfetchAmount(topK)` candidates, which is `topK × 2`, at least 10 and at most 100.
- The score is `0.5 × vectorScore + 0.5 × (BM25 / maxBM25)`, in `applyBM25Scoring` (`src/features/keyword-search/bm25-scorer.js`).
- The knobs that reach it: `bm25_k1`, `bm25_b`, `bm25_use_corpus_idf` and `hybrid_keyword_level`.

</details>

## A2: hybrid in the browser

A2 scores the vector search's pool by meaning and by words, and gives each result 1 score that blends the 2, a bit more meaning than words. A result that matches both ways gets a small bonus, and one that matches only 1 way takes a penalty. It's still the vector search's pool, so like A1 it can't find a word match the vector search missed.

<details>
<summary>Technical detail</summary>

- `clientSideHybridSearch` in `hybrid-search.js`: 1 vector query for `min(topK × 3, 100)` candidates, then BM25 over those candidates, their title and tags included, then the fusion, picked by `hybrid_fusion_method`.
- **RRF**, the default (`reciprocalRankFusion`, with `hybrid_rrf_k` 60): the 2 rankings give each result an RRF score, but the final order comes from a blend. BM25 is squashed to 0 to 1 as `s / (s + 3)`. A result with both is `0.55 × vector + 0.45 × words`, times a bonus of up to 8% (`1 + 0.08 × the smaller of the 2`). A vector-only one is `vector × 0.55`, a words-only one `words × 0.60`, and one with neither `0.25 ×` its RRF rank. The RRF rank only nudges the first 3 kinds, by 5% to 10%. Then the list is sorted by that score.
- **Weighted** (`weightedCombination`): each list's scores are min-max normalized, then added up, `hybrid_vector_weight × vector + hybrid_text_weight × words`, 0.5 each by default.
- BM25's word rarity comes from the whole collection while `bm25_use_corpus_idf` is on, the default, else from the candidates alone. See [Collection-wide word rarity](#collection-wide-word-rarity).
- A2 is also what A3 falls back to, when Qdrant's hybrid request fails.

</details>

## A3: Qdrant's own hybrid

A3 does it all inside Qdrant, in 1 request. Every event is stored with 2 vectors: the meaning vector, and a keyword vector. A search runs both over the whole collection, and Qdrant merges the 2 lists itself.

That's the real difference. A1 and A2 can only score again what the meaning search brought back. A3's keyword search is its own search, over every event. So the 1 event that says "Fireball" is found by its word, even when its meaning vector ranks it 300th.

<details>
<summary>How 1 search runs</summary>

1. `queryCollection` embeds the query and calls `hybridSearch`, which calls `QdrantBackend.hybridQuery` (`src/features/vector-backend/qdrant.js`).
2. `hybridQuery` checks [the tokenizer lock](#the-tokenizer-lock) first, then encodes the query as a sparse vector, `encodeSparseQuery` in `sparse-vector-encoder.js`, with the exact same `tokenize()` the insert used.
3. It posts to Similharity's `/api/plugins/similharity/chunks/hybrid-query` with the query vector, the sparse vector and the tenant filter. With the vector there, the plugin doesn't embed. It embeds `searchText` only for a caller that sends no vector.
4. The plugin's `hybridQueryNative` (`qdrant-backend.js` in Similharity) sends Qdrant 1 request:

   ```json
   {
     "prefetch": [
       { "query": "<dense vector>", "limit": "<prefetchLimit>", "filter": "<tenant>" },
       { "query": "<sparse vector>", "using": "text_sparse", "limit": "<prefetchLimit>", "filter": "<tenant>" }
     ],
     "query": { "fusion": "rrf" },
     "limit": "<topK>",
     "with_payload": true
   }
   ```

   `prefetchLimit` is `topK × 4`. Qdrant runs both legs, scores the keyword leg with BM25 against the whole collection, through the `idf` modifier, and fuses the 2 by RRF.

5. At the same time, `hybridQuery` runs a plain dense search of the same vector, `prefetchLimit` wide, for each result's cosine. An RRF score only says the rank, not how close a result is, so no threshold can read it. The `score` `hybridQuery` returns is that cosine. The order stays RRF's, and the fused score is kept as `fusionScore`. A keyword-only hit outside the dense search scores 0, so any threshold above 0 drops it, on purpose.
6. When Qdrant's request fails, `hybridQuery` throws and `hybridSearch` runs A2's fusion instead.

</details>

<details>
<summary>What's stored, and searching several collections</summary>

- Every Qdrant collection VectFox writes is created with `sparse_vectors: { text_sparse: { modifier: 'idf' } }` (the insert sends `nativeSparse: true`), and every point gets both vectors, the unnamed dense one and `text_sparse`.
- The browser builds the sparse vector at insert (`encodeSparseVector`), from the event's text with its keywords. A token's index is its 32-bit FNV-1a hash, and its value is how many times it occurs. Qdrant works out the word rarity across the collection.
- A collection made before sparse vectors has no `text_sparse`, so its hybrid request fails, and each search of it falls back to A2's fusion. Nothing adds the vectors to it. Reading the chat again into a new collection does.
- LoreBase searches every book of a reply in 1 request per text (`searchCollectionsTogether` in `vector-api.js`, then `QdrantBackend.hybridQueryCollections`): all the books' tenants listed in 1 filter (`content_type_any`, Similharity 3.4.13 on). Its scores are the RRF scores, as no threshold reads them.

</details>

## The tokenizer lock

A3's keyword vectors are cut with the CJK tokenizer that was set when the events were stored. Change the tokenizer afterwards, and the query's words get cut differently from the stored ones, so they never match.

It's like the index at the back of a book. If it was made by splitting "ice cream" into 2 words, a reader looking up "icecream" finds nothing, even though every page is still there.

So each Qdrant collection remembers its tokenizer, and a search checks it before anything else. On a mismatch, it asks you what to do instead of quietly finding nothing.

<details>
<summary>Technical detail</summary>

- The insert sends the tokenizer (`cjkTokenizerMode`), and Similharity keeps it on the collection's sentinel point, the one with `type: "_vectfox_meta"`.
- `settleTokenizerMismatch` in `src/features/vector-backend/tokenizer-lock.js` reads it through Similharity's `/chunks/collection-metadata`, once a session per collection, and compares it with the saved `cjk_tokenizer_mode`.
- On a mismatch it asks 1 question, shared by every search that meets it while it's open. **Revert** sets the tokenizer back to the collection's and goes on. **Open Settings** and **Cancel** stop the reply, and Open Settings shows the setting. The question says that using another tokenizer means deleting the collection and vectorizing it again.
- A collection with no sentinel is never locked.
- A1 and A2 tokenize too, but they store nothing, so there's nothing to lock. A tokenizer change just tokenizes the next search differently.

</details>

## EventBase's ranking, on the server

EventBase doesn't take a search's order as it is. It ranks events by 4 things: how close they are to the message, how important they are, whether they should persist, and how recent they are.

On A3 that ranking runs inside Qdrant too, in the same request as the search. And it ranks a wider pool than the final list, so an important event that plain RRF put just outside the top can still make it in.

<details>
<summary>Technical detail</summary>

While `eventbase_native_rerank` is on, the default, `_runOneLiveQuery` in `src/features/eventbase/eventbase-retrieval.js` calls `QdrantBackend.hybridQueryWithRerank`. It posts to `/chunks/hybrid-query-rerank`, and the plugin's `hybridQueryNativeWithRerank` sends 1 request:

```json
{
  "prefetch": [{
    "prefetch": [ "<the dense leg>", "<the sparse leg>" ],
    "query": { "fusion": "rrf" },
    "limit": "<the larger of topK and prefetchLimit / 2>"
  }],
  "query": {
    "formula": {
      "sum": [
        { "mult": ["<w_cosine>", { "mult": [1.0, "$score"] }] },
        { "mult": ["<w_importance>", { "div": { "left": "importance", "right": 10 } }] },
        { "mult": ["<w_persist>", { "key": "should_persist", "match": { "value": true } }] },
        { "mult": ["<w_recency>", { "exp_decay": { "x": "source_window_end", "target": "<chatLength>", "scale": "<halfLife>", "midpoint": 0.5 } }] }
      ]
    }
  },
  "filter": {
    "must": ["<importance at least the minimum>", "<source_window_end before the visible part of the chat>", "<the tenant>"],
    "must_not": ["<the sentinel point>"]
  },
  "limit": "<topK>",
  "with_payload": true
}
```

- Each leg carries the tenant filter and fetches `prefetchLimit` points, `topK × 4`. The inner RRF keeps the larger of `topK` and `prefetchLimit / 2`, 40 at the defaults, and that's the pool the formula ranks. `$score` is the inner RRF score. The 4 weights are `eventbase_rerank_w_cosine`, `_w_importance`, `_w_persist` and `_w_recency`, 0.55, 0.20, 0.15 and 0.10 by default, on the ChatHistory page.
- The route checks the Qdrant version first (`supportsFormulaQuery`). Below 1.13 it answers 400, and `hybridQueryWithRerank` falls back to `hybridQuery`, whose results EventBase then ranks in JavaScript with the same 4 weights. Any other error falls back the same way, and a failed sparse setup falls back to a plain vector search. When the path throws anyway, as when the similarity search beside it fails, `_runOneLiveQuery` drops to the plain search (`searchEventCollection`).
- On this path the minimum importance and Skip visible events are filters inside Qdrant's request, so the JavaScript filters after it skip those events.
- A collection missing its `should_persist` index gets one on the spot, and the query is sent again once.
- What stays in the browser either way: the anchor boost, as matching a whole phrase needs JavaScript, removing near-duplicate events, merging the results of several collections, and the similarity threshold. The formula score holds no similarity, so while `eventbase_score_threshold` is above 0, a plain dense search of the same query, `prefetchLimit` wide, runs beside it and gives each event its similarity. Events below the threshold are dropped (`keepRerankedEventsAtThreshold` in `eventbase-search.js`), and so is an event outside that search, which matched by keywords alone.
- The JavaScript ranking, with `eventbase_native_rerank` off or as the fallback, is `w_cosine × similarity + w_importance × importance / 10 + w_persist × (should_persist ? 1 : 0) + w_recency × recency + anchor boost`, over the results the search returned. So it can't lift an event the search left out.
- The Action page's **Compare re-rank** switch, saved as the `rerank` log domain (`debug_domain.rerank`), runs the JavaScript ranking beside the server's for every query and logs `overlap@K` and Spearman ρ. It changes nothing in the reply, and doubles the cost of a search. **Compare per event** (`eventbase_compare_rerank_verbose`) adds a line per event, which is very noisy.

</details>

## Standard, with and without Similharity

On Standard, how good A1 and A2 are depends on 1 thing: whether the Similharity plugin is installed.

With the plugin, the vector search sends back real similarity scores, so both A1 and A2 blend a real meaning score with BM25. Without it, SillyTavern's own vector route keeps the scores to itself and sends back only the order. So every vector score is 0, and A1 and A2 each make do in their own way.

<details>
<summary>The 2 cases</summary>

| Path | When | What `vectorScore` looks like |
| --- | --- | --- |
| With the plugin | `StandardBackend.pluginAvailable` is true, the common case | Real cosine values from `/api/plugins/similharity/chunks/query`, usable by A2's fusion |
| Without it | A fresh SillyTavern with no plugin, or `pluginAvailable` forced false, as TEST 009 does | SillyTavern's `/api/vector/query` works out the cosine but strips it from its answer, so VectFox gets hashes and text, and every `vectorScore` is 0. That's a limit of SillyTavern itself |

`StandardBackend.queryCollection` picks the route by `pluginAvailable`. Which of A1 or A2 runs doesn't change.

**With the plugin**, A1 and A2 get the exact same inputs, the same real `vectorScore` and the same BM25 over the same candidates. The only difference is the fusion: A1 adds them 0.5 and 0.5, A2 blends them 0.55 and 0.45 with BM25 squashed, its bonus and penalties, and a nudge from the RRF rank, which handles a strong signal next to a weak one better.

**Without it**, they part ways:

- A1's `0.5 × vectorScore + 0.5 × BM25` turns into `0.5 × BM25`. It's BM25 alone by accident, not by design. SillyTavern's similarity still decides which candidates come back, and A1 orders them by their words. Its sort keeps the order it got where the words tie, and it drops nothing but what's past `topK`.
- A2 can't use a score of 0, so SillyTavern's order comes in through the RRF rank instead, `1 / (k + rank)`. A words-only result is `words × 0.60`, nudged by its rank, and a result with no word match scores `0.25 ×` its RRF rank.

| | A1 | A2 |
| --- | --- | --- |
| Uses SillyTavern's order | Only where the words tie | Yes, as the RRF rank: a nudge on a word match, and the whole score without one |
| Uses BM25 | Yes, as the only signal | Yes, as `words × 0.60` |
| A result with no word match | Scores 0, below every word match, in SillyTavern's order | Scores `0.25 ×` its RRF rank, so SillyTavern's top results can beat a weak word match |
| Predictable | Very | Less, as rank fusion is noisy without real scores |

So on a search with no shared words, both keep SillyTavern's order: A1 because every score is 0, A2 through the RRF rank. On a search with word matches, both rank by BM25 first. A1 lets SillyTavern's order break exact ties only, while A2 lets it nudge every result. The ×0.60 hits every words-only result alike, so it changes their scores, not their order among themselves. That matters for the Database Browser's search, whose threshold reads those scores (`queryMultipleCollections`), so A2 may hide a result A1 would show. A reply's events aren't affected: `eventbase_score_threshold` reads similarity only, never a fused score.

</details>

<details>
<summary>What I'd pick</summary>

| Setup | Best path | Why |
| --- | --- | --- |
| Standard with the plugin, the common case | A2 | Same inputs as A1, and its blend with the bonus and penalties handles 2 uneven signals better than a flat 0.5 and 0.5 |
| Standard without the plugin | A2, by a little | It lets SillyTavern's order nudge every result, where A1 uses it only for ties. Installing the plugin matters way more than A1 against A2 here |
| Qdrant | A3 | The path there, with A2 only when Qdrant's request fails. It has the word rarity of the whole collection and a keyword search of its own |

A1 still has 1 use on Standard: it's simpler to read when you debug a threshold or want BM25 on its own.

</details>

## Collection-wide word rarity

BM25 counts a rare word for more than a common one. The question is: rare where?

Without **Collection-wide word rarity**, it's rare among the few candidates the vector search brought back. And those candidates were picked because they're about the same thing, so they often share the very word you searched. It's like judging how rare a word is from the 40 books on a cart someone filled for you, all about the same topic. On that cart, "debt" is everywhere. In the whole library, it's in 5 books.

With it on, the default, BM25 counts the rarity over the whole collection, up to 10,000 chunks of it. It still scores only the candidates, though. It makes the scoring better, not the reach. Finding what the vector search missed takes A3.

<details>
<summary>Technical detail</summary>

| Question | Answer |
| --- | --- |
| Does it make BM25 score every chunk? | No. BM25 still scores only the candidates the vector search returned |
| What does it change? | The word weights. On, each weight comes from the whole collection, like `df(還債) = 5 of N = 1394`. Off, from the candidates, like `df(還債) = 3 of N = 40`, which pushes a word's weight toward 0 whenever the candidates share it |
| Can a chunk outside the candidates change a score? | Only through the counts. It can't be a result |
| How do I search the whole collection by word? | Use A3. Only Qdrant keeps a keyword index of every chunk. The Standard backend has none |

The counts are built by `src/features/vector-backend/corpus-stats.js`:

| | |
| --- | --- |
| When | The first `getCorpusStats(collectionId)` of a session for each collection. Later calls read a Map |
| How much | At most 10,000 chunks (`FETCH_LIMIT`), so a bigger collection's counts come from 10,000 of them |
| Cost, measured on 1,394 Traditional Chinese chunks with Intl.Segmenter | 674 ms: fetch 407 ms, parse 57 ms, tokenize and count 210 ms, logged as `[CorpusStats] Built for ...` |
| Memory | About 400 KB per collection, `{ totalDocs, documentFrequencies, avgDocLength, builtAt }`. No chunk text is kept |
| Forgotten on | `insertVectorItems`, `deleteVectorItems` and `purgeVectorIndex` (`vector-api.js`), and an import's `insertChunksWithVectors` (`collection-export.js`). The next search builds it again |
| Clearing it by hand | `(await import('/scripts/extensions/third-party/VectFox/src/features/vector-backend/corpus-stats.js')).clearCorpusStatsCache()` |
| When it fails | A warning, and that search uses the candidates' counts. The vector results are never thrown away |

It's on by default because a collection of 1,000 or 2,000 chunks builds in under a second, freezing the page under 300 ms, and after that it's 1 Map lookup per query word. The gain is small while EventBase's importance and persist weights dominate the ranking, but so is the cost. On a collection big enough for the build to bite, it can be turned off. A comment in the build code names what could make it faster: a Web Worker, yielding between batches, or counts made by the plugin.

</details>

## Which setting reaches which path

Most keyword settings reach only 1 or 2 of the paths. On Qdrant, almost none of them do, because Qdrant does its scoring and fusion on its own. So the Core page shows only what does something on the backend in use.

<details>
<summary>Every setting, path by path</summary>

| Setting | Key | Default | A1 | A2 | A3 |
| --- | --- | --- | --- | --- | --- |
| Method, the Database Browser's search only | `keyword_scoring_method` | `hybrid` | Picks A1 | Picks A2 | Not read |
| EventBase's method, not in the UI | `eventbase_keyword_scoring_method` | `bm25` | Picks A1 | Picks A2 | Not read |
| A3 or not, set by the Vector backend | `hybrid_native_prefer` | `true` on Qdrant, `false` on Standard | | | `false` sends Qdrant to A1 or A2, for testing |
| BM25 k1 and b | `bm25_k1`, `bm25_b` | 1.5 and 0.75 | Used | Used | Qdrant's own |
| Collection-wide word rarity | `bm25_use_corpus_idf` | `true` | Used | Used | Always the whole collection |
| Query keyword budget | `hybrid_keyword_level` | `balance` | Used | Used | Not read, the sparse encoder takes the whole query |
| Fusion | `hybrid_fusion_method` | `rrf` | Not read, always 0.5 and 0.5 | Used | Not read, always RRF |
| Vector and Text weight | `hybrid_vector_weight`, `hybrid_text_weight` | 0.5 and 0.5 | | Weighted fusion only | |
| RRF K | `hybrid_rrf_k` | 60 | | RRF fusion only | Qdrant's own |
| CJK tokenizer | `cjk_tokenizer_mode`: `intl`, `jieba`, `jieba_tw`, `tiny_segmenter`, `korean` or `others` | `intl` | Used, not locked | Used, not locked | Locked into each collection at insert |

- **Query keyword budget** is how many query keywords A1 and A2 score: `minimal`, `balance` and `maximum` are 30, 50 and 70 (`extractQueryKeywords(query, maxKeywords)` with `RETRIEVAL_KEYWORD_LEVELS[level]`).
- **CJK tokenizer** is the only keyword setting that reaches A3, since it drives the sparse encoder.

These reach every path. On A3 with EventBase's ranking on the server, the minimum importance and Skip visible events are filters inside Qdrant's request, and on the other paths they're applied after the search:

| Setting | Default | What it does |
| --- | --- | --- |
| `deduplication_depth`, Skip visible events | 0, off | Drops events whose window is in the last N messages, already in the prompt |
| `eventbase_retrieval_top_k` | 10 | How many events go in, plus up to 5 from Agent Mode. A StoryArc block keeps its own count |
| `eventbase_retrieval_min_importance` | 1 | Drops events below this importance |
| `eventbase_score_threshold`, Similarity threshold | 0 | The similarity an event needs. Standard applies it inside its query, and on Qdrant VectFox drops the hits below it. The new-event link pass searches with 0 |
| `eventbase_rerank_w_cosine`, `_w_importance`, `_w_persist`, `_w_recency` | 0.55, 0.20, 0.15, 0.10 | The 4 ranking weights. A3 with native ranking applies them in Qdrant, the others in `eventbase-retrieval.js` |
| `eventbase_native_rerank` | `true` | A3 only: ranks inside Qdrant's query, which needs Qdrant 1.13 |
| Compare re-rank, the `rerank` log domain, and Compare per event, `eventbase_compare_rerank_verbose` | off | A3 only: logs the JavaScript ranking beside the server's, the second with a line per event. Both are on the Action page |

</details>

<details>
<summary>What the Core page shows</summary>

| Backend | Shown on Core, under Keyword scoring |
| --- | --- |
| Qdrant | The notice that Qdrant's hybrid is on. Method, BM25 k1 and b, Collection-wide word rarity, Query keyword budget, Fusion and RRF K are hidden, as Qdrant ignores them |
| Standard, BM25 (A1) | Method, BM25 k1, BM25 b, Collection-wide word rarity, Query keyword budget |
| Standard, Hybrid (A2) | The same, plus Fusion and RRF K, or Vector and Text weight in place of RRF K when Fusion is Weighted |

- `updateNativeHybridUI()` in `src/features/settings-panel/settings-panel.js` decides it, on every change of `vector_backend` and `keyword_scoring_method`.
- Fusion and RRF K are hidden on Qdrant because Qdrant runs its own RRF with its own constant. Showing them there would mislead. They come back on Standard, where A2 uses them.
- The CJK tokenizer dropdown is in the Keywords card, always shown.

</details>

## What isn't wired

2 things Qdrant can do that VectFox doesn't use:

- **DBSF fusion.** Qdrant has a second way to fuse, Distribution-Based Score Fusion, and the plugin's `hybridQueryNative` takes `fusion: 'dbsf'`. But the `/chunks/hybrid-query` route always sends `'rrf'`, and VectFox's `hybrid_fusion_method` travels as `hybridOptions.fusionMethod`, which the route ignores. Wiring it means passing the choice through the route and putting it in the UI.
- **A cross-encoder re-rank** inside the hybrid query. Qdrant can prefetch, then re-rank with an outside model. VectFox has no such stage. EventBase's 4-weight formula is the only ranking after the search.

## When A1 or A2 is good enough

- **A small collection**, under about 1,000 events. The vector search's pool covers most of it anyway, so missing a word-only match is rare.
- **Searches about meaning more than words.** When the right events are close in meaning, the vector search already brings them back.
- **No Qdrant.** Standard has no keyword index, so A1 or A2 is all there is.
- **Less disk.** No keyword vectors are stored.

Basically, A1 and A2 polish the order of what the meaning search found, and A3 is the one that searches by word on its own.

## Key files

- `src/features/vector-backend/vector-api.js`: `queryCollection` and `queryMultipleCollections`, where the path is picked, `getQueryVector`, and `searchCollectionsTogether`
- `src/features/vector-backend/hybrid-search.js`: `hybridSearch`, the one fallback, and A2's `clientSideHybridSearch` and `reciprocalRankFusion`
- `src/features/keyword-search/bm25-scorer.js`: A1's `applyBM25Scoring`, `getOverfetchAmount` and `tokenize()`
- `src/features/vector-backend/corpus-stats.js`: the collection-wide word counts
- `src/features/vector-backend/qdrant.js`: `hybridQuery`, `hybridQueryWithRerank` and `hybridQueryCollections`
- `src/features/vector-backend/sparse-vector-encoder.js`: the sparse vectors
- `src/features/vector-backend/tokenizer-lock.js`: the lock and its question
- `src/features/eventbase/eventbase-search.js` and `eventbase-retrieval.js`: EventBase's settings for a search, and its ranking
- In Similharity: the `/chunks/hybrid-query` and `/chunks/hybrid-query-rerank` routes in `index.js`, and `hybridQueryNative` and `hybridQueryNativeWithRerank` in `qdrant-backend.js`
- The plans: `InternalProject/Vectfox/plans/executed/qdrant-native-sparse-hybrid-rrf.md` for A3, and `GUI_reorganize.md` §13 to §22 in the same folder for the Core page's layout

[Back to dev_helper](dev_helper.md) · [Back to the README](../../README.md)
