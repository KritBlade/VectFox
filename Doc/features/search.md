# The search

Before each reply, VectFox searches your events 2 ways at once: by meaning, and by the exact words. How well those 2 work together depends on your backend, and that's what this page is about.  In short, it does both sparse and dense verctor search on English and non-English correctly.

## What's on this page

- [Meaning and words](#meaning-and-words)
- [The 3 paths](#the-3-paths)
- [The backends](#the-backends)
- [Agent Mode](#agent-mode)

## Meaning and words

A vector search is like a really smart "find". It doesn't match exact words, it matches meaning. Type "I'm hungry", and it can find the message that said "let's grab lunch", because they mean about the same thing. This kind of vector is a **dense vector**: your embedding model turns each event into a long list of numbers, every one of them filled, and 2 events with close lists mean about the same thing.

But meaning alone misses names and rare words. "Astrid" and "Agnes" can look close to a dense vector, and the one event that says "Fireball" can lose to 10 events about magic in general. So VectFox also scores the exact words, with BM25, the same kind of scoring a search engine uses. On Qdrant, an event's words are kept as a **sparse vector**: a slot for every word there could be, almost all of them empty, and a count in the slots of the words the event holds. Searching by meaning and by words together is called a **hybrid search**.

The trick is how the 2 scores get together. There are 3 ways, and you get one of them by your backend and 1 setting.

| Your backend | What you get |
| --- | --- |
| Standard, with **Keyword scoring** on **BM25** | A1 |
| Standard, with **Keyword scoring** on **Hybrid** | A2 |
| Qdrant | A3 |

**Keyword scoring** is on the **Core** page.

## The 3 paths

### A1: Standard, with BM25

VectFox first finds about 100 events that *feel* related to your message, by meaning. Then it checks only those 100 for your exact words, and blends the 2 scores. It's fast and light, so it suits a slow computer.

The catch: if the event with the perfect word wasn't in that first 100, it never gets looked at.

<details>
<summary>Technical detail</summary>

The browser runs a dense vector search for the top ~100 candidates (`topK × 2`, at most 100), then scores BM25 on those candidates' text alone, with no sparse vector, and adds them up: `0.5 × vectorScore + 0.5 × bm25Score`.

</details>

### A2: Standard, with Hybrid

The same first step as A1, the ~100 events that feel related. But A2 is smarter about the order. It scores that batch by meaning and by words, blends the 2 scores into 1, a bit more meaning than words, and gives a bonus to the events that do well on both. It's the one I recommend if you stay on Standard.

The catch is the same as A1's. A2 can only reorder the 100 it already grabbed. It still can't pull in a word match that missed the first step. Only A3 fixes that.

<details>
<summary>Technical detail</summary>

The browser runs a dense vector search for the top ~100 candidates (`topK × 3`, at most 100), then scores that same pool 2 ways, by vector similarity and by BM25 on their text, and blends them:

- **The blend**: a result that matches both ways scores `0.55 × similarity + 0.45 × BM25`, with BM25 squashed to 0 to 1. RRF (Reciprocal Rank Fusion), which ranks the 2 lists by position, only nudges that, by 5% to 10%.
- **The bonus**: a result that matches both ways gets up to +8%. A result that matches 1 way only takes a penalty, ×0.55 for vector only and ×0.60 for words only.

So BM25 can reorder what the vector search returned, but it can't find a match the vector search missed. Say you search "Astrid drinks the potion". If the vector search returned an event about Astrid and a potion, both lists rank it and the bonus lifts it. If the one event that says it is outside the top 100, A2 never sees it.

</details>

### A3: Qdrant, the best one

A3 is the big upgrade. Instead of grabbing ~100 events first, Qdrant searches your whole history both ways at once, by meaning AND by the exact words, its dense vectors and its sparse vectors, and does all the ranking and filtering on its own side, in 1 request. So a rare word buried in 1 event from 1,500 messages ago gets found directly, instead of missing the first cut.

It's the difference between asking a shop clerk who only checks the front shelf, and one who checks the whole warehouse.

<details>
<summary>Technical detail</summary>

Everything runs inside Qdrant, in 1 call:

1. **Meaning and words over the WHOLE collection.** Every event is stored with 2 vectors: its dense vector, from your embedding model, and a sparse vector of its words, which VectFox builds in the browser with the same word splitter as the search, CJK included. A search sends both, runs the 2 indexes in parallel over every event, and fuses the 2 lists with Qdrant's native RRF. Qdrant weighs each word by how rare it is across the whole collection (its IDF), on the server, so a rare word scores right.
2. **The ranking, on the server.** Qdrant then scores those results with VectFox's 4 weights, in the same call: `w_cosine × RRF + w_importance × (importance / 10) + w_persist × (1 if should_persist) + w_recency × decay(source window → chat length)`. The 4 weights are on the **ChatHistory** page, and the list comes back sorted.
3. **The filters, on the server.** The minimum importance, and the events already visible in the recent chat, are dropped inside Qdrant. They never leave the server.

The browser only boosts exact phrases, removes near-duplicates, and merges the results of several collections. Native re-rank needs Qdrant 1.13 or newer.

</details>

<details>
<summary>The 3 paths side by side</summary>

| | A1, Standard + BM25 | A2, Standard + Hybrid | A3, Qdrant |
| --- | --- | --- | --- |
| Needs Qdrant | No | No | Yes, free |
| Vectors it searches | Dense, then BM25 on the text | Dense, then BM25 on the text | Dense and sparse, together |
| Words are searched in | The top ~100 by meaning only | The top ~100 by meaning only | Every event in the collection |
| Can miss a word-only match | Yes | Yes | No |
| How the scores join | `0.5 × vector + 0.5 × BM25`, in the browser | A 0.55 and 0.45 blend with a bonus for both, in the browser | Native RRF, on the server |
| Ranking and filters | In the browser | In the browser | On the server |
| Agent Mode | No | No | Yes |
| Calls per search | 1 | 1 | 1 |
| How far it scales | Hundreds of events | Hundreds of events | Thousands+ |

[Hybrid search: the 3 paths, inside](../technical/hybrid-backend-comparison.md) has the exact requests each path sends.

</details>

## The backends

| Backend | Best for | What it needs |
| --- | --- | --- |
| **Standard**, SillyTavern's own vector storage | A short story, or trying VectFox out | The Similharity plugin. A1 or A2 only |
| **Qdrant** | A long story, in any language | Qdrant, cloud or local, and the Similharity plugin |

On a long story, Qdrant is materially better, most of all for CJK and mixed languages. 2000+ events come back in under 3 seconds a search. And StoryArc, LoreBase, Entity-Lore and Agent Mode only run on it.

Here's what that looks like on 1 question. On a 1,500-event chat, I asked about a debt 2 ways. The well-worded question put the debt events at #1 and #2 on A3. On A1 and A2, they came back at about #3 and #5, often outside the few that actually go into the prompt. The word you pick matters on every backend. A3 is just more forgiving when you guess wrong.

[Install](../getting-started/install.md#what-you-get-without-qdrant) lists what each backend can do.

## Agent Mode

Plain search has 1 weakness: it can only look for what you literally typed. Ask "do you remember why I paid off your debt?", and it looks for events about that. But the real answer may need the loan that started it, the collectors at the door, and how your character felt afterward. Your question names none of those.

Agent Mode adds a small planner model. It reads your recent chat and asks itself "what other angles should I search to really answer this?". Then it writes up to 6 more searches, and they run next to the normal one.

Say you type:

> I say to Kai, "Do you remember why I paid off your debt back then?"

The normal search finds the payment itself, since the word "debt" matches. The planner adds searches like these:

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

The normal search keeps every event it found a seat for. The planner's searches add up to 5 more events from outside those, taking turns, so no single search fills them all. So the reply has what your own words reached, plus the older events they didn't.

It costs about $0.0004 a turn on GPT-6 Luna as the planner, about 2 seconds of planning next to the normal search, and up to 5 more events in the prompt. If the planner fails, the reply just uses the normal search.

Is it worth it? On a 2,600-message test chat, on normal turns, a reply used 1 of the added events about once every 4 turns, against about 1 line a turn from the normal search. So it's polish, not magic. Weigh it against the bigger prompt.

Agent Mode is on its own **AgentMode** page, and it's off by default:

- It needs Qdrant. On Standard it doesn't run at all, and a warning tells you to pick Qdrant or turn it off.
- It doesn't run while StoryArc mode is on, since StoryArc answers questions about the past way better. [StoryArc](story-arc.md) explains why.
- Leave **Provider** on **Same as EventBase model**, and the planner uses your EventBase model's profile. Or pick a cheaper model just for it.
- In the **Advanced** view, **Searches per reply** sets the most searches it may write, from 1 to 6, and **Chat turns read** how much of the chat it reads, from 1 to 10.
- In the **Advanced** view, **Planner timeout** and **Search timeout** cap how long each part may take. A slow search is dropped, and the rest still count.
- It writes its searches in the chat's language, names kept as they are.

[Back to the README](../../README.md)
