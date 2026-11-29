# 🦊 VectFox — Advanced RAG for SillyTavern

> *Persistent memory for long-running roleplay stories*. VectFox delivers LLM-extracted story events, native sparse-vector hybrid search, and scalable performance powered by a real vector database.

![License](https://img.shields.io/badge/license-GPLv3-blue) ![Status](https://img.shields.io/badge/status-Active-brightgreen)

**Languages:** **English** | [繁體中文](README_ZH.md) | [日本語](README_JP.md) | [한국어](README_KR.md)

![](assets/20260514_163417_vectfox.jpg)

---

## 🎯 What is VectFox?

Built on the excellent VectHare foundation, VectFox is a **high-performance long-term memory system for SillyTavern**. It goes well beyond a language-extended fork — all intelligent retrieval logic runs server-side inside a real vector database (Qdrant), a structured event-based approach replaces raw chunk summarization for dramatically more accurate recall, and queries return in under 3 seconds even at 2,000+ messages. Works with virtually any language out of the box, with extra stop-word tuning for English, Japanese, Korean, Traditional Chinese, and Simplified Chinese.

I branched the original VectHare to handle the massive scale of my personal [MVU Game Maker](https://github.com/KritBlade/MVU_Game_Maker) projects, which feature:

- **Extreme scale: 2,000+ replies per story, with 1,000+ words per reply. Summary retrieval returns in less than 3 seconds**
- Multi-language support: works with virtually any language out of the box, with extra stop-word tuning for English, Japanese, Korean, Traditional Chinese, and Simplified Chinese. Spanish, German, Arabic, Hindi, and others work without any extra setup.
- Strip out all functional tag from [MVU Game Maker](https://github.com/KritBlade/MVU_Game_Maker).
- Super long term memory that actually works (2000+ messages)

Ordinary SillyTavern memory extensions completely buckle under this load, especially when there are a lot of functional tags reside inside the story used by [MVU Game Maker](https://github.com/KritBlade/MVU_Game_Maker), which is useless for memory lookup. So, I need something that is able to clean up all these functional tags while maintain high speed vectorization on extreme scale.

Most memory extensions are designed for chats with 100 messages or fewer, and they work perfectly well at that scale. But as the chat grows past that, they're forced to summarize older messages more and more aggressively. You end up with full detail on recent history and a heavily compressed blur for everything older — and there's no real way around it, because you simply can't fit 100+ messages worth of raw context into the prompt or auto-created lorebook entries. Old memory *has* to be compressed, which means detail is lost.

Cars with square wheels will never solve the problem, no matter how much you fine-tune them. I need the right tool for the job. What I actually need is a dedicated vector database backend to properly store all these memories.

***I decided to build an architecturally correct memory system for SillyTavern that is close to a production-like design. Let's make memory hardcore!***

To tackle this, VectFox uses a dedicated vector database that stores **every single meaningful event** from the chat. Whether it's the first message or the 2,000th, every meaningful event stays in the database and is always available for SillyTavern to search.  I want a production grade memory vector system for SillyTavern which is scalable to 10k+ messages and round trip time within seconds.

### The Problem It Solves

- 🧠 **The original VectHare doesn't think about what's worth remembering.** VectFox adds an LLM-driven **EventBase** extraction layer on top: the AI decides which moments are meaningful events and tags each event with the characters, items, locations, and concepts involved.
- 🤖 **The original VectHare doesn't reason about your query** — it only matches surface-level text similarity. VectFox adds optional **Agent Mode** that uses a small LLM to plan multi-angle searches, surfacing memories your raw query wouldn't have found on its own.
- ⏳ **Semantic search can't *guarantee* the AI remembers what just happened.** Retrieval surfaces old events by relevance — but the last few turns of continuity (who's in the room, the thread you're mid-way through, the promise made two replies ago) should *always* be present, not have to win a recall slot. VectFox adds optional **Summarizer Injection** that pins the most recent N extracted events into every prompt, in chronological order — so short-term memory is guaranteed while long-term recall stays relevance-driven.
- 😩 Strip out all functional tags used by [MVU Game Maker](https://github.com/KritBlade/MVU_Game_Maker) before memory storage.
- 🧠 Adding story-based memory on top of character-based memory in [MVU Game Maker](https://github.com/KritBlade/MVU_Game_Maker).
- 💸 Long conversations choke your token budget with irrelevant history.
- ✍️ You no longer need to manually edit context to remind characters of key events.
- 🎯 **Garbage in → Garbage out.** Summarizing raw chat into unstructured text blobs and vectorizing them produces noisy, low-signal retrieval. EventBase enforces a **strict structured format** (`characters`, `items`, `locations`, `concepts`, `keywords`, `importance`, `DateTime`) stored natively in the vector DB — not just text chunks. Agent Mode then queries this highly structured data with **targeted structural queries** (filtering by character, concept, location), dramatically increasing hit rate compared to pure text similarity over unstructured summaries.

**VectFox Solution:** Use **Qdrant** as a dedicated vector database that stores every meaningful event from the chat, no matter how long it gets. For users who aren't ready to run an extra service, a **"light" version using the A1 and A2 paths** runs on SillyTavern's built-in vector store with no additional software — it shares many features of the full vector DB at smaller scale. When you're ready for a real long-term memory system, upgrade to the **A3 path** with Qdrant.

Note: Qdrant is free and open source

### What VectFox is NOT trying to solve

VectFox is a **memory** system, not a tracker. It does not track quest progress, character stats, or live world state. For that, pair it with [MVU Game Maker](https://github.com/KritBlade/MVU_Game_Maker) — a character-based tracking system with a built-in GUI for quests, characters, and stats. Running both together covers roughly 90% of the memory and state problems that plague long-form SillyTavern roleplay.

---

## 🧠 How It Works

Vector search is like a really smart "find" function. Instead of matching exact words, it matches **meaning** — type "I'm hungry" and it can find a message that said "let's grab lunch" because the *meaning* is similar.

VectFox is built around two ideas that work together:

### 1. EventBase — events extracted from windows, not summary-per-reply

Most memory extensions take each/several AI replies and summarize it into one blob of text. That sounds fine until you look at what's actually in a reply:

- A 100-sentence reply might contain **5 meaningful events** (a fight, a discovery, a promise, an item swap, a relationship beat) buried in 95 sentences of filler dialogue, scene-setting, and chitchat
- Another reply might contain **zero events** — just banter
- A third might pack **1 event** into 1000 words.

Summary-per-reply flattens all three cases into "one blob per reply" — losing event boundaries, mixing important beats with filler, and producing the same data shape whether anything actually happened or not.

**EventBase looks at a window of recent messages and extracts 0, 1, or many structured events** depending on what actually occurred. Each event is its own record with rich metadata (`characters`, `locations`, `items`, `concepts`, `importance`, `DateTime`, etc.) — not just a description string.

If Tav had a long shopping trip with Astarion across 100 sentences of conversation among 3 other teammates and background story noise, EventBase might extract one event out of that wall of text:

```
{
event_type:    item_acquired
importance:    6
text:          Tav and Astarion shopped for armor in Baldur's Gate. Astarion mocked the prices.
               Tav bought a leather chestpiece for 80gp.
DateTime:      1492-08-15T14:00:00
cause:         Tav needed better armor before the Gauntlet of Shar expedition
result:        Tav now wears the leather chestpiece; 80gp spent from party funds
characters:    [Tav, Astarion]
locations:     [Baldur's Gate, Sorcerous Sundries district]
factions:      []
items:         [leather chestpiece, 80gp]
concepts:      [armor shopping, party economy]
keywords:      [armor, leather, chestpiece, gold, shopping]
open_threads:  [Gauntlet of Shar preparation]
should_persist: false

}
```

Later when you mention "remember the shopping trip?", VectFox retrieves **the event** — not 100 raw sentences, and not a blurry summary that averaged the shopping trip with the unrelated banter that surrounded it.

### 2. Why a dedicated vector DB is the natural fit

If you only do summary-per-reply, you don't really *need* a vector database. You're producing ~1 blob per reply, always the same shape, and you re-summarize them recursively as the chat grows. A simple text file would do — and that's exactly why many older memory extensions never bothered with a real DB.

But once you commit to EventBase, the picture changes:

- 2,000 replies → potentially **1,000–3,000 structured events** (some replies extract several, some extract none)
- Each event has rich fields: characters, locations, items, concepts, keywords, importance, timestamps
- You need to find the relevant 5–10 events by **meaning + keyword + metadata filtering**, in real time, while the user is mid-conversation

That's exactly the workload a **dedicated vector database like Qdrant is designed for**: many small structured records with both dense vector similarity and sparse keyword search, plus metadata filtering, plus global BM25 weighting across the full corpus. Trying to do this with a flat file of summaries would mean linear scans, no keyword indexing, no metadata filters, and no scale beyond a few hundred entries.

EventBase doesn't *force* you onto Qdrant — the A1/A2 light paths run on SillyTavern's built-in Vectra. But once your chat passes a few hundreds events, Qdrant is the storage layer that was actually built for this shape of data.

### 3. Agent Mode — let an AI plan your search (optional, Qdrant / A3 only)

Plain vector search has one weakness: it can only search for what you literally typed. Ask *"do you remember why I paid off your debt?"* and the search looks for events matching those words. But the real answer might involve the loan that started it, the collectors at the door, and your character's reaction afterward — and your raw question doesn't mention any of those.

**Agent Mode adds a small "planner" LLM** that reads your recent chat, then asks: *"What other angles should I search for to really answer this?"* It outputs 1–6 follow-up queries that fan out in parallel against Qdrant, alongside the normal search.

**Concrete example.** You type:

> *I say to Kai, "Do you remember why I paid off your debt back then?"*

Without Agent Mode the search finds:

- ✓ The payment itself (direct keyword match on "debt")

With Agent Mode the planner adds these angles automatically (illustrative planner output for this kind of query):

```json
{
  "queries": [
    "Kai debt loan note amount",
    "debt collectors threats at his door",
    "repayment negotiation middleman",
    "Kai after the debt was cleared emotional reaction"
  ],
  "rationale": "Causal chain: debt, collectors, negotiation, aftermath."
}
```

The normal search keeps every event it found a seat for, and these searches **add up to 5 more events from outside its results**, taking turns so that no one query fills them. The main reply LLM then has what your own words reached, plus older events they did not.

**Why Agent Mode pairs with A3 (Qdrant)**:

- Each planner query is a separate Qdrant call. Qdrant fanout completes in 1–3 seconds for 4 parallel queries.
- AgentMode needs Qdrant. On the Standard backend it does not run at all. Each reply just uses the normal search, and a warning tells you to pick Qdrant or turn Agent Mode off.

**Cost & latency**: about $0.0004 per turn on GPT-6 Luna as the planner, about 2 seconds of planning alongside the normal search, and up to 5 more events in the reply's prompt. It's purely additive — every normal result stays, and it falls back cleanly to the standard flow if the planner fails. Configure it in the dedicated **AgentMode** tab; default off. It does not run while StoryArc mode is on.

> 💡 On a 2,600-message test chat, on ordinary turns, the reply leaned on one of the added events about once every 4 turns, against about one line a turn from the normal search. It is incremental polish, so weigh it against the larger prompt.

### 4. Summarizer Injection — guaranteed recent-turn memory (optional)

Semantic retrieval answers *"which old event is relevant to this message?"*. But every reply also needs a second, different question answered: *"what just happened over the last few turns?"* — the running thread, who's present, the deal struck two replies ago. That continuity shouldn't have to **win** a relevance contest to be remembered; it should always be there.

**Summarizer Injection** does exactly that. Every turn it pulls the **most recent N extracted events** (default 15) straight off the EventBase collection — newest-first by message index — and pins them into the prompt in chronological order, each tagged with how far back it is:

```
<VectFoxSummarizer>
(3 turns ago) Kai agreed to escort Yuki to the harbor before dawn.
(2 turns ago) They were ambushed in the alley; Yuki took a knife wound to the arm.
(latest turn) Kai carried her into the apothecary and demanded a healer.
</VectFoxSummarizer>
```

It's independent of semantic retrieval and **stacks on top of it** (its own prompt slot, so the two never clobber each other). Retrieval still pulls the relevant *old* events by meaning; the summarizer guarantees the *recent* ones are always present regardless of score. With **full detail** on (default), each line also carries the event's structured fields (cause, result, characters, locations, items, time, concepts, keywords, open threads) — so it's effectively a structured "last-N-events" recap rebuilt fresh every turn from the database, never recursively re-compressed.

Because "most recent" only means anything if the database is current, the feature **requires auto-sync** and forces the auto-sync window to 1 turn while enabled, so the latest reply is always extracted before the next injection. A character budget (default 10 000) caps the block — if the events overflow it, the *oldest* are dropped and the newest always kept, so a huge recap can never blow out the model's context. Configure it in the **AutoSync** tab; default off.

> 💡 Think of it as the one genuinely useful thing rolling-summary extensions do — *"always remind the AI what just happened"* — rebuilt on EventBase's structured events instead of a lossy recursive text blob. You get the guaranteed recent context **without** the detail-destroying re-summarization.

#### 👻 Ghost vectorized messages — the token-saver payoff

Once Summarizer Injection keeps the recent thread in the prompt every turn, the raw text of *older* messages is redundant. Those turns already live in EventBase, and the structured recap above covers the recent ones. **Ghosting** cashes that in: every turn it keeps the most recent N messages verbatim and **takes the older messages EventBase has already read out of the outgoing prompt**. So the model leans on EventBase memory (the injection above, plus semantic retrieval) instead of paying for the same history twice.

- **Nothing is destroyed.** Ghosting only takes messages out of the prompt being sent. Your chat and its saved file stay **untouched**, and the effect **resets every turn**, so there's nothing to un-ghost and branches are safe. Lower **Messages kept verbatim** and the recap reaches further back next turn.
- **Scales to any chat length.** "Keep the last N raw" auto-scales — a 2,000-message chat sends roughly the same number of raw turns as a 200-message one, with everything older served from memory. Token cost stops growing with chat length.
- **Recall is the dial.** The fewer raw turns you keep, the more the AI relies on retrieval quality — so **check your recall as you keep fewer** and stop where the model still tracks the scene cleanly.
- **World Info stays safe.** Ghosting never takes out a message World Info needs to scan, and it pauses itself if World Info could scan the whole chat. So keyword triggers keep firing at any setting.
- **Summaries stay.** When a summarizer tells VectFox which messages its summaries stand for (a message source, see [Doc/public-api.md](Doc/public-api.md)), ghosting never takes a summary out. It takes out the messages EventBase has read around it, so you keep the summarizer's recap and still save the raw turns after it.
- **Batches for prompt caching (optional).** Set **Take out in batches of** above 1, and ghosting waits until that many messages can go, then takes them out together. So the start of your prompt stays the exact same for a few turns, and a provider that caches prompts (DeepSeek, OpenAI) bills that part as cached. Think of a bus that leaves only when it's full, not every time 1 person gets on. The cost: up to batch size − 1 extra messages stay verbatim until the next batch, so your context has to fit them. At 1, the default, ghosting takes messages out every turn.

Because it leans entirely on EventBase being current, ghosting **requires Summarizer Injection** (which in turn forces the auto-sync window to 1, keeping the database one turn behind the live chat). Enable it right under Summarizer Injection in the **AutoSync** tab; default off.

### 🧠 Difference between traditional memory extensions

Most existing memory extensions use one of two approaches. Both lose detail as the chat grows. Here's why — and how EventBase avoids it:

| Aspect                      | 📝 Rolling Summary<br>*(most "memory" extensions)*                      | ✂️ Raw Chunking<br>*(older vector RAG)*                              | 🧬 EventBase<br>*(VectFox)*                                                                         |
| --------------------------- | ------------------------------------------------------------------------ | --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| **What gets stored**        | One ever-growing summary text                                            | Every message cut into raw chunks                                     | Structured event records with metadata                                                               |
| **At msg 100**              | Mostly intact                                                            | Intact                                                                | Intact                                                                                               |
| **At msg 200**              | Heavily compressed — names, numbers, and one-off details drift or vanish | Token budget overflow — older chunks score-pruned or dropped          | **Intact** — old events still in DB, surfaced by relevance                                           |
| **At msg 1,000+**           | Effectively a blur                                                       | DB bloat; retrieval gets noisy because raw chunks are low signal      | **Intact** — only the few events relevant to the current scene are pulled                            |
| **What "compression" does** | Re-summarizes the summary recursively, so every pass loses information   | None — but no synthesis either; raw text is hit-or-miss for retrieval | One-time, semantic — extracts*the meaningful event* and drops filler. Detail in the event itself is preserved. |
| **Retrieval signal**        | None — the whole summary is always injected                              | Vector similarity over raw text (catches paraphrases but also noise)  | Vector + BM25 hybrid over rich fields (`characters`, `items`, `locations`, `concepts`, `keywords`, `open_threads`, plus dense meaning) |
| **Where detail goes**       | Lost forever once compressed                                             | Lost when chunk drops below score threshold                           | **Doesn't go anywhere** — events live in the vector DB and surface when relevant                     |
| **What gets injected**      | The whole running summary (every turn, every time)                       | A few semantically-close raw messages                                 | Only the events that matter for the current message                                                  |

**The core insight:** rolling summaries lose detail because they *throw away* old content to make room. Raw chunking loses detail because *retrieval breaks* at scale. EventBase keeps every meaningful event around forever — and lets vector + keyword search decide which 5–10 of them are worth showing the AI right now. Detail isn't compressed; **irrelevance is filtered**.

**Where Summarizer Injection fits:** the one thing rolling summaries get *right* is that they always keep recent context in front of the AI. VectFox's optional **Summarizer Injection** rebuilds that guarantee on EventBase — it pins the most recent N structured events into every prompt — but without the recursive re-compression that makes rolling summaries lose detail over time. So you get rolling-summary's *"always remember what just happened"* **and** EventBase's *"never lose an old detail,"* from one structured store: recent turns are always injected, older turns surface by relevance.

> 💡 **The way you phrase your message has a big impact on what gets retrieved.** Because retrieval is driven by the text of your reply, the words you use matter. For example, *"Kai, do you remember why I paid off your debt?"* and *"Kai, do you remember why I paid 2,000 bucks?"* will return very different events — "debt" pulls in every event tied to that storyline (the loan, the collectors, the negotiation), while "2,000 bucks" mostly matches events that literally mention the number 2,000. If you want the AI to recall a specific scene, anchor your message with the **story-meaningful words** from that scene rather than incidental details like exact numbers.
>
> In side-by-side testing on a 1,500-event chat, A3 (Qdrant) ranked the debt events at **#1 / #2** for the well-anchored query and still surfaced them at the top for the numeric-detail query. A1 / A2 (standard backend) *did* find the same ransom events but ranked them lower (around **#3 / #5** for the well-anchored query, often outside the top events that actually get injected into the prompt). The difference is structural — A3 searches the full corpus via a sparse keyword index, while A1 / A2 score only the candidates the dense vector layer happened to surface (see the Path comparison below). Anchor wording matters on every backend; A3 is just more forgiving when you guess wrong.

---

## 🔍 Hybrid Search: A1 vs A2 vs A3 Path

VectFox combines **two signals** to find the best results:

- **Signal 1 - Vector similarity** — meaning-based ("hungry" matches "let's grab lunch")
- **Signal 2 - BM25 keyword score** — exact word match ("Astarion" matches "Astarion")

There are **three paths** for combining them, depending on backend and settings:  (From your browser to dedicated vector database on a docker)

### A1 — Standard backend + BM25

VectFox first finds about **100 events that *feel* related** to your message (by meaning), then re-checks only those 100 for your exact words and blends the two scores. It's fast and light, so it's a good fit for slower computers.

**The catch:** if the event with the perfect keyword wasn't in that first batch of 100, it never gets looked at — it's invisible to the keyword step.

<details>
<summary>⚙️ Technical detail</summary>

Browser does a vector search to get the top ~100 candidates, then computes BM25 keyword scores on just those candidates. Simple weighted sum: `α × vectorScore + β × bm25Score`.

</details>

### A2 — Standard backend + Hybrid (Recommend for most users that don't go the A3 path)

Same first step as A1 — grab the ~100 events that *feel* related — but A2 is **smarter about ordering** them. It ranks that same batch two ways (once by meaning, once by keyword), blends the two lists, and gives a bonus to events that score well on *both* signals. Recommended for most users who aren't on A3.

**The catch:** it's the same as A1's. A2 can only re-order the 100 events it already grabbed — it still can't pull in a keyword match that was missed in that first step. (Only A3 fixes this.)

<details>
<summary>⚙️ Technical detail</summary>

Browser does a vector search to get the top ~100 candidates, then ranks **the same candidate pool** two ways — once by vector similarity, once by BM25 — and fuses the two ranked lists via:

- **RRF (Reciprocal Rank Fusion)** — combines results by *position* in each list instead of raw score
- **Dual-signal bonus** — results that appear in *both* lists get up to +8% boost; single-signal results take a small penalty (×0.55 vector-only / ×0.60 text-only)

> ⚠️ **A2 is not independent sparse retrieval.** Both ranked lists are drawn from the *same dense ANN candidate pool*. BM25 can re-order what the dense layer already returned, but it cannot surface a keyword-only match that the dense ANN missed. Only **A3** stores a true sparse vector per event and runs sparse retrieval over the full corpus.

**Example:** Searching "Astarion drinks blood." If the dense ANN returned an event mentioning Astarion and blood (e.g. because "vampires/hunger" is semantically close), both rankings will surface it and the dual-signal bonus pushes it up. If a rare keyword-only event is outside the top-100 window, A2 won't find it — A3 would.

</details>

### A3 — Qdrant native sparse + server-side RRF + formula rerank (best accuracy)

A3 is the big upgrade. Instead of grabbing ~100 events first, Qdrant searches your **entire history two ways at once** — by meaning **and** by exact keyword — and does all the ranking and filtering on the server in a single request. So even a rare word buried in one event from 1,500 chats ago gets found directly, instead of being missed because it didn't make the first cut.

If you use **AgentMode**, it goes further: it breaks your question into several angles (*how did this happen? what led up to it? who else was involved?*), and those searches add a few events your own words did not reach.

**Tradeoff:** Best accuracy, fastest at scale. Requires a Qdrant instance (free, open-source). → [Qdrant installation guide](Doc/Qdrant_install.md)

<details>
<summary>⚙️ Technical detail</summary>

A3 runs **everything inside Qdrant in a single API call**. The key structural advantage over A1 / A2 isn't just "faster" — it's that **A3 actually searches the full corpus by keywords**, while A1 / A2 only search by dense vectors:

1. **Dense + sparse hybrid retrieval over the FULL corpus** — Qdrant stores a sparse keyword vector on every event at upsert time. At query time it runs the dense index (meaning) and the sparse index (keywords) **in parallel against every event in the collection**, then fuses the two result lists via native RRF. This is the part that genuinely scales: if a rare keyword only appears in one obscure event from 1,500 chats ago, the sparse index finds it directly — no dependence on the dense vector layer happening to surface it. (A1 / A2 only score the ANN top-K candidates the dense layer returned, so events outside that window are invisible no matter how well their keywords match.) BM25 IDF is also computed globally on the server, so rare-word scoring is correct by construction.
2. **Server-side formula rerank** — Qdrant then applies a 4-weight rerank formula to those hybrid results inside the same call. Each `w_X` is a user-tunable weight; the term it multiplies is normalized so weights compose cleanly: `w_cosine × RRF_score + w_importance × (importance/10) + w_persist × (1 if should_persist else 0) + w_recency × exp_decay(source_window_end → chatLength)`. The final ranked list comes back already sorted. No extra round-trip. No browser JavaScript doing the scoring.
3. **Server-side filtering** — Minimum importance threshold and context dedup cutoff (events already visible in recent chat) are enforced inside Qdrant, not after the results arrive. Events below the threshold never leave the server.
4. **AgentMode multi-angle querying** — the planner LLM decomposes the user's question into multiple sub-queries from different angles — not just the surface meaning, but also *how did this happen?*, *what led up to it?*, *what were the consequences?*, *who else was involved?* Each angle runs as a separate search, and the events they find outside the normal results add up to 5 seats beside it.

The browser only handles anchor boost (phrase matching), pairwise dedup, and the final merge across multiple collections.

**Example:** Searching "I cast Fireball at the dragon." Qdrant searches dense (spell/attack meanings) and sparse (literal "Fireball" + "dragon") at the same time, fuses via RRF, ranks by importance/recency formula, filters low-importance events — and returns the final ready-to-inject list in one call.

**AgentMode example:** Asking "What deal did we make with Shadowheart?" The planner fans out into sub-queries: *"what agreement or promise involving Shadowheart"*, *"what event led to the deal with Shadowheart"*, *"what did Shadowheart ask for in return"*. Names in a query still reach the keyword search, and the best event each query finds outside the normal results takes a seat beside them.

</details>

| What runs where                  | A1 — Standard + BM25                                        | A2 — Standard + Hybrid                                                           | A3 — Qdrant Native                                                       |
| -------------------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Requires Qdrant                  | ❌ No                                                       | ❌ No                                                                            | ✅ Yes (free, open-source)                                               |
| **Keyword search scope**         | Scores top ~100 dense candidates only (`topK × 2`, cap 100) | Scores top ~100 dense candidates only (`topK × 3`, cap 100)                      | **Searches every event in the collection by keywords** (sparse index)    |
| BM25 IDF weights                 | Corpus-wide (default on)                                    | Corpus-wide (default on)                                                         | Corpus-wide (server-side, always)                                        |
| Recall ceiling                   | Bounded by dense vector top-K                               | Bounded by dense vector top-K                                                    | **Union of dense + sparse results** — keyword-only matches still surface |
| Vector + BM25 score fusion       | Weighted-sum `0.5·v + 0.5·bm25`, browser                    | RRF + dual-signal bonus (+0–8%) + single-signal penalty (×0.55 / ×0.60), browser | **Server-side native RRF over dense + sparse vectors, 1 call**           |
| Importance / recency re-ranking  | Browser JS                                                  | Browser JS                                                                       | **Server-side formula** (Qdrant ≥ 1.13)                                  |
| Minimum importance filter        | Browser JS                                                  | Browser JS                                                                       | **Server-side**                                                          |
| Context dedup filter             | Browser JS                                                  | Browser JS                                                                       | **Server-side**                                                          |
| AgentMode multi-angle queries    | ❌ Not supported                                            | ❌ Not supported                                                                 | **Parallel server-side searches**, adding up to 5 events                 |
| Network calls per query          | 1                                                           | 1                                                                                | **1** (hybrid + rerank + filter, all in one)                             |
| Scale ceiling                    | Hundreds of events (sub-second BM25 over ANN top-K)         | Hundreds of events (sub-second BM25 over ANN top-K)                              | **Thousands+ events** (sparse index, server-side rerank)                 |

| Backend setting                                                 | Path you get |
| --------------------------------------------------------------- | ------------ |
| Standard (Vectra - standard SillyTavern vector format) + BM25   | A1           |
| Standard (Vectra - standard SillyTavern vector format) + Hybrid | A2           |
| Qdrant (dedicated vector DB)                                    | A3           |

---

## ✨ Features

### 🧬 EventBase — LLM-extracted chat memory

LLM summarizes chat into structured events with importance/recency/persistence weights. A 4-weight re-ranker decides what gets injected. Built-in dedup suppresses events already visible in recent messages.

Each event is a structured record, not raw text. Example of what the LLM produces from the Astarion shopping window:

```
event_type:    item_acquired
importance:    6
text:          Tav and Astarion shopped for armor in Baldur's Gate. Astarion mocked the prices.
               Tav bought a leather chestpiece for 80gp.
DateTime:      1492-08-15T14:00:00
cause:         Tav needed better armor before the Gauntlet of Shar expedition
result:        Tav now wears the leather chestpiece; 80gp spent from party funds
characters:    [Tav, Astarion]
locations:     [Baldur's Gate, Sorcerous Sundries district]
factions:      []
items:         [leather chestpiece, 80gp]
concepts:      [armor shopping, party economy]
keywords:      [armor, leather, chestpiece, gold, shopping]
open_threads:  [Gauntlet of Shar preparation]
should_persist: false
```

Both signals (meaning + keywords) operate over this rich field set, so a query like "armor for the dungeon" hits via concepts/open_threads, while "Astarion 80gp" hits via characters/items/keywords.  The structure is native to Qdrant vector database so that hit rate is WAY higher than any other kind of memory extension.

### 🧠 Summarizer Injection — guaranteed recent-turn memory

Pins the most recent **N extracted events** (default 15) into every prompt, in chronological order, each labeled with its recency (`latest turn`, `3 turns ago`). Independent of — and stacked on top of — semantic retrieval, so short-term continuity is *always* present while long-term recall stays relevance-driven. With **full detail** on (default) each event carries its structured fields (cause, result, characters, locations, items, time, concepts, keywords, open threads); a character budget (default 10 000) caps the block, dropping oldest-first if it overflows so it can never blow out the model's context.

It's the useful half of a rolling summary — *"always remind the AI what just happened"* — rebuilt on structured events instead of a lossy recursive text blob, so recent context is guaranteed without the detail loss. Requires auto-sync (forces the window to 1 turn while on, keeping the database current). **Summarizer preview** on the Action page shows the exact block that would be injected — same code path, minus the injection. Configure it in the **AutoSync** tab; default off. Needs the Similharity plugin on the Standard backend (it reads per-event metadata); works natively on Qdrant.

### 🤖 Agent Mode — LLM-planned multi-angle retrieval (Qdrant / A3 only)

A small planner LLM reads your recent chat, then emits 1–6 follow-up Qdrant queries each targeting a different angle of what you asked about. They run in parallel alongside the normal search, which keeps every result it found, and the events they find outside its results add up to 5 seats. Falls back cleanly to the standard flow on any failure, and does not run while StoryArc mode is on.

- **Provider/model inheritance** — leave Provider on **Same as EventBase model** and Model blank in the AgentMode tab, and the planner uses the Core → **EventBase model**. Type a cheaper model (e.g. Haiku 4.5, GPT-4o-mini) in Model to cut planner cost.
- **Language-matching prompt** — planner emits queries in the chat language (Chinese, Japanese, Korean, Latin-script, English), preserving proper nouns. No cross-language pollution.
- **Tuning** — Chat turns read (1–10), Searches per reply (1–6), and a Planner timeout and Search timeout (1–60 s each). Its debug log is switched on in the Action tab.
- **Real cost** — about $0.0004 per turn on GPT-6 Luna, about 2 seconds of planning, and up to 5 more events in the prompt. Disabled by default — opt in when long-form recall matters.

See the **AgentMode** tab in settings, or the "How It Works → Agent Mode" section above for the full architecture.

### 🌏 Multi-language support

VectFox tokenizes and indexes any language — the BM25/keyword half is fully language-neutral. Every language works out of the box; five have extra stop-word tuning.

| Language                                      | Segmenter            | Stop-word list | Notes                                                                                 |
| --------------------------------------------- | -------------------- | -------------- | ------------------------------------------------------------------------------------- |
| **English**                                   | Intl.Segmenter       | ✅ 667 words   | Always-on baseline; present in every mode                                             |
| **Japanese**                                  | TinySegmenter        | ✅ 672 words   | Particles 「は・を・の…」 stripped                                                    |
| **Korean**                                    | Intl.Segmenter       | ✅ 679 words   | Particles 「의・은・는…」 stripped                                                    |
| **Traditional Chinese**                       | Jieba WASM (TW dict) | ✅ 899 words   | `jieba_tw` mode only; distinct from Simplified                                        |
| **Simplified Chinese**                        | Jieba WASM           | ✅ 994 words   | `jieba` mode only; distinct from Traditional                                          |
| **Spanish, French, German, Arabic, Hindi, …** | Intl.Segmenter       | —              | Tokenize and index correctly; English stop-word baseline only (no dedicated list yet) |

**Stop-word lists are per-mode, not a global union.** A Korean collection consults only English + Korean (~1 346 words) — never the 2 200+ Chinese entries it used to. This prevents a Sino-Korean word from being silently dropped because it happened to match a Chinese grammar particle.

**Combining-mark scripts** (Indic: Hindi, Tamil, Bengali…; Arabic harakat) tokenize as whole words — matras and virama (`्`) are preserved rather than stripped, so `युद्ध` ("war") indexes intact instead of shattering into fragments. Dense/semantic search has always been language-neutral; this extends the same quality to the BM25/keyword half.

**Adding a language's stop list** is a one-file PR: add the word array + one line in the locale registry + one record in the mode table. Nothing else changes.

- CJK tokenizer mode is **locked per Qdrant collection** at upsert — switching modes shows a warning modal

### 🛡️ Resilient vectorization — built to finish, no matter what

Long stories on bad connections are where naive vectorizers die: one stalled embedding call, one flaky timeout, and a 2,000-message ingest is wrecked halfway through. VectFox is built so vectorization **always makes forward progress and always recovers** — three independent safety nets, each containing a different failure mode.

- **Request hedging** — when an embedding call goes quiet past a threshold (15s by default), VectFox fires a *duplicate* request on a fresh connection instead of waiting. Up to 3 hedges race the original; first to answer wins, stragglers are dropped. A single stuck SiliconFlow worker or a bad OpenRouter routing decision no longer freezes the whole run — a new connection simply routes around it. (Skipped for local GPU endpoints, where a new connection lands on the same server anyway.)
- **Parallel-split embedding** — instead of one giant batched POST where a *single* stuck item hangs everything (we measured 555-second monster batches), VectFox splits the batch into one-item requests fired in concurrent waves of up to 16. The blast radius of any bad item is exactly one item: it retries in isolation while everything else sails through.
- **Pipelined extract → insert with overlap** — batch N's vector insert overlaps batch N+1's LLM extraction, so the pipeline never idles on a single slow phase (~35% faster wall-clock on long chats). Overlapping extraction windows capture events that straddle a window boundary, and a fingerprint cache that survives Chrome restarts lets a half-finished run resume exactly where it stopped instead of starting over.

Together these compound: the worse the environment — longer story, flakier connection, slower provider — the harder they work. Vectorization recovers and completes rather than stalling out.

### 🔍 Native sparse-vector hybrid search (Qdrant)

A3 path described above — server-side RRF with globally-accurate BM25 IDF. Single round-trip per query.

### ⏯️ Better vectorization controls

Stop button, pause/resume, fingerprint cache that survives Chrome restarts mid-run.

### 🔒 Per-chat collection scoping

New collections auto-activate for the current chat. In a collection's settings, the "Active for this chat" switch controls its chat lock. The settings also show how many locks it has and whether one matches this chat.

### 📡 Smarter status indicators

Auto-Sync card shows whether the current chat is vectorized and how many events exist, and links to the vectorizer if it's not. The WorldInfo page lists the lorebooks your chat loads, how many entries you picked for LoreBase in each, whether their keys and vectors are ready, and where each book is locked. Its **LoreBase tester** card shows what LoreBase did on each reply.

### 🗂️ Tabbed interface

Settings split into **Action** (vectorization, Database Browser, diagnostics, dev tools), **Core** (backend, embedding, retrieval, hybrid), **ChatHistory** (EventBase: chat history/archive chat file .jsonl), **AutoSync** (keeps the open chat in sync), **WorldInfo** (LoreBase), **RAG** (how memory is wrapped in the prompt), **AgentMode** (the search planner), **StoryArc** (story threads) and, under Development, **PublicAPI** (a mark on VectFox's LLM requests that a usage tracker reads, off by default, and your answers to other extensions that want to change VectFox's data, with Suppress all warnings).

### ⚡ Windows at once — Vectorization Speedup

Vectorizing a long chat normally processes one window at a time: send window 1 to the LLM → wait → embed → send window 2 → wait → embed → ... For a 2000-message chat that's a lot of serialized waiting.

The **Windows at once** slider (the Windows card on Vectorize Content's Chat page) lets you spawn up to **8 LLM extraction + embedding calls at the same time**. Window 1 is being extracted while windows 2–8 are also in flight, dramatically cutting total ingestion time.

| Slider value   | Behavior                                                                                             |
| -------------- | ---------------------------------------------------------------------------------------------------- |
| **1 (safe)**   | One window at a time. Lowest provider load, no risk of rate limits, slowest.                         |
| **2–4**        | Mild parallelism. Good middle ground for most providers.                                             |
| **5–8 (fast)** | Aggressive parallelism. Best for cloud providers with high rate limits (OpenRouter, OpenAI, vLLM). May trip rate limits on free tiers. |

Use **1** if you're on a strict rate-limited free tier or a single local GPU. Crank to **8** if you're on a paid cloud provider and want a 2000-message chat ingested in minutes instead of an hour.

**Regenerate links** on the **StoryArc** page has the same kind of slider, **Events at once**: how many events its link model decides at the same time, from 1 to 8. It starts at 3 each time the page opens.

### 🔁 Read part of a chat again

Two people writing the same story on two branches, or a stretch read with a bad model or a status panel taken for story: you can read just that part again. In Vectorize Content, set **Start from message** and **End at message**, switch on **Read windows already read again**, and press **Vectorize**. Each end snaps to the whole window that holds it.

Before anything runs, a confirm, which opens on Cancel, shows the messages it reads, the windows (one EventBase call each), the events those windows hold now, and both models. It shows a price only where VectFox can read the model's price (a model on OpenRouter, picked by hand); on a connection profile it shows no price, since you may run any model there.

Each window's events are replaced by what the new read finds, and a window that now finds nothing loses its old events. A window whose read fails keeps its events. With StoryArc on, its links follow on the same progress panel: the new events get linked, and every event whose links pointed into that stretch is decided again. Stop, or an error, keeps what's done, and the StoryArc tab's button picks up any event left.

### ⌨️ Slash commands for Quick Replies and scripts

`/vf-search` gets the memories EventBase would give the AI, for any text you choose, into a variable you can put anywhere, like your Author's Note. Turn off **Search memory on each reply** on the Core page, and the memories go only where you put them. `/vf-status`, `/vf-enable`, `/vf-sync`, `/vf-vectorize` and `/vf-browser` do what VectFox's buttons do, from a Quick Reply or a script. [Doc/slash-commands.md](Doc/slash-commands.md) has every command, with examples.

### 🧹 Multilingual keyword quality

Better single-character filtering for CJK, mode-specific exceptions for high-signal 1-character RPG/Slice of Life/school terms.

### 🧹 Major cleanup

Numerous bug fixes around mixed-backend search, handle ID filtering, and other enhancement from the original VectHare.

---

## 🎭 Activation Rules

Each collection has activation settings on its row in the Database Browser: the pause button, and the lock in Edit collection settings. Activation is a chain of gates; every gate must pass:

1. **Disabled** (pause button) → never queries
2. **Active for this chat** → required. A collection not locked to this chat never queries
3. **Locked, not paused** → queries every turn

> 💡 **"Active for this chat" is what switches a collection on.** Vectorizing a chat locks its own collection to it. A collection made from an uploaded chat file is locked to no chat: switch it on in each chat that should read it.

---

## 📦 Backends

| Backend                                                   | Best for                                      | Notes                                                                                 |
| --------------------------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------- |
| **Standard (Vectra - SillyTavern default vector format)** | Small datasets, multilingual, getting started | No dependencies. Limited to A1/A2 hybrid.                                             |
| **Qdrant**                                                | Large chats, multilingual, production         | A3 hybrid (best accuracy). Requires Qdrant + Similharity plugin (installation below). |

Use **Qdrant vector database** for any ultra fast and accurate delopment — A3 is materially more accurate than A1/A2, especially for CJK and multi-language content, and it is free and opensource.  2000+ events in the database takes less than 3 seconds round trip search.

---

## 💾 Installation

> **Recommended: Use Qdrant Cloud (Free)**
> A free Qdrant Cloud account is available at https://qdrant.tech/ — it includes **4 GB of storage**, which comfortably fits **100 000+ messages** with no cost. After registration you receive an **API URL** and **API Key** that you paste directly into VectFox — no server to manage.
>
> We encourage Qdrant over the Standard backend because it uses the **A3 hybrid search algorithm**, which is materially more accurate than A1/A2 — especially for CJK and long-form narratives.
>
> Prefer lower latency? A **local Qdrant installation** is significantly faster (no network round-trip). See [Doc/Qdrant_install.md](Doc/Qdrant_install.md) for setup instructions.

### Step 1: Install the Extension

1. Open SillyTavern in your browser
2. Go to **Extensions** panel (puzzle piece icon)
3. Click **"Install Extension"**
4. Paste this URL:

   ```
   https://github.com/KritBlade/VectFox
   ```
5. Click **Install**

That's it! VectFox will be downloaded and enabled automatically.

### Step 2: Install Similharity Plugin (Required for Qdrant and for most embedding profiles)

**You need it if you use the Qdrant backend, or embed on a llama.cpp, KoboldCPP or Custom profile.** That includes OpenRouter's embedding models, since they come in through a Custom profile. On the Standard backend with any other embedding, it's optional, but it unlocks more even there:

| Feature                                   | Standard without plugin             | Standard with plugin            | **Qdrant (Cloud or Local)** ⭐                                                    |
| ----------------------------------------- | ----------------------------------- | ------------------------------- | --------------------------------------------------------------------------------- |
| Event search & injection                  | ✅ Full functionality               | ✅ Full functionality           | ✅ Full functionality                                                             |
| Summarizer Injection (recent-turn memory) | ❌ Needs per-event metadata         | ✅ Available                    | ✅ Available                                                                      |
| Embedding & vectorization                 | ⚠️ Not on a llama.cpp, KoboldCPP or Custom profile | ✅ Works                        | ✅ Works                                                                          |
| Keywords stored in DB (boost search)      | ✅ Kept in each event's text        | ✅ Stored in vector DB          | ✅ Stored in vector DB                                                            |
| Event importance score                    | ❌ Lost (native API drops metadata) | ⚠️ Stored, not used in re-rank | ✅ Stored & used in re-rank                                                       |
| View Chunks in Database Browser           | ❌ Not available                    | ✅ Available                    | ✅ Available                                                                      |
| Edit individual chunks                    | ❌ Not available                    | ✅ Available                    | ✅ Available                                                                      |
| Search algorithm                          | A1/A2 hybrid                        | A1/A2 hybrid                    | **A3 hybrid (best accuracy)**                                                     |
| Scales to large datasets                  | ⚠️ Degrades on long story          | ⚠️ Degrades on long story      | ✅ 10 k+ messages, stays fast                                                     |
| Setup                                     | None                                | Plugin install                  | Plugin install + Free cloud account **or** [local install](Doc/Qdrant_install.md) |

On the Standard backend without the plugin, event search and injection still work. You just don't get Summarizer Injection, event importance, chunk inspection, or embedding on a llama.cpp, KoboldCPP or Custom profile. For the best retrieval quality, I strongly recommend **Qdrant**. The free cloud tier at https://qdrant.tech/ needs no local setup at all.

#### First-time on Windows? Install Git and Node.js first

The install commands below use `git` and `npm`. On Windows you need to install these once before they will work. (If you already run SillyTavern from source you have Node.js/npm already — you may only need Git.)

1. Press the **Windows key**, type **`cmd`**, and press **Enter**. A black Command Prompt window opens.
2. Type these two commands one at a time, pressing **Enter** after each and letting it finish:

   ```bat
   winget install Git.Git
   winget install OpenJS.NodeJS.LTS
   ```

   `Git.Git` gives you the `git` command; `OpenJS.NodeJS.LTS` installs Node.js, which includes `npm`. `winget` is built into Windows 10/11 — nothing extra to install.
3. **Close the Command Prompt and open a new one** (repeat step 1) so the new commands are picked up.
4. Verify: type `git --version` then `npm --version`. Each should print a version number.

> On **Linux/Mac**, install Git and Node.js with your package manager instead (e.g. `sudo apt install git nodejs npm`, or `brew install git node`).

#### Instruction on installing the plugin:

Open the Command Prompt (Windows) / Terminal (Linux/Mac) / Console (Docker), then run:

```bash
cd SillyTavern/plugins
git clone -b Similharity-Plugin https://github.com/KritBlade/VectFox.git similharity
cd similharity
npm install
```

Search the following key in `config.yaml` and change to true:  (Windows will be at SillyTavern\config.yaml while linux/Mac should be at SillyTavern\config\config.yaml)

```yaml
enableServerPlugins: true
```

> 📌 **Installing with `git clone` above is what keeps the plugin updating itself.** A ZIP download cannot auto-update, and a silently outdated plugin is the single most common cause of hard-to-diagnose bugs. See [🔄 Auto-Updates](#-auto-updates) to verify it is working.

Restart SillyTavern.

### Step 3: Configure VectFox

VectFox runs on SillyTavern connection profiles. A profile is a connection you saved in SillyTavern: its API, model, URL and key, all in one. VectFox only remembers which profile you picked, so your key stays in SillyTavern.

Think of a contact on your phone. You save the number once, and every app that needs it just picks the contact. Change the number in the contact, and every app gets the new one.

You need 2 profiles: one for embedding, and one for the model that writes events. Embedding needs an embedding model, so it can't share a profile with chat.

1. **Make your profiles in SillyTavern.** Open **API Connections** and set up the connection the same way you do for chat. Then press **Create a new connection profile** under **Connection Profile** and give it a name. Do this once for each profile.
2. **Open VectFox.** In the extensions panel, click **Open VectFox** and go to the **Core** page.
3. **Vector backend.** Choose Standard or Qdrant. For Qdrant, paste your **Cluster URL** and **API key** here.
4. **Embedding.** Set **Provider** to **SillyTavern profile**, pick your embedding profile in **Profile**, and press **Test connection**.
   - The profile has to be Ollama, llama.cpp or KoboldCPP (Text Completion), or Custom (Chat Completion). All but Ollama need the Similharity plugin from Step 2.
   - **Recommended:** `baai/bge-m3` or `qwen/qwen3-embedding-8b` through **OpenRouter**. Make a Custom profile with the URL `https://openrouter.ai/api/v1/embeddings` and your OpenRouter key. With that URL, SillyTavern lists OpenRouter's embedding models, so you can pick one. It's extremely cheap ($0.00000015/run) and multilingual (excellent CJK + Latin).
   - The better the embedding model, the better your recall. This is the most important model, the one you do NOT want to go cheap on.
   - **Transformers (local)** runs inside SillyTavern with no profile, and plain **Ollama** still works without one.
5. **EventBase model.** Set **Provider** to **SillyTavern profile**, pick a chat profile in **Profile**, and press **Test connection**. This model writes the events when you vectorize.
   - Any profile SillyTavern can chat on works. VectFox sends its own prompts, so the profile's preset is not used.
   - **Recommended models:** for a cheap and fast extraction, `openai/gpt-4o-mini` or `google/gemini-3.1-flash-lite`. If you want better extraction and don't mind paying more, `x-ai/grok-4.3` is stronger. Model IDs change over time, so check the exact ID on OpenRouter before a long run. An old ID such as `x-ai/grok-4.1-fast` can come back as a 404.
6. **Keywords.** Pick your story's language in **CJK tokenizer**. Pick it before you vectorize, and stick with it (see the FAQ). Whatever you pick, events are written in the chat's own language. The tokenizer only changes how keywords are split.
7. Most other settings work fine on default. Feel free to tweak.
8. **Vectorize your chat once.** Open your chat, go to the **Action** page, press **Vectorize content**, pick **Chat**, then press **Vectorize**. You **HAVE** to do this to build your first DB.
9. **Keep it in sync.** Turn on **Auto-sync this chat** on the **AutoSync** page if you want it automatic. **Turns** sets how many turns go into each run. Or press **Sync chat** on the **Action** page to catch up by hand.
10. (Optional) Let LoreBase pick your lorebook entries. On the **WorldInfo** page, set up the **LoreBase model** card: its notice names anything still missing. Press **Choose entries**, turn on the entries you want LoreBase to decide, and close the screen. Then turn on **Use LoreBase**. It stays off until the model that picks each reply's entries is set: Jev's profile on **Fast and Cheap [Jev]**, the LoreBase model on **High Accuracy**. VectFox asks to write the entries' keys and vectors, and once their keys are written, the book locks to your chat. [Doc/lorebase.md](Doc/lorebase.md) explains every button on that screen, and how each choice picks.
   - LoreBase keeps each entry's keys and vectors in Qdrant, so it needs Qdrant as the vector backend and VectFox's embedding model. **Fast and Cheap [Jev]**, the default, also needs a SillyTavern profile for Jev, a small model that rates every entry for each reply. **High Accuracy** has the LoreBase model pick the entries and cut each one down to the parts the reply needs.
   - Your chat doesn't load the book yet? **Add a lorebook**, under the books, adds it to this chat or to this character. Add as many books to this chat as you like: they load in this chat only, and only while LoreBase is on.
   - If SillyTavern's **Vector Storage** has **Enabled for World Info** on, VectFox asks to turn it off. Vector Storage sends lorebook entries by its own search, so it would send the entries you gave LoreBase in full, even when LoreBase leaves them out. If you keep it on, LoreBase stays off. Vector Storage's chat and file search stay as they are.
   - The **LoreBase tester** card on the same page shows what LoreBase did on each reply. You see what was picked and why, which parts of each entry went in, and how many tokens that was next to what SillyTavern's keys would send. So if a reply forgot something, you can check if LoreBase left it out. It keeps your replies until you reload the page.
   - In the prompt, everything LoreBase sends sits inside a `<VectLorebook>` block, each entry in a tag named after it, so you and the AI can tell it apart from SillyTavern's own entries.
   - The **Database Browser** lists each book's LoreBase keys and vectors, each with Export, Import and Delete. The vectors row's **View chunks** opens its chunks like a chat collection's. A chunk itself is read only, but its **Edit entry** edits the lorebook entry it came from, then writes that entry's vectors again. Export your keys once, since each one costs a LoreBase model call to write, and Import puts them back with no LLM call. [Doc/lorebase.md](Doc/lorebase.md) has the details.
   - If you vectorized lorebooks with an older VectFox, those old collections can't work with LoreBase, so VectFox deletes them once at start and shows which books they came from. Their old vectors aren't needed: LoreBase writes its own keys and vectors for the entries you choose. Until you set those books up as above, they keep working as plain SillyTavern lorebooks. A chat or character lock on an old collection moves to its book.
11. (Optional) Turn on **Agent Mode** on the **AgentMode** page once everything else works. Leave **Provider** on **Same as EventBase model**, and the planner runs on the EventBase model's profile. So the same cheap, fast model from step 5 also drives the planner. See "How It Works" > "Agent Mode" above for what it does.

**Manual OpenRouter and vLLM are going away.** They are still in the Provider dropdowns and work like before, with their own key boxes. But a VectFox release 3 months after the one that brought SillyTavern profiles removes them. If you still use one, VectFox tells you once, and lists every dropdown to move.

**Disabled** is the first choice in the Profile dropdown of each model: EventBase model, Agent Mode, StoryArc, LoreBase and Jev. Pick it to clear that model's profile, so it isn't called at all. Anything that needs the model then stops and tells you it has no profile, the same as before you chose one.

---

## 🔄 Auto-Updates

VectFox has **two halves that update separately**: the extension (this repo) and the Similharity server plugin (Step 2 above). Updating one does not update the other, and a stale plugin against a current extension is a combination we do not test — it produces confusing, hard-to-diagnose failures. Keep both current.

### The extension

VectFox has `auto_update: true` in its manifest. If you installed via `git clone`, SillyTavern will automatically check for and apply updates.

Look for the update notification in the Extensions panel, or manually check with the "Check for Updates" button.

### The Similharity plugin

**If you installed the plugin via `git clone` (Step 2 above)**, it updates automatically every time you restart SillyTavern — SillyTavern runs `git pull` on every plugin folder that is a git repository at startup. This is enabled by default.

**If you downloaded the plugin as a ZIP**, auto-updates will **not** work — there is no `.git` folder for SillyTavern to pull. This is the most common cause of a silently outdated plugin. To fix:

1. Delete the `SillyTavern/plugins/similharity` folder.
2. Reinstall via `git clone` — see Step 2 above.
3. Your settings and vectorized data live elsewhere and are not affected.

> ⚠️ **Leave both server-plugin settings on.** `enableServerPlugins: true` is required for the Qdrant backend, and for any plugin-backed feature on the Standard backend. `enableServerPluginsAutoUpdate` is a separate setting that defaults to `true` — leave it that way. If you turn it off, the plugin stays frozen at whatever version you installed while the extension keeps updating, and nothing tells you it has gone stale. You will only find out later, when a plugin update you never received causes a failure that is very hard to trace back to its real cause.

---

## ❓ FAQ

**What does VectFox search?**
Your chat history, through EventBase: the live chat and uploaded `.jsonl` chat files, stored as events. Each reply searches the event collections locked to its chat.

Your lorebooks only through LoreBase, and only the entries you turned on: on **Fast and Cheap [Jev]**, a reply searches their vectors when the books locked to the chat or its character hold more than 100 ready entries. LoreBase picks the entries a reply needs, and SillyTavern's own World Info sends them.

**Can I change the CJK tokenizer mid-chat?**
No — don't do it. The CJK tokenizer is **locked into each Qdrant collection at upsert time** via a sentinel point. Switching modes after you've already vectorized content will trigger a "Tokenizer mismatch" warning modal on the next query, and your only real options are:

1. **Revert** to the original mode (preserve existing vectors), or
2. **Re-vectorize the collection from scratch** with the new mode (throw away all extracted events and start over).

Pick your tokenizer mode *before* you start vectorizing a chat and stick with it. There's no in-place migration — sparse vectors were tokenized with the original mode, so they're incompatible with a different tokenizer's output.  Pick your embedding model *before* you start vectorizing a chat and stick with it.

**How do I delete a collection safely?**
**ALWAYS use the Database Browser inside VectFox** (Action page → Database Browser → "Open browser") to delete collections. Click the red trash button on the collection's row. This properly cleans up both the vector database **and** VectFox's internal registry + metadata. Never delete collections manually from Qdrant's web UI or by editing SillyTavern's `settings.json` — doing so leaves orphaned metadata that causes sync conflicts, "collection not found" errors, and other strange behavior.

**Why "scene" settings can't be found?  It was in the original VectHare**
Scene support was removed (it was a chunk-based-chat-era feature, and chat now runs through EventBase). Grouping events together is not quite logical, so the feature was removed.

**The explanation of the system sounds way too technical and I can't understand!**
I agree. This extension might be overkill for a typical SillyTavern chat. Who the hell will chat for 10,000+ replies? But the quality of retrieval does matter.

**Is this extension safe for multi-user or public-facing deployments?**
VectFox + Similharity is designed for **personal use on your own machine or a trusted private LAN** — not for public internet or shared multi-user environments. Two reasons:

- **Qdrant** ships without per-user access control in its default installation. On a shared Qdrant instance, anyone who can reach the port can read and write all collections. Two users sharing the same Qdrant server can read and modify each other's VectFox collections.
- **The Similharity plugin** has no per-user authentication. It relays embedding and query requests to your backend (OpenAI, Ollama, vLLM, etc.) without user-level isolation.

Adding proper RBAC to Qdrant and per-user ACLs to the plugin is significant engineering work that is out of scope for a drop-in vector memory extension. If you need multi-user isolation, run a separate Qdrant instance and a separate SillyTavern install per user, or use containerised deployments.

Note: SillyTavern itself does support per-user data isolation via `enableUserAccounts = true` — that isolates ST's own data (chats, settings, characters) per user, but does not extend to the shared Qdrant server.

**I keep getting long timeouts or "500" errors while vectorizing. What can I do?**
Try **unchecking "Group embedding calls"** (Core page → Embedding card).

By default VectFox packs a whole batch of text into **one** request to your embedding provider — faster and cheaper when everything is healthy. But if the provider, or the gateway in front of it (OpenRouter, a cloud relay, etc.), is having a bad moment, that single big request can hang or come back as a `500`, and the **entire batch fails together**.

Unchecking the box switches VectFox to **one request per item**. Now if a single item lands on a stuck server worker, only that one item is affected and the rest go through. It's a bit more network chatter, but it routes *around* an unstable upstream instead of going down with it.

> 💡 Leave it **checked** normally. The moment you start seeing batch-wide timeouts or `500`s, **uncheck it** as a quick rescue and re-run.

**What does "Hedge slow calls" do, and do I need it?**
It's an automatic safety net for **stuck** embedding requests. It's **on by default (15 seconds)** and most people never need to touch it.

The problem it solves: sometimes a request to a cloud embedding provider doesn't fail — it just **hangs**. The connection gets routed to a frozen worker and sits there doing nothing, often until SillyTavern finally gives up about 2 minutes later. That one stuck request can stall your whole vectorization run for no reason.

Hedging fixes this. If a request hasn't answered within the time limit (15s), VectFox quietly fires a **second, identical request on a fresh connection** — without cancelling the first. Whichever one replies first wins; the loser is thrown away. The fresh connection usually gets routed to a *healthy* worker, so you recover in seconds instead of waiting out the full timeout. (Sending the same text twice is harmless — a duplicate just overwrites the same database entry with identical data.)

> 💡 Leave it on — it only ever activates when something is already going wrong, and it makes flaky cloud providers far less painful. It's automatically skipped for **local** models (Ollama, Transformers, llama.cpp, KoboldCpp), where a second connection wouldn't change anything. Set it to `0` to disable.

**How do I configure NanoGPT as a provider?**
Make 2 Custom profiles in SillyTavern, one for embedding and one for the EventBase model. NanoGPT needs a different URL for each, so one profile can't do both. These settings are courtesy of Reddit user **[u/aturbofrog](https://www.reddit.com/user/aturbofrog/)**:

| Profile             | URL                                                                                 | Model                                                       |
| ------------------- | ----------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| **Embedding**       | `https://nano-gpt.com/api/v1/embeddings` (the full path, the base URL alone fails)  | `Qwen/Qwen3-Embedding-8B`                                   |
| **EventBase model** | `https://nano-gpt.com/api/v1` (the base, SillyTavern adds `/chat/completions` itself) | `nvidia/nemotron-3-ultra-550b-a55b`, or any chat model you like |

To make one, open **API Connections**, pick **Chat Completion** and **Custom (OpenAI-compatible)**, paste the URL and your NanoGPT key, and type the model ID. Then save it under **Connection Profile**. On the **Core** page, pick each profile in **Embedding** and **EventBase model**. The embedding profile needs the Similharity plugin from Step 2.

If you set NanoGPT up on the vLLM slot before, it still works until manual vLLM goes away.

A couple of gotchas:

- **Enable paid models.** For embeddings to pass VectFox's connection tests, turn on **"Enable paid models on API"** in your NanoGPT account settings.
- **Zero output tokens is normal.** The NanoGPT usage page shows **zero output tokens** for every embedding run. That's expected, since embeddings don't generate output tokens. Nothing is broken.

---

## 🐛 Troubleshooting

**"No embeddings available"**: open VectFox, go to **Core** > **Embedding** and press **Test connection**. On a profile, the readout under **Profile** says what the server needs. Then run **Diagnostics** on the **Action** page, which checks the plugin, the backend and the embedding call.

**Events not retrieved** — Open the chat first, not SillyTavern's lobby. Open the Database Browser and find the chat's collection. Its row should say "Locked to this chat". If it doesn't, open the collection's settings and switch on "Active for this chat".

**"What would the AI actually recall for this message?"** — Press **Test a query** on the Action page. Type any message and run it: Diagnostics shows what EventBase would inject for it, or why it finds nothing, without sending anything to the chat. Useful for tuning thresholds and checking that important events are in.

**"Backend health check failed"** — On Qdrant, make sure the Qdrant server is running and the Similharity plugin is installed.

**Slow performance** — Switch to Qdrant + A3 (single round-trip, server-side fusion). Lower **Events per reply** on the ChatHistory page. Use API embedding providers (parallel) instead of local GPU (sequential).

**Vectorization is slow on large chat histories** — VectFox applies API rate limiting by default (60 calls per 60 seconds) to protect free-tier backends. To speed up vectorization: **Core page → Embedding → Rate limit → set "Max calls" to 0 to disable**. For production Qdrant, you can increase it to 100+ calls/min depending on your server capacity.

---

## 🙏 Credits

**VectFox** is branched from VectHare, originally created by **Coneja Chibi**. Thanks to the SillyTavern community for feedback and testing.

GPLv3 License — see LICENSE.

---

*"Let's make memory hardcore!"* 🦊✨
