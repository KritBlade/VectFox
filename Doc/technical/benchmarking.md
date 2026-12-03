# Benchmarking LoreBase against DeepLore and WorldsApart

This is the full record of how I compared LoreBase's 2 ways of picking lore with DeepLore and WorldsApart: the setup, the scoring rules, and every number, scene by scene. I have done a lot more testing on other extensions and other off the shelf product, and these 2 goes to the the final round as they do very good in different areas.   It's written so anyone, or any AI, can check that the results are real, recompute every number from the tables on this page, and run the same benchmark on their own extension.

[LoreBase](../features/lorebase.md) explains the same results in plain words. This page is the technical one.

## What's on this page

- [The results in one table](#the-results-in-one-table)
- [Why the comparison is fair](#why-the-comparison-is-fair)
- [The setup](#the-setup)
- [The judge](#the-judge)
- [How every number is computed](#how-every-number-is-computed)
- [Every arm](#every-arm)
- [Scene against scene](#scene-against-scene)
- [Asking for every kind, on a second book](#asking-for-every-kind-on-a-second-book)
- [DeepLore on the second book](#deeplore-on-the-second-book)
- [WorldsApart on the second book](#worldsapart-on-the-second-book)
- [Model calls and what they cost](#model-calls-and-what-they-cost)
- [What a new reply costs in all](#what-a-new-reply-costs-in-all)
- [The raw data, scene by scene](#the-raw-data-scene-by-scene)
- [How to check this page yourself](#how-to-check-this-page-yourself)
- [How to run it on your own extension](#how-to-run-it-on-your-own-extension)
- [What these numbers can't tell you](#what-these-numbers-cant-tell-you)

## The results in one table

Every tool picked lore for the same 14 scenes of one real chat, from the same 320-entry lorebook. One judge graded every entry any tool sent, and one scoring script scored every row. The tests ran on 2026-11-23 (T41), 2026-11-28 (T42 to T47) and 2026-12-01 (T48 to T55). T41 to T55 are my test numbers, and the sections below use them.

| Lorebook picker | Its setting | Tokens a reply | Entries a reply | Precision | Recall | F2 | Wait a reply | Model calls a reply | Cost of its LLM call, a new reply | Cost of the prompt: the chat model reading what it sends, at $1 a million input tokens |
|---|---|---|---|---|---|---|---|---|---|---|
| **VectFox LoreBase, High Accuracy** | Lore budget 6,000 tokens, its default | 6,624 | 10.1 | 0.737 | 0.547 | 0.557 | 4.3 to 5.1 s | 1, to GPT-6 Luna | $0.00111, or $0.00319 with nothing cached yet | $0.0066 |
| **VectFox LoreBase, Fast and Cheap [Jev]** | Lore budget 4,000 tokens, its default | 6,148 | 10.6 | 0.689 | 0.520 | 0.514 | 1.0 s in the test, about 1.8 s after a pause | 1, to Jev, plus 1 embedding request | $0.00050 | $0.0061 |
| DeepLore 2.6.2 | 6,447 tokens, raised to Fast and Cheap's spend in T41 | 6,274 | 9.5 | 0.722 | 0.531 | 0.540 | 4.6 s | 1, to GPT-6 Luna, and none on a swipe | $0.00228 | $0.0063 |
| DeepLore 2.6.2 | 3,072 tokens, its default | 3,100 | 6.5 | 0.607 | 0.193 | 0.219 | 4.7 s | 1, to GPT-6 Luna, and none on a swipe | $0.00228 | $0.0031 |
| WorldsApart 1.1.0 | Capped at 6,000 tokens | 5,973 | 10.4 | 0.492 | 0.329 | 0.336 | not measured | none | $0 | $0.0060 |
| WorldsApart 1.1.0 | 40% of the prompt, its default (20,000 tokens here) | 19,976 | 27.1 | 0.291 | 0.685 | 0.505 | not measured | none | $0 | $0.0200 |
| SillyTavern's own keywords | Every entry whose keys fire | 26,230 | 72.0 | 0.139 | 0.943 | 0.421 | not measured | none | $0 | $0.0262 |

How to read it:

- **Precision** is how much of what a picker sent the scene actually needed. An entry the judge graded 50/50 counts half.
- **Recall** is how many of the entries the scene needed it sent.
- **F2** is WorldsApart's own combined score, which weighs recall twice as much as precision. Read the note on F2 below before you lean on it.
- **Tokens a reply** count everything a picker sent, the book's always-on entries included.
- **Wait a reply** is the median over the 14 scenes.
- **High Accuracy's row** is the mean of 2 runs of the same call, as it ships in VectFox 4.0.0 ([High Accuracy's 2 runs](#high-accuracys-2-runs-of-the-same-call)). Its precision was 0.706 and 0.769.
- **Fast and Cheap's row** is the mean of 2 runs too (T55), as it ships in VectFox 4.0.0: its fill stops at the first entry that doesn't fit, and 2 entries Jev rates the same go in the search's order. Its precision was 0.685 and 0.692.
- **Cost of its LLM call** is what the picker's own model call bills a new reply, at OpenRouter's prices. DeepLore's was measured at its default budget, and Jev's on T55's 28 requests.
- **Cost of the prompt** is what your chat model bills to read the tokens the picker sends, at $1 a million input tokens. Multiply it by your own chat model's price. A picker with no LLM call still costs this, and at $1 a million it's already the bigger part for every picker here ([What a new reply costs in all](#what-a-new-reply-costs-in-all)).

> **A note on F2: I personally doubt F2 is a correct score for a lorebook picker.** It counts a missed entry as twice as bad as a useless one, a weight WorldsApart's own code calls "asserted, not measured", and it never counts the tokens. **So the more of the lorebook a picker floods the AI with, the better its F2 looks.** SillyTavern's own keywords send 72 entries and 26,230 tokens a reply and still score 0.421, and WorldsApart at its default ties Fast and Cheap on F2 by sending about 3 times the tokens. **Flooding the AI with a heap of lore it doesn't need breaks the whole purpose of an AI-guided pick, and F2 rewards it.** I keep F2 on this page because it's the third party's own score, and changing it would make the test less fair to them. But read precision and recall apart, at the same spend.

> **A note on DeepLore: at its default of 3,072 tokens, it scores low, as expected.** The book's 4 always-on entries take 2,369 of those tokens, which leaves about 700 for the lore it picks, and its recall is 0.193. In order to have a fair comparison, I **Raised to VectFox's spend in T41, 6,447 tokens, it scores level with High Accuracy:** precision 0.722 against 0.737, and recall 0.531 against 0.547. **But it pays for that in its own LLM call.** Raised, it sends about the same lore as VectFox, 6,274 tokens a reply against 6,624 and 6,148. Every new reply, though, it asks GPT-6 Luna with a 16,284-token prompt, none of it read from the provider's cache, where High Accuracy's pick pays the full rate on 5,449 tokens, 3.0 times fewer. **So its LLM call costs 2.1 times High Accuracy's and 4.6 times Fast and Cheap's.** A whole reply, with your chat model at $1 a million input tokens, costs 1.1 times High Accuracy's and 1.29 times Fast and Cheap's, and it waits 4.6 seconds against Fast and Cheap's 1.0.

What it says, in short:

1. **At about the same spend, DeepLore and Fast and Cheap are level** (recall 0.531 against 0.520, 5 scenes to 4, and precision 0.722 against 0.689, 10 scenes to 4, p 0.18, neither beyond chance). DeepLore waits 4.6 seconds against 1.0, and its LLM call costs 4.6 times Fast and Cheap's.
2. **High Accuracy is level with DeepLore at the same spend** (precision 0.737 against 0.722, recall 0.547 against 0.531), and its LLM call costs about half of DeepLore's. It waits 4.3 to 5.1 seconds against 4.6. It sends 350 more tokens a reply, so a new reply costs less with High Accuracy up to a chat model price of $3.36 a million input tokens, and more above it. No difference between High Accuracy and DeepLore at 6,447 is beyond chance on these 14 scenes ([Scene against scene](#scene-against-scene)).
3. **High Accuracy is a little ahead of Fast and Cheap, within chance** (precision 0.737 against 0.689, 9 scenes to 5, and recall 0.547 against 0.520, 5 scenes to 4). Fast and Cheap waits about 4 seconds less, and it sends 476 fewer tokens a reply, so it costs less at every chat model price. Since T41, the keys VectFox 4.0.0 writes and a fill that stops at the first entry that doesn't fit took Fast and Cheap's precision from 0.546 to 0.689 (12 scenes to 2, p 0.013), its recall from 0.536 to 0.520 (1 scene to 5, within chance).
4. **DeepLore at its default budget keeps a fifth of the needed lore** (recall 0.193). Its budget counts the book's 4 always-on entries first, and they take 2,369 of its 3,072 tokens.
5. **WorldsApart at its default has the highest recall of any picker but SillyTavern's own keywords, by sending about 3 times the tokens.** It ranked by keywords alone here, since its search's query was longer than its embedding model takes ([The tools and their settings](#the-tools-and-their-settings)). It makes no LLM call, but your chat model reads those 19,976 tokens every reply. So at any chat model price above $0.08 a million input tokens, a reply costs more with it than with either LoreBase picker. Capped at 6,000 tokens it costs less than either LoreBase picker at every price, and keeps less recall than Fast and Cheap, High Accuracy and DeepLore at 6,447.
6. **DeepLore makes no LLM call on a swipe, and LoreBase picks again on every swipe.** So DeepLore's LLM call costs less a message than High Accuracy's only where a chat swipes more than 1.06 times for each new reply. The prompt is read again on every swipe, whatever the picker.

## Why the comparison is fair

I didn't write the judge, the scoring script or the capture of the other tools. And every tool got the same chance.

- **A third party's benchmark.** The capture, the judge prompt and the scoring are WorldsApart's own, from its public repo ([siliconlotus/st-worldsapart](https://github.com/siliconlotus/st-worldsapart)): its `/wa-versus` capture, its `scene-relevance` judge (`.claude/agents/scene-relevance.md`) and its scoring script (`eval/versus-score.mjs`, with `eval/lib/metrics.mjs`). WorldsApart is one of the tools being compared, so its author's own rules are the ones it was built to win on.
- **A separate judge.** The judge is Claude Sonnet 5.5. LoreBase's High Accuracy and DeepLore both pick with GPT-6 Luna, and Fast and Cheap with Jev, so no picker's own model grades its picks.
- **A blind judge.** Each grading job holds one scene's text and a batch of entries, each its title and text. It never says which tool sent an entry. An entry two tools sent is graded once, and that grade counts for both.
- **The same spend.** A picker that sends more tokens keeps more lore, so I raised DeepLore's budget from its default 3,072 to 6,447, the tokens Fast and Cheap sent at its default in T41, and capped WorldsApart at 6,000 from its default 20,000. Both defaults are in the table too.
- **The same input.** Every tool saw the same 14 scenes, cut from the same chat file, and the same 320 entries: DeepLore got them through its own import, the same titles, keys and content. On the second book, DeepLore got the 83 entries LoreBase decides the same way, and in T60 I added a trigger word to 2 of them that have none, so its keywords could pass them to its AI as High Accuracy can pick them ([DeepLore on the second book](#deeplore-on-the-second-book)).
- **The same counting.** Every tool's tokens were counted by SillyTavern on the same page. The book's always-on entries count in every tool's tokens and in no tool's precision or recall.
- **Runs to measure chance.** DeepLore at its default ran 3 times, Fast and Cheap at 3,000 twice, High Accuracy's final call twice, beside its control asked twice, then twice more in another test (T53), and Fast and Cheap as it ships twice, beside its fill before (T55). The difference between 2 runs of the same setting shows how much any number moves by chance ([Scene against scene](#scene-against-scene)).
- **No setting saved.** Every run used a copy of the settings in the page and saved no setting. Where I checked, the settings file's hash was the same before and after. The only things a test wrote were T53's keys and descriptions, by VectFox's own Regenerate keys, which is what it tested, and T60's trigger word on 2 entries of DeepLore's copy of the second book, taken out after. WorldsApart wrote its own vectors for the second book, as it does for anyone who uses it.
- **The losses stay in.** Fast and Cheap is a little less precise than DeepLore and High Accuracy, and keeps a little less recall. High Accuracy sends more tokens than DeepLore and costs more than Fast and Cheap at every chat model price. WorldsApart at its default keeps more recall. All of it is on this page.

## The setup

### The chat, the scenes and the book

- **The chat:** one real roleplay chat of mine. It's private, so its text is not on this page.
- **The scenes:** the chat cut at 14 of my messages in a row, chat messages 11, 13, 15 and so on up to 37. Each scene is the chat up to and including that message, and a picker picks the lore for the reply to it.
- **The context:** 70,000 tokens, with a response length of 20,000. WorldsApart's default budget, 40% of the prompt, comes to 20,000 tokens here.
- **The book:** one lorebook of 320 entries. LoreBase decides 313 of them. The other 7 are the book's 4 always-on entries and 3 empty ones, which every tool sends.

### The tools and their settings

| Tool | Version | How it picks | Models | Run by |
|---|---|---|---|---|
| LoreBase, Fast and Cheap [Jev] | VectFox 4.0.0 in T55. Before it, VectFox 3.6.234 and 3.6.235, pre-releases of 4.0.0, in T41 | A vector search takes the 100 best of the 313 entries (bge-m3 plus VectFox's sparse vector, on Qdrant). Jev rates each one from 0 to 1, in hundredths. Every entry above 0.25 goes in whole, the best first, until the next one doesn't fit in the Lore budget, and 2 entries Jev rates the same go in the search's order. Until T55, an entry that didn't fit was skipped and the next one tried, and a tie went in the book's order | Jev (`typesafe/jev-1.14`) and the bge-m3 embedding, both on OpenRouter | In T55, VectFox 4.0.0's own search and Jev in the page, every rating and the search's ranks kept, and the fill it ships with replayed on them, checked against its own fill function entry by entry. In T41, LoreBase's own tester in the page |
| LoreBase, High Accuracy | VectFox 4.0.0's pick in T52 and T53. Before it, VectFox 3.6.234 in T41, VectFox 3.6.280's own functions in a test script in T43 to T45, and VectFox 3.6.287 in T46 | GPT-6 Luna reads the list of all 313 entries, each with its title, its keys and a one-line description of what it is and when a reply needs it, and picks at most 12, the characters in the scene among them, writing a reason for each. Its picks go in whole, the best first, until the Lore budget is full. The keys and descriptions were written once, by GPT-6 Luna, 1 call an entry (313 calls), and in T53 again by VectFox 4.0.0's own Regenerate keys. Before T48 the list held titles and keys alone, and before T45 it also reviewed each pick with more calls | GPT-6 Luna on OpenRouter | In T52, a test script on the prompt VectFox 4.0.0 builds, checked against its own functions to the character, and in T53 VectFox 4.0.0 itself, from its own keys and descriptions to its own pick. In T56, the test script on VectFox 4.0.0's prompt and its stored keys and descriptions, with 2 other wordings of the characters line. Before them, the tester in T41, a test script on VectFox's own pick and budget functions in T43 to T45 and T48 to T50, and VectFox itself in T46 |
| DeepLore | 2.6.2, at its defaults | Its AI search, in 2 stages: its keywords pass 80 to 109 entries a scene, then GPT-6 Luna picks among their summaries. At most 10 entries go in, within its budget, which counts the always-on entries first. The summaries were written once, by GPT-6 Luna, through DeepLore's own summary step (320 calls) | GPT-6 Luna on OpenRouter, the same model and route as High Accuracy | Its own `runPipeline`, then its gating, dedup and budget stages, in its generation hook's order, its AI cache emptied before each run (T42). It reads the book from an Obsidian vault through the Local REST API plugin, filled by its own import |
| WorldsApart | 1.1.0, with its server plugin | Its keywords and its vector search, scored by its fitted formula, its relevance cut (0.1, at most 20 entries by vector), then the World Info budget. Its search embeds its last 10 messages as one query, here 50,000 to 63,000 characters, more than bge-m3 takes, so in T41 the search failed on every scene and it ranked by keywords alone: no row of its captures carries a similarity score | bge-m3 on OpenRouter for its search, and no model call | Its own `/wa-versus` capture (T41) |
| SillyTavern's keywords | SillyTavern's own World Info | Every entry whose keys fire | none | WorldsApart's `/wa-versus` capture (T41) |

Fast and Cheap's 1.0 seconds is T55's median, its search and Jev through SillyTavern and the Similharity plugin, with the searches a few seconds apart. After a pause, the search's embedding alone takes a median 1.3 seconds (measured separately over 12 sends, T40), so a reply waits about 1.8 seconds in all.

### What each test asked

| Test | Date | What it ran |
|---|---|---|
| T41 | 2026-11-23 | Fast and Cheap at 3 budgets, High Accuracy, WorldsApart at its default and at 6,000, SillyTavern's keywords |
| T42 | 2026-11-28 | DeepLore at its default and at 6,447, each run twice |
| T43 | 2026-11-28 | High Accuracy's variants for a shorter wait, each window with High Accuracy as it was as its control |
| T44 | 2026-11-28 | T43's recorded picks combined anew with no model call: Jev's cuts, High Accuracy's picks within 6,000, and the 2 mixed |
| T45 | 2026-11-28 | High Accuracy with no review, its picks whole within 6,000, live, beside High Accuracy as it was |
| T46 | 2026-11-28 | High Accuracy as built in VectFox 3.6.287, beside T45's call as its control |
| T47 | 2026-11-28 | DeepLore's model calls and their bills, with its AI cache emptied each scene, then kept through the scenes with a swipe after each |
| T48 | 2026-12-01 | High Accuracy's entry list with a one-line description on each line, its instructions asking for the scene's characters and place, and each line keeping its category, each alone and all 3 together, beside the pick as it was |
| T49 | 2026-12-01 | Descriptions, with the instructions asking for the characters in the scene and not the place, beside descriptions alone |
| T50 | 2026-12-01 | Jev asked about all 313 entries with each entry's description in its question, and with the characters line too, beside Jev as built |
| T52 | 2026-12-01 | High Accuracy as it ships, its keys and descriptions written together in 1 call an entry, beside T49's pick, its keys and descriptions from 2 calls |
| T53 | 2026-12-01 | High Accuracy as built in VectFox 4.0.0: its own Regenerate keys wrote the keys and descriptions, and its own pick ran on them, beside T52's 1-call pick |
| T54 | 2026-12-01 | Jev asked about all 313 entries on the keys VectFox 4.0.0 writes, and on those with Jev told the reply also needs the characters in the scene, beside the keys before, each asked twice, every rating kept. Then the same ratings replayed with no model call, stopping at the first entry that doesn't fit, within 4,000 and 5,000 |
| T55 | 2026-12-01 | Fast and Cheap as VectFox 4.0.0 ran it then, the search's 100 then Jev, asked twice, every rating and the search's ranks kept. Then its ratings replayed with no model call, stopping at the first entry that doesn't fit, ties in the book's order and in the search's. The last is the fill VectFox 4.0.0 ships with |
| T56 | 2026-12-02 | High Accuracy's pick as it ships, asked twice, beside the same pick with its characters line asking for every kind of entry instead, twice naming no kinds and twice naming them. Run on the keys and descriptions VectFox 4.0.0 wrote, its rule fixed before the run |
| T57 | 2026-12-02 | T56's 3 lines, each asked twice, on a second chat and book of mine, in Chinese: 14 scenes, the 83 entries LoreBase decides in the book, their keys and descriptions written by VectFox 4.0.0's call, its rule fixed before the run. Scored on T58's grades ([Asking for every kind, on a second book](#asking-for-every-kind-on-a-second-book)) |
| T58 | 2026-12-03 | T57's prompts asked again, each line twice, on the same scenes, keys and descriptions, its rule fixed before the run. Then the judge graded every one of the book's 83 entries on every scene, so recall counts every entry a scene needs |
| T60 | 2026-12-03 | DeepLore on the second book, its control asked twice, then with a trigger word added to the 2 style rules the book gives none, at its default and at High Accuracy's spend, each asked twice. Scored on T58's grades, its rule fixed before its runs ([DeepLore on the second book](#deeplore-on-the-second-book)). WorldsApart, tried on the same scenes, sends no lore at its default on this book, so it has no numbers ([WorldsApart on the second book](#worldsapart-on-the-second-book)) |

## The judge

The judge is WorldsApart's `scene-relevance` prompt, `.claude/agents/scene-relevance.md` in its repo, at the version its grading tools call contract `1487445a`, run as Claude Sonnet 5.5. It asks 1 question about each scene and entry: **is this entry topically relevant to what the scene is about?** It grades on this scale, in its own words:

| Grade | Meaning | Credit in precision |
|---|---|---|
| 0 | Definitely not relevant | 0 |
| 1 | Most likely not relevant; include only as filler | 0 |
| 2 | Weakly relevant; 50/50 on inclusion | 0.5 |
| 3 | Fairly relevant; should likely be included | 1 |
| 4 | Directly relevant; should absolutely be included | 1 |

Every entry any tool sent in a scene was graded against that scene. A grade asked again is appended beside the first, and the last one counts. 1,152 scene and entry pairs were graded in all ([The 14 scenes](#the-14-scenes)).

## How every number is computed

These are the exact rules of WorldsApart's `eval/versus-score.mjs`, which scored every arm.

- **A scene's needed entries** are the entries graded 3 or 4 in that scene, whichever tool sent them. The 14 scenes have 94 in all.
- **Precision, in a scene** = the sum of the credits of the graded entries a tool sent ÷ the number of graded entries it sent. Entries with no grade, the always-on and empty ones, are left out.
- **Recall, in a scene** = the needed entries a tool sent ÷ the scene's needed entries.
- **F2, in a scene** = 5 × precision × recall ÷ (4 × precision + recall), or 0 when both are 0.
- **An arm's precision, recall and F2** are the plain means of its 14 scene values. So an arm's F2 is not the F2 of its mean precision and mean recall.
- **Tokens a reply** is the mean over the 14 scenes of SillyTavern's token count of every entry the tool sent, the always-on ones included. **Entries a reply** counts them the same way.
- **Wait a reply** is the median over the 14 scenes of the seconds from asking to having the picks. For LoreBase that's its search and its model call. For DeepLore it's its whole pipeline, keywords and AI search. A T44 arm, replayed from recorded picks, takes the seconds of its slowest recorded call, as its calls would run side by side. A T54 or T55 replay takes the seconds of the run whose ratings it fills, since a fill reads the same answer. WorldsApart and SillyTavern's keywords make no model call, and their wait was not measured.
- **Scene against scene** is WorldsApart's `signTest`. For each scene it takes the first arm's value minus the second's, and drops the ties, the scenes with a difference of 0. Then p is the exact two-sided binomial test at one half, capped at 1. With 14 scenes, a p of 0.05 or less needs about 11 scenes to 2.
- **A model call's bill** = (prompt tokens not read from the provider's cache × $0.125 + prompt tokens read from it × $0.01 + answer tokens × $0.50) ÷ 1,000,000. These are OpenRouter's prices for GPT-6 Luna on 2026-11-28: a prompt token not read from the cache is written to it, at $0.125 a million. DeepLore's 14 calls also carry OpenRouter's own bill, and the formula matches every one of them to within $0.0000001.
- **The cost of the prompt** = the tokens a reply the picker sends × your chat model's input price ÷ 1,000,000. It's priced as input not read from a cache, since the lore changes from reply to reply. Every picker's tokens include the book's always-on entries, so the gap between 2 pickers doesn't depend on them.
- **Jev's cost** is Jev's own reported cost, the mean of T55's 28 requests, $0.00048 a request of a median 11,403 tokens on the keys VectFox 4.0.0 writes, plus $0.00002 for the search's embedding (measured on 13 scenes of the same chat, T30). Jev has no cache. Its cost stays flat as a book grows, since the search always hands it 100 entries: on books of 1,221 and 407 entries, with the shorter keys before 4.0.0, it cost $0.00025 a reply.

## Every arm

Every arm of T41 to T56, on the final grades. T51 ran no arm. T57's and T58's ran on a second book, and their arms are in [Asking for every kind, on a second book](#asking-for-every-kind-on-a-second-book). The bundles also hold 2 early captures of T41, `lorebase-fast` and `lorebase-high-swiped`, which no comparison uses.

| Trial | Arm in the bundles | What it is | Tokens a reply | Entries a reply | Precision | Recall | F2 | Wait, median of 14 |
|---|---|---|---|---|---|---|---|---|
| T41 | `wa` | WorldsApart 1.1.0 at its default budget, 40% of the prompt (20,000 tokens) | 19,976 | 27.1 | 0.291 | 0.685 | 0.505 | not measured |
| T41 | `wa-6000` | WorldsApart 1.1.0 capped at 6,000 tokens | 5,973 | 10.4 | 0.492 | 0.329 | 0.336 | not measured |
| T41 | `core` | SillyTavern's own keywords alone | 26,230 | 72.0 | 0.139 | 0.943 | 0.421 | not measured |
| T41 | `lorebase-fast-3000` | Fast and Cheap [Jev], Lore budget 3,000 | 5,532 | 11.6 | 0.559 | 0.446 | 0.430 | 0.96 s |
| T41 | `lorebase-fast-3000-control` | The same, run again (control) | 5,488 | 11.6 | 0.570 | 0.435 | 0.424 | 1.02 s |
| T41 | `lorebase-fast-4000` | Fast and Cheap [Jev], Lore budget 4,000, its default | 6,447 | 13.4 | 0.546 | 0.536 | 0.504 | 0.99 s |
| T41 | `lorebase-fast-6000` | Fast and Cheap [Jev], Lore budget 6,000 | 8,050 | 15.5 | 0.527 | 0.644 | 0.568 | 0.97 s |
| T41 | `lorebase-high` | High Accuracy before its rebuild: pick plus reviews | 3,894 | 8.1 | 0.727 | 0.381 | 0.410 | 7.84 s |
| T42 | `deeplore` | DeepLore 2.6.2 at its default budget, 3,072 tokens | 3,100 | 6.5 | 0.607 | 0.193 | 0.219 | 4.72 s |
| T42 | `deeplore-repeat` | The same, run again | 3,106 | 6.5 | 0.622 | 0.176 | 0.200 | 5.11 s |
| T42 | `deeplore-6447` | DeepLore 2.6.2 at 6,447 tokens, Fast and Cheap 4,000's spend | 6,274 | 9.5 | 0.722 | 0.531 | 0.540 | 4.61 s |
| T42 | `deeplore-control` | DeepLore at 3,072 again, run beside the 6,447 run (control) | 3,096 | 6.6 | 0.658 | 0.200 | 0.225 | 4.96 s |
| T43 | `lorebase-high-as-built` | High Accuracy before its rebuild, first window (control) | 3,909 | 8.3 | 0.747 | 0.356 | 0.381 | 6.93 s |
| T43 | `lorebase-high-short-none` | Pick by entry numbers alone, reasoning effort none | 4,948 | 9.4 | 0.508 | 0.281 | 0.299 | 1.11 s |
| T43 | `lorebase-high-short-none-repeat` | The same, run again | 4,787 | 10.3 | 0.562 | 0.311 | 0.325 | 1.17 s |
| T43 | `lorebase-high-short-low` | Pick by entry numbers alone, reasoning effort low | 5,597 | 10.1 | 0.644 | 0.405 | 0.417 | 2.77 s |
| T43 | `lorebase-high-as-built-beside-jev` | High Accuracy before its rebuild, second window (control) | 4,011 | 8.7 | 0.729 | 0.391 | 0.416 | 6.72 s |
| T43 | `lorebase-high-full-low` | Its pick with no review, sent whole within 4,000 | 5,595 | 9.4 | 0.735 | 0.436 | 0.450 | 3.94 s |
| T43 | `lorebase-jev-30-luna-short-low` | Jev's best 30, then GPT-6 Luna picks among their text | 5,599 | 10.8 | 0.605 | 0.424 | 0.433 | 2.80 s |
| T43 | `lorebase-jev-30-luna-short-low-repeat` | The same, run again | 5,778 | 10.6 | 0.635 | 0.448 | 0.463 | 2.52 s |
| T44 | `lorebase-fast-replayed-cut-25-4000` | Replay: Jev on all 313 entries, above 0.25, within 4,000 | 6,604 | 14.6 | 0.483 | 0.559 | 0.518 | 0.48 s |
| T44 | `lorebase-fast-replayed-cut-25-4000-repeat` | Replay: the same on Jev's second ask | 6,566 | 14.9 | 0.467 | 0.568 | 0.521 | 0.41 s |
| T44 | `lorebase-fast-replayed-cut-35-4000` | Replay: the same, above 0.35 | 5,207 | 10.4 | 0.602 | 0.407 | 0.412 | 0.48 s |
| T44 | `lorebase-fast-replayed-cut-45-4000` | Replay: the same, above 0.45 | 4,327 | 8.2 | 0.687 | 0.268 | 0.298 | 0.48 s |
| T44 | `lorebase-fast-replayed-cut-55-4000` | Replay: the same, above 0.55 | 3,789 | 7.0 | 0.765 | 0.225 | 0.256 | 0.48 s |
| T44 | `lorebase-high-full-low-6000` | Replay: High Accuracy's pick with no review, whole within 6,000 | 5,900 | 9.6 | 0.744 | 0.461 | 0.475 | 3.94 s |
| T44 | `lorebase-high-full-low-then-jev-4000` | Replay: its pick, then Jev's entries above 0.25, within 4,000 | 6,633 | 13.8 | 0.538 | 0.595 | 0.557 | 3.94 s |
| T44 | `lorebase-high-full-low-then-jev-6000` | Replay: its pick, then Jev's entries above 0.25, within 6,000 | 8,548 | 17.6 | 0.469 | 0.680 | 0.586 | 3.94 s |
| T44 | `lorebase-high-full-low-then-jev-cut-45-6000` | Replay: its pick, then Jev's entries above 0.45, within 6,000 | 6,385 | 11.1 | 0.704 | 0.515 | 0.521 | 3.94 s |
| T44 | `lorebase-jev-agreeing-luna-none-4000` | Replay: Jev's entries Luna named at effort none first, within 4,000 | 5,015 | 9.7 | 0.626 | 0.337 | 0.359 | 1.11 s |
| T45 | `lorebase-high-as-built-beside-whole` | High Accuracy before its rebuild, pick plus reviews (control) | 4,052 | 8.5 | 0.786 | 0.408 | 0.435 | 7.14 s |
| T45 | `lorebase-high-whole-low-6000` | High Accuracy rebuilt, before descriptions: its pick with no review, whole within 6,000 | 5,698 | 9.8 | 0.740 | 0.462 | 0.480 | 4.08 s |
| T45 | `lorebase-high-whole-brief-low-6000` | The same, a reason of at most 8 words a pick | 5,293 | 9.8 | 0.638 | 0.387 | 0.409 | 2.99 s |
| T45 | `lorebase-high-whole-none-6000` | The same, reasoning effort none | 5,117 | 8.9 | 0.623 | 0.322 | 0.342 | 2.11 s |
| T46 | `lorebase-high-whole-as-built` | The same pick as T45, as built in VectFox 3.6.287 | 5,735 | 10.1 | 0.671 | 0.446 | 0.456 | 4.10 s |
| T46 | `lorebase-high-whole-low-6000-beside-built` | T45's arm, run beside it (control) | 5,347 | 8.8 | 0.780 | 0.478 | 0.491 | 3.35 s |
| T48 | `lorebase-high-t48-control` | High Accuracy before descriptions, its pick whole within 6,000 (control) | 5,721 | 9.7 | 0.663 | 0.423 | 0.440 | 3.71 s |
| T48 | `lorebase-high-t48-control-repeat` | The same, asked again (control) | 5,821 | 9.9 | 0.693 | 0.435 | 0.454 | 3.92 s |
| T48 | `lorebase-high-t48-scene-cast` | Also asked for the characters and the place the scene is in now | 6,381 | 11.1 | 0.618 | 0.510 | 0.504 | 4.11 s |
| T48 | `lorebase-high-t48-descriptions` | Each line of the entry list ending in the entry's description | 5,787 | 9.3 | 0.757 | 0.478 | 0.496 | 3.29 s |
| T48 | `lorebase-high-t48-category` | Each line keeping its entry's category prefix | 5,430 | 9.5 | 0.668 | 0.440 | 0.461 | 3.54 s |
| T48 | `lorebase-high-t48-all-three` | All 3 changes together | 6,765 | 10.9 | 0.666 | 0.558 | 0.551 | 3.93 s |
| T49 | `lorebase-high-t49-descriptions` | Descriptions (control) | 6,225 | 10.1 | 0.694 | 0.528 | 0.535 | 4.07 s |
| T49 | `lorebase-high-t49-descriptions-repeat` | The same, asked again (control) | 6,011 | 9.6 | 0.750 | 0.500 | 0.522 | 3.58 s |
| T49 | `lorebase-high-t49-characters` | Descriptions, and also asked for the characters in the scene now | 6,748 | 10.1 | 0.730 | 0.520 | 0.533 | 4.16 s |
| T49 | `lorebase-high-t49-characters-repeat` | The same, asked again | 6,731 | 10.4 | 0.720 | 0.560 | 0.554 | 4.03 s |
| T50 | `lorebase-fast-t50-control` | Fast and Cheap [Jev] asked about all 313 entries, as built (control) | 6,623 | 15.1 | 0.464 | 0.583 | 0.532 | 0.37 s |
| T50 | `lorebase-fast-t50-control-repeat` | The same, asked again (control) | 6,702 | 15.5 | 0.449 | 0.537 | 0.495 | 0.36 s |
| T50 | `lorebase-fast-t50-descriptions` | Each Jev question ending in its entry's description | 6,800 | 14.6 | 0.457 | 0.488 | 0.464 | 0.45 s |
| T50 | `lorebase-fast-t50-descriptions-repeat` | The same, asked again | 6,801 | 14.6 | 0.446 | 0.479 | 0.456 | 0.46 s |
| T50 | `lorebase-fast-t50-characters` | Descriptions, and Jev told the reply needs the characters in the scene | 6,800 | 14.4 | 0.459 | 0.528 | 0.498 | 0.42 s |
| T50 | `lorebase-fast-t50-characters-repeat` | The same, asked again | 6,801 | 14.6 | 0.449 | 0.505 | 0.484 | 0.43 s |
| T52 | `lorebase-high-t52-two-calls` | T49's pick, its keys and descriptions from 2 calls (control) | 6,677 | 10.6 | 0.680 | 0.517 | 0.526 | 4.53 s |
| T52 | `lorebase-high-t52-two-calls-repeat` | The same, asked again (control) | 6,351 | 9.8 | 0.740 | 0.519 | 0.534 | 4.21 s |
| T52 | `lorebase-high-t52-one-call` | High Accuracy as it ships: keys and descriptions from 1 call, and the characters line | 6,786 | 10.5 | 0.706 | 0.551 | 0.558 | 5.12 s |
| T52 | `lorebase-high-t52-one-call-repeat` | The same, asked again | 6,461 | 9.6 | 0.769 | 0.544 | 0.555 | 4.30 s |
| T53 | `lorebase-high-t53-as-built` | High Accuracy as built in VectFox 4.0.0: its own keys and descriptions, and its own pick | 6,782 | 10.6 | 0.678 | 0.548 | 0.541 | 4.48 s |
| T53 | `lorebase-high-t53-as-built-repeat` | The same, asked again | 6,705 | 10.2 | 0.726 | 0.582 | 0.575 | 4.72 s |
| T53 | `lorebase-high-t53-one-call-beside-built` | T52's 1-call pick, run beside it (control) | 6,966 | 10.4 | 0.728 | 0.549 | 0.552 | 4.30 s |
| T53 | `lorebase-high-t53-one-call-beside-built-repeat` | The same, asked again (control) | 6,674 | 10.3 | 0.712 | 0.572 | 0.565 | 4.82 s |
| T54 | `lorebase-fast-t54-control` | Fast and Cheap [Jev] asked about all 313 entries, on the keys before VectFox 4.0.0 (control) | 6,520 | 14.5 | 0.489 | 0.575 | 0.529 | 0.40 s |
| T54 | `lorebase-fast-t54-control-repeat` | The same, asked again (control) | 6,619 | 14.6 | 0.478 | 0.558 | 0.510 | 0.39 s |
| T54 | `lorebase-fast-t54-one-call-keys` | The same, on the keys VectFox 4.0.0 writes | 6,596 | 13.2 | 0.537 | 0.549 | 0.518 | 0.41 s |
| T54 | `lorebase-fast-t54-one-call-keys-repeat` | The same, asked again | 6,665 | 13.3 | 0.523 | 0.570 | 0.529 | 0.39 s |
| T54 | `lorebase-fast-t54-characters` | Those keys, and Jev told the reply also needs the characters in the scene | 6,787 | 15.7 | 0.452 | 0.604 | 0.543 | 0.39 s |
| T54 | `lorebase-fast-t54-characters-repeat` | The same, asked again | 6,785 | 15.4 | 0.477 | 0.620 | 0.561 | 0.40 s |
| T54 | `lorebase-fast-t54-control-stopping-4000` | Replay: the control's ratings, stopping at the first entry that doesn't fit in 4,000 | 6,127 | 13.0 | 0.556 | 0.541 | 0.510 | 0.40 s |
| T54 | `lorebase-fast-t54-control-stopping-4000-repeat` | Replay: the same on the control's second ask | 6,252 | 12.8 | 0.568 | 0.550 | 0.524 | 0.39 s |
| T54 | `lorebase-fast-t54-one-call-keys-stopping-4000` | Replay: the 4.0.0 keys' ratings, stopping at the first entry that doesn't fit in 4,000 | 6,136 | 11.4 | 0.651 | 0.525 | 0.515 | 0.41 s |
| T54 | `lorebase-fast-t54-one-call-keys-stopping-4000-repeat` | Replay: the same on its second ask | 6,356 | 11.6 | 0.649 | 0.556 | 0.537 | 0.39 s |
| T54 | `lorebase-fast-t54-one-call-keys-stopping-5000` | Replay: the same, within 5,000 | 7,260 | 13.4 | 0.588 | 0.596 | 0.560 | 0.41 s |
| T54 | `lorebase-fast-t54-one-call-keys-stopping-5000-repeat` | Replay: the same on its second ask | 7,298 | 13.6 | 0.564 | 0.616 | 0.573 | 0.39 s |
| T55 | `lorebase-fast-t55-as-built` | Fast and Cheap [Jev] in VectFox 4.0.0 before T55's fill: the search's 100, then Jev, each next entry that fits (control) | 6,587 | 12.1 | 0.592 | 0.531 | 0.511 | 1.01 s |
| T55 | `lorebase-fast-t55-as-built-repeat` | The same, asked again (control) | 6,529 | 12.1 | 0.573 | 0.501 | 0.477 | 1.03 s |
| T55 | `lorebase-fast-t55-stopping-book-ties` | Replay: its ratings, stopping at the first entry that doesn't fit, ties in the book's order | 6,248 | 10.8 | 0.682 | 0.523 | 0.517 | 1.01 s |
| T55 | `lorebase-fast-t55-stopping-book-ties-repeat` | Replay: the same on its second ask | 6,080 | 10.6 | 0.676 | 0.493 | 0.490 | 1.02 s |
| T55 | `lorebase-fast-t55-stopping-search-ties` | Replay: the same, ties in the search's order. Fast and Cheap [Jev] as it ships in VectFox 4.0.0 | 6,139 | 10.6 | 0.685 | 0.523 | 0.518 | 1.01 s |
| T55 | `lorebase-fast-t55-stopping-search-ties-repeat` | Replay: the same on its second ask | 6,156 | 10.6 | 0.692 | 0.517 | 0.511 | 1.02 s |
| T56 | `lorebase-high-t56-characters` | High Accuracy's pick as it ships, run by the test script on the keys and descriptions VectFox 4.0.0 wrote: "Also pick the characters in the scene now." (control) | 6,627 | 10.1 | 0.720 | 0.532 | 0.534 | 3.98 s |
| T56 | `lorebase-high-t56-characters-repeat` | The same, asked again (control) | 6,409 | 10.2 | 0.719 | 0.561 | 0.560 | 4.29 s |
| T56 | `lorebase-high-t56-any-kind` | The same pick, its characters line replaced by "Also pick whoever and whatever the scene now involves, of any kind, not a place it only happens in." | 6,831 | 10.8 | 0.717 | 0.581 | 0.576 | 5.02 s |
| T56 | `lorebase-high-t56-any-kind-repeat` | The same, asked again | 6,539 | 10.1 | 0.744 | 0.590 | 0.589 | 4.62 s |
| T56 | `lorebase-high-t56-any-kind-listed` | The same line naming the kinds: "(a character, creature, group, nation, place, title, item, idea)" | 6,573 | 10.5 | 0.672 | 0.531 | 0.533 | 4.25 s |
| T56 | `lorebase-high-t56-any-kind-listed-repeat` | The same, asked again | 6,489 | 10.7 | 0.689 | 0.577 | 0.566 | 4.54 s |

### High Accuracy's 2 runs of the same call

High Accuracy as it ships is 1 call: GPT-6 Luna's pick, at most 12 entries, sent whole within 6,000 tokens. Its list gives each entry its title, its keys and its description, and its instructions also ask for the characters in the scene. It ran twice in T52, by the test script, on the exact prompt VectFox 4.0.0 builds: the test script's prompt was checked against VectFox's own `pickMessages`, on the same keys and descriptions, to the character. The table's top row is the mean of the 2.

| Run | Tokens a reply | Entries a reply | Precision | Recall | F2 | Wait, median of 14 |
|---|---|---|---|---|---|---|
| `lorebase-high-t52-one-call` | 6,786 | 10.5 | 0.706 | 0.551 | 0.558 | 5.12 s |
| `lorebase-high-t52-one-call-repeat` | 6,461 | 9.6 | 0.769 | 0.544 | 0.555 | 4.30 s |
| Mean of the 2 | 6,624 | 10.1 | 0.737 | 0.547 | 0.557 | 4.3 to 5.1 s |

Both runs asked the same prompt. What differs is what GPT-6 Luna answered: it picked 86 entries in all the first time and 72 the second, and sent 83 and 71 of them within the Lore budget. So the spread between the 2 runs is the model's own variation, and it's as wide as some gaps between tools.

VectFox itself sends the same call. In T53, VectFox 4.0.0's own Regenerate keys wrote every entry's keys and description, the Similharity plugin stored them, and VectFox's own pick read them back. On all 14 scenes, in both of its runs, it sent the prompt `pickMessages` builds from those keys and descriptions, and exactly what the test script's rule sends of the same picks. It scored precision 0.702 and recall 0.565 over its 2 runs, against 0.720 and 0.560 for T52's call run beside it, level scene by scene ([Scene against scene](#scene-against-scene)). In T46, the pick before descriptions did the same, as built in VectFox 3.6.287.

## Scene against scene

Each cell: the mean difference of the 14 scene values, then the scenes where the first arm scored higher and lower, the ties, and the sign test's p.

| Comparison (first arm minus second) | Precision | Recall | F2 |
|---|---|---|---|
| DeepLore at 6,447 against Fast and Cheap [Jev] (T55, the mean of its 2 runs) | +0.033 (10-4, 0 tied, p 0.180) | +0.011 (5-4, 5 tied, p 1.000) | +0.026 (8-6, 0 tied, p 0.791) |
| DeepLore at its default against Fast and Cheap [Jev] (T55) | -0.081 (6-5, 3 tied, p 1.000) | -0.327 (0-13, 1 tied, p 0.0002) | -0.296 (0-13, 1 tied, p 0.0002) |
| High Accuracy (T52, the mean of its 2 runs) against DeepLore at 6,447 | +0.015 (4-9, 1 tied, p 0.267) | +0.016 (3-3, 8 tied, p 1.000) | +0.017 (6-8, 0 tied, p 0.791) |
| High Accuracy (T52) against Fast and Cheap [Jev] (T55) | +0.049 (9-5, 0 tied, p 0.424) | +0.027 (5-4, 5 tied, p 1.000) | +0.042 (7-7, 0 tied, p 1.000) |
| DeepLore at 6,447 against WorldsApart at 6,000 | +0.230 (11-0, 3 tied, p 0.0010) | +0.202 (9-1, 4 tied, p 0.021) | +0.204 (11-1, 2 tied, p 0.006) |
| Fast and Cheap [Jev] (T55) against WorldsApart at 6,000 | +0.196 (10-3, 1 tied, p 0.092) | +0.191 (9-2, 3 tied, p 0.065) | +0.178 (12-2, 0 tied, p 0.013) |
| High Accuracy (T52) against WorldsApart at 6,000 | +0.245 (12-2, 0 tied, p 0.013) | +0.218 (10-1, 3 tied, p 0.012) | +0.221 (13-1, 0 tied, p 0.002) |
| Fast and Cheap [Jev] (T55) against WorldsApart at its default | +0.398 (14-0, 0 tied, p 0.0001) | -0.164 (3-9, 2 tied, p 0.146) | +0.009 (7-7, 0 tied, p 1.000) |
| Stopping at the first entry that doesn't fit against VectFox 4.0.0's fill before it, on the same ratings (T55), each the mean of its 2 runs | +0.097 (12-0, 2 tied, p 0.0005) | -0.008 (0-1, 13 tied, p 1.000) | +0.009 (11-1, 2 tied, p 0.006) |
| Ties in the search's order against ties in the book's, both stopping (T55), each the mean of its 2 runs | +0.010 (3-0, 11 tied, p 0.250) | +0.012 (1-0, 13 tied, p 1.000) | +0.011 (3-0, 11 tied, p 0.250) |
| Fast and Cheap [Jev] as it ships (T55) against Fast and Cheap at 4,000 in T41 | +0.143 (12-2, 0 tied, p 0.013) | -0.016 (1-5, 8 tied, p 0.219) | +0.010 (8-6, 0 tied, p 0.791) |
| Descriptions and the characters line (T49) against the pick before them (T48's controls), each the mean of its 2 runs | +0.047 (9-4, 1 tied, p 0.267) | +0.111 (7-0, 7 tied, p 0.016) | +0.096 (11-2, 1 tied, p 0.022) |
| Keys and descriptions from 1 call against from 2 calls, same window (T52), each the mean of its 2 runs | +0.028 (8-6, 0 tied, p 0.791) | +0.029 (4-3, 7 tied, p 1.000) | +0.027 (8-6, 0 tied, p 0.791) |
| High Accuracy as built in VectFox 4.0.0 against T52's 1-call pick beside it, same window (T53), each the mean of its 2 runs | -0.018 (4-7, 3 tied, p 0.549) | +0.005 (3-2, 9 tied, p 1.000) | -0.000 (5-6, 3 tied, p 1.000) |
| The line asking for every kind, naming none, against the characters line, same window (T56), each the mean of its 2 runs | +0.011 (8-3, 3 tied, p 0.227) | +0.039 (5-1, 8 tied, p 0.219) | +0.035 (9-2, 3 tied, p 0.065) |
| The same line naming the kinds against the characters line, same window (T56), each the mean of its 2 runs | -0.039 (4-6, 4 tied, p 0.754) | +0.007 (3-0, 11 tied, p 0.250) | +0.002 (4-6, 4 tied, p 0.754) |
| Naming the kinds against naming none, same window (T56), each the mean of its 2 runs | -0.050 (2-9, 3 tied, p 0.065) | -0.032 (1-4, 9 tied, p 0.375) | -0.034 (2-9, 3 tied, p 0.065) |
| The line asking for every kind, naming none (T56, the mean of its 2 runs), against DeepLore at 6,447 | +0.008 (6-7, 1 tied, p 1.000) | +0.054 (6-2, 6 tied, p 0.289) | +0.043 (10-4, 0 tied, p 0.180) |
| Noise: DeepLore at its default, run again | +0.015 (4-5, 5 tied, p 1.000) | -0.017 (2-3, 9 tied, p 1.000) | -0.018 (2-5, 7 tied, p 0.453) |
| Noise: Fast and Cheap [Jev] at 3,000, run again | +0.011 (3-4, 7 tied, p 1.000) | -0.011 (1-2, 11 tied, p 1.000) | -0.006 (4-2, 8 tied, p 0.688) |
| Noise: High Accuracy, the same call asked twice in one window (T52) | +0.063 (8-2, 4 tied, p 0.109) | -0.007 (2-2, 10 tied, p 1.000) | -0.003 (7-3, 4 tied, p 0.344) |
| Noise: High Accuracy as built, asked twice in one window (T53) | +0.048 (5-3, 6 tied, p 0.727) | +0.034 (3-1, 10 tied, p 0.625) | +0.034 (7-3, 4 tied, p 0.344) |
| Noise: High Accuracy as it ships, run by the test script, asked twice in one window (T56) | -0.001 (5-5, 4 tied, p 1.000) | +0.029 (3-1, 10 tied, p 0.625) | +0.027 (7-4, 3 tied, p 0.549) |
| Noise: T52's 1-call pick in two windows (T53 against T52), each the mean of its 2 runs | -0.018 (5-6, 3 tied, p 1.000) | +0.013 (3-3, 8 tied, p 1.000) | +0.002 (5-6, 3 tied, p 1.000) |
| Noise: Fast and Cheap [Jev] before T55's fill, asked twice in one window (T55) | -0.018 (3-5, 6 tied, p 0.727) | -0.030 (0-2, 12 tied, p 0.500) | -0.034 (2-6, 6 tied, p 0.289) |
| Noise: Fast and Cheap [Jev] as it ships, its 2 runs (T55) | +0.008 (1-2, 11 tied, p 1.000) | -0.006 (0-1, 13 tied, p 1.000) | -0.007 (1-2, 11 tied, p 1.000) |
| Noise: High Accuracy before descriptions, the same call in two windows (T46 against T45) | +0.040 (6-2, 6 tied, p 0.289) | +0.017 (2-3, 9 tied, p 1.000) | +0.011 (6-3, 5 tied, p 0.508) |

## Asking for every kind, on a second book

High Accuracy's pick asks for the characters in the scene: "Also pick the characters in the scene now." In T56 I tried 2 lines in its place that ask for every kind of entry alike, and on this page's chat the one naming no kinds came out a little ahead, within chance (F2 +0.035, 9 scenes to 2, p 0.065, [Scene against scene](#scene-against-scene)). Both lines were worded after results on those same 14 scenes, so in T57 and T58 I ran them on a second chat and book of mine, which played no part in writing them. **There both lines lost, in both tests.** High Accuracy as it ships asks for the characters.

### The second chat and book

- **The chat:** another real roleplay chat of mine, in Chinese, 2,624 messages long. It's private too.
- **The scenes:** the chat cut at 14 of my messages, evenly spaced from message 101 to message 2,622. Each scene is the last 6 messages up to and including that one, the text High Accuracy's pick reads.
- **The book:** 123 entries, 83 of them decided by LoreBase. The others are always-on or turned off. Its titles carry no mark of their kind. Read from their titles by hand, the 83 are 33 places and regions, 17 characters, 10 groups and guilds, 9 nations, 5 races, 4 entries of lore, and 5 style rules for the writer, which say how to write rather than what's in the world.
- **The keys and descriptions:** written by the call VectFox 4.0.0's Regenerate keys makes, 1 call an entry, in the book's language. The test kept them in the page's memory and stored none in VectFox.
- **The pick:** VectFox 4.0.0's prompt, run by the test script on GPT-6 Luna, its picks sent whole within the 6,000-token Lore budget. In each test, each line was asked twice, beside the characters line asked twice in the same window. T58 asked T57's prompts again, on the same scenes, keys and descriptions.

### How the second book was graded

The same judge, WorldsApart's `scene-relevance` as Claude Sonnet 5.5, graded every one of the 83 entries on every scene, 1,162 pairs, against the scene's 6 messages as the pick reads them. So recall here counts every entry a scene needs: 46 over the 14 scenes, 1 to 6 a scene. On this page's chat the judge graded the entries the tools sent, every arm of T41 to T56, much of the book but not all of it, so recall there counts the needed entries among them. With only the 6 arms of one test, that isn't enough: graded only on what its 6 arms sent, recall on this book read 0.95 to 1.00.

Everything else is scored as on this page's chat ([How every number is computed](#how-every-number-is-computed)), except the tokens: here they count the picks alone, by the same SillyTavern tokenizer, since SillyTavern sends the book's always-on entries whatever the picker.

My rule, fixed before T57 and again before T58 ran: a line passes when, over its 2 asks against the characters line's 2 in the same window, neither its precision nor its recall falls by more than 0.05, neither loses beyond chance scene by scene (p 0.05 or less), and it sends at least 90% as many needed characters.

### Every arm on the second book

| Trial | Arm | What it is | Tokens a reply | Entries a reply | Precision | Recall | F2 | Wait, median of 14 |
|---|---|---|---|---|---|---|---|---|
| T57 | `lorebase-high-t57-characters` | High Accuracy's pick as it ships: "Also pick the characters in the scene now." (control) | 5,525 | 3.8 | 0.614 | 0.660 | 0.628 | 4.36 s |
| T57 | `lorebase-high-t57-characters-repeat` | The same, asked again (control) | 5,481 | 3.6 | 0.677 | 0.683 | 0.667 | 4.29 s |
| T57 | `lorebase-high-t57-any-kind` | The same pick, its characters line replaced by "Also pick whoever and whatever the scene now involves, of any kind, not a place it only happens in." | 5,067 | 3.8 | 0.560 | 0.689 | 0.636 | 4.59 s |
| T57 | `lorebase-high-t57-any-kind-repeat` | The same, asked again | 4,963 | 3.6 | 0.583 | 0.695 | 0.647 | 4.29 s |
| T57 | `lorebase-high-t57-any-kind-listed` | The same line naming the kinds: "(a character, creature, group, nation, place, title, item, idea)" | 5,101 | 3.8 | 0.565 | 0.665 | 0.622 | 4.49 s |
| T57 | `lorebase-high-t57-any-kind-listed-repeat` | The same, asked again | 5,250 | 3.9 | 0.545 | 0.677 | 0.611 | 4.38 s |
| T58 | `lorebase-high-t58-characters` | High Accuracy's pick as it ships: "Also pick the characters in the scene now." (control) | 5,564 | 3.8 | 0.639 | 0.707 | 0.681 | 4.02 s |
| T58 | `lorebase-high-t58-characters-repeat` | The same, asked again (control) | 5,621 | 3.8 | 0.630 | 0.725 | 0.683 | 3.77 s |
| T58 | `lorebase-high-t58-any-kind` | The same pick, its characters line replaced by "Also pick whoever and whatever the scene now involves, of any kind, not a place it only happens in." | 5,044 | 3.9 | 0.565 | 0.671 | 0.622 | 4.07 s |
| T58 | `lorebase-high-t58-any-kind-repeat` | The same, asked again | 4,815 | 3.4 | 0.590 | 0.648 | 0.610 | 3.56 s |
| T58 | `lorebase-high-t58-any-kind-listed` | The same line naming the kinds: "(a character, creature, group, nation, place, title, item, idea)" | 5,490 | 3.9 | 0.593 | 0.701 | 0.650 | 3.90 s |
| T58 | `lorebase-high-t58-any-kind-listed-repeat` | The same, asked again | 5,249 | 3.7 | 0.567 | 0.671 | 0.623 | 3.97 s |

### Scene against scene on the second book

Each cell: the mean difference of the 14 scene values, then the scenes where the first arm scored higher and lower, the ties, and the sign test's p.

| Comparison (first arm minus second) | Precision | Recall | F2 |
|---|---|---|---|
| The line asking for every kind, naming none, against the characters line, same window (T58), each the mean of its 2 runs | -0.057 (1-7, 6 tied, p 0.070) | -0.057 (0-4, 10 tied, p 0.125) | -0.066 (0-8, 6 tied, p 0.008) |
| The same line naming the kinds against the characters line, same window (T58), each the mean of its 2 runs | -0.054 (2-8, 4 tied, p 0.109) | -0.030 (0-2, 12 tied, p 0.500) | -0.045 (1-9, 4 tied, p 0.021) |
| Naming the kinds against naming none, same window (T58), each the mean of its 2 runs | +0.002 (4-5, 5 tied, p 1.000) | +0.027 (3-0, 11 tied, p 0.250) | +0.021 (5-4, 5 tied, p 1.000) |
| The line asking for every kind, naming none, against the characters line, same window (T57), each the mean of its 2 runs | -0.074 (3-7, 4 tied, p 0.344) | +0.021 (2-1, 11 tied, p 1.000) | -0.006 (4-6, 4 tied, p 0.754) |
| The same line naming the kinds against the characters line, same window (T57), each the mean of its 2 runs | -0.091 (2-7, 5 tied, p 0.180) | +0.000 (0-0, 14 tied, p 1.000) | -0.032 (2-7, 5 tied, p 0.180) |
| Naming the kinds against naming none, same window (T57), each the mean of its 2 runs | -0.016 (2-6, 6 tied, p 0.289) | -0.021 (1-2, 11 tied, p 1.000) | -0.026 (2-6, 6 tied, p 0.289) |
| Noise: the characters line, asked twice in one window (T58) | +0.010 (5-4, 5 tied, p 1.000) | -0.018 (1-2, 11 tied, p 1.000) | -0.002 (4-5, 5 tied, p 1.000) |
| Noise: the characters line, asked twice in one window (T57) | -0.063 (0-6, 8 tied, p 0.031) | -0.024 (0-1, 13 tied, p 1.000) | -0.039 (0-6, 8 tied, p 0.031) |
| Noise: the characters line in two windows (T58 against T57), each the mean of its 2 runs | -0.011 (4-6, 4 tied, p 0.754) | +0.045 (3-1, 10 tied, p 0.625) | +0.034 (6-4, 4 tied, p 0.754) |

**Neither line passes, in either test.** Naming no kinds, precision fell by 0.057 in T58 and 0.074 in T57, and in T58 recall fell by 0.057 too, its F2 lower on 8 scenes and higher on none (p 0.008). Naming the kinds, precision fell by 0.054 and 0.091, and in T58 its F2 was lower on 9 scenes and higher on 1 (p 0.021). Both kept the needed characters within the rule: naming no kinds sent 33 against the characters line's 35 in T58, and 34 against 36 in T57. The characters line, asked twice, moved precision by 0.010 in T58 and by 0.063 in T57.

### What asking for every kind changed

Over its 2 asks in T58, against the characters line's 2, the line naming no kinds sent:

- **More style rules for the writer:** 27 against 22, every one graded 0. The judge asks only whether an entry is about the scene's topic, so a style rule never is. Whether a reply needs them, it can't say.
- **Fewer of the characters a scene only touches,** the ones graded 2.
- **Needed entries less often:** on 4 scenes it sent a needed entry fewer times than the characters line did, 2 characters, a thieves' guild, a city and a nation, and on no scene more often. It sent 33 needed characters against 35.

Replayed with no model call, with the 5 style rules taken out of every arm's sends, the line naming no kinds scores precision 0.877 against the characters line's 0.861 (+0.016, 3 scenes to 5). So its loss in precision comes from the style rules. Its recall stays 0.660 against 0.716.

**What it costs.** Every line's pick bills the same: $0.00115 to $0.00118 a new reply, or about $0.0021 with nothing cached yet (T58), and it waits a median 3.6 to 4.6 seconds. Its prompt is about 14,600 tokens, against about 23,600 on this page's chat, since it lists 83 entries where this page's lists 313.

### Scene by scene on the second book

<details><summary>T58: 6 arms, scene by scene</summary>

**`lorebase-high-t58-characters`**: High Accuracy's pick as it ships: "Also pick the characters in the scene now." (control)

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 101 | 3 | 3 | 3 | 3 / 3 | 1.000 | 1.000 | 1.000 | 3,533 | 3.50 |
| 295 | 5 | 5 | 4 | 4 / 4 | 0.800 | 1.000 | 0.952 | 6,639 | 4.43 |
| 490 | 2 | 2 | 1.5 | 1 / 1 | 0.750 | 1.000 | 0.938 | 3,987 | 3.80 |
| 684 | 5 | 5 | 3 | 2 / 5 | 0.600 | 0.400 | 0.429 | 6,862 | 4.60 |
| 876 | 3 | 3 | 2 | 2 / 4 | 0.667 | 0.500 | 0.526 | 6,024 | 3.89 |
| 1070 | 5 | 5 | 3 | 3 / 3 | 0.600 | 1.000 | 0.882 | 5,586 | 4.49 |
| 1264 | 6 | 6 | 4.5 | 4 / 4 | 0.750 | 1.000 | 0.938 | 6,197 | 6.25 |
| 1458 | 3 | 3 | 1 | 1 / 4 | 0.333 | 0.250 | 0.263 | 4,864 | 2.25 |
| 1652 | 3 | 3 | 1 | 1 / 4 | 0.333 | 0.250 | 0.263 | 4,648 | 3.00 |
| 1845 | 5 | 5 | 3.5 | 2 / 2 | 0.700 | 1.000 | 0.921 | 6,165 | 4.44 |
| 2037 | 4 | 4 | 3 | 2 / 3 | 0.750 | 0.667 | 0.682 | 5,999 | 4.03 |
| 2235 | 3 | 3 | 1 | 1 / 2 | 0.333 | 0.500 | 0.455 | 6,476 | 4.01 |
| 2428 | 3 | 3 | 2 | 1 / 1 | 0.667 | 1.000 | 0.909 | 6,625 | 4.58 |
| 2622 | 3 | 3 | 2 | 2 / 6 | 0.667 | 0.333 | 0.370 | 4,297 | 3.56 |
| Mean | 3.8 | | | | 0.639 | 0.707 | 0.681 | 5,564 | median 4.02 |

**`lorebase-high-t58-characters-repeat`**: The same, asked again (control)

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 101 | 4 | 4 | 3 | 3 / 3 | 0.750 | 1.000 | 0.938 | 3,970 | 3.37 |
| 295 | 5 | 5 | 3.5 | 3 / 4 | 0.700 | 0.750 | 0.739 | 6,677 | 4.45 |
| 490 | 4 | 4 | 1.5 | 1 / 1 | 0.375 | 1.000 | 0.750 | 5,278 | 3.16 |
| 684 | 5 | 5 | 3 | 2 / 5 | 0.600 | 0.400 | 0.429 | 6,862 | 5.64 |
| 876 | 3 | 3 | 2 | 2 / 4 | 0.667 | 0.500 | 0.526 | 6,024 | 3.96 |
| 1070 | 4 | 4 | 3.5 | 3 / 3 | 0.875 | 1.000 | 0.972 | 6,572 | 4.13 |
| 1264 | 5 | 5 | 4.5 | 4 / 4 | 0.900 | 1.000 | 0.978 | 5,760 | 4.16 |
| 1458 | 3 | 3 | 1 | 1 / 4 | 0.333 | 0.250 | 0.263 | 4,864 | 2.18 |
| 1652 | 3 | 3 | 1 | 1 / 4 | 0.333 | 0.250 | 0.263 | 4,648 | 3.47 |
| 1845 | 4 | 4 | 3 | 2 / 2 | 0.750 | 1.000 | 0.938 | 6,152 | 5.59 |
| 2037 | 5 | 5 | 3.5 | 3 / 3 | 0.700 | 1.000 | 0.921 | 6,658 | 4.79 |
| 2235 | 3 | 3 | 1 | 1 / 2 | 0.333 | 0.500 | 0.455 | 6,476 | 3.50 |
| 2428 | 2 | 2 | 1 | 1 / 1 | 0.500 | 1.000 | 0.833 | 2,883 | 3.17 |
| 2622 | 3 | 3 | 3 | 3 / 6 | 1.000 | 0.500 | 0.556 | 5,866 | 3.59 |
| Mean | 3.8 | | | | 0.630 | 0.725 | 0.683 | 5,621 | median 3.77 |

**`lorebase-high-t58-any-kind`**: The same pick, its characters line replaced by "Also pick whoever and whatever the scene now involves, of any kind, not a place it only happens in."

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 101 | 3 | 3 | 3 | 3 / 3 | 1.000 | 1.000 | 1.000 | 3,533 | 3.96 |
| 295 | 4 | 4 | 3 | 3 / 4 | 0.750 | 0.750 | 0.750 | 4,546 | 4.19 |
| 490 | 3 | 3 | 1 | 1 / 1 | 0.333 | 1.000 | 0.714 | 4,864 | 3.36 |
| 684 | 5 | 5 | 3 | 2 / 5 | 0.600 | 0.400 | 0.429 | 6,862 | 5.61 |
| 876 | 3 | 3 | 2 | 2 / 4 | 0.667 | 0.500 | 0.526 | 6,024 | 4.64 |
| 1070 | 5 | 5 | 3 | 3 / 3 | 0.600 | 1.000 | 0.882 | 5,586 | 5.44 |
| 1264 | 5 | 5 | 3.5 | 3 / 4 | 0.700 | 0.750 | 0.739 | 5,651 | 3.75 |
| 1458 | 3 | 3 | 1 | 1 / 4 | 0.333 | 0.250 | 0.263 | 4,864 | 2.46 |
| 1652 | 3 | 3 | 1 | 1 / 4 | 0.333 | 0.250 | 0.263 | 4,648 | 3.81 |
| 1845 | 7 | 7 | 3.5 | 2 / 2 | 0.500 | 1.000 | 0.833 | 6,174 | 5.79 |
| 2037 | 5 | 5 | 3 | 2 / 3 | 0.600 | 0.667 | 0.652 | 6,529 | 4.28 |
| 2235 | 3 | 3 | 1 | 1 / 2 | 0.333 | 0.500 | 0.455 | 4,156 | 3.26 |
| 2428 | 2 | 2 | 1 | 1 / 1 | 0.500 | 1.000 | 0.833 | 2,883 | 3.40 |
| 2622 | 3 | 3 | 2 | 2 / 6 | 0.667 | 0.333 | 0.370 | 4,297 | 4.27 |
| Mean | 3.9 | | | | 0.565 | 0.671 | 0.622 | 5,044 | median 4.07 |

**`lorebase-high-t58-any-kind-repeat`**: The same, asked again

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 101 | 4 | 4 | 3 | 3 / 3 | 0.750 | 1.000 | 0.938 | 3,970 | 3.28 |
| 295 | 3 | 3 | 3 | 3 / 4 | 1.000 | 0.750 | 0.789 | 5,348 | 6.22 |
| 490 | 3 | 3 | 1 | 1 / 1 | 0.333 | 1.000 | 0.714 | 4,864 | 3.35 |
| 684 | 5 | 5 | 3 | 2 / 5 | 0.600 | 0.400 | 0.429 | 6,862 | 5.20 |
| 876 | 3 | 3 | 2 | 2 / 4 | 0.667 | 0.500 | 0.526 | 6,024 | 4.34 |
| 1070 | 4 | 4 | 3 | 3 / 3 | 0.750 | 1.000 | 0.938 | 5,149 | 4.36 |
| 1264 | 4 | 4 | 3.5 | 3 / 4 | 0.875 | 0.750 | 0.772 | 5,214 | 3.52 |
| 1458 | 3 | 3 | 1 | 1 / 4 | 0.333 | 0.250 | 0.263 | 4,864 | 2.47 |
| 1652 | 3 | 3 | 1 | 1 / 4 | 0.333 | 0.250 | 0.263 | 4,648 | 2.96 |
| 1845 | 4 | 4 | 2.5 | 2 / 2 | 0.625 | 1.000 | 0.893 | 4,234 | 3.60 |
| 2037 | 3 | 3 | 1.5 | 1 / 3 | 0.500 | 0.333 | 0.357 | 4,890 | 5.86 |
| 2235 | 3 | 3 | 1 | 1 / 2 | 0.333 | 0.500 | 0.455 | 4,156 | 2.86 |
| 2428 | 2 | 2 | 1 | 1 / 1 | 0.500 | 1.000 | 0.833 | 2,883 | 2.34 |
| 2622 | 3 | 3 | 2 | 2 / 6 | 0.667 | 0.333 | 0.370 | 4,297 | 3.90 |
| Mean | 3.4 | | | | 0.590 | 0.648 | 0.610 | 4,815 | median 3.56 |

**`lorebase-high-t58-any-kind-listed`**: The same line naming the kinds: "(a character, creature, group, nation, place, title, item, idea)"

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 101 | 4 | 4 | 3 | 3 / 3 | 0.750 | 1.000 | 0.938 | 3,970 | 3.88 |
| 295 | 5 | 5 | 4 | 4 / 4 | 0.800 | 1.000 | 0.952 | 6,639 | 4.46 |
| 490 | 4 | 4 | 1 | 1 / 1 | 0.250 | 1.000 | 0.625 | 5,718 | 3.35 |
| 684 | 5 | 5 | 3 | 2 / 5 | 0.600 | 0.400 | 0.429 | 6,862 | 5.21 |
| 876 | 3 | 3 | 2 | 2 / 4 | 0.667 | 0.500 | 0.526 | 6,441 | 4.48 |
| 1070 | 5 | 5 | 3.5 | 3 / 3 | 0.700 | 1.000 | 0.921 | 5,907 | 4.77 |
| 1264 | 4 | 4 | 3.5 | 3 / 4 | 0.875 | 0.750 | 0.772 | 5,214 | 3.60 |
| 1458 | 3 | 3 | 1 | 1 / 4 | 0.333 | 0.250 | 0.263 | 4,864 | 2.77 |
| 1652 | 3 | 3 | 1 | 1 / 4 | 0.333 | 0.250 | 0.263 | 4,648 | 2.60 |
| 1845 | 4 | 4 | 3 | 2 / 2 | 0.750 | 1.000 | 0.938 | 6,441 | 5.68 |
| 2037 | 4 | 4 | 3 | 2 / 3 | 0.750 | 0.667 | 0.682 | 5,999 | 4.49 |
| 2235 | 4 | 4 | 1 | 1 / 2 | 0.250 | 0.500 | 0.417 | 5,010 | 3.25 |
| 2428 | 2 | 2 | 1 | 1 / 1 | 0.500 | 1.000 | 0.833 | 2,883 | 3.18 |
| 2622 | 4 | 4 | 3 | 3 / 6 | 0.750 | 0.500 | 0.536 | 6,264 | 3.93 |
| Mean | 3.9 | | | | 0.593 | 0.701 | 0.650 | 5,490 | median 3.90 |

**`lorebase-high-t58-any-kind-listed-repeat`**: The same, asked again

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 101 | 4 | 4 | 3 | 3 / 3 | 0.750 | 1.000 | 0.938 | 3,970 | 4.12 |
| 295 | 4 | 4 | 3 | 3 / 4 | 0.750 | 0.750 | 0.750 | 5,785 | 4.06 |
| 490 | 3 | 3 | 1 | 1 / 1 | 0.333 | 1.000 | 0.714 | 4,864 | 3.70 |
| 684 | 5 | 5 | 3 | 2 / 5 | 0.600 | 0.400 | 0.429 | 6,862 | 5.34 |
| 876 | 3 | 3 | 2 | 2 / 4 | 0.667 | 0.500 | 0.526 | 6,024 | 4.24 |
| 1070 | 5 | 5 | 3 | 3 / 3 | 0.600 | 1.000 | 0.882 | 5,586 | 4.53 |
| 1264 | 4 | 4 | 3.5 | 3 / 4 | 0.875 | 0.750 | 0.772 | 5,214 | 3.38 |
| 1458 | 3 | 3 | 1 | 1 / 4 | 0.333 | 0.250 | 0.263 | 4,864 | 3.00 |
| 1652 | 3 | 3 | 1 | 1 / 4 | 0.333 | 0.250 | 0.263 | 4,648 | 2.76 |
| 1845 | 5 | 5 | 3 | 2 / 2 | 0.600 | 1.000 | 0.882 | 5,480 | 5.66 |
| 2037 | 5 | 5 | 3 | 2 / 3 | 0.600 | 0.667 | 0.652 | 6,529 | 5.04 |
| 2235 | 3 | 3 | 1 | 1 / 2 | 0.333 | 0.500 | 0.455 | 6,476 | 3.28 |
| 2428 | 2 | 2 | 1 | 1 / 1 | 0.500 | 1.000 | 0.833 | 2,883 | 3.21 |
| 2622 | 3 | 3 | 2 | 2 / 6 | 0.667 | 0.333 | 0.370 | 4,297 | 3.88 |
| Mean | 3.7 | | | | 0.567 | 0.671 | 0.623 | 5,249 | median 3.97 |

</details>

<details><summary>T57: 6 arms, scene by scene</summary>

**`lorebase-high-t57-characters`**: High Accuracy's pick as it ships: "Also pick the characters in the scene now." (control)

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 101 | 3 | 3 | 3 | 3 / 3 | 1.000 | 1.000 | 1.000 | 3,533 | 3.71 |
| 295 | 4 | 4 | 3.5 | 3 / 4 | 0.875 | 0.750 | 0.772 | 5,948 | 6.02 |
| 490 | 4 | 4 | 1.5 | 1 / 1 | 0.375 | 1.000 | 0.750 | 5,278 | 3.56 |
| 684 | 5 | 5 | 3 | 2 / 5 | 0.600 | 0.400 | 0.429 | 6,862 | 5.98 |
| 876 | 3 | 3 | 2 | 2 / 4 | 0.667 | 0.500 | 0.526 | 6,024 | 5.09 |
| 1070 | 4 | 4 | 3.5 | 3 / 3 | 0.875 | 1.000 | 0.972 | 6,572 | 5.87 |
| 1264 | 4 | 4 | 3.5 | 3 / 4 | 0.875 | 0.750 | 0.772 | 5,214 | 3.37 |
| 1458 | 3 | 3 | 1 | 1 / 4 | 0.333 | 0.250 | 0.263 | 4,864 | 2.82 |
| 1652 | 3 | 3 | 1 | 1 / 4 | 0.333 | 0.250 | 0.263 | 4,648 | 3.47 |
| 1845 | 5 | 5 | 2.5 | 2 / 2 | 0.500 | 1.000 | 0.833 | 4,985 | 5.76 |
| 2037 | 4 | 4 | 2 | 1 / 3 | 0.500 | 0.333 | 0.357 | 5,490 | 5.92 |
| 2235 | 4 | 4 | 1 | 1 / 2 | 0.250 | 0.500 | 0.417 | 5,010 | 3.62 |
| 2428 | 3 | 3 | 2 | 1 / 1 | 0.667 | 1.000 | 0.909 | 6,625 | 4.55 |
| 2622 | 4 | 4 | 3 | 3 / 6 | 0.750 | 0.500 | 0.536 | 6,303 | 4.17 |
| Mean | 3.8 | | | | 0.614 | 0.660 | 0.628 | 5,525 | median 4.36 |

**`lorebase-high-t57-characters-repeat`**: The same, asked again (control)

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 101 | 3 | 3 | 3 | 3 / 3 | 1.000 | 1.000 | 1.000 | 3,533 | 3.33 |
| 295 | 3 | 3 | 3 | 3 / 4 | 1.000 | 0.750 | 0.789 | 5,348 | 3.28 |
| 490 | 3 | 3 | 1.5 | 1 / 1 | 0.500 | 1.000 | 0.833 | 4,424 | 3.21 |
| 684 | 5 | 5 | 3 | 2 / 5 | 0.600 | 0.400 | 0.429 | 6,862 | 5.76 |
| 876 | 3 | 3 | 2 | 2 / 4 | 0.667 | 0.500 | 0.526 | 6,024 | 4.44 |
| 1070 | 4 | 4 | 3.5 | 3 / 3 | 0.875 | 1.000 | 0.972 | 6,572 | 4.75 |
| 1264 | 4 | 4 | 3.5 | 3 / 4 | 0.875 | 0.750 | 0.772 | 5,214 | 5.58 |
| 1458 | 3 | 3 | 1 | 1 / 4 | 0.333 | 0.250 | 0.263 | 4,864 | 2.88 |
| 1652 | 3 | 3 | 1 | 1 / 4 | 0.333 | 0.250 | 0.263 | 4,648 | 3.60 |
| 1845 | 5 | 5 | 3.5 | 2 / 2 | 0.700 | 1.000 | 0.921 | 6,165 | 7.37 |
| 2037 | 5 | 5 | 3 | 2 / 3 | 0.600 | 0.667 | 0.652 | 6,436 | 5.91 |
| 2235 | 3 | 3 | 1 | 1 / 2 | 0.333 | 0.500 | 0.455 | 4,156 | 3.11 |
| 2428 | 3 | 3 | 2 | 1 / 1 | 0.667 | 1.000 | 0.909 | 6,625 | 4.13 |
| 2622 | 3 | 3 | 3 | 3 / 6 | 1.000 | 0.500 | 0.556 | 5,866 | 4.72 |
| Mean | 3.6 | | | | 0.677 | 0.683 | 0.667 | 5,481 | median 4.29 |

**`lorebase-high-t57-any-kind`**: The same pick, its characters line replaced by "Also pick whoever and whatever the scene now involves, of any kind, not a place it only happens in."

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 101 | 4 | 4 | 3 | 3 / 3 | 0.750 | 1.000 | 0.938 | 3,970 | 4.79 |
| 295 | 5 | 5 | 4 | 4 / 4 | 0.800 | 1.000 | 0.952 | 6,639 | 4.98 |
| 490 | 3 | 3 | 1 | 1 / 1 | 0.333 | 1.000 | 0.714 | 4,864 | 3.57 |
| 684 | 5 | 5 | 3 | 2 / 5 | 0.600 | 0.400 | 0.429 | 6,862 | 5.38 |
| 876 | 3 | 3 | 2 | 2 / 4 | 0.667 | 0.500 | 0.526 | 6,024 | 4.78 |
| 1070 | 5 | 5 | 3 | 3 / 3 | 0.600 | 1.000 | 0.882 | 5,586 | 5.95 |
| 1264 | 5 | 5 | 3.5 | 3 / 4 | 0.700 | 0.750 | 0.739 | 5,651 | 4.40 |
| 1458 | 3 | 3 | 1 | 1 / 4 | 0.333 | 0.250 | 0.263 | 4,864 | 2.67 |
| 1652 | 3 | 3 | 1 | 1 / 4 | 0.333 | 0.250 | 0.263 | 4,648 | 2.86 |
| 1845 | 4 | 4 | 2.5 | 2 / 2 | 0.625 | 1.000 | 0.893 | 4,280 | 4.96 |
| 2037 | 5 | 5 | 3 | 2 / 3 | 0.600 | 0.667 | 0.652 | 6,219 | 5.43 |
| 2235 | 3 | 3 | 1 | 1 / 2 | 0.333 | 0.500 | 0.455 | 4,156 | 3.68 |
| 2428 | 2 | 2 | 1 | 1 / 1 | 0.500 | 1.000 | 0.833 | 2,883 | 3.51 |
| 2622 | 3 | 3 | 2 | 2 / 6 | 0.667 | 0.333 | 0.370 | 4,297 | 3.86 |
| Mean | 3.8 | | | | 0.560 | 0.689 | 0.636 | 5,067 | median 4.59 |

**`lorebase-high-t57-any-kind-repeat`**: The same, asked again

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 101 | 4 | 4 | 3 | 3 / 3 | 0.750 | 1.000 | 0.938 | 3,970 | 4.61 |
| 295 | 4 | 4 | 3 | 3 / 4 | 0.750 | 0.750 | 0.750 | 5,785 | 4.61 |
| 490 | 4 | 4 | 1.5 | 1 / 1 | 0.375 | 1.000 | 0.750 | 6,542 | 4.13 |
| 684 | 5 | 5 | 3 | 2 / 5 | 0.600 | 0.400 | 0.429 | 6,862 | 4.90 |
| 876 | 3 | 3 | 2 | 2 / 4 | 0.667 | 0.500 | 0.526 | 6,024 | 4.80 |
| 1070 | 5 | 5 | 3 | 3 / 3 | 0.600 | 1.000 | 0.882 | 5,586 | 4.64 |
| 1264 | 4 | 4 | 3.5 | 3 / 4 | 0.875 | 0.750 | 0.772 | 5,214 | 3.74 |
| 1458 | 3 | 3 | 1 | 1 / 4 | 0.333 | 0.250 | 0.263 | 4,864 | 2.49 |
| 1652 | 3 | 3 | 1 | 1 / 4 | 0.333 | 0.250 | 0.263 | 4,648 | 2.82 |
| 1845 | 4 | 4 | 2.5 | 2 / 2 | 0.625 | 1.000 | 0.893 | 4,234 | 4.46 |
| 2037 | 4 | 4 | 3 | 3 / 3 | 0.750 | 1.000 | 0.938 | 4,421 | 6.38 |
| 2235 | 3 | 3 | 1 | 1 / 2 | 0.333 | 0.500 | 0.455 | 4,156 | 3.05 |
| 2428 | 2 | 2 | 1 | 1 / 1 | 0.500 | 1.000 | 0.833 | 2,883 | 3.12 |
| 2622 | 3 | 3 | 2 | 2 / 6 | 0.667 | 0.333 | 0.370 | 4,297 | 3.90 |
| Mean | 3.6 | | | | 0.583 | 0.695 | 0.647 | 4,963 | median 4.29 |

**`lorebase-high-t57-any-kind-listed`**: The same line naming the kinds: "(a character, creature, group, nation, place, title, item, idea)"

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 101 | 4 | 4 | 3 | 3 / 3 | 0.750 | 1.000 | 0.938 | 3,970 | 5.69 |
| 295 | 5 | 5 | 2.5 | 2 / 4 | 0.500 | 0.500 | 0.500 | 5,021 | 4.60 |
| 490 | 2 | 2 | 1 | 1 / 1 | 0.500 | 1.000 | 0.833 | 4,427 | 4.08 |
| 684 | 5 | 5 | 3 | 2 / 5 | 0.600 | 0.400 | 0.429 | 6,862 | 5.38 |
| 876 | 3 | 3 | 2 | 2 / 4 | 0.667 | 0.500 | 0.526 | 6,024 | 3.84 |
| 1070 | 5 | 5 | 3 | 3 / 3 | 0.600 | 1.000 | 0.882 | 5,586 | 5.30 |
| 1264 | 5 | 5 | 3.5 | 3 / 4 | 0.700 | 0.750 | 0.739 | 5,651 | 4.48 |
| 1458 | 3 | 3 | 1 | 1 / 4 | 0.333 | 0.250 | 0.263 | 4,864 | 2.83 |
| 1652 | 3 | 3 | 1 | 1 / 4 | 0.333 | 0.250 | 0.263 | 4,648 | 2.70 |
| 1845 | 5 | 5 | 2.5 | 2 / 2 | 0.500 | 1.000 | 0.833 | 4,985 | 4.71 |
| 2037 | 5 | 5 | 3 | 2 / 3 | 0.600 | 0.667 | 0.652 | 6,473 | 6.30 |
| 2235 | 3 | 3 | 1 | 1 / 2 | 0.333 | 0.500 | 0.455 | 4,156 | 4.12 |
| 2428 | 2 | 2 | 1 | 1 / 1 | 0.500 | 1.000 | 0.833 | 2,883 | 2.67 |
| 2622 | 3 | 3 | 3 | 3 / 6 | 1.000 | 0.500 | 0.556 | 5,866 | 4.50 |
| Mean | 3.8 | | | | 0.565 | 0.665 | 0.622 | 5,101 | median 4.49 |

**`lorebase-high-t57-any-kind-listed-repeat`**: The same, asked again

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 101 | 5 | 5 | 3 | 3 / 3 | 0.600 | 1.000 | 0.882 | 4,859 | 4.32 |
| 295 | 4 | 4 | 4 | 4 / 4 | 1.000 | 1.000 | 1.000 | 6,202 | 4.55 |
| 490 | 3 | 3 | 1 | 1 / 1 | 0.333 | 1.000 | 0.714 | 4,864 | 3.64 |
| 684 | 5 | 5 | 3 | 2 / 5 | 0.600 | 0.400 | 0.429 | 6,862 | 5.03 |
| 876 | 3 | 3 | 2 | 2 / 4 | 0.667 | 0.500 | 0.526 | 6,024 | 4.83 |
| 1070 | 5 | 5 | 3 | 3 / 3 | 0.600 | 1.000 | 0.882 | 5,586 | 4.40 |
| 1264 | 5 | 5 | 3.5 | 3 / 4 | 0.700 | 0.750 | 0.739 | 5,651 | 4.88 |
| 1458 | 3 | 3 | 1 | 1 / 4 | 0.333 | 0.250 | 0.263 | 4,864 | 6.10 |
| 1652 | 3 | 3 | 1 | 1 / 4 | 0.333 | 0.250 | 0.263 | 4,648 | 3.59 |
| 1845 | 6 | 6 | 2.5 | 2 / 2 | 0.417 | 1.000 | 0.781 | 5,422 | 5.17 |
| 2037 | 2 | 2 | 1 | 1 / 3 | 0.500 | 0.333 | 0.357 | 2,746 | 4.20 |
| 2235 | 3 | 3 | 1 | 1 / 2 | 0.333 | 0.500 | 0.455 | 4,156 | 3.68 |
| 2428 | 3 | 3 | 1 | 1 / 1 | 0.333 | 1.000 | 0.714 | 5,001 | 4.35 |
| 2622 | 4 | 4 | 3.5 | 3 / 6 | 0.875 | 0.500 | 0.547 | 6,617 | 4.24 |
| Mean | 3.9 | | | | 0.545 | 0.677 | 0.611 | 5,250 | median 4.38 |

</details>

## DeepLore on the second book

On the second book High Accuracy sends the book's style rules for the writer, which the judge grades 0 ([What asking for every kind changed](#what-asking-for-every-kind-changed)). So in T60 I ran DeepLore on the same 14 scenes, scored on the same grades. **Once 2 entries the book gives no trigger words could reach it, DeepLore is level with High Accuracy.** WorldsApart, tried on the same scenes, can't be measured on this book ([WorldsApart on the second book](#worldsapart-on-the-second-book)).

> **A note on trigger words: for this test I added one to 2 entries of the book that have none.** DeepLore passes its AI only the entries whose keys show up in the last 4 messages, so an entry with no keys never reaches it. Two of the book's 5 style rules have no keys, and they aren't always-on or vectorized either, so SillyTavern itself never sends them. High Accuracy reads every entry, with the keys and description VectFox writes for it, so it can pick them. To give both pickers the same chance, I gave the 2 entries 1 trigger word each in DeepLore's copy of the book: the world's name, which every scene's last 4 messages carry, since the narrator is named for the world. DeepLore's AI never sees an entry's keys, only its title, size and summary, so the word can't steer what it picks. The book itself is unchanged, and I took the word out of DeepLore's copy after the test. Without it, DeepLore reads ahead of High Accuracy on precision, because it never sees the style rule High Accuracy sends most.

### How DeepLore ran on the second book

- **DeepLore 2.6.2 at its defaults:** its AI search in 2 stages, its keywords over the last 4 messages, then GPT-6 Luna picking among their summaries, through the same route as High Accuracy. It ran as on the first chat: its own pipeline, then its stages in its generation hook's order, its AI cache emptied before each run.
- **Its copy of the book:** the 83 entries LoreBase decides, through DeepLore's own import, with the same titles, keys and content, and their summaries written once by DeepLore's own summary step (83 calls to GPT-6 Luna, $0.021). The book's always-on entries stayed out, since SillyTavern sends them whatever the picker and DeepLore's budget would count them first.
- **Its budget, in its own units:** DeepLore counts an entry's tokens with SillyTavern's tokenizer and, where that call fails, as its characters divided by 4. On the SillyTavern it ran on, the call failed for the chat model set there, so it counted characters / 4, which reads Chinese at about 0.4 of the tokenizer's count. So its default of 3,072 sent about 5,650 tokens a reply here, by this page's count. High Accuracy's spend, its sends counted DeepLore's way, is 2,775, the second budget I ran.
- **What its keywords passed:** 7 to 27 of the 83 entries a scene, the same on every run, and with the trigger words the 2 style rules too. 4 of the 46 needed entries never reached its AI.
- **The runs:** its control first, the book's keys as they are, at its default, asked twice. Then the trigger words went in, and it ran at its default and at High Accuracy's spend, each asked twice, all in one window. No setting was saved, and the settings file's hash was the same before and after.

My rule, fixed before T60 ran: DeepLore is level with High Accuracy as it ships (T58's 2 runs, [Every arm on the second book](#every-arm-on-the-second-book)) when neither its precision nor its recall differs by more than 0.05 and neither differs beyond chance scene by scene (p 0.05 or less); ahead or behind on each measure that does.

### Every DeepLore arm on the second book

| Trial | Arm | What it is | Tokens a reply | Entries a reply | Precision | Recall | F2 | Wait, median of 14 |
|---|---|---|---|---|---|---|---|---|
| T60 | `deeplore-t60-control` | DeepLore at its default budget, 3,072 in its units, on the book's keys as they are (control) | 5,663 | 3.9 | 0.714 | 0.775 | 0.733 | 3.84 s |
| T60 | `deeplore-t60-control-repeat` | The same, asked again (control) | 5,683 | 3.9 | 0.717 | 0.755 | 0.717 | 3.77 s |
| T60 | `deeplore-t60-keys` | DeepLore at 3,072, with a trigger word added to the 2 style rules the book gives none | 5,833 | 4.2 | 0.604 | 0.743 | 0.686 | 3.96 s |
| T60 | `deeplore-t60-keys-repeat` | The same, asked again | 5,472 | 3.6 | 0.661 | 0.725 | 0.687 | 4.01 s |
| T60 | `deeplore-t60-keys-2775` | The same at 2,775 in its units, High Accuracy's spend | 5,057 | 3.7 | 0.599 | 0.689 | 0.648 | 3.92 s |
| T60 | `deeplore-t60-keys-2775-repeat` | The same, asked again | 5,325 | 3.8 | 0.618 | 0.725 | 0.678 | 3.76 s |

The tokens count the picks alone, by the same tokenizer as High Accuracy's, so the two read side by side.

### DeepLore against High Accuracy, scene against scene

Each cell: the mean difference of the 14 scene values, then the scenes where the first arm scored higher and lower, the ties, and the sign test's p.

| Comparison (first arm minus second) | Precision | Recall | F2 |
|---|---|---|---|
| DeepLore at 3,072 with the trigger words against High Accuracy as it ships (T58), each the mean of its 2 runs | -0.002 (8-6, 0 tied, p 0.791) | +0.018 (3-4, 7 tied, p 1.000) | +0.005 (7-7, 0 tied, p 1.000) |
| DeepLore at 2,775, High Accuracy's spend, with the trigger words against High Accuracy as it ships (T58), each the mean of its 2 runs | -0.026 (6-8, 0 tied, p 0.791) | -0.009 (3-5, 6 tied, p 0.727) | -0.018 (6-8, 0 tied, p 0.791) |
| DeepLore at 3,072 without the trigger words (control) against High Accuracy as it ships (T58), each the mean of its 2 runs | +0.081 (7-6, 1 tied, p 1.000) | +0.049 (3-2, 9 tied, p 1.000) | +0.043 (6-7, 1 tied, p 1.000) |
| DeepLore at 3,072, with the trigger words against without, same window, each the mean of its 2 runs | -0.083 (3-6, 5 tied, p 0.508) | -0.031 (1-3, 10 tied, p 0.625) | -0.038 (2-7, 5 tied, p 0.180) |
| Noise: DeepLore at 3,072 with the trigger words, asked twice in one window | -0.057 (2-4, 8 tied, p 0.688) | +0.018 (1-1, 12 tied, p 1.000) | -0.001 (2-4, 8 tied, p 0.688) |
| Noise: DeepLore at 3,072 without them (control), asked twice in one window | -0.003 (4-3, 7 tied, p 1.000) | +0.020 (2-1, 11 tied, p 1.000) | +0.016 (4-4, 6 tied, p 1.000) |

**With the trigger words, DeepLore is level with High Accuracy.** At its default, precision 0.632 against 0.635 and recall 0.734 against 0.716. At High Accuracy's spend, 0.609 and 0.707. No difference is over 0.05 or beyond chance.

**Its AI picks the style rule too.** The 2 style rules reached it on all 56 runs with the trigger words. It picked the one High Accuracy sends most 21 times, always at medium confidence, on 7 scenes, and sent it 15 times, its budget cutting the rest. High Accuracy picked it in 18 of its 28 runs and sent it in 14, on 10 scenes. Neither ever sent the other one. So DeepLore's prompt takes the rule less often, in 38% of runs against 64%, but it takes it. Its sends cost DeepLore 0.043 of its precision directly: 0.675 with the rule taken out of what it sent, against 0.632. The rest of its fall from 0.715 is within the 0.057 its own 2 runs differed by.

**Without the trigger words, DeepLore reads ahead on precision,** 0.715 against 0.635 (+0.081, 7 scenes to 6, within chance), and an earlier run of the same setting, T59, read 0.727. That lead came from the book's keys, not from DeepLore's pick.

**What it costs.** DeepLore makes 1 GPT-6 Luna call a new reply: here $0.0015 to $0.0016 with nothing cached, about 1.3 times High Accuracy's pick in play on this book, from a prompt of about 7,000 to 19,000 tokens, since it lists only the entries its keywords pass. It waits a median 3.8 to 4.0 seconds, as High Accuracy's line as it ships does on this book. The 84 runs billed $0.059.

### DeepLore scene by scene on the second book

<details><summary>T60: 6 DeepLore arms, scene by scene</summary>

**`deeplore-t60-control`**: DeepLore at its default budget, 3,072 in its units, on the book's keys as they are (control)

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 101 | 4 | 4 | 3 | 3 / 3 | 0.750 | 1.000 | 0.938 | 4,381 | 3.34 |
| 295 | 3 | 3 | 3 | 3 / 4 | 1.000 | 0.750 | 0.789 | 4,096 | 3.93 |
| 490 | 3 | 3 | 1 | 1 / 1 | 0.333 | 1.000 | 0.714 | 4,039 | 3.35 |
| 684 | 5 | 5 | 3 | 3 / 5 | 0.600 | 0.600 | 0.600 | 6,897 | 4.38 |
| 876 | 4 | 4 | 2.5 | 2 / 4 | 0.625 | 0.500 | 0.521 | 7,523 | 3.15 |
| 1070 | 4 | 4 | 3 | 2 / 3 | 0.750 | 0.667 | 0.682 | 6,663 | 3.27 |
| 1264 | 5 | 5 | 4 | 3 / 4 | 0.800 | 0.750 | 0.759 | 5,674 | 4.26 |
| 1458 | 1 | 1 | 1 | 1 / 4 | 1.000 | 0.250 | 0.294 | 2,296 | 3.04 |
| 1652 | 5 | 5 | 4 | 4 / 4 | 0.800 | 1.000 | 0.952 | 6,267 | 3.63 |
| 1845 | 6 | 6 | 4 | 2 / 2 | 0.667 | 1.000 | 0.909 | 7,292 | 4.26 |
| 2037 | 6 | 6 | 4 | 3 / 3 | 0.667 | 1.000 | 0.909 | 7,470 | 5.74 |
| 2235 | 2 | 2 | 1 | 1 / 2 | 0.500 | 0.500 | 0.500 | 2,455 | 4.60 |
| 2428 | 2 | 2 | 1 | 1 / 1 | 0.500 | 1.000 | 0.833 | 5,480 | 3.75 |
| 2622 | 5 | 5 | 5 | 5 / 6 | 1.000 | 0.833 | 0.862 | 8,744 | 4.29 |
| Mean | 3.9 | | | | 0.714 | 0.775 | 0.733 | 5,663 | median 3.84 |

**`deeplore-t60-control-repeat`**: The same, asked again (control)

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 101 | 3 | 3 | 3 | 3 / 3 | 1.000 | 1.000 | 1.000 | 3,492 | 2.79 |
| 295 | 4 | 4 | 4 | 4 / 4 | 1.000 | 1.000 | 1.000 | 6,149 | 2.96 |
| 490 | 3 | 3 | 1 | 1 / 1 | 0.333 | 1.000 | 0.714 | 4,039 | 3.71 |
| 684 | 5 | 5 | 2.5 | 2 / 5 | 0.500 | 0.400 | 0.417 | 5,883 | 5.02 |
| 876 | 4 | 4 | 2.5 | 2 / 4 | 0.625 | 0.500 | 0.521 | 7,523 | 3.82 |
| 1070 | 4 | 4 | 3 | 2 / 3 | 0.750 | 0.667 | 0.682 | 6,663 | 3.16 |
| 1264 | 4 | 4 | 3.5 | 3 / 4 | 0.875 | 0.750 | 0.772 | 5,212 | 3.58 |
| 1458 | 1 | 1 | 1 | 1 / 4 | 1.000 | 0.250 | 0.294 | 2,296 | 2.57 |
| 1652 | 4 | 4 | 4 | 4 / 4 | 1.000 | 1.000 | 1.000 | 5,604 | 3.46 |
| 1845 | 8 | 8 | 4 | 2 / 2 | 0.500 | 1.000 | 0.833 | 8,063 | 6.52 |
| 2037 | 4 | 4 | 2.5 | 2 / 3 | 0.625 | 0.667 | 0.658 | 4,626 | 5.22 |
| 2235 | 3 | 3 | 1 | 1 / 2 | 0.333 | 0.500 | 0.455 | 5,782 | 4.22 |
| 2428 | 2 | 2 | 1 | 1 / 1 | 0.500 | 1.000 | 0.833 | 5,480 | 4.63 |
| 2622 | 5 | 5 | 5 | 5 / 6 | 1.000 | 0.833 | 0.862 | 8,744 | 4.70 |
| Mean | 3.9 | | | | 0.717 | 0.755 | 0.717 | 5,683 | median 3.77 |

**`deeplore-t60-keys`**: DeepLore at 3,072, with a trigger word added to the 2 style rules the book gives none

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 101 | 5 | 5 | 3 | 3 / 3 | 0.600 | 1.000 | 0.882 | 4,822 | 3.19 |
| 295 | 4 | 4 | 3 | 3 / 4 | 0.750 | 0.750 | 0.750 | 4,537 | 2.87 |
| 490 | 3 | 3 | 1 | 1 / 1 | 0.333 | 1.000 | 0.714 | 3,591 | 3.38 |
| 684 | 5 | 5 | 2.5 | 2 / 5 | 0.500 | 0.400 | 0.417 | 5,883 | 5.37 |
| 876 | 3 | 3 | 1 | 1 / 4 | 0.333 | 0.250 | 0.263 | 5,821 | 3.68 |
| 1070 | 4 | 4 | 3 | 2 / 3 | 0.750 | 0.667 | 0.682 | 6,663 | 3.47 |
| 1264 | 4 | 4 | 3.5 | 3 / 4 | 0.875 | 0.750 | 0.772 | 5,212 | 4.04 |
| 1458 | 2 | 2 | 1 | 1 / 4 | 0.500 | 0.250 | 0.278 | 4,106 | 3.13 |
| 1652 | 6 | 6 | 4 | 4 / 4 | 0.667 | 1.000 | 0.909 | 7,708 | 4.50 |
| 1845 | 8 | 8 | 4.5 | 2 / 2 | 0.563 | 1.000 | 0.865 | 7,734 | 6.39 |
| 2037 | 6 | 6 | 3.5 | 3 / 3 | 0.583 | 1.000 | 0.875 | 5,796 | 5.48 |
| 2235 | 2 | 2 | 1 | 1 / 2 | 0.500 | 0.500 | 0.500 | 5,559 | 4.25 |
| 2428 | 2 | 2 | 1 | 1 / 1 | 0.500 | 1.000 | 0.833 | 5,480 | 3.89 |
| 2622 | 5 | 5 | 5 | 5 / 6 | 1.000 | 0.833 | 0.862 | 8,744 | 5.26 |
| Mean | 4.2 | | | | 0.604 | 0.743 | 0.686 | 5,833 | median 3.96 |

**`deeplore-t60-keys-repeat`**: The same, asked again

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 101 | 5 | 5 | 3 | 3 / 3 | 0.600 | 1.000 | 0.882 | 4,822 | 3.53 |
| 295 | 5 | 5 | 4 | 4 / 4 | 0.800 | 1.000 | 0.952 | 6,590 | 3.74 |
| 490 | 3 | 3 | 1 | 1 / 1 | 0.333 | 1.000 | 0.714 | 3,591 | 2.92 |
| 684 | 3 | 3 | 2.5 | 2 / 5 | 0.833 | 0.400 | 0.446 | 4,131 | 4.12 |
| 876 | 3 | 3 | 1 | 1 / 4 | 0.333 | 0.250 | 0.263 | 5,821 | 3.97 |
| 1070 | 4 | 4 | 3 | 2 / 3 | 0.750 | 0.667 | 0.682 | 6,663 | 3.83 |
| 1264 | 5 | 5 | 4 | 3 / 4 | 0.800 | 0.750 | 0.759 | 5,674 | 4.67 |
| 1458 | 2 | 2 | 1 | 1 / 4 | 0.500 | 0.250 | 0.278 | 4,106 | 3.16 |
| 1652 | 4 | 4 | 4 | 4 / 4 | 1.000 | 1.000 | 1.000 | 5,604 | 4.78 |
| 1845 | 3 | 3 | 1.5 | 1 / 2 | 0.500 | 0.500 | 0.500 | 5,990 | 6.16 |
| 2037 | 5 | 5 | 4 | 3 / 3 | 0.800 | 1.000 | 0.952 | 6,940 | 4.30 |
| 2235 | 2 | 2 | 1 | 1 / 2 | 0.500 | 0.500 | 0.500 | 2,455 | 4.13 |
| 2428 | 2 | 2 | 1 | 1 / 1 | 0.500 | 1.000 | 0.833 | 5,480 | 3.09 |
| 2622 | 5 | 5 | 5 | 5 / 6 | 1.000 | 0.833 | 0.862 | 8,744 | 4.05 |
| Mean | 3.6 | | | | 0.661 | 0.725 | 0.687 | 5,472 | median 4.01 |

**`deeplore-t60-keys-2775`**: The same at 2,775 in its units, High Accuracy's spend

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 101 | 4 | 4 | 3 | 3 / 3 | 0.750 | 1.000 | 0.938 | 3,933 | 3.66 |
| 295 | 4 | 4 | 3 | 3 / 4 | 0.750 | 0.750 | 0.750 | 4,537 | 3.75 |
| 490 | 3 | 3 | 1 | 1 / 1 | 0.333 | 1.000 | 0.714 | 3,591 | 3.82 |
| 684 | 4 | 4 | 2.5 | 2 / 5 | 0.625 | 0.400 | 0.431 | 4,985 | 4.54 |
| 876 | 2 | 2 | 0 | 0 / 4 | 0.000 | 0.000 | 0.000 | 5,199 | 4.23 |
| 1070 | 4 | 4 | 3 | 2 / 3 | 0.750 | 0.667 | 0.682 | 6,663 | 3.54 |
| 1264 | 5 | 5 | 3.5 | 3 / 4 | 0.700 | 0.750 | 0.739 | 5,653 | 3.74 |
| 1458 | 2 | 2 | 1 | 1 / 4 | 0.500 | 0.250 | 0.278 | 3,805 | 2.87 |
| 1652 | 4 | 4 | 4 | 4 / 4 | 1.000 | 1.000 | 1.000 | 5,604 | 4.01 |
| 1845 | 5 | 5 | 2 | 1 / 2 | 0.400 | 0.500 | 0.476 | 5,879 | 6.69 |
| 2037 | 6 | 6 | 3.5 | 3 / 3 | 0.583 | 1.000 | 0.875 | 5,796 | 4.77 |
| 2235 | 2 | 2 | 1 | 1 / 2 | 0.500 | 0.500 | 0.500 | 2,455 | 4.35 |
| 2428 | 2 | 2 | 1 | 1 / 1 | 0.500 | 1.000 | 0.833 | 4,908 | 3.79 |
| 2622 | 5 | 5 | 5 | 5 / 6 | 1.000 | 0.833 | 0.862 | 7,792 | 4.33 |
| Mean | 3.7 | | | | 0.599 | 0.689 | 0.648 | 5,057 | median 3.92 |

**`deeplore-t60-keys-2775-repeat`**: The same, asked again

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 101 | 4 | 4 | 3 | 3 / 3 | 0.750 | 1.000 | 0.938 | 3,933 | 3.62 |
| 295 | 5 | 5 | 3 | 3 / 4 | 0.600 | 0.750 | 0.714 | 5,067 | 3.38 |
| 490 | 3 | 3 | 1 | 1 / 1 | 0.333 | 1.000 | 0.714 | 3,591 | 2.88 |
| 684 | 4 | 4 | 2.5 | 2 / 5 | 0.625 | 0.400 | 0.431 | 5,029 | 4.79 |
| 876 | 2 | 2 | 0 | 0 / 4 | 0.000 | 0.000 | 0.000 | 5,199 | 3.89 |
| 1070 | 4 | 4 | 3 | 2 / 3 | 0.750 | 0.667 | 0.682 | 6,663 | 3.71 |
| 1264 | 5 | 5 | 4 | 3 / 4 | 0.800 | 0.750 | 0.759 | 5,674 | 3.87 |
| 1458 | 2 | 2 | 1 | 1 / 4 | 0.500 | 0.250 | 0.278 | 3,805 | 3.13 |
| 1652 | 4 | 4 | 4 | 4 / 4 | 1.000 | 1.000 | 1.000 | 5,604 | 3.70 |
| 1845 | 6 | 6 | 3 | 2 / 2 | 0.500 | 1.000 | 0.833 | 7,241 | 6.20 |
| 2037 | 5 | 5 | 4 | 3 / 3 | 0.800 | 1.000 | 0.952 | 6,940 | 5.25 |
| 2235 | 2 | 2 | 1 | 1 / 2 | 0.500 | 0.500 | 0.500 | 3,110 | 3.63 |
| 2428 | 2 | 2 | 1 | 1 / 1 | 0.500 | 1.000 | 0.833 | 4,908 | 4.35 |
| 2622 | 5 | 5 | 5 | 5 / 6 | 1.000 | 0.833 | 0.862 | 7,792 | 3.81 |
| Mean | 3.8 | | | | 0.618 | 0.725 | 0.678 | 5,325 | median 3.76 |

</details>

## WorldsApart on the second book

In the same test, T60, I tried WorldsApart on the same 14 scenes. **This book can't measure it, so it has no numbers here.** 2 things stop it at its own settings:

- **Its budget pays for the book's always-on entries first, and here they fill it.** This book's 34 always-on entries come to 38,010 tokens, almost twice its default budget of 20,000 (40% of the prompt at my 70,000-token context). At its default it sent 23 of them, cut the other 11, and sent no lore on any of the 14 scenes. It sends lore only at a budget over 38,010 tokens, one I'd have to choose for it. Its numbers there would show its ranking at my setting, not WorldsApart as you'd install it on this book, so I don't use them.
- **Its search fails as installed.** It embeds its last 10 messages as one query, 14,000 to 50,000 characters a scene on this chat, and bge-m3 at OpenRouter takes about 8,000 tokens and refuses the rest. So its similarity search fails, it says so in the console, and it ranks by keywords alone. Its search ran only when I set it to read 2 messages, another setting of mine. On the first chat its queries were 50,000 to 63,000 characters, and no row of T41's 14 captures carries a similarity score: there too it ranked by keywords alone ([The tools and their settings](#the-tools-and-their-settings)).

The first chat's book has 4 always-on entries, about 2,300 tokens, which leave most of its 20,000 for lore, so its numbers there stand, for its keywords alone. If you run WorldsApart on your own book, add up your always-on entries first: near its budget, it sends little or no lore.

## Model calls and what they cost

| Run | Replies | Model calls a reply | Prompt tokens a reply | Read from the cache | Answer tokens a reply | Bill a reply | Wait, median |
|---|---|---|---|---|---|---|---|
| High Accuracy as it ships, run by the test script on the prompt VectFox builds (T52) | 14 | 1.00 | 23,620 | 77% | 524 | $0.00113 | 5.12 s |
| The same, asked again (T52) | 14 | 1.00 | 23,620 | 95% | 440 | $0.00060 | 4.30 s |
| High Accuracy as built in VectFox 4.0.0, its own keys and descriptions and its own pick (T53) | 14 | 1.00 | 23,630 | 78% | 510 | $0.00109 | 4.48 s |
| The same, asked again (T53) | 14 | 1.00 | 23,630 | 94% | 496 | $0.00065 | 4.72 s |
| High Accuracy before its rebuild, pick plus reviews (T45) | 14 | 3.07 | 29,169 | 32% | 846 | $0.00299 | 7.14 s |
| High Accuracy rebuilt, before descriptions, run by the test script (T45) | 14 | 1.00 | 15,495 | 65% | 440 | $0.00099 | 4.08 s |
| The same pick, as built in VectFox 3.6.287 (T46) | 14 | 1.00 | 15,495 | 78% | 450 | $0.00077 | 4.10 s |
| T45's arm run beside it (T46) | 14 | 1.00 | 15,495 | 83% | 354 | $0.00064 | 3.35 s |
| DeepLore 2.6.2 at its defaults, its AI cache emptied before each scene (T47) | 14 | 1.00 | 16,284 | 0% | 487 | $0.00228 | 4.39 s |
| DeepLore, its AI cache kept through the scenes in order, a new reply each (T47) | 14 | 1.00 | 16,284 | 100% | 493 | $0.00041 | 4.48 s |
| DeepLore, the same, each scene swiped after its new reply (T47) | 14 | 0.00 | 0 | 0% | 0 | $0.00000 | 0.03 s |

<details><summary>High Accuracy as it ships, run by the test script on the prompt VectFox builds (T52), scene by scene</summary>

| Scene | Calls | Prompt tokens | Read from the cache | What the cache held | Answer tokens | Bill (formula) | Seconds |
|---|---|---|---|---|---|---|---|
| 11 | 1 | 22,502 | 0 | cold | 624 | $0.00312 | 5.15 |
| 13 | 1 | 23,212 | 18,257 | entry list | 404 | $0.00100 | 3.82 |
| 15 | 1 | 24,595 | 18,257 | entry list | 544 | $0.00125 | 5.31 |
| 17 | 1 | 24,839 | 24,836 | whole prompt | 492 | $0.00049 | 5.64 |
| 19 | 1 | 24,447 | 18,257 | entry list | 491 | $0.00120 | 4.47 |
| 21 | 1 | 23,879 | 18,257 | entry list | 676 | $0.00122 | 5.59 |
| 23 | 1 | 23,412 | 18,257 | entry list | 577 | $0.00112 | 4.70 |
| 25 | 1 | 23,236 | 23,233 | whole prompt | 759 | $0.00061 | 6.02 |
| 27 | 1 | 22,671 | 18,257 | entry list | 457 | $0.00096 | 4.23 |
| 29 | 1 | 23,195 | 18,257 | entry list | 480 | $0.00104 | 4.65 |
| 31 | 1 | 23,906 | 18,257 | entry list | 606 | $0.00119 | 5.93 |
| 33 | 1 | 23,706 | 23,703 | whole prompt | 492 | $0.00048 | 5.10 |
| 35 | 1 | 23,925 | 18,257 | entry list | 386 | $0.00108 | 6.49 |
| 37 | 1 | 23,150 | 18,257 | entry list | 351 | $0.00097 | 3.46 |

</details>

<details><summary>The same, asked again (T52), scene by scene</summary>

| Scene | Calls | Prompt tokens | Read from the cache | What the cache held | Answer tokens | Bill (formula) | Seconds |
|---|---|---|---|---|---|---|---|
| 11 | 1 | 22,502 | 22,499 | whole prompt | 437 | $0.00044 | 3.98 |
| 13 | 1 | 23,212 | 23,209 | whole prompt | 403 | $0.00043 | 4.81 |
| 15 | 1 | 24,595 | 24,592 | whole prompt | 393 | $0.00044 | 4.26 |
| 17 | 1 | 24,839 | 18,257 | entry list | 458 | $0.00123 | 4.13 |
| 19 | 1 | 24,447 | 24,444 | whole prompt | 586 | $0.00054 | 6.20 |
| 21 | 1 | 23,879 | 23,876 | whole prompt | 460 | $0.00047 | 4.02 |
| 23 | 1 | 23,412 | 23,409 | whole prompt | 576 | $0.00052 | 5.11 |
| 25 | 1 | 23,236 | 18,257 | entry list | 381 | $0.00100 | 3.40 |
| 27 | 1 | 22,671 | 22,668 | whole prompt | 492 | $0.00047 | 5.36 |
| 29 | 1 | 23,195 | 23,192 | whole prompt | 365 | $0.00041 | 4.34 |
| 31 | 1 | 23,906 | 23,903 | whole prompt | 454 | $0.00047 | 4.51 |
| 33 | 1 | 23,706 | 18,257 | entry list | 484 | $0.00111 | 4.99 |
| 35 | 1 | 23,925 | 23,922 | whole prompt | 434 | $0.00046 | 4.20 |
| 37 | 1 | 23,150 | 23,147 | whole prompt | 243 | $0.00035 | 2.69 |

</details>

<details><summary>High Accuracy as built in VectFox 4.0.0, its own keys and descriptions and its own pick (T53), scene by scene</summary>

| Scene | Calls | Prompt tokens | Read from the cache | What the cache held | Answer tokens | Bill (formula) | Seconds |
|---|---|---|---|---|---|---|---|
| 11 | 1 | 22,512 | 0 | cold | 714 | $0.00317 | 5.72 |
| 13 | 1 | 23,222 | 23,219 | whole prompt | 465 | $0.00047 | 3.79 |
| 15 | 1 | 24,605 | 18,267 | entry list | 448 | $0.00120 | 4.32 |
| 17 | 1 | 24,849 | 18,267 | entry list | 490 | $0.00125 | 4.70 |
| 19 | 1 | 24,457 | 18,267 | entry list | 683 | $0.00130 | 5.52 |
| 21 | 1 | 23,889 | 23,886 | whole prompt | 332 | $0.00041 | 3.08 |
| 23 | 1 | 23,422 | 18,267 | entry list | 709 | $0.00118 | 5.61 |
| 25 | 1 | 23,246 | 18,267 | entry list | 445 | $0.00103 | 4.53 |
| 27 | 1 | 22,681 | 18,267 | entry list | 471 | $0.00097 | 4.35 |
| 29 | 1 | 23,205 | 23,202 | whole prompt | 485 | $0.00047 | 4.37 |
| 31 | 1 | 23,916 | 18,267 | entry list | 609 | $0.00119 | 5.32 |
| 33 | 1 | 23,716 | 18,267 | entry list | 503 | $0.00112 | 4.70 |
| 35 | 1 | 23,935 | 18,267 | entry list | 491 | $0.00114 | 4.43 |
| 37 | 1 | 23,160 | 23,157 | whole prompt | 290 | $0.00038 | 3.78 |

</details>

<details><summary>The same, asked again (T53), scene by scene</summary>

| Scene | Calls | Prompt tokens | Read from the cache | What the cache held | Answer tokens | Bill (formula) | Seconds |
|---|---|---|---|---|---|---|---|
| 11 | 1 | 22,512 | 22,509 | whole prompt | 558 | $0.00050 | 4.84 |
| 13 | 1 | 23,222 | 18,267 | entry list | 444 | $0.00102 | 4.00 |
| 15 | 1 | 24,605 | 24,602 | whole prompt | 421 | $0.00046 | 4.05 |
| 17 | 1 | 24,849 | 24,846 | whole prompt | 519 | $0.00051 | 4.61 |
| 19 | 1 | 24,457 | 24,454 | whole prompt | 617 | $0.00055 | 5.29 |
| 21 | 1 | 23,889 | 18,267 | entry list | 383 | $0.00108 | 3.75 |
| 23 | 1 | 23,422 | 23,419 | whole prompt | 548 | $0.00051 | 5.15 |
| 25 | 1 | 23,246 | 23,243 | whole prompt | 601 | $0.00053 | 5.49 |
| 27 | 1 | 22,681 | 22,678 | whole prompt | 450 | $0.00045 | 3.90 |
| 29 | 1 | 23,205 | 18,267 | entry list | 401 | $0.00100 | 3.69 |
| 31 | 1 | 23,916 | 23,913 | whole prompt | 697 | $0.00059 | 6.22 |
| 33 | 1 | 23,716 | 23,713 | whole prompt | 535 | $0.00051 | 5.17 |
| 35 | 1 | 23,935 | 23,932 | whole prompt | 403 | $0.00044 | 5.09 |
| 37 | 1 | 23,160 | 18,267 | entry list | 360 | $0.00097 | 3.61 |

</details>

<details><summary>High Accuracy before its rebuild, pick plus reviews (T45), scene by scene</summary>

| Scene | Calls | Prompt tokens | Read from the cache | What the cache held | Answer tokens | Bill (formula) | Seconds |
|---|---|---|---|---|---|---|---|
| 11 | 3 | 25,626 | 0 | cold | 1,042 | $0.00372 | 8.84 |
| 13 | 2 | 21,298 | 10,141 | entry list | 426 | $0.00171 | 4.61 |
| 15 | 3 | 31,880 | 10,141 | entry list | 900 | $0.00327 | 6.72 |
| 17 | 4 | 40,518 | 10,141 | entry list | 1,257 | $0.00453 | 10.78 |
| 19 | 3 | 31,504 | 10,141 | entry list | 967 | $0.00326 | 10.87 |
| 21 | 3 | 29,762 | 10,141 | entry list | 812 | $0.00296 | 6.59 |
| 23 | 2 | 21,724 | 10,141 | entry list | 705 | $0.00190 | 11.80 |
| 25 | 3 | 27,831 | 10,141 | entry list | 775 | $0.00270 | 7.16 |
| 27 | 5 | 35,750 | 10,141 | entry list | 1,114 | $0.00386 | 5.97 |
| 29 | 3 | 26,967 | 10,141 | entry list | 814 | $0.00261 | 7.12 |
| 31 | 2 | 22,906 | 10,141 | entry list | 721 | $0.00206 | 8.94 |
| 33 | 3 | 28,504 | 10,141 | entry list | 862 | $0.00283 | 9.42 |
| 35 | 4 | 36,316 | 10,141 | entry list | 700 | $0.00372 | 6.20 |
| 37 | 3 | 27,784 | 10,141 | entry list | 744 | $0.00268 | 6.40 |

</details>

<details><summary>High Accuracy rebuilt, before descriptions, run by the test script (T45), scene by scene</summary>

| Scene | Calls | Prompt tokens | Read from the cache | What the cache held | Answer tokens | Bill (formula) | Seconds |
|---|---|---|---|---|---|---|---|
| 11 | 1 | 14,377 | 10,141 | entry list | 495 | $0.00088 | 5.47 |
| 13 | 1 | 15,087 | 10,141 | entry list | 352 | $0.00090 | 3.89 |
| 15 | 1 | 16,470 | 10,141 | entry list | 345 | $0.00107 | 4.26 |
| 17 | 1 | 16,714 | 10,141 | entry list | 603 | $0.00122 | 4.74 |
| 19 | 1 | 16,322 | 10,141 | entry list | 669 | $0.00121 | 5.03 |
| 21 | 1 | 15,754 | 10,141 | entry list | 358 | $0.00098 | 3.50 |
| 23 | 1 | 15,287 | 10,141 | entry list | 564 | $0.00103 | 8.44 |
| 25 | 1 | 15,111 | 10,141 | entry list | 385 | $0.00092 | 3.65 |
| 27 | 1 | 14,546 | 10,141 | entry list | 462 | $0.00088 | 3.69 |
| 29 | 1 | 15,070 | 10,141 | entry list | 379 | $0.00091 | 4.96 |
| 31 | 1 | 15,781 | 10,141 | entry list | 398 | $0.00101 | 4.48 |
| 33 | 1 | 15,581 | 10,141 | entry list | 437 | $0.00100 | 3.90 |
| 35 | 1 | 15,800 | 10,141 | entry list | 409 | $0.00101 | 3.51 |
| 37 | 1 | 15,025 | 10,141 | entry list | 308 | $0.00087 | 3.71 |

</details>

<details><summary>The same pick, as built in VectFox 3.6.287 (T46), scene by scene</summary>

| Scene | Calls | Prompt tokens | Read from the cache | What the cache held | Answer tokens | Bill (formula) | Seconds |
|---|---|---|---|---|---|---|---|
| 11 | 1 | 14,377 | 0 | cold | 521 | $0.00206 | 5.18 |
| 13 | 1 | 15,087 | 15,084 | whole prompt | 322 | $0.00031 | 3.43 |
| 15 | 1 | 16,470 | 10,141 | entry list | 504 | $0.00114 | 4.61 |
| 17 | 1 | 16,714 | 16,711 | whole prompt | 471 | $0.00040 | 4.62 |
| 19 | 1 | 16,322 | 10,141 | entry list | 671 | $0.00121 | 5.05 |
| 21 | 1 | 15,754 | 15,751 | whole prompt | 419 | $0.00037 | 3.97 |
| 23 | 1 | 15,287 | 10,141 | entry list | 673 | $0.00108 | 5.40 |
| 25 | 1 | 15,111 | 15,108 | whole prompt | 334 | $0.00032 | 3.19 |
| 27 | 1 | 14,546 | 10,141 | entry list | 423 | $0.00086 | 3.68 |
| 29 | 1 | 15,070 | 15,067 | whole prompt | 355 | $0.00033 | 3.75 |
| 31 | 1 | 15,781 | 10,141 | entry list | 442 | $0.00103 | 4.23 |
| 33 | 1 | 15,581 | 15,578 | whole prompt | 493 | $0.00040 | 4.41 |
| 35 | 1 | 15,800 | 10,141 | entry list | 394 | $0.00101 | 3.52 |
| 37 | 1 | 15,025 | 15,022 | whole prompt | 272 | $0.00029 | 2.69 |

</details>

<details><summary>T45's arm run beside it (T46), scene by scene</summary>

| Scene | Calls | Prompt tokens | Read from the cache | What the cache held | Answer tokens | Bill (formula) | Seconds |
|---|---|---|---|---|---|---|---|
| 11 | 1 | 14,377 | 14,374 | whole prompt | 450 | $0.00037 | 4.08 |
| 13 | 1 | 15,087 | 10,141 | entry list | 270 | $0.00085 | 3.09 |
| 15 | 1 | 16,470 | 16,467 | whole prompt | 201 | $0.00027 | 2.67 |
| 17 | 1 | 16,714 | 10,141 | entry list | 213 | $0.00103 | 2.49 |
| 19 | 1 | 16,322 | 16,319 | whole prompt | 423 | $0.00038 | 4.10 |
| 21 | 1 | 15,754 | 10,141 | entry list | 342 | $0.00097 | 3.24 |
| 23 | 1 | 15,287 | 15,284 | whole prompt | 458 | $0.00038 | 4.35 |
| 25 | 1 | 15,111 | 10,141 | entry list | 330 | $0.00089 | 3.25 |
| 27 | 1 | 14,546 | 14,543 | whole prompt | 210 | $0.00025 | 2.28 |
| 29 | 1 | 15,070 | 10,141 | entry list | 346 | $0.00089 | 3.56 |
| 31 | 1 | 15,781 | 15,778 | whole prompt | 495 | $0.00041 | 4.39 |
| 33 | 1 | 15,581 | 10,141 | entry list | 569 | $0.00107 | 4.75 |
| 35 | 1 | 15,800 | 15,797 | whole prompt | 313 | $0.00031 | 3.36 |
| 37 | 1 | 15,025 | 10,141 | entry list | 335 | $0.00088 | 3.34 |

</details>

<details><summary>DeepLore 2.6.2 at its defaults, its AI cache emptied before each scene (T47), scene by scene</summary>

| Scene | Calls | Prompt tokens | Read from the cache | What the cache held | Answer tokens | Bill (formula) | Bill (OpenRouter) | Entries its keywords passed | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 1 | 15,592 | 0 | cold | 675 | $0.00229 | $0.00229 | [☰] World Setting [☰],[☰] Writing Style [☰],═══════[Setting]═══════,⚠️⛔READ THIS⛔⚠️,[›] [°] Asura Kingdom,[›] [°] Kingdom of Rano,[›] [📜] 1,000 years ago,[›] [📜] 10,000 - 8,000 years ago,[›] [📜] 20,000 - 10,000 years ago,[›] [📜] 4,200 - 1,000 years ago,[›] [📜] 4,200 years ago,[›] [📜] 5,000 years ago,[›] [📜] 5,500 years ago,[›] [📜] 6,000 years ago,[›] [📜] 7,000 years ago,[›] [🔰] Magic Rank,[›] [🧬] Ogre Race,[»] World History [«],[•] [✨] Barrier Magic,[•] [✨] Healing Magic,[•] [✨] Inherent Magic,[•] [✨] Summoning Magic,[•] [✨] Teleportation Magic,[°] Buena Village,[°] Citadel of Roa,[°] Fittoa Region,[🇳] [📍] Northern Territories,[🇸] [📍] South Territories,[🇼] [📍] West Territories,[✨] Magic Circle,[✨] Magic Spell,[✨] Mixed Magic,[✨] Silent Spellcasting,[🎭] God Rank,[🎭] Magician,[🎭] Thief,[👤] Ariel Anemoi Asura,[👤] Ars Greyrat,[👤] Eris Greyrat,[👤] Orsted,[👤] Paul Greyrat,[👤] Rudeus Greyrat,[👤] Sylphiette Greyrat,[👤] Zenith Greyrat,[👹] Icefall Treant,[💠] Mana [💠],[📖] Battle Aura,[📖] Language,[📖] Seven Great Powers,[🔮] Earth Magic,[🔮] Fire Magic,[🔮] Water Magic,[🔮] Wind Magic,[🔰³] Advanced,[🔰⁵] King,[🔰⁷] God,[🖧] Dragon Kings Knight Order,[🖧] ORSTED Corporation,[🖧] Ranoa Magic Academy,[🖧] Rude Mercenary Company,[🗺] Begaritt Continent [🗺],[🗺] Central Continent [🗺],[🗺] Demon Continent [🗺],[🗺] Millis Continent [🗺],[🧬] Beast Race,[🧬] Demon Race,[🧬] Dragon Race,[🧬] Elf Race,[🪄] Lithograph Stone,[🪄] Magic Tower,[🪄] Magic Wand,[𖤓] Dragon God,═══════[Classes]═══════,═══════[God]═══════,═══════[Magic]═══════,═══════[Organization]═══════,═══════[Race]═══════,═══════[Timeline]═══════,═══════[Warfare]═══════,═══════[World Map]═══════ | 6.45 |
| 13 | 1 | 18,929 | 0 | cold | 437 | $0.00258 | $0.00258 | [☰] World Setting [☰],[☰] Writing Style [☰],═══════[Setting]═══════,⚠️⛔READ THIS⛔⚠️,[›] [°] Asura Kingdom,[›] [°] King Dragon Realm,[›] [°] Kingdom of Rano,[›] [°] Sharia,[›] [°] Shirone Kingdom,[›] [📜] 1,000 years ago,[›] [📜] 10,000 - 8,000 years ago,[›] [📜] 20,000 - 10,000 years ago,[›] [📜] 4,200 - 1,000 years ago,[›] [📜] 4,200 years ago,[›] [📜] 5,000 years ago,[›] [📜] 5,500 years ago,[›] [📜] 500 years ago,[›] [📜] 6,000 years ago,[›] [📜] 7,000 years ago,[›] [🔰] Magic Rank,[›] [🧬] Ogre Race,[›] [🪖] Laplace War,[«»] Monster Rank [«»],[»] World History [«],[•] [✨] Barrier Magic,[•] [✨] Healing Magic,[•] [✨] Inherent Magic,[•] [✨] Summoning Magic,[•] [✨] Teleportation Magic,[°] Buena Village,[°] Citadel of Roa,[°] Fittoa Region,[🇳] [📍] Northern Territories,[🇸] [📍] South Territories,[🇼] [📍] West Territories,[✨] Magic Circle,[✨] Magic Spell,[✨] Mixed Magic,[✨] Silent Spellcasting,[✨] Truncated Spellcasting,[🎭] God Rank,[🎭] Magician,[🎭] Thief,[👤] Aisha Greyrat,[👤] Ariel Anemoi Asura,[👤] Ars Greyrat,[👤] Eris Greyrat,[👤] Laplace,[👤] Lilia Greyrat,[👤] Nanahoshi Shizuka,[👤] Orsted,[👤] Paul Greyrat,[👤] Roxy Migurdia Greyrat,[👤] Rudeus Greyrat,[👤] Sylphiette Greyrat,[👤] Zanoba Shirone,[👤] Zenith Greyrat,[👹] Icefall Treant,[👹] Wraith,[💠] Mana [💠],[📖] Battle Aura,[📖] Curse,[📖] Fate,[📖] Language,[📖] Seven Great Powers,[📜] Antiquity,[🔮] Earth Magic,[🔮] Fire Magic,[🔮] Water Magic,[🔮] Wind Magic,[🔰¹] Beginner,[🔰²] Intermediate,[🔰⁴] Saint,[🔰⁵] King,[🔰⁷] God,[🖧] Dragon Kings Knight Order,[🖧] ORSTED Corporation,[🖧] Ranoa Magic Academy,[🖧] Rude Mercenary Company,[🗺] Begaritt Continent [🗺],[🗺] Central Continent [🗺],[🗺] Demon Continent [🗺],[🗺] Millis Continent [🗺],[🧬] Beast Race,[🧬] Demon Race,[🧬] Dragon Race,[🧬] Elf Race,[🧬] Human Race,[🪄] Lithograph Stone,[🪄] Magic Sword,[🪄] Magic Tower,[🪄] Magic Wand,[𖤓] Dragon God,═══════[Classes]═══════,═══════[God]═══════,═══════[Magic]═══════,═══════[Monster]═══════,═══════[Organization]═══════,═══════[Race]═══════,═══════[Swordsmanship]═══════,═══════[Timeline]═══════,═══════[Warfare]═══════,═══════[World Map]═══════,═══════[World]═══════ | 4.46 |
| 15 | 1 | 19,382 | 0 | cold | 493 | $0.00267 | $0.00267 | [☰] World Setting [☰],[☰] Writing Style [☰],═══════[Setting]═══════,⚠️⛔READ THIS⛔⚠️,[›] [°] Asura Kingdom,[›] [°] King Dragon Realm,[›] [°] Kingdom of Rano,[›] [°] Sharia,[›] [°] Shirone Kingdom,[›] [📜] 1,000 years ago,[›] [📜] 10,000 - 8,000 years ago,[›] [📜] 20,000 - 10,000 years ago,[›] [📜] 4,200 - 1,000 years ago,[›] [📜] 4,200 years ago,[›] [📜] 5,000 years ago,[›] [📜] 5,500 years ago,[›] [📜] 500 years ago,[›] [📜] 6,000 years ago,[›] [📜] 7,000 years ago,[›] [🔮] Magic Type,[›] [🔰] Magic Rank,[›] [🧬] Ogre Race,[›] [🪖] Laplace War,[«»] Monster Rank [«»],[»] World History [«],[•] [✨] Barrier Magic,[•] [✨] Healing Magic,[•] [✨] Inherent Magic,[•] [✨] Summoning Magic,[•] [✨] Teleportation Magic,[°] Buena Village,[°] Citadel of Roa,[°] Fittoa Region,[🇳] [📍] Northern Territories,[🇸] [📍] South Territories,[🇼] [📍] West Territories,[✨] Magic Circle,[✨] Magic Spell,[✨] Silent Spellcasting,[✨] Truncated Spellcasting,[🎭] Adventurer,[🎭] God Rank,[🎭] Slave,[🎭] Tank,[🎭] Thief,[👤] Aisha Greyrat,[👤] Ariel Anemoi Asura,[👤] Ars Greyrat,[👤] Eris Greyrat,[👤] Laplace,[👤] Lilia Greyrat,[👤] Nanahoshi Shizuka,[👤] Orsted,[👤] Paul Greyrat,[👤] Roxy Migurdia Greyrat,[👤] Rudeus Greyrat,[👤] Sylphiette Greyrat,[👤] Zanoba Shirone,[👤] Zenith Greyrat,[👹] Icefall Treant,[👹] Wraith,[💠] Mana [💠],[📖] Battle Aura,[📖] Curse,[📖] Fate,[📖] Language,[📖] Miko,[📖] Seven Great Powers,[📜] Antiquity,[🔮] Earth Magic,[🔮] Water Magic,[🔮] Wind Magic,[🔰¹] Beginner,[🔰²] Intermediate,[🔰⁴] Saint,[🔰⁵] King,[🔰⁶] Emperor,[🔰⁷] God,[🖧] Dragon Kings Knight Order,[🖧] Milis Religion,[🖧] ORSTED Corporation,[🖧] Ranoa Magic Academy,[🖧] Rude Mercenary Company,[🗺] Begaritt Continent [🗺],[🗺] Central Continent [🗺],[🗺] Demon Continent [🗺],[🗺] Divine Continent [🗺],[🗺] Millis Continent [🗺],[🧬] Beast Race,[🧬] Demon Race,[🧬] Dragon Race,[🧬] Elf Race,[🧬] Human Race,[🪄] Lithograph Stone,[🪄] Magic Sword,[🪄] Magic Tower,[🪄] Magic Wand,[𖤓] Dragon God,═══════[Classes]═══════,═══════[God]═══════,═══════[Magic]═══════,═══════[Monster]═══════,═══════[Organization]═══════,═══════[Race]═══════,═══════[Swordsmanship]═══════,═══════[Timeline]═══════,═══════[Warfare]═══════,═══════[World Map]═══════,═══════[World]═══════ | 4.67 |
| 17 | 1 | 14,657 | 0 | cold | 468 | $0.00207 | $0.00207 | [☰] World Setting [☰],[☰] Writing Style [☰],═══════[Setting]═══════,⚠️⛔READ THIS⛔⚠️,[›] [°] Asura Kingdom,[›] [°] Kingdom of Rano,[›] [°] Sharia,[›] [°] Shirone Kingdom,[›] [📜] 1,000 years ago,[›] [📜] 10,000 - 8,000 years ago,[›] [📜] 20,000 - 10,000 years ago,[›] [📜] 4,200 - 1,000 years ago,[›] [📜] 4,200 years ago,[›] [📜] 5,000 years ago,[›] [📜] 5,500 years ago,[›] [📜] 6,000 years ago,[›] [📜] 7,000 years ago,[›] [🔮] Magic Type,[›] [🔰] Magic Rank,[›] [🧬] Ogre Race,[«»] Monster Rank [«»],[»] World History [«],[•] [✨] Barrier Magic,[•] [✨] Healing Magic,[•] [✨] Inherent Magic,[•] [✨] Summoning Magic,[•] [✨] Teleportation Magic,[°] Buena Village,[°] Citadel of Roa,[°] Fittoa Region,[🇳] [📍] Northern Territories,[🇸] [📍] South Territories,[✨] Magic Circle,[✨] Magic Spell,[✨] Silent Spellcasting,[🎭] Adventurer,[🎭] God Rank,[🎭] Slave,[🎭] Tank,[👤] Ars Greyrat,[👤] Eris Greyrat,[👤] Orsted,[👤] Roxy Migurdia Greyrat,[👤] Rudeus Greyrat,[👤] Zanoba Shirone,[👹] Icefall Treant,[👹] Wraith,[💠] Mana [💠],[📖] Battle Aura,[📖] Language,[📖] Miko,[🔮] Earth Magic,[🔮] Fire Magic,[🔮] Water Magic,[🔮] Wind Magic,[🔰¹] Beginner,[🔰²] Intermediate,[🔰⁵] King,[🔰⁶] Emperor,[🔰⁷] God,[🖧] ORSTED Corporation,[🖧] Ranoa Magic Academy,[🖧] Rude Mercenary Company,[🗺] Central Continent [🗺],[🗺] Divine Continent [🗺],[🧬] Beast Race,[🧬] Dwarf Race,[🧬] Elf Race,[🧬] Human Race,[🪄] Lithograph Stone,[🪄] Magic Tower,═══════[Classes]═══════,═══════[God]═══════,═══════[Magic Tools/Magic Items]═══════,═══════[Magic]═══════,═══════[Monster]═══════,═══════[Race]═══════,═══════[Timeline]═══════,═══════[Warfare]═══════,═══════[World Map]═══════,═══════[World]═══════ | 4.08 |
| 19 | 1 | 14,851 | 0 | cold | 516 | $0.00211 | $0.00211 | [☰] World Setting [☰],[☰] Writing Style [☰],═══════[Setting]═══════,⚠️⛔READ THIS⛔⚠️,[›] [°] Asura Kingdom,[›] [°] Kingdom of Rano,[›] [°] Sharia,[›] [°] Shirone Kingdom,[›] [📜] 1,000 years ago,[›] [📜] 10,000 - 8,000 years ago,[›] [📜] 20,000 - 10,000 years ago,[›] [📜] 4,200 - 1,000 years ago,[›] [📜] 4,200 years ago,[›] [📜] 5,000 years ago,[›] [📜] 5,500 years ago,[›] [📜] 6,000 years ago,[›] [📜] 7,000 years ago,[›] [🔮] Magic Type,[›] [🔰] Magic Rank,[›] [🧬] Migurd Race,[›] [🧬] Ogre Race,[«»] Monster Rank [«»],[»] World History [«],[•] [✨] Barrier Magic,[•] [✨] Healing Magic,[•] [✨] Inherent Magic,[•] [✨] Summoning Magic,[°] Citadel of Roa,[°] Fittoa Region,[🇳] [📍] Northern Territories,[🇸] [📍] South Territories,[✨] Magic Circle,[✨] Magic Spell,[✨] Mixed Magic,[✨] Silent Spellcasting,[✨] Truncated Spellcasting,[🎭] Adventurer,[🎭] God Rank,[🎭] Magician,[🎭] Slave,[👤] Ars Greyrat,[👤] Elinalise Dragonroad,[👤] Roxy Migurdia Greyrat,[👤] Rudeus Greyrat,[👤] Zanoba Shirone,[👹] Icefall Treant,[👹] Wraith,[💠] Mana [💠],[📖] Battle Aura,[📖] Curse,[📖] Language,[📖] Seven Great Powers,[🔮] Earth Magic,[🔮] Fire Magic,[🔮] Water Magic,[🔮] Wind Magic,[🔰¹] Beginner,[🔰³] Advanced,[🔰⁴] Saint,[🔰⁵] King,[🔰⁶] Emperor,[🔰⁷] God,[🖧] Ranoa Magic Academy,[🗺] Central Continent [🗺],[🧬] Beast Race,[🧬] Demon Race,[🧬] Dwarf Race,[🧬] Elf Race,[🪄] Lithograph Stone,[🪄] Magic Sword,[🪄] Magic Tower,═══════[Classes]═══════,═══════[God]═══════,═══════[Magic Tools/Magic Items]═══════,═══════[Magic]═══════,═══════[Monster]═══════,═══════[Organization]═══════,═══════[Race]═══════,═══════[Timeline]═══════,═══════[Warfare]═══════,═══════[World Map]═══════ | 5.14 |
| 21 | 1 | 18,362 | 0 | cold | 421 | $0.00251 | $0.00251 | [☰] World Setting [☰],[☰] Writing Style [☰],═══════[Setting]═══════,⚠️⛔READ THIS⛔⚠️,[›] [°] Asura Kingdom,[›] [°] Kingdom of Rano,[›] [°] Sharia,[›] [°] Shirone Kingdom,[›] [📜] 1,000 years ago,[›] [📜] 10,000 - 8,000 years ago,[›] [📜] 20,000 - 10,000 years ago,[›] [📜] 4,200 - 1,000 years ago,[›] [📜] 4,200 years ago,[›] [📜] 5,000 years ago,[›] [📜] 5,500 years ago,[›] [📜] 6,000 years ago,[›] [📜] 7,000 years ago,[›] [🔮] Magic Type,[›] [🔰] Magic Rank,[›] [🧬] Doldia Race,[›] [🧬] Migurd Race,[›] [🧬] Ogre Race,[«»] Monster Rank [«»],[»] World History [«],[•] [✨] Barrier Magic,[•] [✨] Healing Magic,[•] [✨] Inherent Magic,[•] [✨] Summoning Magic,[°] Buena Village,[°] Citadel of Roa,[°] Fittoa Region,[🇳] [📍] Northern Territories,[🇸] [📍] South Territories,[✨] Magic Circle,[✨] Magic Spell,[✨] Mixed Magic,[✨] Silent Spellcasting,[✨] Truncated Spellcasting,[🎭] Adventurer,[🎭] God Rank,[🎭] Healer,[🎭] Magician,[🎭] Slave,[🎭] Thief,[👤] Ariel Anemoi Asura,[👤] Ars Greyrat,[👤] Cliff Grimoire,[👤] Elinalise Dragonroad,[👤] Eris Greyrat,[👤] Orsted,[👤] Roxy Migurdia Greyrat,[👤] Rudeus Greyrat,[👤] Sylphiette Greyrat,[👤] Zanoba Shirone,[👹] Icefall Treant,[💠] Mana [💠],[📖] Battle Aura,[📖] Curse,[📖] Fate,[📖] Language,[📖] Seven Great Powers,[🔮] Earth Magic,[🔮] Fire Magic,[🔮] Water Magic,[🔮] Wind Magic,[🔰¹] Beginner,[🔰²] Intermediate,[🔰³] Advanced,[🔰⁴] Saint,[🔰⁵] King,[🔰⁶] Emperor,[🔰⁷] God,[🖧] Milis Religion,[🖧] Ranoa Magic Academy,[🖧] Rude Mercenary Company,[🗺] Central Continent [🗺],[🗺] Millis Continent [🗺],[🧬] Beast Race,[🧬] Demon Race,[🧬] Dwarf Race,[🧬] Elf Race,[🧬] Halfling Race,[🧬] Human Race,[🪄] Lithograph Stone,[🪄] Magic Sword,[🪄] Magic Tower,═══════[Classes]═══════,═══════[God]═══════,═══════[Magic Tools/Magic Items]═══════,═══════[Magic]═══════,═══════[Monster]═══════,═══════[Organization]═══════,═══════[Race]═══════,═══════[Timeline]═══════,═══════[Warfare]═══════,═══════[World Map]═══════,═══════[World]═══════ | 3.95 |
| 23 | 1 | 17,204 | 0 | cold | 501 | $0.00240 | $0.00240 | [☰] World Setting [☰],[☰] Writing Style [☰],═══════[Setting]═══════,⚠️⛔READ THIS⛔⚠️,[›] [°] Asura Kingdom,[›] [°] Kingdom of Rano,[›] [°] Sharia,[›] [📜] 1,000 years ago,[›] [📜] 10,000 - 8,000 years ago,[›] [📜] 20,000 - 10,000 years ago,[›] [📜] 4,200 - 1,000 years ago,[›] [📜] 4,200 years ago,[›] [📜] 5,000 years ago,[›] [📜] 5,500 years ago,[›] [📜] 6,000 years ago,[›] [📜] 7,000 years ago,[›] [🔰] Magic Rank,[›] [🧬] Doldia Race,[›] [🧬] Ogre Race,[«»] Monster Rank [«»],[»] World History [«],[•] [✨] Barrier Magic,[•] [✨] Healing Magic,[•] [✨] Summoning Magic,[°] Buena Village,[°] Citadel of Roa,[°] Fittoa Region,[🇳] [📍] Northern Territories,[🇸] [📍] South Territories,[✨] Magic Spell,[✨] Mixed Magic,[✨] Silent Spellcasting,[🌐︎] Human World,[🎭] Adventurer,[🎭] God Rank,[🎭] Healer,[🎭] Magician,[🎭] Thief,[👤] Ariel Anemoi Asura,[👤] Ars Greyrat,[👤] Cliff Grimoire,[👤] Elinalise Dragonroad,[👤] Eris Greyrat,[👤] Orsted,[👤] Roxy Migurdia Greyrat,[👤] Rudeus Greyrat,[👤] Sylphiette Greyrat,[👤] Zanoba Shirone,[👹] Goblin,[👹] Icefall Treant,[💠] Mana [💠],[📖] Battle Aura,[📖] Demon Eye,[📖] Fate,[📖] Language,[📖] Seven Great Powers,[🔮] Earth Magic,[🔮] Fire Magic,[🔮] Water Magic,[🔮] Wind Magic,[🔰¹] Beginner,[🔰²] Intermediate,[🔰³] Advanced,[🔰⁴] Saint,[🔰⁵] King,[🔰⁶] Emperor,[🔰⁷] God,[🖧] Milis Religion,[🖧] Ranoa Magic Academy,[🖧] Rude Mercenary Company,[🗺] Central Continent [🗺],[🗺] Demon Continent [🗺],[🗺] Millis Continent [🗺],[🧬] Beast Race,[🧬] Demon Race,[🧬] Dwarf Race,[🧬] Elf Race,[🧬] Halfling Race,[🧬] Human Race,[🪄] Lithograph Stone,[🪄] Magic Tower,[🪄] Magic Wand,[🪄] Stone Cannon Gatling Gun,═══════[Classes]═══════,═══════[God]═══════,═══════[Magic]═══════,═══════[Monster]═══════,═══════[Organization]═══════,═══════[Race]═══════,═══════[Timeline]═══════,═══════[Warfare]═══════,═══════[World Map]═══════,═══════[World]═══════ | 4.72 |
| 25 | 1 | 14,766 | 0 | cold | 562 | $0.00213 | $0.00213 | [☰] World Setting [☰],[☰] Writing Style [☰],═══════[Setting]═══════,⚠️⛔READ THIS⛔⚠️,[›] [°] Asura Kingdom,[›] [°] Kingdom of Rano,[›] [°] Sharia,[›] [°] Shirone Kingdom,[›] [📜] 1,000 years ago,[›] [📜] 10,000 - 8,000 years ago,[›] [📜] 20,000 - 10,000 years ago,[›] [📜] 4,200 - 1,000 years ago,[›] [📜] 4,200 years ago,[›] [📜] 5,000 years ago,[›] [📜] 5,500 years ago,[›] [📜] 6,000 years ago,[›] [📜] 7,000 years ago,[›] [🔰] Magic Rank,[›] [🧬] Ogre Race,[«»] Monster Rank [«»],[»] World History [«],[•] [✨] Barrier Magic,[•] [✨] Healing Magic,[•] [✨] Inherent Magic,[•] [✨] Summoning Magic,[°] Citadel of Roa,[°] Fittoa Region,[🇳] [📍] Northern Territories,[🇸] [📍] South Territories,[✨] Magic Circle,[✨] Magic Spell,[✨] Mixed Magic,[✨] Silent Spellcasting,[✨] Truncated Spellcasting,[🌐︎] Human World,[🎭] Adventurer,[🎭] God Rank,[🎭] Magician,[👤] Ars Greyrat,[👤] Cliff Grimoire,[👤] Elinalise Dragonroad,[👤] Orsted,[👤] Rudeus Greyrat,[👤] Sylphiette Greyrat,[👤] Zanoba Shirone,[👹] Goblin,[👹] Icefall Treant,[💠] Mana [💠],[📖] Battle Aura,[📖] Curse,[📖] Demon Eye,[📖] Language,[🔮] Earth Magic,[🔮] Fire Magic,[🔮] Water Magic,[🔮] Wind Magic,[🔰²] Intermediate,[🔰³] Advanced,[🔰⁴] Saint,[🔰⁵] King,[🖧] Ranoa Magic Academy,[🖧] Rude Mercenary Company,[🗺] Demon Continent [🗺],[🗺] Millis Continent [🗺],[🧬] Beast Race,[🧬] Demon Race,[🧬] Elf Race,[🧬] Halfling Race,[🧬] Human Race,[🪄] Lithograph Stone,[🪄] Magic Tower,[🪄] Magic Wand,[🪄] Stone Cannon Gatling Gun,═══════[Classes]═══════,═══════[Magic]═══════,═══════[Monster]═══════,═══════[Race]═══════,═══════[Timeline]═══════,═══════[Warfare]═══════,═══════[World Map]═══════ | 4.78 |
| 27 | 1 | 16,801 | 0 | cold | 504 | $0.00235 | $0.00235 | [☰] World Setting [☰],[☰] Writing Style [☰],═══════[Setting]═══════,⚠️⛔READ THIS⛔⚠️,[›] [°] Asura Kingdom,[›] [°] Kingdom of Rano,[›] [°] Sharia,[›] [°] Shirone Kingdom,[›] [📜] 1,000 years ago,[›] [📜] 10,000 - 8,000 years ago,[›] [📜] 20,000 - 10,000 years ago,[›] [📜] 4,200 - 1,000 years ago,[›] [📜] 4,200 years ago,[›] [📜] 5,000 years ago,[›] [📜] 5,500 years ago,[›] [📜] 6,000 years ago,[›] [📜] 7,000 years ago,[›] [🔮] Magic Type,[›] [🔰] Magic Rank,[›] [🧬] Doldia Race,[›] [🧬] Ogre Race,[«»] Monster Rank [«»],[»] World History [«],[•] [✨] Barrier Magic,[•] [✨] Healing Magic,[•] [✨] Inherent Magic,[•] [✨] Summoning Magic,[•] [✨] Teleportation Magic,[°] Citadel of Roa,[°] Fittoa Region,[🇳] [📍] Northern Territories,[🇸] [📍] South Territories,[✨] Magic Circle,[✨] Magic Spell,[✨] Mixed Magic,[✨] Silent Spellcasting,[✨] Truncated Spellcasting,[🎭] Adventurer,[🎭] God Rank,[🎭] Healer,[🎭] Knight,[🎭] Lower Class Knight,[🎭] Magician,[👤] Ars Greyrat,[👤] Cliff Grimoire,[👤] Elinalise Dragonroad,[👤] Eris Greyrat,[👤] Orsted,[👤] Paul Greyrat,[👤] Rudeus Greyrat,[👤] Sylphiette Greyrat,[👤] Zanoba Shirone,[👹] Icefall Treant,[💠] Mana [💠],[📖] Battle Aura,[📖] Curse,[📖] Demon Eye,[📖] Language,[📖] Miko,[🔮] Earth Magic,[🔮] Fire Magic,[🔮] Water Magic,[🔮] Wind Magic,[🔰³] Advanced,[🔰⁴] Saint,[🔰⁵] King,[🔰⁷] God,[🖧] Milis Religion,[🖧] Ranoa Magic Academy,[🖧] Rude Mercenary Company,[🖧] Seven Knights of Asura,[🗺] Demon Continent [🗺],[🗺] Millis Continent [🗺],[🧬] Beast Race,[🧬] Demon Race,[🧬] Elf Race,[🧬] Halfling Race,[🪄] Lithograph Stone,[🪄] Magic Sword,[🪄] Magic Tower,[🪄] Magic Wand,[🪄] Stone Cannon Gatling Gun,═══════[Classes]═══════,═══════[God]═══════,═══════[Magic]═══════,═══════[Monster]═══════,═══════[Race]═══════,═══════[Timeline]═══════,═══════[Warfare]═══════,═══════[World Map]═══════,═══════[World]═══════ | 4.32 |
| 29 | 1 | 17,022 | 0 | cold | 418 | $0.00234 | $0.00234 | [☰] World Setting [☰],[☰] Writing Style [☰],═══════[Setting]═══════,⚠️⛔READ THIS⛔⚠️,[›] [°] Asura Kingdom,[›] [°] Kingdom of Rano,[›] [°] Sharia,[›] [°] Shirone Kingdom,[›] [📜] 1,000 years ago,[›] [📜] 20,000 - 10,000 years ago,[›] [📜] 4,200 - 1,000 years ago,[›] [📜] 4,200 years ago,[›] [📜] 5,000 years ago,[›] [📜] 5,500 years ago,[›] [📜] 6,000 years ago,[›] [📜] 7,000 years ago,[›] [🔮] Magic Type,[›] [🔰] Magic Rank,[›] [🧬] Doldia Race,[›] [🧬] Ogre Race,[«»] Monster Rank [«»],[»] World History [«],[•] [✨] Barrier Magic,[•] [✨] Healing Magic,[•] [✨] Inherent Magic,[•] [✨] Summoning Magic,[•] [✨] Teleportation Magic,[°] Citadel of Roa,[°] Fittoa Region,[🇳] [📍] Northern Territories,[🇸] [📍] South Territories,[✨] Magic Circle,[✨] Magic Spell,[✨] Mixed Magic,[✨] Silent Spellcasting,[✨] Truncated Spellcasting,[🎭] Adventurer,[🎭] God Rank,[🎭] Healer,[🎭] Knight,[🎭] Lower Class Knight,[🎭] Magician,[🎭] Scout,[🎭] Tank,[🎭] Thief,[🎭] Warrior,[👤] Ars Greyrat,[👤] Cliff Grimoire,[👤] Elinalise Dragonroad,[👤] Eris Greyrat,[👤] Orsted,[👤] Paul Greyrat,[👤] Rudeus Greyrat,[👤] Sylphiette Greyrat,[👤] Zanoba Shirone,[👹] Icefall Treant,[💠] Mana [💠],[📖] Battle Aura,[📖] Curse,[📖] Demon Eye,[📖] Language,[📖] Miko,[🔮] Earth Magic,[🔮] Fire Magic,[🔮] Water Magic,[🔮] Wind Magic,[🔰³] Advanced,[🔰⁴] Saint,[🔰⁵] King,[🔰⁷] God,[🖧] Milis Religion,[🖧] Ranoa Magic Academy,[🖧] Rude Mercenary Company,[🖧] Seven Knights of Asura,[🗺] Begaritt Continent [🗺],[🗺] Central Continent [🗺],[🗺] Divine Continent [🗺],[🗺] Millis Continent [🗺],[🧬] Beast Race,[🧬] Demon Race,[🧬] Elf Race,[🧬] Halfling Race,[🧬] Human Race,[🪄] Lithograph Stone,[🪄] Magic Sword,[🪄] Magic Tower,[🪄] Magic Wand,[🪄] Stone Cannon Gatling Gun,═══════[Classes]═══════,═══════[God]═══════,═══════[Magic]═══════,═══════[Monster]═══════,═══════[Organization]═══════,═══════[Race]═══════,═══════[Timeline]═══════,═══════[Warfare]═══════,═══════[World Map]═══════,═══════[World]═══════ | 4.06 |
| 31 | 1 | 15,612 | 0 | cold | 458 | $0.00218 | $0.00218 | [☰] World Setting [☰],[☰] Writing Style [☰],═══════[Setting]═══════,⚠️⛔READ THIS⛔⚠️,[›] [°] Asura Kingdom,[›] [°] Kingdom of Rano,[›] [°] Sharia,[›] [📜] 1,000 years ago,[›] [📜] 20,000 - 10,000 years ago,[›] [📜] 4,200 - 1,000 years ago,[›] [📜] 4,200 years ago,[›] [📜] 5,000 years ago,[›] [📜] 5,500 years ago,[›] [📜] 6,000 years ago,[›] [📜] 7,000 years ago,[›] [🔰] Magic Rank,[›] [🧬] Ogre Race,[«»] Monster Rank [«»],[»] World History [«],[•] [✨] Barrier Magic,[•] [✨] Healing Magic,[•] [✨] Inherent Magic,[•] [✨] Teleportation Magic,[°] Citadel of Roa,[°] Duchy of Neris,[°] Fittoa Region,[🇳] [📍] Northern Territories,[🇸] [📍] South Territories,[🇼] [📍] West Territories,[✨] Magic Circle,[✨] Magic Spell,[✨] Mixed Magic,[✨] Silent Spellcasting,[✨] Truncated Spellcasting,[🎭] Adventurer,[🎭] God Rank,[🎭] Scout,[🎭] Tank,[🎭] Thief,[🎭] Warrior,[👤] Ariel Anemoi Asura,[👤] Ars Greyrat,[👤] Elinalise Dragonroad,[👤] Eris Greyrat,[👤] Paul Greyrat,[👤] Rudeus Greyrat,[👤] Sylphiette Greyrat,[👤] Zanoba Shirone,[👹] Icefall Treant,[💠] Mana [💠],[📖] Battle Aura,[📖] Curse,[📖] Language,[🔮] Earth Magic,[🔮] Fire Magic,[🔮] Water Magic,[🔮] Wind Magic,[🔰²] Intermediate,[🔰³] Advanced,[🔰⁵] King,[🔰⁷] God,[🖧] Milis Religion,[🖧] Ranoa Magic Academy,[🖧] Rude Mercenary Company,[🗺] Begaritt Continent [🗺],[🗺] Central Continent [🗺],[🗺] Divine Continent [🗺],[🗺] Millis Continent [🗺],[🧬] Beast Race,[🧬] Demon Race,[🧬] Elf Race,[🧬] Human Race,[🪄] Lithograph Stone,[🪄] Magic Sword,[🪄] Magic Tower,[🪄] Magic Wand,═══════[Classes]═══════,═══════[God]═══════,═══════[Magic]═══════,═══════[Monster]═══════,═══════[Organization]═══════,═══════[Race]═══════,═══════[Timeline]═══════,═══════[Warfare]═══════,═══════[World Map]═══════,═══════[World]═══════ | 4.19 |
| 33 | 1 | 15,450 | 0 | cold | 529 | $0.00220 | $0.00220 | [☰] World Setting [☰],[☰] Writing Style [☰],═══════[Setting]═══════,⚠️⛔READ THIS⛔⚠️,[›] [°] Asura Kingdom,[›] [°] Kingdom of Rano,[›] [°] Sharia,[›] [📜] 1,000 years ago,[›] [📜] 10,000 - 8,000 years ago,[›] [📜] 20,000 - 10,000 years ago,[›] [📜] 4,200 - 1,000 years ago,[›] [📜] 4,200 years ago,[›] [📜] 5,000 years ago,[›] [📜] 5,500 years ago,[›] [📜] 6,000 years ago,[›] [📜] 7,000 years ago,[›] [🔰] Magic Rank,[›] [🧬] Ogre Race,[«»] Monster Rank [«»],[»] World History [«],[•] [✨] Barrier Magic,[•] [✨] Healing Magic,[•] [✨] Inherent Magic,[•] [✨] Teleportation Magic,[°] Citadel of Roa,[°] Duchy of Neris,[°] Fittoa Region,[🇳] [📍] Northern Territories,[🇸] [📍] South Territories,[🇼] [📍] West Territories,[✨] Magic Circle,[✨] Magic Spell,[✨] Mixed Magic,[✨] Silent Spellcasting,[✨] Truncated Spellcasting,[🎭] Adventurer,[🎭] God Rank,[🎭] Healer,[🎭] Tank,[👤] Ariel Anemoi Asura,[👤] Ars Greyrat,[👤] Elinalise Dragonroad,[👤] Eris Greyrat,[👤] Paul Greyrat,[👤] Rudeus Greyrat,[👤] Sylphiette Greyrat,[👹] Icefall Treant,[💠] Mana [💠],[📖] Battle Aura,[📖] Curse,[📖] Language,[🔮] Earth Magic,[🔮] Fire Magic,[🔮] Water Magic,[🔮] Wind Magic,[🔰¹] Beginner,[🔰²] Intermediate,[🔰³] Advanced,[🔰⁵] King,[🔰⁷] God,[🖧] Milis Religion,[🖧] Ranoa Magic Academy,[🗺] Begaritt Continent [🗺],[🗺] Central Continent [🗺],[🗺] Demon Continent [🗺],[🗺] Millis Continent [🗺],[🧬] Beast Race,[🧬] Demon Race,[🧬] Elf Race,[🧬] Human Race,[🪄] Lithograph Stone,[🪄] Magic Tower,[🪄] Magic Wand,═══════[Classes]═══════,═══════[God]═══════,═══════[Magic]═══════,═══════[Monster]═══════,═══════[Organization]═══════,═══════[Race]═══════,═══════[Timeline]═══════,═══════[Warfare]═══════,═══════[World Map]═══════,═══════[World]═══════ | 5.32 |
| 35 | 1 | 14,828 | 0 | cold | 423 | $0.00206 | $0.00206 | [☰] World Setting [☰],[☰] Writing Style [☰],═══════[Setting]═══════,⚠️⛔READ THIS⛔⚠️,[›] [°] Asura Kingdom,[›] [°] Kingdom of Rano,[›] [°] Sharia,[›] [📜] 1,000 years ago,[›] [📜] 10,000 - 8,000 years ago,[›] [📜] 20,000 - 10,000 years ago,[›] [📜] 4,200 - 1,000 years ago,[›] [📜] 4,200 years ago,[›] [📜] 5,000 years ago,[›] [📜] 5,500 years ago,[›] [📜] 6,000 years ago,[›] [📜] 7,000 years ago,[›] [🔰] Magic Rank,[›] [🧬] Ogre Race,[«»] Monster Rank [«»],[»] World History [«],[•] [✨] Barrier Magic,[•] [✨] Healing Magic,[•] [✨] Inherent Magic,[•] [✨] Summoning Magic,[•] [✨] Teleportation Magic,[°] Citadel of Roa,[°] Duchy of Neris,[°] Fittoa Region,[🇳] [📍] Northern Territories,[🇸] [📍] South Territories,[🇼] [📍] West Territories,[✨] Magic Circle,[✨] Magic Spell,[✨] Mixed Magic,[✨] Silent Spellcasting,[✨] Truncated Spellcasting,[🎭] Adventurer,[🎭] Healer,[🎭] Magician,[🎭] Scout,[🎭] Thief,[👤] Ariel Anemoi Asura,[👤] Ars Greyrat,[👤] Elinalise Dragonroad,[👤] Eris Greyrat,[👤] Rudeus Greyrat,[👤] Sylphiette Greyrat,[👹] Great Tarantula,[👹] Ice Claw Tiger,[👹] Icefall Treant,[👹] Mustard Treant,[👹] Succubus,[👹] Twin Death Scorpion,[💠] Mana [💠],[📖] Battle Aura,[📖] Curse,[📖] Language,[🔮] Earth Magic,[🔮] Fire Magic,[🔮] Water Magic,[🔮] Wind Magic,[🔰¹] Beginner,[🔰²] Intermediate,[🔰³] Advanced,[🔰⁵] King,[🖧] Dragon Kings Knight Order,[🖧] Milis Religion,[🖧] Ranoa Magic Academy,[🗺] Begaritt Continent [🗺],[🗺] Central Continent [🗺],[🗺] Demon Continent [🗺],[🗺] Millis Continent [🗺],[🧬] Beast Race,[🧬] Demon Race,[🧬] Dragon Race,[🧬] Elf Race,[🧬] Human Race,[🪄] Lithograph Stone,[🪄] Magic Tower,═══════[Classes]═══════,═══════[Magic]═══════,═══════[Monster]═══════,═══════[Race]═══════,═══════[Timeline]═══════,═══════[Warfare]═══════,═══════[World Map]═══════ | 4.14 |
| 37 | 1 | 14,519 | 0 | cold | 419 | $0.00202 | $0.00202 | [☰] World Setting [☰],[☰] Writing Style [☰],═══════[Setting]═══════,⚠️⛔READ THIS⛔⚠️,[›] [°] Asura Kingdom,[›] [°] Kingdom of Rano,[›] [°] Sharia,[›] [📜] 1,000 years ago,[›] [📜] 10,000 - 8,000 years ago,[›] [📜] 20,000 - 10,000 years ago,[›] [📜] 4,200 - 1,000 years ago,[›] [📜] 4,200 years ago,[›] [📜] 5,000 years ago,[›] [📜] 5,500 years ago,[›] [📜] 6,000 years ago,[›] [📜] 7,000 years ago,[›] [🔰] Magic Rank,[›] [🧬] Ogre Race,[«»] Monster Rank [«»],[»] World History [«],[•] [✨] Barrier Magic,[•] [✨] Healing Magic,[•] [✨] Inherent Magic,[•] [✨] Summoning Magic,[°] Citadel of Roa,[°] Fittoa Region,[🇳] [📍] Northern Territories,[🇸] [📍] South Territories,[✨] Magic Spell,[✨] Mixed Magic,[✨] Silent Spellcasting,[✨] Truncated Spellcasting,[🎭] Adventurer,[🎭] Healer,[🎭] Magician,[🎭] Scout,[🎭] Thief,[👤] Ariel Anemoi Asura,[👤] Ars Greyrat,[👤] Elinalise Dragonroad,[👤] Rudeus Greyrat,[👤] Sylphiette Greyrat,[👹] Great Tarantula,[👹] Ice Claw Tiger,[👹] Icefall Treant,[👹] Mustard Treant,[👹] Succubus,[👹] Twin Death Scorpion,[💠] Mana [💠],[📖] Battle Aura,[📖] Curse,[📖] Language,[🔮] Earth Magic,[🔮] Fire Magic,[🔮] Water Magic,[🔮] Wind Magic,[🔰²] Intermediate,[🔰³] Advanced,[🔰⁵] King,[🖧] Dragon Kings Knight Order,[🖧] Milis Religion,[🖧] Ranoa Magic Academy,[🖧] Rude Mercenary Company,[🗺] Begaritt Continent [🗺],[🗺] Central Continent [🗺],[🗺] Demon Continent [🗺],[🗺] Millis Continent [🗺],[🧬] Beast Race,[🧬] Demon Race,[🧬] Dragon Race,[🧬] Dwarf Race,[🧬] Elf Race,[🪄] Lithograph Stone,[🪄] Magic Wand,═══════[Classes]═══════,═══════[Magic]═══════,═══════[Monster]═══════,═══════[Race]═══════,═══════[Timeline]═══════,═══════[Warfare]═══════,═══════[World Map]═══════,═══════[World]═══════ | 4.33 |

</details>

<details><summary>DeepLore, its AI cache kept through the scenes in order, a new reply each (T47), scene by scene</summary>

| Scene | Calls | Prompt tokens | Read from the cache | What the cache held | Answer tokens | Bill (formula) | Bill (OpenRouter) | Entries its keywords passed | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 1 | 15,592 | 15,589 | whole prompt | 521 | $0.00042 | $0.00042 | [☰] World Setting [☰],[☰] Writing Style [☰],═══════[Setting]═══════,⚠️⛔READ THIS⛔⚠️,[›] [°] Asura Kingdom,[›] [°] Kingdom of Rano,[›] [📜] 1,000 years ago,[›] [📜] 10,000 - 8,000 years ago,[›] [📜] 20,000 - 10,000 years ago,[›] [📜] 4,200 - 1,000 years ago,[›] [📜] 4,200 years ago,[›] [📜] 5,000 years ago,[›] [📜] 5,500 years ago,[›] [📜] 6,000 years ago,[›] [📜] 7,000 years ago,[›] [🔰] Magic Rank,[›] [🧬] Ogre Race,[»] World History [«],[•] [✨] Barrier Magic,[•] [✨] Healing Magic,[•] [✨] Inherent Magic,[•] [✨] Summoning Magic,[•] [✨] Teleportation Magic,[°] Buena Village,[°] Citadel of Roa,[°] Fittoa Region,[🇳] [📍] Northern Territories,[🇸] [📍] South Territories,[🇼] [📍] West Territories,[✨] Magic Circle,[✨] Magic Spell,[✨] Mixed Magic,[✨] Silent Spellcasting,[🎭] God Rank,[🎭] Magician,[🎭] Thief,[👤] Ariel Anemoi Asura,[👤] Ars Greyrat,[👤] Eris Greyrat,[👤] Orsted,[👤] Paul Greyrat,[👤] Rudeus Greyrat,[👤] Sylphiette Greyrat,[👤] Zenith Greyrat,[👹] Icefall Treant,[💠] Mana [💠],[📖] Battle Aura,[📖] Language,[📖] Seven Great Powers,[🔮] Earth Magic,[🔮] Fire Magic,[🔮] Water Magic,[🔮] Wind Magic,[🔰³] Advanced,[🔰⁵] King,[🔰⁷] God,[🖧] Dragon Kings Knight Order,[🖧] ORSTED Corporation,[🖧] Ranoa Magic Academy,[🖧] Rude Mercenary Company,[🗺] Begaritt Continent [🗺],[🗺] Central Continent [🗺],[🗺] Demon Continent [🗺],[🗺] Millis Continent [🗺],[🧬] Beast Race,[🧬] Demon Race,[🧬] Dragon Race,[🧬] Elf Race,[🪄] Lithograph Stone,[🪄] Magic Tower,[🪄] Magic Wand,[𖤓] Dragon God,═══════[Classes]═══════,═══════[God]═══════,═══════[Magic]═══════,═══════[Organization]═══════,═══════[Race]═══════,═══════[Timeline]═══════,═══════[Warfare]═══════,═══════[World Map]═══════ | 5.48 |
| 13 | 1 | 18,929 | 18,926 | whole prompt | 368 | $0.00037 | $0.00037 | [☰] World Setting [☰],[☰] Writing Style [☰],═══════[Setting]═══════,⚠️⛔READ THIS⛔⚠️,[›] [°] Asura Kingdom,[›] [°] King Dragon Realm,[›] [°] Kingdom of Rano,[›] [°] Sharia,[›] [°] Shirone Kingdom,[›] [📜] 1,000 years ago,[›] [📜] 10,000 - 8,000 years ago,[›] [📜] 20,000 - 10,000 years ago,[›] [📜] 4,200 - 1,000 years ago,[›] [📜] 4,200 years ago,[›] [📜] 5,000 years ago,[›] [📜] 5,500 years ago,[›] [📜] 500 years ago,[›] [📜] 6,000 years ago,[›] [📜] 7,000 years ago,[›] [🔰] Magic Rank,[›] [🧬] Ogre Race,[›] [🪖] Laplace War,[«»] Monster Rank [«»],[»] World History [«],[•] [✨] Barrier Magic,[•] [✨] Healing Magic,[•] [✨] Inherent Magic,[•] [✨] Summoning Magic,[•] [✨] Teleportation Magic,[°] Buena Village,[°] Citadel of Roa,[°] Fittoa Region,[🇳] [📍] Northern Territories,[🇸] [📍] South Territories,[🇼] [📍] West Territories,[✨] Magic Circle,[✨] Magic Spell,[✨] Mixed Magic,[✨] Silent Spellcasting,[✨] Truncated Spellcasting,[🎭] God Rank,[🎭] Magician,[🎭] Thief,[👤] Aisha Greyrat,[👤] Ariel Anemoi Asura,[👤] Ars Greyrat,[👤] Eris Greyrat,[👤] Laplace,[👤] Lilia Greyrat,[👤] Nanahoshi Shizuka,[👤] Orsted,[👤] Paul Greyrat,[👤] Roxy Migurdia Greyrat,[👤] Rudeus Greyrat,[👤] Sylphiette Greyrat,[👤] Zanoba Shirone,[👤] Zenith Greyrat,[👹] Icefall Treant,[👹] Wraith,[💠] Mana [💠],[📖] Battle Aura,[📖] Curse,[📖] Fate,[📖] Language,[📖] Seven Great Powers,[📜] Antiquity,[🔮] Earth Magic,[🔮] Fire Magic,[🔮] Water Magic,[🔮] Wind Magic,[🔰¹] Beginner,[🔰²] Intermediate,[🔰⁴] Saint,[🔰⁵] King,[🔰⁷] God,[🖧] Dragon Kings Knight Order,[🖧] ORSTED Corporation,[🖧] Ranoa Magic Academy,[🖧] Rude Mercenary Company,[🗺] Begaritt Continent [🗺],[🗺] Central Continent [🗺],[🗺] Demon Continent [🗺],[🗺] Millis Continent [🗺],[🧬] Beast Race,[🧬] Demon Race,[🧬] Dragon Race,[🧬] Elf Race,[🧬] Human Race,[🪄] Lithograph Stone,[🪄] Magic Sword,[🪄] Magic Tower,[🪄] Magic Wand,[𖤓] Dragon God,═══════[Classes]═══════,═══════[God]═══════,═══════[Magic]═══════,═══════[Monster]═══════,═══════[Organization]═══════,═══════[Race]═══════,═══════[Swordsmanship]═══════,═══════[Timeline]═══════,═══════[Warfare]═══════,═══════[World Map]═══════,═══════[World]═══════ | 3.59 |
| 15 | 1 | 19,382 | 19,379 | whole prompt | 437 | $0.00041 | $0.00041 | [☰] World Setting [☰],[☰] Writing Style [☰],═══════[Setting]═══════,⚠️⛔READ THIS⛔⚠️,[›] [°] Asura Kingdom,[›] [°] King Dragon Realm,[›] [°] Kingdom of Rano,[›] [°] Sharia,[›] [°] Shirone Kingdom,[›] [📜] 1,000 years ago,[›] [📜] 10,000 - 8,000 years ago,[›] [📜] 20,000 - 10,000 years ago,[›] [📜] 4,200 - 1,000 years ago,[›] [📜] 4,200 years ago,[›] [📜] 5,000 years ago,[›] [📜] 5,500 years ago,[›] [📜] 500 years ago,[›] [📜] 6,000 years ago,[›] [📜] 7,000 years ago,[›] [🔮] Magic Type,[›] [🔰] Magic Rank,[›] [🧬] Ogre Race,[›] [🪖] Laplace War,[«»] Monster Rank [«»],[»] World History [«],[•] [✨] Barrier Magic,[•] [✨] Healing Magic,[•] [✨] Inherent Magic,[•] [✨] Summoning Magic,[•] [✨] Teleportation Magic,[°] Buena Village,[°] Citadel of Roa,[°] Fittoa Region,[🇳] [📍] Northern Territories,[🇸] [📍] South Territories,[🇼] [📍] West Territories,[✨] Magic Circle,[✨] Magic Spell,[✨] Silent Spellcasting,[✨] Truncated Spellcasting,[🎭] Adventurer,[🎭] God Rank,[🎭] Slave,[🎭] Tank,[🎭] Thief,[👤] Aisha Greyrat,[👤] Ariel Anemoi Asura,[👤] Ars Greyrat,[👤] Eris Greyrat,[👤] Laplace,[👤] Lilia Greyrat,[👤] Nanahoshi Shizuka,[👤] Orsted,[👤] Paul Greyrat,[👤] Roxy Migurdia Greyrat,[👤] Rudeus Greyrat,[👤] Sylphiette Greyrat,[👤] Zanoba Shirone,[👤] Zenith Greyrat,[👹] Icefall Treant,[👹] Wraith,[💠] Mana [💠],[📖] Battle Aura,[📖] Curse,[📖] Fate,[📖] Language,[📖] Miko,[📖] Seven Great Powers,[📜] Antiquity,[🔮] Earth Magic,[🔮] Water Magic,[🔮] Wind Magic,[🔰¹] Beginner,[🔰²] Intermediate,[🔰⁴] Saint,[🔰⁵] King,[🔰⁶] Emperor,[🔰⁷] God,[🖧] Dragon Kings Knight Order,[🖧] Milis Religion,[🖧] ORSTED Corporation,[🖧] Ranoa Magic Academy,[🖧] Rude Mercenary Company,[🗺] Begaritt Continent [🗺],[🗺] Central Continent [🗺],[🗺] Demon Continent [🗺],[🗺] Divine Continent [🗺],[🗺] Millis Continent [🗺],[🧬] Beast Race,[🧬] Demon Race,[🧬] Dragon Race,[🧬] Elf Race,[🧬] Human Race,[🪄] Lithograph Stone,[🪄] Magic Sword,[🪄] Magic Tower,[🪄] Magic Wand,[𖤓] Dragon God,═══════[Classes]═══════,═══════[God]═══════,═══════[Magic]═══════,═══════[Monster]═══════,═══════[Organization]═══════,═══════[Race]═══════,═══════[Swordsmanship]═══════,═══════[Timeline]═══════,═══════[Warfare]═══════,═══════[World Map]═══════,═══════[World]═══════ | 4.37 |
| 17 | 1 | 14,657 | 14,654 | whole prompt | 531 | $0.00041 | $0.00041 | [☰] World Setting [☰],[☰] Writing Style [☰],═══════[Setting]═══════,⚠️⛔READ THIS⛔⚠️,[›] [°] Asura Kingdom,[›] [°] Kingdom of Rano,[›] [°] Sharia,[›] [°] Shirone Kingdom,[›] [📜] 1,000 years ago,[›] [📜] 10,000 - 8,000 years ago,[›] [📜] 20,000 - 10,000 years ago,[›] [📜] 4,200 - 1,000 years ago,[›] [📜] 4,200 years ago,[›] [📜] 5,000 years ago,[›] [📜] 5,500 years ago,[›] [📜] 6,000 years ago,[›] [📜] 7,000 years ago,[›] [🔮] Magic Type,[›] [🔰] Magic Rank,[›] [🧬] Ogre Race,[«»] Monster Rank [«»],[»] World History [«],[•] [✨] Barrier Magic,[•] [✨] Healing Magic,[•] [✨] Inherent Magic,[•] [✨] Summoning Magic,[•] [✨] Teleportation Magic,[°] Buena Village,[°] Citadel of Roa,[°] Fittoa Region,[🇳] [📍] Northern Territories,[🇸] [📍] South Territories,[✨] Magic Circle,[✨] Magic Spell,[✨] Silent Spellcasting,[🎭] Adventurer,[🎭] God Rank,[🎭] Slave,[🎭] Tank,[👤] Ars Greyrat,[👤] Eris Greyrat,[👤] Orsted,[👤] Roxy Migurdia Greyrat,[👤] Rudeus Greyrat,[👤] Zanoba Shirone,[👹] Icefall Treant,[👹] Wraith,[💠] Mana [💠],[📖] Battle Aura,[📖] Language,[📖] Miko,[🔮] Earth Magic,[🔮] Fire Magic,[🔮] Water Magic,[🔮] Wind Magic,[🔰¹] Beginner,[🔰²] Intermediate,[🔰⁵] King,[🔰⁶] Emperor,[🔰⁷] God,[🖧] ORSTED Corporation,[🖧] Ranoa Magic Academy,[🖧] Rude Mercenary Company,[🗺] Central Continent [🗺],[🗺] Divine Continent [🗺],[🧬] Beast Race,[🧬] Dwarf Race,[🧬] Elf Race,[🧬] Human Race,[🪄] Lithograph Stone,[🪄] Magic Tower,═══════[Classes]═══════,═══════[God]═══════,═══════[Magic Tools/Magic Items]═══════,═══════[Magic]═══════,═══════[Monster]═══════,═══════[Race]═══════,═══════[Timeline]═══════,═══════[Warfare]═══════,═══════[World Map]═══════,═══════[World]═══════ | 4.94 |
| 19 | 1 | 14,851 | 14,848 | whole prompt | 759 | $0.00053 | $0.00053 | [☰] World Setting [☰],[☰] Writing Style [☰],═══════[Setting]═══════,⚠️⛔READ THIS⛔⚠️,[›] [°] Asura Kingdom,[›] [°] Kingdom of Rano,[›] [°] Sharia,[›] [°] Shirone Kingdom,[›] [📜] 1,000 years ago,[›] [📜] 10,000 - 8,000 years ago,[›] [📜] 20,000 - 10,000 years ago,[›] [📜] 4,200 - 1,000 years ago,[›] [📜] 4,200 years ago,[›] [📜] 5,000 years ago,[›] [📜] 5,500 years ago,[›] [📜] 6,000 years ago,[›] [📜] 7,000 years ago,[›] [🔮] Magic Type,[›] [🔰] Magic Rank,[›] [🧬] Migurd Race,[›] [🧬] Ogre Race,[«»] Monster Rank [«»],[»] World History [«],[•] [✨] Barrier Magic,[•] [✨] Healing Magic,[•] [✨] Inherent Magic,[•] [✨] Summoning Magic,[°] Citadel of Roa,[°] Fittoa Region,[🇳] [📍] Northern Territories,[🇸] [📍] South Territories,[✨] Magic Circle,[✨] Magic Spell,[✨] Mixed Magic,[✨] Silent Spellcasting,[✨] Truncated Spellcasting,[🎭] Adventurer,[🎭] God Rank,[🎭] Magician,[🎭] Slave,[👤] Ars Greyrat,[👤] Elinalise Dragonroad,[👤] Roxy Migurdia Greyrat,[👤] Rudeus Greyrat,[👤] Zanoba Shirone,[👹] Icefall Treant,[👹] Wraith,[💠] Mana [💠],[📖] Battle Aura,[📖] Curse,[📖] Language,[📖] Seven Great Powers,[🔮] Earth Magic,[🔮] Fire Magic,[🔮] Water Magic,[🔮] Wind Magic,[🔰¹] Beginner,[🔰³] Advanced,[🔰⁴] Saint,[🔰⁵] King,[🔰⁶] Emperor,[🔰⁷] God,[🖧] Ranoa Magic Academy,[🗺] Central Continent [🗺],[🧬] Beast Race,[🧬] Demon Race,[🧬] Dwarf Race,[🧬] Elf Race,[🪄] Lithograph Stone,[🪄] Magic Sword,[🪄] Magic Tower,═══════[Classes]═══════,═══════[God]═══════,═══════[Magic Tools/Magic Items]═══════,═══════[Magic]═══════,═══════[Monster]═══════,═══════[Organization]═══════,═══════[Race]═══════,═══════[Timeline]═══════,═══════[Warfare]═══════,═══════[World Map]═══════ | 6.69 |
| 21 | 1 | 18,362 | 18,359 | whole prompt | 430 | $0.00040 | $0.00040 | [☰] World Setting [☰],[☰] Writing Style [☰],═══════[Setting]═══════,⚠️⛔READ THIS⛔⚠️,[›] [°] Asura Kingdom,[›] [°] Kingdom of Rano,[›] [°] Sharia,[›] [°] Shirone Kingdom,[›] [📜] 1,000 years ago,[›] [📜] 10,000 - 8,000 years ago,[›] [📜] 20,000 - 10,000 years ago,[›] [📜] 4,200 - 1,000 years ago,[›] [📜] 4,200 years ago,[›] [📜] 5,000 years ago,[›] [📜] 5,500 years ago,[›] [📜] 6,000 years ago,[›] [📜] 7,000 years ago,[›] [🔮] Magic Type,[›] [🔰] Magic Rank,[›] [🧬] Doldia Race,[›] [🧬] Migurd Race,[›] [🧬] Ogre Race,[«»] Monster Rank [«»],[»] World History [«],[•] [✨] Barrier Magic,[•] [✨] Healing Magic,[•] [✨] Inherent Magic,[•] [✨] Summoning Magic,[°] Buena Village,[°] Citadel of Roa,[°] Fittoa Region,[🇳] [📍] Northern Territories,[🇸] [📍] South Territories,[✨] Magic Circle,[✨] Magic Spell,[✨] Mixed Magic,[✨] Silent Spellcasting,[✨] Truncated Spellcasting,[🎭] Adventurer,[🎭] God Rank,[🎭] Healer,[🎭] Magician,[🎭] Slave,[🎭] Thief,[👤] Ariel Anemoi Asura,[👤] Ars Greyrat,[👤] Cliff Grimoire,[👤] Elinalise Dragonroad,[👤] Eris Greyrat,[👤] Orsted,[👤] Roxy Migurdia Greyrat,[👤] Rudeus Greyrat,[👤] Sylphiette Greyrat,[👤] Zanoba Shirone,[👹] Icefall Treant,[💠] Mana [💠],[📖] Battle Aura,[📖] Curse,[📖] Fate,[📖] Language,[📖] Seven Great Powers,[🔮] Earth Magic,[🔮] Fire Magic,[🔮] Water Magic,[🔮] Wind Magic,[🔰¹] Beginner,[🔰²] Intermediate,[🔰³] Advanced,[🔰⁴] Saint,[🔰⁵] King,[🔰⁶] Emperor,[🔰⁷] God,[🖧] Milis Religion,[🖧] Ranoa Magic Academy,[🖧] Rude Mercenary Company,[🗺] Central Continent [🗺],[🗺] Millis Continent [🗺],[🧬] Beast Race,[🧬] Demon Race,[🧬] Dwarf Race,[🧬] Elf Race,[🧬] Halfling Race,[🧬] Human Race,[🪄] Lithograph Stone,[🪄] Magic Sword,[🪄] Magic Tower,═══════[Classes]═══════,═══════[God]═══════,═══════[Magic Tools/Magic Items]═══════,═══════[Magic]═══════,═══════[Monster]═══════,═══════[Organization]═══════,═══════[Race]═══════,═══════[Timeline]═══════,═══════[Warfare]═══════,═══════[World Map]═══════,═══════[World]═══════ | 4.14 |
| 23 | 1 | 17,204 | 17,201 | whole prompt | 629 | $0.00049 | $0.00049 | [☰] World Setting [☰],[☰] Writing Style [☰],═══════[Setting]═══════,⚠️⛔READ THIS⛔⚠️,[›] [°] Asura Kingdom,[›] [°] Kingdom of Rano,[›] [°] Sharia,[›] [📜] 1,000 years ago,[›] [📜] 10,000 - 8,000 years ago,[›] [📜] 20,000 - 10,000 years ago,[›] [📜] 4,200 - 1,000 years ago,[›] [📜] 4,200 years ago,[›] [📜] 5,000 years ago,[›] [📜] 5,500 years ago,[›] [📜] 6,000 years ago,[›] [📜] 7,000 years ago,[›] [🔰] Magic Rank,[›] [🧬] Doldia Race,[›] [🧬] Ogre Race,[«»] Monster Rank [«»],[»] World History [«],[•] [✨] Barrier Magic,[•] [✨] Healing Magic,[•] [✨] Summoning Magic,[°] Buena Village,[°] Citadel of Roa,[°] Fittoa Region,[🇳] [📍] Northern Territories,[🇸] [📍] South Territories,[✨] Magic Spell,[✨] Mixed Magic,[✨] Silent Spellcasting,[🌐︎] Human World,[🎭] Adventurer,[🎭] God Rank,[🎭] Healer,[🎭] Magician,[🎭] Thief,[👤] Ariel Anemoi Asura,[👤] Ars Greyrat,[👤] Cliff Grimoire,[👤] Elinalise Dragonroad,[👤] Eris Greyrat,[👤] Orsted,[👤] Roxy Migurdia Greyrat,[👤] Rudeus Greyrat,[👤] Sylphiette Greyrat,[👤] Zanoba Shirone,[👹] Goblin,[👹] Icefall Treant,[💠] Mana [💠],[📖] Battle Aura,[📖] Demon Eye,[📖] Fate,[📖] Language,[📖] Seven Great Powers,[🔮] Earth Magic,[🔮] Fire Magic,[🔮] Water Magic,[🔮] Wind Magic,[🔰¹] Beginner,[🔰²] Intermediate,[🔰³] Advanced,[🔰⁴] Saint,[🔰⁵] King,[🔰⁶] Emperor,[🔰⁷] God,[🖧] Milis Religion,[🖧] Ranoa Magic Academy,[🖧] Rude Mercenary Company,[🗺] Central Continent [🗺],[🗺] Demon Continent [🗺],[🗺] Millis Continent [🗺],[🧬] Beast Race,[🧬] Demon Race,[🧬] Dwarf Race,[🧬] Elf Race,[🧬] Halfling Race,[🧬] Human Race,[🪄] Lithograph Stone,[🪄] Magic Tower,[🪄] Magic Wand,[🪄] Stone Cannon Gatling Gun,═══════[Classes]═══════,═══════[God]═══════,═══════[Magic]═══════,═══════[Monster]═══════,═══════[Organization]═══════,═══════[Race]═══════,═══════[Timeline]═══════,═══════[Warfare]═══════,═══════[World Map]═══════,═══════[World]═══════ | 5.36 |
| 25 | 1 | 14,766 | 14,763 | whole prompt | 490 | $0.00039 | $0.00039 | [☰] World Setting [☰],[☰] Writing Style [☰],═══════[Setting]═══════,⚠️⛔READ THIS⛔⚠️,[›] [°] Asura Kingdom,[›] [°] Kingdom of Rano,[›] [°] Sharia,[›] [°] Shirone Kingdom,[›] [📜] 1,000 years ago,[›] [📜] 10,000 - 8,000 years ago,[›] [📜] 20,000 - 10,000 years ago,[›] [📜] 4,200 - 1,000 years ago,[›] [📜] 4,200 years ago,[›] [📜] 5,000 years ago,[›] [📜] 5,500 years ago,[›] [📜] 6,000 years ago,[›] [📜] 7,000 years ago,[›] [🔰] Magic Rank,[›] [🧬] Ogre Race,[«»] Monster Rank [«»],[»] World History [«],[•] [✨] Barrier Magic,[•] [✨] Healing Magic,[•] [✨] Inherent Magic,[•] [✨] Summoning Magic,[°] Citadel of Roa,[°] Fittoa Region,[🇳] [📍] Northern Territories,[🇸] [📍] South Territories,[✨] Magic Circle,[✨] Magic Spell,[✨] Mixed Magic,[✨] Silent Spellcasting,[✨] Truncated Spellcasting,[🌐︎] Human World,[🎭] Adventurer,[🎭] God Rank,[🎭] Magician,[👤] Ars Greyrat,[👤] Cliff Grimoire,[👤] Elinalise Dragonroad,[👤] Orsted,[👤] Rudeus Greyrat,[👤] Sylphiette Greyrat,[👤] Zanoba Shirone,[👹] Goblin,[👹] Icefall Treant,[💠] Mana [💠],[📖] Battle Aura,[📖] Curse,[📖] Demon Eye,[📖] Language,[🔮] Earth Magic,[🔮] Fire Magic,[🔮] Water Magic,[🔮] Wind Magic,[🔰²] Intermediate,[🔰³] Advanced,[🔰⁴] Saint,[🔰⁵] King,[🖧] Ranoa Magic Academy,[🖧] Rude Mercenary Company,[🗺] Demon Continent [🗺],[🗺] Millis Continent [🗺],[🧬] Beast Race,[🧬] Demon Race,[🧬] Elf Race,[🧬] Halfling Race,[🧬] Human Race,[🪄] Lithograph Stone,[🪄] Magic Tower,[🪄] Magic Wand,[🪄] Stone Cannon Gatling Gun,═══════[Classes]═══════,═══════[Magic]═══════,═══════[Monster]═══════,═══════[Race]═══════,═══════[Timeline]═══════,═══════[Warfare]═══════,═══════[World Map]═══════ | 4.99 |
| 27 | 1 | 16,801 | 16,798 | whole prompt | 522 | $0.00043 | $0.00043 | [☰] World Setting [☰],[☰] Writing Style [☰],═══════[Setting]═══════,⚠️⛔READ THIS⛔⚠️,[›] [°] Asura Kingdom,[›] [°] Kingdom of Rano,[›] [°] Sharia,[›] [°] Shirone Kingdom,[›] [📜] 1,000 years ago,[›] [📜] 10,000 - 8,000 years ago,[›] [📜] 20,000 - 10,000 years ago,[›] [📜] 4,200 - 1,000 years ago,[›] [📜] 4,200 years ago,[›] [📜] 5,000 years ago,[›] [📜] 5,500 years ago,[›] [📜] 6,000 years ago,[›] [📜] 7,000 years ago,[›] [🔮] Magic Type,[›] [🔰] Magic Rank,[›] [🧬] Doldia Race,[›] [🧬] Ogre Race,[«»] Monster Rank [«»],[»] World History [«],[•] [✨] Barrier Magic,[•] [✨] Healing Magic,[•] [✨] Inherent Magic,[•] [✨] Summoning Magic,[•] [✨] Teleportation Magic,[°] Citadel of Roa,[°] Fittoa Region,[🇳] [📍] Northern Territories,[🇸] [📍] South Territories,[✨] Magic Circle,[✨] Magic Spell,[✨] Mixed Magic,[✨] Silent Spellcasting,[✨] Truncated Spellcasting,[🎭] Adventurer,[🎭] God Rank,[🎭] Healer,[🎭] Knight,[🎭] Lower Class Knight,[🎭] Magician,[👤] Ars Greyrat,[👤] Cliff Grimoire,[👤] Elinalise Dragonroad,[👤] Eris Greyrat,[👤] Orsted,[👤] Paul Greyrat,[👤] Rudeus Greyrat,[👤] Sylphiette Greyrat,[👤] Zanoba Shirone,[👹] Icefall Treant,[💠] Mana [💠],[📖] Battle Aura,[📖] Curse,[📖] Demon Eye,[📖] Language,[📖] Miko,[🔮] Earth Magic,[🔮] Fire Magic,[🔮] Water Magic,[🔮] Wind Magic,[🔰³] Advanced,[🔰⁴] Saint,[🔰⁵] King,[🔰⁷] God,[🖧] Milis Religion,[🖧] Ranoa Magic Academy,[🖧] Rude Mercenary Company,[🖧] Seven Knights of Asura,[🗺] Demon Continent [🗺],[🗺] Millis Continent [🗺],[🧬] Beast Race,[🧬] Demon Race,[🧬] Elf Race,[🧬] Halfling Race,[🪄] Lithograph Stone,[🪄] Magic Sword,[🪄] Magic Tower,[🪄] Magic Wand,[🪄] Stone Cannon Gatling Gun,═══════[Classes]═══════,═══════[God]═══════,═══════[Magic]═══════,═══════[Monster]═══════,═══════[Race]═══════,═══════[Timeline]═══════,═══════[Warfare]═══════,═══════[World Map]═══════,═══════[World]═══════ | 4.58 |
| 29 | 1 | 17,022 | 17,019 | whole prompt | 417 | $0.00038 | $0.00038 | [☰] World Setting [☰],[☰] Writing Style [☰],═══════[Setting]═══════,⚠️⛔READ THIS⛔⚠️,[›] [°] Asura Kingdom,[›] [°] Kingdom of Rano,[›] [°] Sharia,[›] [°] Shirone Kingdom,[›] [📜] 1,000 years ago,[›] [📜] 20,000 - 10,000 years ago,[›] [📜] 4,200 - 1,000 years ago,[›] [📜] 4,200 years ago,[›] [📜] 5,000 years ago,[›] [📜] 5,500 years ago,[›] [📜] 6,000 years ago,[›] [📜] 7,000 years ago,[›] [🔮] Magic Type,[›] [🔰] Magic Rank,[›] [🧬] Doldia Race,[›] [🧬] Ogre Race,[«»] Monster Rank [«»],[»] World History [«],[•] [✨] Barrier Magic,[•] [✨] Healing Magic,[•] [✨] Inherent Magic,[•] [✨] Summoning Magic,[•] [✨] Teleportation Magic,[°] Citadel of Roa,[°] Fittoa Region,[🇳] [📍] Northern Territories,[🇸] [📍] South Territories,[✨] Magic Circle,[✨] Magic Spell,[✨] Mixed Magic,[✨] Silent Spellcasting,[✨] Truncated Spellcasting,[🎭] Adventurer,[🎭] God Rank,[🎭] Healer,[🎭] Knight,[🎭] Lower Class Knight,[🎭] Magician,[🎭] Scout,[🎭] Tank,[🎭] Thief,[🎭] Warrior,[👤] Ars Greyrat,[👤] Cliff Grimoire,[👤] Elinalise Dragonroad,[👤] Eris Greyrat,[👤] Orsted,[👤] Paul Greyrat,[👤] Rudeus Greyrat,[👤] Sylphiette Greyrat,[👤] Zanoba Shirone,[👹] Icefall Treant,[💠] Mana [💠],[📖] Battle Aura,[📖] Curse,[📖] Demon Eye,[📖] Language,[📖] Miko,[🔮] Earth Magic,[🔮] Fire Magic,[🔮] Water Magic,[🔮] Wind Magic,[🔰³] Advanced,[🔰⁴] Saint,[🔰⁵] King,[🔰⁷] God,[🖧] Milis Religion,[🖧] Ranoa Magic Academy,[🖧] Rude Mercenary Company,[🖧] Seven Knights of Asura,[🗺] Begaritt Continent [🗺],[🗺] Central Continent [🗺],[🗺] Divine Continent [🗺],[🗺] Millis Continent [🗺],[🧬] Beast Race,[🧬] Demon Race,[🧬] Elf Race,[🧬] Halfling Race,[🧬] Human Race,[🪄] Lithograph Stone,[🪄] Magic Sword,[🪄] Magic Tower,[🪄] Magic Wand,[🪄] Stone Cannon Gatling Gun,═══════[Classes]═══════,═══════[God]═══════,═══════[Magic]═══════,═══════[Monster]═══════,═══════[Organization]═══════,═══════[Race]═══════,═══════[Timeline]═══════,═══════[Warfare]═══════,═══════[World Map]═══════,═══════[World]═══════ | 4.26 |
| 31 | 1 | 15,612 | 15,609 | whole prompt | 556 | $0.00043 | $0.00043 | [☰] World Setting [☰],[☰] Writing Style [☰],═══════[Setting]═══════,⚠️⛔READ THIS⛔⚠️,[›] [°] Asura Kingdom,[›] [°] Kingdom of Rano,[›] [°] Sharia,[›] [📜] 1,000 years ago,[›] [📜] 20,000 - 10,000 years ago,[›] [📜] 4,200 - 1,000 years ago,[›] [📜] 4,200 years ago,[›] [📜] 5,000 years ago,[›] [📜] 5,500 years ago,[›] [📜] 6,000 years ago,[›] [📜] 7,000 years ago,[›] [🔰] Magic Rank,[›] [🧬] Ogre Race,[«»] Monster Rank [«»],[»] World History [«],[•] [✨] Barrier Magic,[•] [✨] Healing Magic,[•] [✨] Inherent Magic,[•] [✨] Teleportation Magic,[°] Citadel of Roa,[°] Duchy of Neris,[°] Fittoa Region,[🇳] [📍] Northern Territories,[🇸] [📍] South Territories,[🇼] [📍] West Territories,[✨] Magic Circle,[✨] Magic Spell,[✨] Mixed Magic,[✨] Silent Spellcasting,[✨] Truncated Spellcasting,[🎭] Adventurer,[🎭] God Rank,[🎭] Scout,[🎭] Tank,[🎭] Thief,[🎭] Warrior,[👤] Ariel Anemoi Asura,[👤] Ars Greyrat,[👤] Elinalise Dragonroad,[👤] Eris Greyrat,[👤] Paul Greyrat,[👤] Rudeus Greyrat,[👤] Sylphiette Greyrat,[👤] Zanoba Shirone,[👹] Icefall Treant,[💠] Mana [💠],[📖] Battle Aura,[📖] Curse,[📖] Language,[🔮] Earth Magic,[🔮] Fire Magic,[🔮] Water Magic,[🔮] Wind Magic,[🔰²] Intermediate,[🔰³] Advanced,[🔰⁵] King,[🔰⁷] God,[🖧] Milis Religion,[🖧] Ranoa Magic Academy,[🖧] Rude Mercenary Company,[🗺] Begaritt Continent [🗺],[🗺] Central Continent [🗺],[🗺] Divine Continent [🗺],[🗺] Millis Continent [🗺],[🧬] Beast Race,[🧬] Demon Race,[🧬] Elf Race,[🧬] Human Race,[🪄] Lithograph Stone,[🪄] Magic Sword,[🪄] Magic Tower,[🪄] Magic Wand,═══════[Classes]═══════,═══════[God]═══════,═══════[Magic]═══════,═══════[Monster]═══════,═══════[Organization]═══════,═══════[Race]═══════,═══════[Timeline]═══════,═══════[Warfare]═══════,═══════[World Map]═══════,═══════[World]═══════ | 5.02 |
| 33 | 1 | 15,450 | 15,447 | whole prompt | 444 | $0.00038 | $0.00038 | [☰] World Setting [☰],[☰] Writing Style [☰],═══════[Setting]═══════,⚠️⛔READ THIS⛔⚠️,[›] [°] Asura Kingdom,[›] [°] Kingdom of Rano,[›] [°] Sharia,[›] [📜] 1,000 years ago,[›] [📜] 10,000 - 8,000 years ago,[›] [📜] 20,000 - 10,000 years ago,[›] [📜] 4,200 - 1,000 years ago,[›] [📜] 4,200 years ago,[›] [📜] 5,000 years ago,[›] [📜] 5,500 years ago,[›] [📜] 6,000 years ago,[›] [📜] 7,000 years ago,[›] [🔰] Magic Rank,[›] [🧬] Ogre Race,[«»] Monster Rank [«»],[»] World History [«],[•] [✨] Barrier Magic,[•] [✨] Healing Magic,[•] [✨] Inherent Magic,[•] [✨] Teleportation Magic,[°] Citadel of Roa,[°] Duchy of Neris,[°] Fittoa Region,[🇳] [📍] Northern Territories,[🇸] [📍] South Territories,[🇼] [📍] West Territories,[✨] Magic Circle,[✨] Magic Spell,[✨] Mixed Magic,[✨] Silent Spellcasting,[✨] Truncated Spellcasting,[🎭] Adventurer,[🎭] God Rank,[🎭] Healer,[🎭] Tank,[👤] Ariel Anemoi Asura,[👤] Ars Greyrat,[👤] Elinalise Dragonroad,[👤] Eris Greyrat,[👤] Paul Greyrat,[👤] Rudeus Greyrat,[👤] Sylphiette Greyrat,[👹] Icefall Treant,[💠] Mana [💠],[📖] Battle Aura,[📖] Curse,[📖] Language,[🔮] Earth Magic,[🔮] Fire Magic,[🔮] Water Magic,[🔮] Wind Magic,[🔰¹] Beginner,[🔰²] Intermediate,[🔰³] Advanced,[🔰⁵] King,[🔰⁷] God,[🖧] Milis Religion,[🖧] Ranoa Magic Academy,[🗺] Begaritt Continent [🗺],[🗺] Central Continent [🗺],[🗺] Demon Continent [🗺],[🗺] Millis Continent [🗺],[🧬] Beast Race,[🧬] Demon Race,[🧬] Elf Race,[🧬] Human Race,[🪄] Lithograph Stone,[🪄] Magic Tower,[🪄] Magic Wand,═══════[Classes]═══════,═══════[God]═══════,═══════[Magic]═══════,═══════[Monster]═══════,═══════[Organization]═══════,═══════[Race]═══════,═══════[Timeline]═══════,═══════[Warfare]═══════,═══════[World Map]═══════,═══════[World]═══════ | 4.16 |
| 35 | 1 | 14,828 | 14,825 | whole prompt | 406 | $0.00035 | $0.00035 | [☰] World Setting [☰],[☰] Writing Style [☰],═══════[Setting]═══════,⚠️⛔READ THIS⛔⚠️,[›] [°] Asura Kingdom,[›] [°] Kingdom of Rano,[›] [°] Sharia,[›] [📜] 1,000 years ago,[›] [📜] 10,000 - 8,000 years ago,[›] [📜] 20,000 - 10,000 years ago,[›] [📜] 4,200 - 1,000 years ago,[›] [📜] 4,200 years ago,[›] [📜] 5,000 years ago,[›] [📜] 5,500 years ago,[›] [📜] 6,000 years ago,[›] [📜] 7,000 years ago,[›] [🔰] Magic Rank,[›] [🧬] Ogre Race,[«»] Monster Rank [«»],[»] World History [«],[•] [✨] Barrier Magic,[•] [✨] Healing Magic,[•] [✨] Inherent Magic,[•] [✨] Summoning Magic,[•] [✨] Teleportation Magic,[°] Citadel of Roa,[°] Duchy of Neris,[°] Fittoa Region,[🇳] [📍] Northern Territories,[🇸] [📍] South Territories,[🇼] [📍] West Territories,[✨] Magic Circle,[✨] Magic Spell,[✨] Mixed Magic,[✨] Silent Spellcasting,[✨] Truncated Spellcasting,[🎭] Adventurer,[🎭] Healer,[🎭] Magician,[🎭] Scout,[🎭] Thief,[👤] Ariel Anemoi Asura,[👤] Ars Greyrat,[👤] Elinalise Dragonroad,[👤] Eris Greyrat,[👤] Rudeus Greyrat,[👤] Sylphiette Greyrat,[👹] Great Tarantula,[👹] Ice Claw Tiger,[👹] Icefall Treant,[👹] Mustard Treant,[👹] Succubus,[👹] Twin Death Scorpion,[💠] Mana [💠],[📖] Battle Aura,[📖] Curse,[📖] Language,[🔮] Earth Magic,[🔮] Fire Magic,[🔮] Water Magic,[🔮] Wind Magic,[🔰¹] Beginner,[🔰²] Intermediate,[🔰³] Advanced,[🔰⁵] King,[🖧] Dragon Kings Knight Order,[🖧] Milis Religion,[🖧] Ranoa Magic Academy,[🗺] Begaritt Continent [🗺],[🗺] Central Continent [🗺],[🗺] Demon Continent [🗺],[🗺] Millis Continent [🗺],[🧬] Beast Race,[🧬] Demon Race,[🧬] Dragon Race,[🧬] Elf Race,[🧬] Human Race,[🪄] Lithograph Stone,[🪄] Magic Tower,═══════[Classes]═══════,═══════[Magic]═══════,═══════[Monster]═══════,═══════[Race]═══════,═══════[Timeline]═══════,═══════[Warfare]═══════,═══════[World Map]═══════ | 4.24 |
| 37 | 1 | 14,519 | 14,516 | whole prompt | 388 | $0.00034 | $0.00034 | [☰] World Setting [☰],[☰] Writing Style [☰],═══════[Setting]═══════,⚠️⛔READ THIS⛔⚠️,[›] [°] Asura Kingdom,[›] [°] Kingdom of Rano,[›] [°] Sharia,[›] [📜] 1,000 years ago,[›] [📜] 10,000 - 8,000 years ago,[›] [📜] 20,000 - 10,000 years ago,[›] [📜] 4,200 - 1,000 years ago,[›] [📜] 4,200 years ago,[›] [📜] 5,000 years ago,[›] [📜] 5,500 years ago,[›] [📜] 6,000 years ago,[›] [📜] 7,000 years ago,[›] [🔰] Magic Rank,[›] [🧬] Ogre Race,[«»] Monster Rank [«»],[»] World History [«],[•] [✨] Barrier Magic,[•] [✨] Healing Magic,[•] [✨] Inherent Magic,[•] [✨] Summoning Magic,[°] Citadel of Roa,[°] Fittoa Region,[🇳] [📍] Northern Territories,[🇸] [📍] South Territories,[✨] Magic Spell,[✨] Mixed Magic,[✨] Silent Spellcasting,[✨] Truncated Spellcasting,[🎭] Adventurer,[🎭] Healer,[🎭] Magician,[🎭] Scout,[🎭] Thief,[👤] Ariel Anemoi Asura,[👤] Ars Greyrat,[👤] Elinalise Dragonroad,[👤] Rudeus Greyrat,[👤] Sylphiette Greyrat,[👹] Great Tarantula,[👹] Ice Claw Tiger,[👹] Icefall Treant,[👹] Mustard Treant,[👹] Succubus,[👹] Twin Death Scorpion,[💠] Mana [💠],[📖] Battle Aura,[📖] Curse,[📖] Language,[🔮] Earth Magic,[🔮] Fire Magic,[🔮] Water Magic,[🔮] Wind Magic,[🔰²] Intermediate,[🔰³] Advanced,[🔰⁵] King,[🖧] Dragon Kings Knight Order,[🖧] Milis Religion,[🖧] Ranoa Magic Academy,[🖧] Rude Mercenary Company,[🗺] Begaritt Continent [🗺],[🗺] Central Continent [🗺],[🗺] Demon Continent [🗺],[🗺] Millis Continent [🗺],[🧬] Beast Race,[🧬] Demon Race,[🧬] Dragon Race,[🧬] Dwarf Race,[🧬] Elf Race,[🪄] Lithograph Stone,[🪄] Magic Wand,═══════[Classes]═══════,═══════[Magic]═══════,═══════[Monster]═══════,═══════[Race]═══════,═══════[Timeline]═══════,═══════[Warfare]═══════,═══════[World Map]═══════,═══════[World]═══════ | 4.10 |

</details>

<details><summary>DeepLore, the same, each scene swiped after its new reply (T47), scene by scene</summary>

| Scene | Calls | Prompt tokens | Read from the cache | What the cache held | Answer tokens | Bill (formula) | Bill (OpenRouter) | Entries its keywords passed | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 0 | 0 | 0 | no call | 0 | $0.00000 |  | [☰] World Setting [☰],[☰] Writing Style [☰],═══════[Setting]═══════,⚠️⛔READ THIS⛔⚠️,[›] [°] Asura Kingdom,[›] [°] Kingdom of Rano,[›] [📜] 1,000 years ago,[›] [📜] 10,000 - 8,000 years ago,[›] [📜] 20,000 - 10,000 years ago,[›] [📜] 4,200 - 1,000 years ago,[›] [📜] 4,200 years ago,[›] [📜] 5,000 years ago,[›] [📜] 5,500 years ago,[›] [📜] 6,000 years ago,[›] [📜] 7,000 years ago,[›] [🔰] Magic Rank,[›] [🧬] Ogre Race,[»] World History [«],[•] [✨] Barrier Magic,[•] [✨] Healing Magic,[•] [✨] Inherent Magic,[•] [✨] Summoning Magic,[•] [✨] Teleportation Magic,[°] Buena Village,[°] Citadel of Roa,[°] Fittoa Region,[🇳] [📍] Northern Territories,[🇸] [📍] South Territories,[🇼] [📍] West Territories,[✨] Magic Circle,[✨] Magic Spell,[✨] Mixed Magic,[✨] Silent Spellcasting,[🎭] God Rank,[🎭] Magician,[🎭] Thief,[👤] Ariel Anemoi Asura,[👤] Ars Greyrat,[👤] Eris Greyrat,[👤] Orsted,[👤] Paul Greyrat,[👤] Rudeus Greyrat,[👤] Sylphiette Greyrat,[👤] Zenith Greyrat,[👹] Icefall Treant,[💠] Mana [💠],[📖] Battle Aura,[📖] Language,[📖] Seven Great Powers,[🔮] Earth Magic,[🔮] Fire Magic,[🔮] Water Magic,[🔮] Wind Magic,[🔰³] Advanced,[🔰⁵] King,[🔰⁷] God,[🖧] Dragon Kings Knight Order,[🖧] ORSTED Corporation,[🖧] Ranoa Magic Academy,[🖧] Rude Mercenary Company,[🗺] Begaritt Continent [🗺],[🗺] Central Continent [🗺],[🗺] Demon Continent [🗺],[🗺] Millis Continent [🗺],[🧬] Beast Race,[🧬] Demon Race,[🧬] Dragon Race,[🧬] Elf Race,[🪄] Lithograph Stone,[🪄] Magic Tower,[🪄] Magic Wand,[𖤓] Dragon God,═══════[Classes]═══════,═══════[God]═══════,═══════[Magic]═══════,═══════[Organization]═══════,═══════[Race]═══════,═══════[Timeline]═══════,═══════[Warfare]═══════,═══════[World Map]═══════ | 0.03 |
| 13 | 0 | 0 | 0 | no call | 0 | $0.00000 |  | [☰] World Setting [☰],[☰] Writing Style [☰],═══════[Setting]═══════,⚠️⛔READ THIS⛔⚠️,[›] [°] Asura Kingdom,[›] [°] King Dragon Realm,[›] [°] Kingdom of Rano,[›] [°] Sharia,[›] [°] Shirone Kingdom,[›] [📜] 1,000 years ago,[›] [📜] 10,000 - 8,000 years ago,[›] [📜] 20,000 - 10,000 years ago,[›] [📜] 4,200 - 1,000 years ago,[›] [📜] 4,200 years ago,[›] [📜] 5,000 years ago,[›] [📜] 5,500 years ago,[›] [📜] 500 years ago,[›] [📜] 6,000 years ago,[›] [📜] 7,000 years ago,[›] [🔰] Magic Rank,[›] [🧬] Ogre Race,[›] [🪖] Laplace War,[«»] Monster Rank [«»],[»] World History [«],[•] [✨] Barrier Magic,[•] [✨] Healing Magic,[•] [✨] Inherent Magic,[•] [✨] Summoning Magic,[•] [✨] Teleportation Magic,[°] Buena Village,[°] Citadel of Roa,[°] Fittoa Region,[🇳] [📍] Northern Territories,[🇸] [📍] South Territories,[🇼] [📍] West Territories,[✨] Magic Circle,[✨] Magic Spell,[✨] Mixed Magic,[✨] Silent Spellcasting,[✨] Truncated Spellcasting,[🎭] God Rank,[🎭] Magician,[🎭] Thief,[👤] Aisha Greyrat,[👤] Ariel Anemoi Asura,[👤] Ars Greyrat,[👤] Eris Greyrat,[👤] Laplace,[👤] Lilia Greyrat,[👤] Nanahoshi Shizuka,[👤] Orsted,[👤] Paul Greyrat,[👤] Roxy Migurdia Greyrat,[👤] Rudeus Greyrat,[👤] Sylphiette Greyrat,[👤] Zanoba Shirone,[👤] Zenith Greyrat,[👹] Icefall Treant,[👹] Wraith,[💠] Mana [💠],[📖] Battle Aura,[📖] Curse,[📖] Fate,[📖] Language,[📖] Seven Great Powers,[📜] Antiquity,[🔮] Earth Magic,[🔮] Fire Magic,[🔮] Water Magic,[🔮] Wind Magic,[🔰¹] Beginner,[🔰²] Intermediate,[🔰⁴] Saint,[🔰⁵] King,[🔰⁷] God,[🖧] Dragon Kings Knight Order,[🖧] ORSTED Corporation,[🖧] Ranoa Magic Academy,[🖧] Rude Mercenary Company,[🗺] Begaritt Continent [🗺],[🗺] Central Continent [🗺],[🗺] Demon Continent [🗺],[🗺] Millis Continent [🗺],[🧬] Beast Race,[🧬] Demon Race,[🧬] Dragon Race,[🧬] Elf Race,[🧬] Human Race,[🪄] Lithograph Stone,[🪄] Magic Sword,[🪄] Magic Tower,[🪄] Magic Wand,[𖤓] Dragon God,═══════[Classes]═══════,═══════[God]═══════,═══════[Magic]═══════,═══════[Monster]═══════,═══════[Organization]═══════,═══════[Race]═══════,═══════[Swordsmanship]═══════,═══════[Timeline]═══════,═══════[Warfare]═══════,═══════[World Map]═══════,═══════[World]═══════ | 0.03 |
| 15 | 0 | 0 | 0 | no call | 0 | $0.00000 |  | [☰] World Setting [☰],[☰] Writing Style [☰],═══════[Setting]═══════,⚠️⛔READ THIS⛔⚠️,[›] [°] Asura Kingdom,[›] [°] King Dragon Realm,[›] [°] Kingdom of Rano,[›] [°] Sharia,[›] [°] Shirone Kingdom,[›] [📜] 1,000 years ago,[›] [📜] 10,000 - 8,000 years ago,[›] [📜] 20,000 - 10,000 years ago,[›] [📜] 4,200 - 1,000 years ago,[›] [📜] 4,200 years ago,[›] [📜] 5,000 years ago,[›] [📜] 5,500 years ago,[›] [📜] 500 years ago,[›] [📜] 6,000 years ago,[›] [📜] 7,000 years ago,[›] [🔮] Magic Type,[›] [🔰] Magic Rank,[›] [🧬] Ogre Race,[›] [🪖] Laplace War,[«»] Monster Rank [«»],[»] World History [«],[•] [✨] Barrier Magic,[•] [✨] Healing Magic,[•] [✨] Inherent Magic,[•] [✨] Summoning Magic,[•] [✨] Teleportation Magic,[°] Buena Village,[°] Citadel of Roa,[°] Fittoa Region,[🇳] [📍] Northern Territories,[🇸] [📍] South Territories,[🇼] [📍] West Territories,[✨] Magic Circle,[✨] Magic Spell,[✨] Silent Spellcasting,[✨] Truncated Spellcasting,[🎭] Adventurer,[🎭] God Rank,[🎭] Slave,[🎭] Tank,[🎭] Thief,[👤] Aisha Greyrat,[👤] Ariel Anemoi Asura,[👤] Ars Greyrat,[👤] Eris Greyrat,[👤] Laplace,[👤] Lilia Greyrat,[👤] Nanahoshi Shizuka,[👤] Orsted,[👤] Paul Greyrat,[👤] Roxy Migurdia Greyrat,[👤] Rudeus Greyrat,[👤] Sylphiette Greyrat,[👤] Zanoba Shirone,[👤] Zenith Greyrat,[👹] Icefall Treant,[👹] Wraith,[💠] Mana [💠],[📖] Battle Aura,[📖] Curse,[📖] Fate,[📖] Language,[📖] Miko,[📖] Seven Great Powers,[📜] Antiquity,[🔮] Earth Magic,[🔮] Water Magic,[🔮] Wind Magic,[🔰¹] Beginner,[🔰²] Intermediate,[🔰⁴] Saint,[🔰⁵] King,[🔰⁶] Emperor,[🔰⁷] God,[🖧] Dragon Kings Knight Order,[🖧] Milis Religion,[🖧] ORSTED Corporation,[🖧] Ranoa Magic Academy,[🖧] Rude Mercenary Company,[🗺] Begaritt Continent [🗺],[🗺] Central Continent [🗺],[🗺] Demon Continent [🗺],[🗺] Divine Continent [🗺],[🗺] Millis Continent [🗺],[🧬] Beast Race,[🧬] Demon Race,[🧬] Dragon Race,[🧬] Elf Race,[🧬] Human Race,[🪄] Lithograph Stone,[🪄] Magic Sword,[🪄] Magic Tower,[🪄] Magic Wand,[𖤓] Dragon God,═══════[Classes]═══════,═══════[God]═══════,═══════[Magic]═══════,═══════[Monster]═══════,═══════[Organization]═══════,═══════[Race]═══════,═══════[Swordsmanship]═══════,═══════[Timeline]═══════,═══════[Warfare]═══════,═══════[World Map]═══════,═══════[World]═══════ | 0.03 |
| 17 | 0 | 0 | 0 | no call | 0 | $0.00000 |  | [☰] World Setting [☰],[☰] Writing Style [☰],═══════[Setting]═══════,⚠️⛔READ THIS⛔⚠️,[›] [°] Asura Kingdom,[›] [°] Kingdom of Rano,[›] [°] Sharia,[›] [°] Shirone Kingdom,[›] [📜] 1,000 years ago,[›] [📜] 10,000 - 8,000 years ago,[›] [📜] 20,000 - 10,000 years ago,[›] [📜] 4,200 - 1,000 years ago,[›] [📜] 4,200 years ago,[›] [📜] 5,000 years ago,[›] [📜] 5,500 years ago,[›] [📜] 6,000 years ago,[›] [📜] 7,000 years ago,[›] [🔮] Magic Type,[›] [🔰] Magic Rank,[›] [🧬] Ogre Race,[«»] Monster Rank [«»],[»] World History [«],[•] [✨] Barrier Magic,[•] [✨] Healing Magic,[•] [✨] Inherent Magic,[•] [✨] Summoning Magic,[•] [✨] Teleportation Magic,[°] Buena Village,[°] Citadel of Roa,[°] Fittoa Region,[🇳] [📍] Northern Territories,[🇸] [📍] South Territories,[✨] Magic Circle,[✨] Magic Spell,[✨] Silent Spellcasting,[🎭] Adventurer,[🎭] God Rank,[🎭] Slave,[🎭] Tank,[👤] Ars Greyrat,[👤] Eris Greyrat,[👤] Orsted,[👤] Roxy Migurdia Greyrat,[👤] Rudeus Greyrat,[👤] Zanoba Shirone,[👹] Icefall Treant,[👹] Wraith,[💠] Mana [💠],[📖] Battle Aura,[📖] Language,[📖] Miko,[🔮] Earth Magic,[🔮] Fire Magic,[🔮] Water Magic,[🔮] Wind Magic,[🔰¹] Beginner,[🔰²] Intermediate,[🔰⁵] King,[🔰⁶] Emperor,[🔰⁷] God,[🖧] ORSTED Corporation,[🖧] Ranoa Magic Academy,[🖧] Rude Mercenary Company,[🗺] Central Continent [🗺],[🗺] Divine Continent [🗺],[🧬] Beast Race,[🧬] Dwarf Race,[🧬] Elf Race,[🧬] Human Race,[🪄] Lithograph Stone,[🪄] Magic Tower,═══════[Classes]═══════,═══════[God]═══════,═══════[Magic Tools/Magic Items]═══════,═══════[Magic]═══════,═══════[Monster]═══════,═══════[Race]═══════,═══════[Timeline]═══════,═══════[Warfare]═══════,═══════[World Map]═══════,═══════[World]═══════ | 0.02 |
| 19 | 0 | 0 | 0 | no call | 0 | $0.00000 |  | [☰] World Setting [☰],[☰] Writing Style [☰],═══════[Setting]═══════,⚠️⛔READ THIS⛔⚠️,[›] [°] Asura Kingdom,[›] [°] Kingdom of Rano,[›] [°] Sharia,[›] [°] Shirone Kingdom,[›] [📜] 1,000 years ago,[›] [📜] 10,000 - 8,000 years ago,[›] [📜] 20,000 - 10,000 years ago,[›] [📜] 4,200 - 1,000 years ago,[›] [📜] 4,200 years ago,[›] [📜] 5,000 years ago,[›] [📜] 5,500 years ago,[›] [📜] 6,000 years ago,[›] [📜] 7,000 years ago,[›] [🔮] Magic Type,[›] [🔰] Magic Rank,[›] [🧬] Migurd Race,[›] [🧬] Ogre Race,[«»] Monster Rank [«»],[»] World History [«],[•] [✨] Barrier Magic,[•] [✨] Healing Magic,[•] [✨] Inherent Magic,[•] [✨] Summoning Magic,[°] Citadel of Roa,[°] Fittoa Region,[🇳] [📍] Northern Territories,[🇸] [📍] South Territories,[✨] Magic Circle,[✨] Magic Spell,[✨] Mixed Magic,[✨] Silent Spellcasting,[✨] Truncated Spellcasting,[🎭] Adventurer,[🎭] God Rank,[🎭] Magician,[🎭] Slave,[👤] Ars Greyrat,[👤] Elinalise Dragonroad,[👤] Roxy Migurdia Greyrat,[👤] Rudeus Greyrat,[👤] Zanoba Shirone,[👹] Icefall Treant,[👹] Wraith,[💠] Mana [💠],[📖] Battle Aura,[📖] Curse,[📖] Language,[📖] Seven Great Powers,[🔮] Earth Magic,[🔮] Fire Magic,[🔮] Water Magic,[🔮] Wind Magic,[🔰¹] Beginner,[🔰³] Advanced,[🔰⁴] Saint,[🔰⁵] King,[🔰⁶] Emperor,[🔰⁷] God,[🖧] Ranoa Magic Academy,[🗺] Central Continent [🗺],[🧬] Beast Race,[🧬] Demon Race,[🧬] Dwarf Race,[🧬] Elf Race,[🪄] Lithograph Stone,[🪄] Magic Sword,[🪄] Magic Tower,═══════[Classes]═══════,═══════[God]═══════,═══════[Magic Tools/Magic Items]═══════,═══════[Magic]═══════,═══════[Monster]═══════,═══════[Organization]═══════,═══════[Race]═══════,═══════[Timeline]═══════,═══════[Warfare]═══════,═══════[World Map]═══════ | 0.03 |
| 21 | 0 | 0 | 0 | no call | 0 | $0.00000 |  | [☰] World Setting [☰],[☰] Writing Style [☰],═══════[Setting]═══════,⚠️⛔READ THIS⛔⚠️,[›] [°] Asura Kingdom,[›] [°] Kingdom of Rano,[›] [°] Sharia,[›] [°] Shirone Kingdom,[›] [📜] 1,000 years ago,[›] [📜] 10,000 - 8,000 years ago,[›] [📜] 20,000 - 10,000 years ago,[›] [📜] 4,200 - 1,000 years ago,[›] [📜] 4,200 years ago,[›] [📜] 5,000 years ago,[›] [📜] 5,500 years ago,[›] [📜] 6,000 years ago,[›] [📜] 7,000 years ago,[›] [🔮] Magic Type,[›] [🔰] Magic Rank,[›] [🧬] Doldia Race,[›] [🧬] Migurd Race,[›] [🧬] Ogre Race,[«»] Monster Rank [«»],[»] World History [«],[•] [✨] Barrier Magic,[•] [✨] Healing Magic,[•] [✨] Inherent Magic,[•] [✨] Summoning Magic,[°] Buena Village,[°] Citadel of Roa,[°] Fittoa Region,[🇳] [📍] Northern Territories,[🇸] [📍] South Territories,[✨] Magic Circle,[✨] Magic Spell,[✨] Mixed Magic,[✨] Silent Spellcasting,[✨] Truncated Spellcasting,[🎭] Adventurer,[🎭] God Rank,[🎭] Healer,[🎭] Magician,[🎭] Slave,[🎭] Thief,[👤] Ariel Anemoi Asura,[👤] Ars Greyrat,[👤] Cliff Grimoire,[👤] Elinalise Dragonroad,[👤] Eris Greyrat,[👤] Orsted,[👤] Roxy Migurdia Greyrat,[👤] Rudeus Greyrat,[👤] Sylphiette Greyrat,[👤] Zanoba Shirone,[👹] Icefall Treant,[💠] Mana [💠],[📖] Battle Aura,[📖] Curse,[📖] Fate,[📖] Language,[📖] Seven Great Powers,[🔮] Earth Magic,[🔮] Fire Magic,[🔮] Water Magic,[🔮] Wind Magic,[🔰¹] Beginner,[🔰²] Intermediate,[🔰³] Advanced,[🔰⁴] Saint,[🔰⁵] King,[🔰⁶] Emperor,[🔰⁷] God,[🖧] Milis Religion,[🖧] Ranoa Magic Academy,[🖧] Rude Mercenary Company,[🗺] Central Continent [🗺],[🗺] Millis Continent [🗺],[🧬] Beast Race,[🧬] Demon Race,[🧬] Dwarf Race,[🧬] Elf Race,[🧬] Halfling Race,[🧬] Human Race,[🪄] Lithograph Stone,[🪄] Magic Sword,[🪄] Magic Tower,═══════[Classes]═══════,═══════[God]═══════,═══════[Magic Tools/Magic Items]═══════,═══════[Magic]═══════,═══════[Monster]═══════,═══════[Organization]═══════,═══════[Race]═══════,═══════[Timeline]═══════,═══════[Warfare]═══════,═══════[World Map]═══════,═══════[World]═══════ | 0.03 |
| 23 | 0 | 0 | 0 | no call | 0 | $0.00000 |  | [☰] World Setting [☰],[☰] Writing Style [☰],═══════[Setting]═══════,⚠️⛔READ THIS⛔⚠️,[›] [°] Asura Kingdom,[›] [°] Kingdom of Rano,[›] [°] Sharia,[›] [📜] 1,000 years ago,[›] [📜] 10,000 - 8,000 years ago,[›] [📜] 20,000 - 10,000 years ago,[›] [📜] 4,200 - 1,000 years ago,[›] [📜] 4,200 years ago,[›] [📜] 5,000 years ago,[›] [📜] 5,500 years ago,[›] [📜] 6,000 years ago,[›] [📜] 7,000 years ago,[›] [🔰] Magic Rank,[›] [🧬] Doldia Race,[›] [🧬] Ogre Race,[«»] Monster Rank [«»],[»] World History [«],[•] [✨] Barrier Magic,[•] [✨] Healing Magic,[•] [✨] Summoning Magic,[°] Buena Village,[°] Citadel of Roa,[°] Fittoa Region,[🇳] [📍] Northern Territories,[🇸] [📍] South Territories,[✨] Magic Spell,[✨] Mixed Magic,[✨] Silent Spellcasting,[🌐︎] Human World,[🎭] Adventurer,[🎭] God Rank,[🎭] Healer,[🎭] Magician,[🎭] Thief,[👤] Ariel Anemoi Asura,[👤] Ars Greyrat,[👤] Cliff Grimoire,[👤] Elinalise Dragonroad,[👤] Eris Greyrat,[👤] Orsted,[👤] Roxy Migurdia Greyrat,[👤] Rudeus Greyrat,[👤] Sylphiette Greyrat,[👤] Zanoba Shirone,[👹] Goblin,[👹] Icefall Treant,[💠] Mana [💠],[📖] Battle Aura,[📖] Demon Eye,[📖] Fate,[📖] Language,[📖] Seven Great Powers,[🔮] Earth Magic,[🔮] Fire Magic,[🔮] Water Magic,[🔮] Wind Magic,[🔰¹] Beginner,[🔰²] Intermediate,[🔰³] Advanced,[🔰⁴] Saint,[🔰⁵] King,[🔰⁶] Emperor,[🔰⁷] God,[🖧] Milis Religion,[🖧] Ranoa Magic Academy,[🖧] Rude Mercenary Company,[🗺] Central Continent [🗺],[🗺] Demon Continent [🗺],[🗺] Millis Continent [🗺],[🧬] Beast Race,[🧬] Demon Race,[🧬] Dwarf Race,[🧬] Elf Race,[🧬] Halfling Race,[🧬] Human Race,[🪄] Lithograph Stone,[🪄] Magic Tower,[🪄] Magic Wand,[🪄] Stone Cannon Gatling Gun,═══════[Classes]═══════,═══════[God]═══════,═══════[Magic]═══════,═══════[Monster]═══════,═══════[Organization]═══════,═══════[Race]═══════,═══════[Timeline]═══════,═══════[Warfare]═══════,═══════[World Map]═══════,═══════[World]═══════ | 0.03 |
| 25 | 0 | 0 | 0 | no call | 0 | $0.00000 |  | [☰] World Setting [☰],[☰] Writing Style [☰],═══════[Setting]═══════,⚠️⛔READ THIS⛔⚠️,[›] [°] Asura Kingdom,[›] [°] Kingdom of Rano,[›] [°] Sharia,[›] [°] Shirone Kingdom,[›] [📜] 1,000 years ago,[›] [📜] 10,000 - 8,000 years ago,[›] [📜] 20,000 - 10,000 years ago,[›] [📜] 4,200 - 1,000 years ago,[›] [📜] 4,200 years ago,[›] [📜] 5,000 years ago,[›] [📜] 5,500 years ago,[›] [📜] 6,000 years ago,[›] [📜] 7,000 years ago,[›] [🔰] Magic Rank,[›] [🧬] Ogre Race,[«»] Monster Rank [«»],[»] World History [«],[•] [✨] Barrier Magic,[•] [✨] Healing Magic,[•] [✨] Inherent Magic,[•] [✨] Summoning Magic,[°] Citadel of Roa,[°] Fittoa Region,[🇳] [📍] Northern Territories,[🇸] [📍] South Territories,[✨] Magic Circle,[✨] Magic Spell,[✨] Mixed Magic,[✨] Silent Spellcasting,[✨] Truncated Spellcasting,[🌐︎] Human World,[🎭] Adventurer,[🎭] God Rank,[🎭] Magician,[👤] Ars Greyrat,[👤] Cliff Grimoire,[👤] Elinalise Dragonroad,[👤] Orsted,[👤] Rudeus Greyrat,[👤] Sylphiette Greyrat,[👤] Zanoba Shirone,[👹] Goblin,[👹] Icefall Treant,[💠] Mana [💠],[📖] Battle Aura,[📖] Curse,[📖] Demon Eye,[📖] Language,[🔮] Earth Magic,[🔮] Fire Magic,[🔮] Water Magic,[🔮] Wind Magic,[🔰²] Intermediate,[🔰³] Advanced,[🔰⁴] Saint,[🔰⁵] King,[🖧] Ranoa Magic Academy,[🖧] Rude Mercenary Company,[🗺] Demon Continent [🗺],[🗺] Millis Continent [🗺],[🧬] Beast Race,[🧬] Demon Race,[🧬] Elf Race,[🧬] Halfling Race,[🧬] Human Race,[🪄] Lithograph Stone,[🪄] Magic Tower,[🪄] Magic Wand,[🪄] Stone Cannon Gatling Gun,═══════[Classes]═══════,═══════[Magic]═══════,═══════[Monster]═══════,═══════[Race]═══════,═══════[Timeline]═══════,═══════[Warfare]═══════,═══════[World Map]═══════ | 0.03 |
| 27 | 0 | 0 | 0 | no call | 0 | $0.00000 |  | [☰] World Setting [☰],[☰] Writing Style [☰],═══════[Setting]═══════,⚠️⛔READ THIS⛔⚠️,[›] [°] Asura Kingdom,[›] [°] Kingdom of Rano,[›] [°] Sharia,[›] [°] Shirone Kingdom,[›] [📜] 1,000 years ago,[›] [📜] 10,000 - 8,000 years ago,[›] [📜] 20,000 - 10,000 years ago,[›] [📜] 4,200 - 1,000 years ago,[›] [📜] 4,200 years ago,[›] [📜] 5,000 years ago,[›] [📜] 5,500 years ago,[›] [📜] 6,000 years ago,[›] [📜] 7,000 years ago,[›] [🔮] Magic Type,[›] [🔰] Magic Rank,[›] [🧬] Doldia Race,[›] [🧬] Ogre Race,[«»] Monster Rank [«»],[»] World History [«],[•] [✨] Barrier Magic,[•] [✨] Healing Magic,[•] [✨] Inherent Magic,[•] [✨] Summoning Magic,[•] [✨] Teleportation Magic,[°] Citadel of Roa,[°] Fittoa Region,[🇳] [📍] Northern Territories,[🇸] [📍] South Territories,[✨] Magic Circle,[✨] Magic Spell,[✨] Mixed Magic,[✨] Silent Spellcasting,[✨] Truncated Spellcasting,[🎭] Adventurer,[🎭] God Rank,[🎭] Healer,[🎭] Knight,[🎭] Lower Class Knight,[🎭] Magician,[👤] Ars Greyrat,[👤] Cliff Grimoire,[👤] Elinalise Dragonroad,[👤] Eris Greyrat,[👤] Orsted,[👤] Paul Greyrat,[👤] Rudeus Greyrat,[👤] Sylphiette Greyrat,[👤] Zanoba Shirone,[👹] Icefall Treant,[💠] Mana [💠],[📖] Battle Aura,[📖] Curse,[📖] Demon Eye,[📖] Language,[📖] Miko,[🔮] Earth Magic,[🔮] Fire Magic,[🔮] Water Magic,[🔮] Wind Magic,[🔰³] Advanced,[🔰⁴] Saint,[🔰⁵] King,[🔰⁷] God,[🖧] Milis Religion,[🖧] Ranoa Magic Academy,[🖧] Rude Mercenary Company,[🖧] Seven Knights of Asura,[🗺] Demon Continent [🗺],[🗺] Millis Continent [🗺],[🧬] Beast Race,[🧬] Demon Race,[🧬] Elf Race,[🧬] Halfling Race,[🪄] Lithograph Stone,[🪄] Magic Sword,[🪄] Magic Tower,[🪄] Magic Wand,[🪄] Stone Cannon Gatling Gun,═══════[Classes]═══════,═══════[God]═══════,═══════[Magic]═══════,═══════[Monster]═══════,═══════[Race]═══════,═══════[Timeline]═══════,═══════[Warfare]═══════,═══════[World Map]═══════,═══════[World]═══════ | 0.03 |
| 29 | 0 | 0 | 0 | no call | 0 | $0.00000 |  | [☰] World Setting [☰],[☰] Writing Style [☰],═══════[Setting]═══════,⚠️⛔READ THIS⛔⚠️,[›] [°] Asura Kingdom,[›] [°] Kingdom of Rano,[›] [°] Sharia,[›] [°] Shirone Kingdom,[›] [📜] 1,000 years ago,[›] [📜] 20,000 - 10,000 years ago,[›] [📜] 4,200 - 1,000 years ago,[›] [📜] 4,200 years ago,[›] [📜] 5,000 years ago,[›] [📜] 5,500 years ago,[›] [📜] 6,000 years ago,[›] [📜] 7,000 years ago,[›] [🔮] Magic Type,[›] [🔰] Magic Rank,[›] [🧬] Doldia Race,[›] [🧬] Ogre Race,[«»] Monster Rank [«»],[»] World History [«],[•] [✨] Barrier Magic,[•] [✨] Healing Magic,[•] [✨] Inherent Magic,[•] [✨] Summoning Magic,[•] [✨] Teleportation Magic,[°] Citadel of Roa,[°] Fittoa Region,[🇳] [📍] Northern Territories,[🇸] [📍] South Territories,[✨] Magic Circle,[✨] Magic Spell,[✨] Mixed Magic,[✨] Silent Spellcasting,[✨] Truncated Spellcasting,[🎭] Adventurer,[🎭] God Rank,[🎭] Healer,[🎭] Knight,[🎭] Lower Class Knight,[🎭] Magician,[🎭] Scout,[🎭] Tank,[🎭] Thief,[🎭] Warrior,[👤] Ars Greyrat,[👤] Cliff Grimoire,[👤] Elinalise Dragonroad,[👤] Eris Greyrat,[👤] Orsted,[👤] Paul Greyrat,[👤] Rudeus Greyrat,[👤] Sylphiette Greyrat,[👤] Zanoba Shirone,[👹] Icefall Treant,[💠] Mana [💠],[📖] Battle Aura,[📖] Curse,[📖] Demon Eye,[📖] Language,[📖] Miko,[🔮] Earth Magic,[🔮] Fire Magic,[🔮] Water Magic,[🔮] Wind Magic,[🔰³] Advanced,[🔰⁴] Saint,[🔰⁵] King,[🔰⁷] God,[🖧] Milis Religion,[🖧] Ranoa Magic Academy,[🖧] Rude Mercenary Company,[🖧] Seven Knights of Asura,[🗺] Begaritt Continent [🗺],[🗺] Central Continent [🗺],[🗺] Divine Continent [🗺],[🗺] Millis Continent [🗺],[🧬] Beast Race,[🧬] Demon Race,[🧬] Elf Race,[🧬] Halfling Race,[🧬] Human Race,[🪄] Lithograph Stone,[🪄] Magic Sword,[🪄] Magic Tower,[🪄] Magic Wand,[🪄] Stone Cannon Gatling Gun,═══════[Classes]═══════,═══════[God]═══════,═══════[Magic]═══════,═══════[Monster]═══════,═══════[Organization]═══════,═══════[Race]═══════,═══════[Timeline]═══════,═══════[Warfare]═══════,═══════[World Map]═══════,═══════[World]═══════ | 0.02 |
| 31 | 0 | 0 | 0 | no call | 0 | $0.00000 |  | [☰] World Setting [☰],[☰] Writing Style [☰],═══════[Setting]═══════,⚠️⛔READ THIS⛔⚠️,[›] [°] Asura Kingdom,[›] [°] Kingdom of Rano,[›] [°] Sharia,[›] [📜] 1,000 years ago,[›] [📜] 20,000 - 10,000 years ago,[›] [📜] 4,200 - 1,000 years ago,[›] [📜] 4,200 years ago,[›] [📜] 5,000 years ago,[›] [📜] 5,500 years ago,[›] [📜] 6,000 years ago,[›] [📜] 7,000 years ago,[›] [🔰] Magic Rank,[›] [🧬] Ogre Race,[«»] Monster Rank [«»],[»] World History [«],[•] [✨] Barrier Magic,[•] [✨] Healing Magic,[•] [✨] Inherent Magic,[•] [✨] Teleportation Magic,[°] Citadel of Roa,[°] Duchy of Neris,[°] Fittoa Region,[🇳] [📍] Northern Territories,[🇸] [📍] South Territories,[🇼] [📍] West Territories,[✨] Magic Circle,[✨] Magic Spell,[✨] Mixed Magic,[✨] Silent Spellcasting,[✨] Truncated Spellcasting,[🎭] Adventurer,[🎭] God Rank,[🎭] Scout,[🎭] Tank,[🎭] Thief,[🎭] Warrior,[👤] Ariel Anemoi Asura,[👤] Ars Greyrat,[👤] Elinalise Dragonroad,[👤] Eris Greyrat,[👤] Paul Greyrat,[👤] Rudeus Greyrat,[👤] Sylphiette Greyrat,[👤] Zanoba Shirone,[👹] Icefall Treant,[💠] Mana [💠],[📖] Battle Aura,[📖] Curse,[📖] Language,[🔮] Earth Magic,[🔮] Fire Magic,[🔮] Water Magic,[🔮] Wind Magic,[🔰²] Intermediate,[🔰³] Advanced,[🔰⁵] King,[🔰⁷] God,[🖧] Milis Religion,[🖧] Ranoa Magic Academy,[🖧] Rude Mercenary Company,[🗺] Begaritt Continent [🗺],[🗺] Central Continent [🗺],[🗺] Divine Continent [🗺],[🗺] Millis Continent [🗺],[🧬] Beast Race,[🧬] Demon Race,[🧬] Elf Race,[🧬] Human Race,[🪄] Lithograph Stone,[🪄] Magic Sword,[🪄] Magic Tower,[🪄] Magic Wand,═══════[Classes]═══════,═══════[God]═══════,═══════[Magic]═══════,═══════[Monster]═══════,═══════[Organization]═══════,═══════[Race]═══════,═══════[Timeline]═══════,═══════[Warfare]═══════,═══════[World Map]═══════,═══════[World]═══════ | 0.03 |
| 33 | 0 | 0 | 0 | no call | 0 | $0.00000 |  | [☰] World Setting [☰],[☰] Writing Style [☰],═══════[Setting]═══════,⚠️⛔READ THIS⛔⚠️,[›] [°] Asura Kingdom,[›] [°] Kingdom of Rano,[›] [°] Sharia,[›] [📜] 1,000 years ago,[›] [📜] 10,000 - 8,000 years ago,[›] [📜] 20,000 - 10,000 years ago,[›] [📜] 4,200 - 1,000 years ago,[›] [📜] 4,200 years ago,[›] [📜] 5,000 years ago,[›] [📜] 5,500 years ago,[›] [📜] 6,000 years ago,[›] [📜] 7,000 years ago,[›] [🔰] Magic Rank,[›] [🧬] Ogre Race,[«»] Monster Rank [«»],[»] World History [«],[•] [✨] Barrier Magic,[•] [✨] Healing Magic,[•] [✨] Inherent Magic,[•] [✨] Teleportation Magic,[°] Citadel of Roa,[°] Duchy of Neris,[°] Fittoa Region,[🇳] [📍] Northern Territories,[🇸] [📍] South Territories,[🇼] [📍] West Territories,[✨] Magic Circle,[✨] Magic Spell,[✨] Mixed Magic,[✨] Silent Spellcasting,[✨] Truncated Spellcasting,[🎭] Adventurer,[🎭] God Rank,[🎭] Healer,[🎭] Tank,[👤] Ariel Anemoi Asura,[👤] Ars Greyrat,[👤] Elinalise Dragonroad,[👤] Eris Greyrat,[👤] Paul Greyrat,[👤] Rudeus Greyrat,[👤] Sylphiette Greyrat,[👹] Icefall Treant,[💠] Mana [💠],[📖] Battle Aura,[📖] Curse,[📖] Language,[🔮] Earth Magic,[🔮] Fire Magic,[🔮] Water Magic,[🔮] Wind Magic,[🔰¹] Beginner,[🔰²] Intermediate,[🔰³] Advanced,[🔰⁵] King,[🔰⁷] God,[🖧] Milis Religion,[🖧] Ranoa Magic Academy,[🗺] Begaritt Continent [🗺],[🗺] Central Continent [🗺],[🗺] Demon Continent [🗺],[🗺] Millis Continent [🗺],[🧬] Beast Race,[🧬] Demon Race,[🧬] Elf Race,[🧬] Human Race,[🪄] Lithograph Stone,[🪄] Magic Tower,[🪄] Magic Wand,═══════[Classes]═══════,═══════[God]═══════,═══════[Magic]═══════,═══════[Monster]═══════,═══════[Organization]═══════,═══════[Race]═══════,═══════[Timeline]═══════,═══════[Warfare]═══════,═══════[World Map]═══════,═══════[World]═══════ | 0.03 |
| 35 | 0 | 0 | 0 | no call | 0 | $0.00000 |  | [☰] World Setting [☰],[☰] Writing Style [☰],═══════[Setting]═══════,⚠️⛔READ THIS⛔⚠️,[›] [°] Asura Kingdom,[›] [°] Kingdom of Rano,[›] [°] Sharia,[›] [📜] 1,000 years ago,[›] [📜] 10,000 - 8,000 years ago,[›] [📜] 20,000 - 10,000 years ago,[›] [📜] 4,200 - 1,000 years ago,[›] [📜] 4,200 years ago,[›] [📜] 5,000 years ago,[›] [📜] 5,500 years ago,[›] [📜] 6,000 years ago,[›] [📜] 7,000 years ago,[›] [🔰] Magic Rank,[›] [🧬] Ogre Race,[«»] Monster Rank [«»],[»] World History [«],[•] [✨] Barrier Magic,[•] [✨] Healing Magic,[•] [✨] Inherent Magic,[•] [✨] Summoning Magic,[•] [✨] Teleportation Magic,[°] Citadel of Roa,[°] Duchy of Neris,[°] Fittoa Region,[🇳] [📍] Northern Territories,[🇸] [📍] South Territories,[🇼] [📍] West Territories,[✨] Magic Circle,[✨] Magic Spell,[✨] Mixed Magic,[✨] Silent Spellcasting,[✨] Truncated Spellcasting,[🎭] Adventurer,[🎭] Healer,[🎭] Magician,[🎭] Scout,[🎭] Thief,[👤] Ariel Anemoi Asura,[👤] Ars Greyrat,[👤] Elinalise Dragonroad,[👤] Eris Greyrat,[👤] Rudeus Greyrat,[👤] Sylphiette Greyrat,[👹] Great Tarantula,[👹] Ice Claw Tiger,[👹] Icefall Treant,[👹] Mustard Treant,[👹] Succubus,[👹] Twin Death Scorpion,[💠] Mana [💠],[📖] Battle Aura,[📖] Curse,[📖] Language,[🔮] Earth Magic,[🔮] Fire Magic,[🔮] Water Magic,[🔮] Wind Magic,[🔰¹] Beginner,[🔰²] Intermediate,[🔰³] Advanced,[🔰⁵] King,[🖧] Dragon Kings Knight Order,[🖧] Milis Religion,[🖧] Ranoa Magic Academy,[🗺] Begaritt Continent [🗺],[🗺] Central Continent [🗺],[🗺] Demon Continent [🗺],[🗺] Millis Continent [🗺],[🧬] Beast Race,[🧬] Demon Race,[🧬] Dragon Race,[🧬] Elf Race,[🧬] Human Race,[🪄] Lithograph Stone,[🪄] Magic Tower,═══════[Classes]═══════,═══════[Magic]═══════,═══════[Monster]═══════,═══════[Race]═══════,═══════[Timeline]═══════,═══════[Warfare]═══════,═══════[World Map]═══════ | 0.02 |
| 37 | 0 | 0 | 0 | no call | 0 | $0.00000 |  | [☰] World Setting [☰],[☰] Writing Style [☰],═══════[Setting]═══════,⚠️⛔READ THIS⛔⚠️,[›] [°] Asura Kingdom,[›] [°] Kingdom of Rano,[›] [°] Sharia,[›] [📜] 1,000 years ago,[›] [📜] 10,000 - 8,000 years ago,[›] [📜] 20,000 - 10,000 years ago,[›] [📜] 4,200 - 1,000 years ago,[›] [📜] 4,200 years ago,[›] [📜] 5,000 years ago,[›] [📜] 5,500 years ago,[›] [📜] 6,000 years ago,[›] [📜] 7,000 years ago,[›] [🔰] Magic Rank,[›] [🧬] Ogre Race,[«»] Monster Rank [«»],[»] World History [«],[•] [✨] Barrier Magic,[•] [✨] Healing Magic,[•] [✨] Inherent Magic,[•] [✨] Summoning Magic,[°] Citadel of Roa,[°] Fittoa Region,[🇳] [📍] Northern Territories,[🇸] [📍] South Territories,[✨] Magic Spell,[✨] Mixed Magic,[✨] Silent Spellcasting,[✨] Truncated Spellcasting,[🎭] Adventurer,[🎭] Healer,[🎭] Magician,[🎭] Scout,[🎭] Thief,[👤] Ariel Anemoi Asura,[👤] Ars Greyrat,[👤] Elinalise Dragonroad,[👤] Rudeus Greyrat,[👤] Sylphiette Greyrat,[👹] Great Tarantula,[👹] Ice Claw Tiger,[👹] Icefall Treant,[👹] Mustard Treant,[👹] Succubus,[👹] Twin Death Scorpion,[💠] Mana [💠],[📖] Battle Aura,[📖] Curse,[📖] Language,[🔮] Earth Magic,[🔮] Fire Magic,[🔮] Water Magic,[🔮] Wind Magic,[🔰²] Intermediate,[🔰³] Advanced,[🔰⁵] King,[🖧] Dragon Kings Knight Order,[🖧] Milis Religion,[🖧] Ranoa Magic Academy,[🖧] Rude Mercenary Company,[🗺] Begaritt Continent [🗺],[🗺] Central Continent [🗺],[🗺] Demon Continent [🗺],[🗺] Millis Continent [🗺],[🧬] Beast Race,[🧬] Demon Race,[🧬] Dragon Race,[🧬] Dwarf Race,[🧬] Elf Race,[🪄] Lithograph Stone,[🪄] Magic Wand,═══════[Classes]═══════,═══════[Magic]═══════,═══════[Monster]═══════,═══════[Race]═══════,═══════[Timeline]═══════,═══════[Warfare]═══════,═══════[World Map]═══════,═══════[World]═══════ | 0.03 |

</details>

A provider's cache changes a bill a lot, so every High Accuracy reply is sorted by what its cache held:

- **Cold:** nothing cached, as on the first reply of a session.
- **Entry list cached:** the list of entries, the end of the pick's system prompt, read from the cache, as on every reply after the first.
- **Whole prompt cached:** the arm beside it had just sent the exact same prompt. That never happens in play, so these scenes are not a play cost.

| Run | Cold, nothing cached | Entry list cached, as in play | Whole prompt cached, never in play |
|---|---|---|---|
| High Accuracy as it ships, run by the test script on the prompt VectFox builds (T52) | 1 scene, mean $0.00312 | 10 scenes, mean $0.00110 | 3 scenes, mean $0.00053 |
| The same, asked again (T52) | none | 3 scenes, mean $0.00111 | 11 scenes, mean $0.00046 |
| High Accuracy as built in VectFox 4.0.0, its own keys and descriptions and its own pick (T53) | 1 scene, mean $0.00317 | 9 scenes, mean $0.00115 | 4 scenes, mean $0.00043 |
| The same, asked again (T53) | none | 4 scenes, mean $0.00102 | 10 scenes, mean $0.00051 |
| High Accuracy before its rebuild, pick plus reviews (T45) | 1 scene, mean $0.00372 | 13 scenes, mean $0.00293 | none |
| High Accuracy rebuilt, before descriptions, run by the test script (T45) | none | 14 scenes, mean $0.00099 | none |
| The same pick, as built in VectFox 3.6.287 (T46) | 1 scene, mean $0.00206 | 6 scenes, mean $0.00106 | 7 scenes, mean $0.00035 |
| T45's arm run beside it (T46) | none | 7 scenes, mean $0.00094 | 7 scenes, mean $0.00034 |

DeepLore's prompt carries its keyword matches, which change every reply, so none of its prompt was read from the cache in the first window. Its second window read nearly its whole prompt from the cache, only because the first window had sent the same prompts minutes before. Its $0.00041 there is not a play cost.

On a swipe, DeepLore reuses its search and makes no LLM call. LoreBase picks again on every swipe. So with s swipes for each new reply, High Accuracy's LLM call costs $0.00111 × (1 + s) against DeepLore's $0.00228, and DeepLore's comes out cheaper only above s = 1.06. Every picker's prompt is read again on every swipe.

### What a new reply costs in all

A picker's LLM call is only part of what a reply costs. Your chat model reads every token the picker sends, and for every picker here that costs more than the picker's own call, even at $1 a million input tokens. So a picker with no LLM call isn't free, and a picker that sends more lore costs more every reply.

| Lorebook picker | Its setting | Tokens a reply | Cost of its LLM call | Cost of the prompt, at $1 a million | In all, at $1 a million | Cost of the prompt, at $3 a million | In all, at $3 a million |
|---|---|---|---|---|---|---|---|
| **VectFox LoreBase, High Accuracy** | Lore budget 6,000 tokens, its default | 6,624 | $0.00111 | $0.0066 | $0.0077 | $0.0199 | $0.0210 |
| **VectFox LoreBase, Fast and Cheap [Jev]** | Lore budget 4,000 tokens, its default | 6,148 | $0.00050 | $0.0061 | $0.0066 | $0.0184 | $0.0189 |
| DeepLore 2.6.2 | 6,447 tokens, raised to Fast and Cheap's spend in T41 | 6,274 | $0.00228 | $0.0063 | $0.0086 | $0.0188 | $0.0211 |
| DeepLore 2.6.2 | 3,072 tokens, its default | 3,100 | $0.00228 | $0.0031 | $0.0054 | $0.0093 | $0.0116 |
| WorldsApart 1.1.0 | Capped at 6,000 tokens | 5,973 | $0 | $0.0060 | $0.0060 | $0.0179 | $0.0179 |
| WorldsApart 1.1.0 | 40% of the prompt, its default (20,000 tokens here) | 19,976 | $0 | $0.0200 | $0.0200 | $0.0599 | $0.0599 |
| SillyTavern's own keywords | Every entry whose keys fire | 26,230 | $0 | $0.0262 | $0.0262 | $0.0787 | $0.0787 |

The chat model's input price where 2 pickers cost the same a new reply, their LLM call and their prompt together:

| Picker | Against | The same cost a new reply at | Above that price |
|---|---|---|---|
| High Accuracy | WorldsApart at its default | $0.08 a million input tokens | High Accuracy costs less |
| Fast and Cheap [Jev] | WorldsApart at its default | $0.04 a million input tokens | Fast and Cheap [Jev] costs less |
| High Accuracy | WorldsApart at 6,000 | never | WorldsApart at 6,000 costs less at every price |
| Fast and Cheap [Jev] | WorldsApart at 6,000 | never | WorldsApart at 6,000 costs less at every price |
| High Accuracy | DeepLore at 6,447 | $3.36 a million input tokens | DeepLore at 6,447 costs less |
| Fast and Cheap [Jev] | DeepLore at 6,447 | never | Fast and Cheap [Jev] costs less at every price |
| High Accuracy | Fast and Cheap [Jev] | never | Fast and Cheap [Jev] costs less at every price |

## The raw data, scene by scene

### The 14 scenes

How many entries were graded in each scene, how they were graded, and how many were needed.

| Scene (user message) | Entries graded | Grade 0 | Grade 1 | Grade 2 | Grade 3 | Grade 4 | Needed (graded 3 or 4) |
|---|---|---|---|---|---|---|---|
| 11 | 83 | 47 | 12 | 13 | 10 | 1 | 11 |
| 13 | 96 | 58 | 20 | 9 | 5 | 4 | 9 |
| 15 | 80 | 47 | 15 | 10 | 7 | 1 | 8 |
| 17 | 75 | 51 | 11 | 7 | 5 | 1 | 6 |
| 19 | 82 | 43 | 20 | 10 | 6 | 3 | 9 |
| 21 | 88 | 61 | 13 | 6 | 4 | 4 | 8 |
| 23 | 74 | 46 | 12 | 10 | 2 | 4 | 6 |
| 25 | 74 | 47 | 13 | 6 | 6 | 2 | 8 |
| 27 | 91 | 60 | 14 | 10 | 6 | 1 | 7 |
| 29 | 73 | 48 | 12 | 7 | 6 | 0 | 6 |
| 31 | 90 | 74 | 10 | 3 | 3 | 0 | 3 |
| 33 | 90 | 73 | 11 | 3 | 3 | 0 | 3 |
| 35 | 84 | 67 | 11 | 4 | 2 | 0 | 2 |
| 37 | 72 | 51 | 6 | 7 | 8 | 0 | 8 |
| All 14 | 1,152 | 773 | 180 | 105 | 73 | 21 | 94 |

### Every arm

Each row is one scene. **Graded** is the entries sent that have a grade, **Credit** the sum of their credits, and **Needed sent / needed** the needed entries sent out of the scene's needed. So precision = Credit ÷ Graded, recall = Needed sent ÷ needed, and F2 follows from the 2. **Seconds** is the arm's wait in that scene.

<details><summary>T41: 8 arms, scene by scene</summary>

**`wa`**: WorldsApart 1.1.0 at its default budget, 40% of the prompt (20,000 tokens)

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 30 | 25 | 10.5 | 8 / 11 | 0.420 | 0.727 | 0.634 | 19,991 |  |
| 13 | 21 | 16 | 5.5 | 5 / 9 | 0.344 | 0.556 | 0.495 | 19,976 |  |
| 15 | 20 | 15 | 6 | 4 / 8 | 0.400 | 0.500 | 0.476 | 19,961 |  |
| 17 | 21 | 15 | 5 | 3 / 6 | 0.333 | 0.500 | 0.455 | 19,964 |  |
| 19 | 21 | 15 | 5 | 4 / 9 | 0.333 | 0.444 | 0.417 | 19,961 |  |
| 21 | 23 | 17 | 5.5 | 4 / 8 | 0.324 | 0.500 | 0.451 | 19,985 |  |
| 23 | 32 | 26 | 9 | 6 / 6 | 0.346 | 1.000 | 0.726 | 19,958 |  |
| 25 | 31 | 25 | 7 | 5 / 8 | 0.280 | 0.625 | 0.501 | 19,993 |  |
| 27 | 30 | 24 | 9 | 6 / 7 | 0.375 | 0.857 | 0.682 | 19,963 |  |
| 29 | 29 | 23 | 5 | 3 / 6 | 0.217 | 0.500 | 0.397 | 19,974 |  |
| 31 | 30 | 26 | 3.5 | 3 / 3 | 0.135 | 1.000 | 0.438 | 19,997 |  |
| 33 | 28 | 24 | 3.5 | 3 / 3 | 0.146 | 1.000 | 0.461 | 19,997 |  |
| 35 | 27 | 23 | 3 | 1 / 2 | 0.130 | 0.500 | 0.319 | 19,995 |  |
| 37 | 36 | 31 | 9 | 7 / 8 | 0.290 | 0.875 | 0.624 | 19,953 |  |
| Mean | 27.1 | | | | 0.291 | 0.685 | 0.505 | 19,976 | median  |

**`wa-6000`**: WorldsApart 1.1.0 capped at 6,000 tokens

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 9 | 4 | 4 | 4 / 11 | 1.000 | 0.364 | 0.417 | 5,996 |  |
| 13 | 10 | 5 | 3 | 3 / 9 | 0.600 | 0.333 | 0.366 | 5,952 |  |
| 15 | 10 | 5 | 2.5 | 2 / 8 | 0.500 | 0.250 | 0.278 | 5,987 |  |
| 17 | 10 | 4 | 1.5 | 1 / 6 | 0.375 | 0.167 | 0.188 | 5,985 |  |
| 19 | 10 | 4 | 1.5 | 1 / 9 | 0.375 | 0.111 | 0.129 | 5,985 |  |
| 21 | 11 | 5 | 3 | 2 / 8 | 0.600 | 0.250 | 0.283 | 5,953 |  |
| 23 | 13 | 7 | 4.5 | 3 / 6 | 0.643 | 0.500 | 0.523 | 5,973 |  |
| 25 | 12 | 6 | 2.5 | 2 / 8 | 0.417 | 0.250 | 0.272 | 5,951 |  |
| 27 | 12 | 6 | 3.5 | 3 / 7 | 0.583 | 0.429 | 0.453 | 5,991 |  |
| 29 | 11 | 5 | 1.5 | 0 / 6 | 0.300 | 0.000 | 0.000 | 5,985 |  |
| 31 | 9 | 5 | 2.5 | 2 / 3 | 0.500 | 0.667 | 0.625 | 5,961 |  |
| 33 | 9 | 5 | 2 | 2 / 3 | 0.400 | 0.667 | 0.588 | 5,961 |  |
| 35 | 9 | 5 | 1.5 | 1 / 2 | 0.300 | 0.500 | 0.441 | 5,961 |  |
| 37 | 10 | 5 | 1.5 | 1 / 8 | 0.300 | 0.125 | 0.142 | 5,984 |  |
| Mean | 10.4 | | | | 0.492 | 0.329 | 0.336 | 5,973 | median  |

**`core`**: SillyTavern's own keywords alone

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 69 | 64 | 16 | 11 / 11 | 0.250 | 1.000 | 0.625 | 25,719 |  |
| 13 | 97 | 92 | 13.5 | 9 / 9 | 0.147 | 1.000 | 0.462 | 41,810 |  |
| 15 | 69 | 64 | 10 | 6 / 8 | 0.156 | 0.750 | 0.426 | 24,021 |  |
| 17 | 62 | 57 | 8 | 6 / 6 | 0.140 | 1.000 | 0.449 | 21,014 |  |
| 19 | 71 | 66 | 13 | 9 / 9 | 0.197 | 1.000 | 0.551 | 22,512 |  |
| 21 | 84 | 78 | 10.5 | 8 / 8 | 0.135 | 1.000 | 0.438 | 32,726 |  |
| 23 | 64 | 60 | 9.5 | 6 / 6 | 0.158 | 1.000 | 0.485 | 22,255 |  |
| 25 | 69 | 65 | 11 | 8 / 8 | 0.169 | 1.000 | 0.505 | 24,616 |  |
| 27 | 83 | 79 | 11.5 | 7 / 7 | 0.146 | 1.000 | 0.460 | 29,833 |  |
| 29 | 62 | 58 | 7.5 | 5 / 6 | 0.129 | 0.833 | 0.399 | 24,746 |  |
| 31 | 77 | 73 | 3.5 | 3 / 3 | 0.048 | 1.000 | 0.201 | 27,841 |  |
| 33 | 64 | 60 | 4.5 | 3 / 3 | 0.075 | 1.000 | 0.288 | 22,115 |  |
| 35 | 73 | 69 | 4 | 2 / 2 | 0.058 | 1.000 | 0.235 | 25,086 |  |
| 37 | 64 | 59 | 8 | 5 / 8 | 0.136 | 0.625 | 0.363 | 22,929 |  |
| Mean | 72.0 | | | | 0.139 | 0.943 | 0.421 | 26,230 | median  |

**`lorebase-fast-3000`**: Fast and Cheap [Jev], Lore budget 3,000

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 13 | 8 | 6 | 5 / 11 | 0.750 | 0.455 | 0.493 | 5,707 | 1.66 |
| 13 | 9 | 4 | 4 | 4 / 9 | 1.000 | 0.444 | 0.500 | 5,460 | 0.97 |
| 15 | 8 | 3 | 2.5 | 2 / 8 | 0.833 | 0.250 | 0.291 | 5,270 | 1.02 |
| 17 | 8 | 3 | 2.5 | 2 / 6 | 0.833 | 0.333 | 0.379 | 5,517 | 0.84 |
| 19 | 17 | 12 | 6.5 | 5 / 9 | 0.542 | 0.556 | 0.553 | 5,888 | 0.91 |
| 21 | 17 | 11 | 7.5 | 7 / 8 | 0.682 | 0.875 | 0.828 | 5,819 | 0.97 |
| 23 | 15 | 11 | 7 | 5 / 6 | 0.636 | 0.833 | 0.785 | 5,772 | 0.96 |
| 25 | 9 | 5 | 3 | 3 / 8 | 0.600 | 0.375 | 0.405 | 4,884 | 0.90 |
| 27 | 8 | 4 | 1.5 | 0 / 7 | 0.375 | 0.000 | 0.000 | 5,488 | 0.82 |
| 29 | 11 | 7 | 3 | 2 / 6 | 0.429 | 0.333 | 0.349 | 5,271 | 0.87 |
| 31 | 12 | 8 | 2 | 2 / 3 | 0.250 | 0.667 | 0.500 | 5,784 | 0.98 |
| 33 | 15 | 11 | 1 | 0 / 3 | 0.091 | 0.000 | 0.000 | 5,995 | 1.07 |
| 35 | 11 | 7 | 3 | 2 / 2 | 0.429 | 1.000 | 0.789 | 5,709 | 1.21 |
| 37 | 9 | 4 | 1.5 | 1 / 8 | 0.375 | 0.125 | 0.144 | 4,883 | 0.89 |
| Mean | 11.6 | | | | 0.559 | 0.446 | 0.430 | 5,532 | median 0.96 |

**`lorebase-fast-3000-control`**: The same, run again (control)

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 13 | 8 | 6 | 5 / 11 | 0.750 | 0.455 | 0.493 | 5,707 | 1.10 |
| 13 | 9 | 4 | 4 | 4 / 9 | 1.000 | 0.444 | 0.500 | 5,460 | 0.85 |
| 15 | 10 | 5 | 3 | 3 / 8 | 0.600 | 0.375 | 0.405 | 4,522 | 1.33 |
| 17 | 8 | 3 | 2.5 | 2 / 6 | 0.833 | 0.333 | 0.379 | 5,517 | 0.82 |
| 19 | 16 | 11 | 5.5 | 4 / 9 | 0.500 | 0.444 | 0.455 | 5,738 | 0.93 |
| 21 | 17 | 11 | 7.5 | 7 / 8 | 0.682 | 0.875 | 0.828 | 5,819 | 1.20 |
| 23 | 15 | 11 | 7 | 5 / 6 | 0.636 | 0.833 | 0.785 | 5,772 | 1.72 |
| 25 | 8 | 4 | 3 | 3 / 8 | 0.750 | 0.375 | 0.417 | 4,320 | 0.92 |
| 27 | 8 | 4 | 1.5 | 0 / 7 | 0.375 | 0.000 | 0.000 | 5,488 | 1.33 |
| 29 | 11 | 7 | 2.5 | 1 / 6 | 0.357 | 0.167 | 0.187 | 5,647 | 0.88 |
| 31 | 12 | 8 | 2.5 | 2 / 3 | 0.313 | 0.667 | 0.543 | 5,624 | 1.29 |
| 33 | 16 | 12 | 1 | 0 / 3 | 0.083 | 0.000 | 0.000 | 6,064 | 0.86 |
| 35 | 11 | 7 | 3 | 2 / 2 | 0.429 | 1.000 | 0.789 | 5,709 | 1.30 |
| 37 | 8 | 3 | 2 | 1 / 8 | 0.667 | 0.125 | 0.149 | 5,449 | 0.88 |
| Mean | 11.6 | | | | 0.570 | 0.435 | 0.424 | 5,488 | median 1.02 |

**`lorebase-fast-4000`**: Fast and Cheap [Jev], Lore budget 4,000, its default

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 13 | 8 | 6.5 | 6 / 11 | 0.813 | 0.545 | 0.584 | 6,647 | 1.15 |
| 13 | 11 | 6 | 4.5 | 4 / 9 | 0.750 | 0.444 | 0.484 | 6,297 | 0.95 |
| 15 | 9 | 4 | 3.5 | 3 / 8 | 0.875 | 0.375 | 0.423 | 4,409 | 1.04 |
| 17 | 12 | 7 | 5 | 4 / 6 | 0.714 | 0.667 | 0.676 | 6,720 | 1.18 |
| 19 | 21 | 16 | 8 | 6 / 9 | 0.500 | 0.667 | 0.625 | 6,987 | 0.84 |
| 21 | 19 | 13 | 8 | 7 / 8 | 0.615 | 0.875 | 0.807 | 6,587 | 1.61 |
| 23 | 18 | 14 | 8 | 5 / 6 | 0.571 | 0.833 | 0.763 | 6,754 | 0.85 |
| 25 | 10 | 6 | 4 | 4 / 8 | 0.667 | 0.500 | 0.526 | 6,147 | 0.78 |
| 27 | 12 | 8 | 3.5 | 1 / 7 | 0.438 | 0.143 | 0.165 | 6,762 | 0.91 |
| 29 | 12 | 8 | 3.5 | 2 / 6 | 0.438 | 0.333 | 0.350 | 6,753 | 0.88 |
| 31 | 13 | 9 | 2 | 2 / 3 | 0.222 | 0.667 | 0.476 | 6,649 | 1.19 |
| 33 | 16 | 12 | 2 | 1 / 3 | 0.167 | 0.333 | 0.278 | 6,988 | 1.14 |
| 35 | 12 | 8 | 3 | 2 / 2 | 0.375 | 1.000 | 0.750 | 6,543 | 0.92 |
| 37 | 9 | 4 | 2 | 1 / 8 | 0.500 | 0.125 | 0.147 | 6,013 | 1.04 |
| Mean | 13.4 | | | | 0.546 | 0.536 | 0.504 | 6,447 | median 0.99 |

**`lorebase-fast-6000`**: Fast and Cheap [Jev], Lore budget 6,000

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 16 | 11 | 7.5 | 6 / 11 | 0.682 | 0.545 | 0.568 | 8,665 | 1.13 |
| 13 | 12 | 7 | 4.5 | 4 / 9 | 0.643 | 0.444 | 0.474 | 8,433 | 1.42 |
| 15 | 9 | 4 | 4 | 4 / 8 | 1.000 | 0.500 | 0.556 | 5,453 | 1.23 |
| 17 | 16 | 11 | 7 | 6 / 6 | 0.636 | 1.000 | 0.897 | 8,849 | 1.07 |
| 19 | 25 | 20 | 9.5 | 7 / 9 | 0.475 | 0.778 | 0.690 | 9,341 | 0.94 |
| 21 | 21 | 15 | 9 | 8 / 8 | 0.600 | 1.000 | 0.882 | 8,633 | 0.94 |
| 23 | 19 | 15 | 8.5 | 5 / 6 | 0.567 | 0.833 | 0.762 | 7,961 | 0.99 |
| 25 | 10 | 6 | 4 | 4 / 8 | 0.667 | 0.500 | 0.526 | 6,366 | 0.89 |
| 27 | 12 | 8 | 4 | 2 / 7 | 0.500 | 0.286 | 0.313 | 8,731 | 0.91 |
| 29 | 15 | 11 | 3.5 | 2 / 6 | 0.318 | 0.333 | 0.330 | 8,311 | 0.97 |
| 31 | 17 | 13 | 3.5 | 3 / 3 | 0.269 | 1.000 | 0.648 | 9,005 | 1.09 |
| 33 | 21 | 17 | 3.5 | 2 / 3 | 0.206 | 0.667 | 0.461 | 9,021 | 0.93 |
| 35 | 15 | 11 | 3.5 | 2 / 2 | 0.318 | 1.000 | 0.700 | 7,918 | 0.96 |
| 37 | 9 | 4 | 2 | 1 / 8 | 0.500 | 0.125 | 0.147 | 6,013 | 0.87 |
| Mean | 15.5 | | | | 0.527 | 0.644 | 0.568 | 8,050 | median 0.97 |

**`lorebase-high`**: High Accuracy before its rebuild: pick plus reviews

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 10 | 5 | 5 | 5 / 11 | 1.000 | 0.455 | 0.510 | 5,369 | 12.59 |
| 13 | 7 | 2 | 2 | 2 / 9 | 1.000 | 0.222 | 0.263 | 3,325 | 6.72 |
| 15 | 10 | 5 | 3.5 | 2 / 8 | 0.700 | 0.250 | 0.287 | 4,891 | 8.49 |
| 17 | 10 | 5 | 4.5 | 4 / 6 | 0.900 | 0.667 | 0.703 | 4,584 | 7.90 |
| 19 | 11 | 6 | 5.5 | 5 / 9 | 0.917 | 0.556 | 0.603 | 4,831 | 8.34 |
| 21 | 9 | 3 | 3 | 3 / 8 | 1.000 | 0.375 | 0.429 | 3,609 | 7.79 |
| 23 | 4 | 0 | 0 | 0 / 6 | 0.000 | 0.000 | 0.000 | 2,358 | 4.10 |
| 25 | 7 | 3 | 2 | 2 / 8 | 0.667 | 0.250 | 0.286 | 3,998 | 7.22 |
| 27 | 9 | 5 | 2.5 | 1 / 7 | 0.500 | 0.143 | 0.167 | 3,741 | 7.32 |
| 29 | 8 | 4 | 2 | 1 / 6 | 0.500 | 0.167 | 0.192 | 3,928 | 9.55 |
| 31 | 7 | 3 | 2.5 | 2 / 3 | 0.833 | 0.667 | 0.694 | 3,131 | 5.62 |
| 33 | 7 | 3 | 1.5 | 1 / 3 | 0.500 | 0.333 | 0.357 | 3,614 | 5.22 |
| 35 | 7 | 3 | 2.5 | 2 / 2 | 0.833 | 1.000 | 0.962 | 3,370 | 7.90 |
| 37 | 8 | 3 | 2.5 | 2 / 8 | 0.833 | 0.250 | 0.291 | 3,766 | 8.63 |
| Mean | 8.1 | | | | 0.727 | 0.381 | 0.410 | 3,894 | median 7.84 |

</details>

<details><summary>T42: 4 arms, scene by scene</summary>

**`deeplore`**: DeepLore 2.6.2 at its default budget, 3,072 tokens

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 7 | 2 | 2 | 2 / 11 | 1.000 | 0.182 | 0.217 | 3,078 | 8.03 |
| 13 | 6 | 2 | 0 | 0 / 9 | 0.000 | 0.000 | 0.000 | 3,082 | 4.21 |
| 15 | 7 | 3 | 1.5 | 1 / 8 | 0.500 | 0.125 | 0.147 | 3,116 | 4.96 |
| 17 | 6 | 2 | 2 | 2 / 6 | 1.000 | 0.333 | 0.385 | 3,055 | 4.87 |
| 19 | 7 | 3 | 3 | 3 / 9 | 1.000 | 0.333 | 0.385 | 3,121 | 5.11 |
| 21 | 8 | 4 | 4 | 4 / 8 | 1.000 | 0.500 | 0.556 | 3,113 | 3.91 |
| 23 | 7 | 3 | 3 | 3 / 6 | 1.000 | 0.500 | 0.556 | 3,103 | 4.84 |
| 25 | 6 | 2 | 2 | 2 / 8 | 1.000 | 0.250 | 0.294 | 3,068 | 5.67 |
| 27 | 6 | 2 | 1 | 1 / 7 | 0.500 | 0.143 | 0.167 | 3,091 | 4.61 |
| 29 | 6 | 2 | 1 | 0 / 6 | 0.500 | 0.000 | 0.000 | 3,122 | 4.30 |
| 31 | 7 | 2 | 1 | 1 / 3 | 0.500 | 0.333 | 0.357 | 3,163 | 4.87 |
| 33 | 6 | 2 | 0 | 0 / 3 | 0.000 | 0.000 | 0.000 | 3,082 | 3.91 |
| 35 | 6 | 2 | 0.5 | 0 / 2 | 0.250 | 0.000 | 0.000 | 3,082 | 3.33 |
| 37 | 6 | 2 | 0.5 | 0 / 8 | 0.250 | 0.000 | 0.000 | 3,130 | 4.46 |
| Mean | 6.5 | | | | 0.607 | 0.193 | 0.219 | 3,100 | median 4.72 |

**`deeplore-repeat`**: The same, run again

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 7 | 2 | 2 | 2 / 11 | 1.000 | 0.182 | 0.217 | 3,078 | 5.75 |
| 13 | 6 | 2 | 2 | 2 / 9 | 1.000 | 0.222 | 0.263 | 3,075 | 5.85 |
| 15 | 6 | 2 | 0.5 | 0 / 8 | 0.250 | 0.000 | 0.000 | 3,082 | 4.47 |
| 17 | 7 | 3 | 2.5 | 2 / 6 | 0.833 | 0.333 | 0.379 | 3,008 | 7.69 |
| 19 | 8 | 4 | 3.5 | 3 / 9 | 0.875 | 0.333 | 0.380 | 3,126 | 8.71 |
| 21 | 8 | 4 | 4 | 4 / 8 | 1.000 | 0.500 | 0.556 | 3,113 | 3.81 |
| 23 | 6 | 2 | 1 | 1 / 6 | 0.500 | 0.167 | 0.192 | 3,109 | 5.07 |
| 25 | 6 | 2 | 1 | 1 / 8 | 0.500 | 0.125 | 0.147 | 3,082 | 5.72 |
| 27 | 6 | 2 | 1 | 1 / 7 | 0.500 | 0.143 | 0.167 | 3,091 | 5.86 |
| 29 | 6 | 2 | 1 | 0 / 6 | 0.500 | 0.000 | 0.000 | 3,122 | 4.36 |
| 31 | 7 | 2 | 1 | 1 / 3 | 0.500 | 0.333 | 0.357 | 3,163 | 5.14 |
| 33 | 6 | 2 | 0.5 | 0 / 3 | 0.250 | 0.000 | 0.000 | 3,109 | 3.99 |
| 35 | 6 | 2 | 1 | 0 / 2 | 0.500 | 0.000 | 0.000 | 3,163 | 3.54 |
| 37 | 6 | 2 | 1 | 1 / 8 | 0.500 | 0.125 | 0.147 | 3,163 | 3.17 |
| Mean | 6.5 | | | | 0.622 | 0.176 | 0.200 | 3,106 | median 5.11 |

**`deeplore-6447`**: DeepLore 2.6.2 at 6,447 tokens, Fast and Cheap 4,000's spend

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 10 | 5 | 5 | 5 / 11 | 1.000 | 0.455 | 0.510 | 6,337 | 4.09 |
| 13 | 9 | 5 | 3 | 3 / 9 | 0.600 | 0.333 | 0.366 | 6,190 | 4.34 |
| 15 | 9 | 5 | 3 | 2 / 8 | 0.600 | 0.250 | 0.283 | 5,831 | 4.42 |
| 17 | 10 | 6 | 4.5 | 4 / 6 | 0.750 | 0.667 | 0.682 | 6,441 | 5.73 |
| 19 | 9 | 5 | 4.5 | 4 / 9 | 0.900 | 0.444 | 0.495 | 5,874 | 4.96 |
| 21 | 10 | 6 | 5.5 | 5 / 8 | 0.917 | 0.625 | 0.667 | 5,947 | 3.82 |
| 23 | 10 | 6 | 5.5 | 5 / 6 | 0.917 | 0.833 | 0.849 | 6,090 | 4.79 |
| 25 | 10 | 6 | 5 | 5 / 8 | 0.833 | 0.625 | 0.658 | 6,328 | 5.29 |
| 27 | 10 | 6 | 3.5 | 2 / 7 | 0.583 | 0.286 | 0.318 | 6,501 | 5.78 |
| 29 | 8 | 4 | 2 | 0 / 6 | 0.500 | 0.000 | 0.000 | 6,456 | 5.02 |
| 31 | 10 | 5 | 3.5 | 3 / 3 | 0.700 | 1.000 | 0.921 | 6,470 | 4.14 |
| 33 | 10 | 5 | 3 | 2 / 3 | 0.600 | 0.667 | 0.652 | 6,495 | 4.42 |
| 35 | 10 | 6 | 3.5 | 2 / 2 | 0.583 | 1.000 | 0.875 | 6,430 | 4.07 |
| 37 | 8 | 4 | 2.5 | 2 / 8 | 0.625 | 0.250 | 0.284 | 6,446 | 6.75 |
| Mean | 9.5 | | | | 0.722 | 0.531 | 0.540 | 6,274 | median 4.61 |

**`deeplore-control`**: DeepLore at 3,072 again, run beside the 6,447 run (control)

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 7 | 2 | 2 | 2 / 11 | 1.000 | 0.182 | 0.217 | 3,078 | 4.91 |
| 13 | 6 | 2 | 2 | 2 / 9 | 1.000 | 0.222 | 0.263 | 3,080 | 5.08 |
| 15 | 6 | 2 | 0.5 | 0 / 8 | 0.250 | 0.000 | 0.000 | 3,082 | 4.99 |
| 17 | 8 | 3 | 2.5 | 2 / 6 | 0.833 | 0.333 | 0.379 | 3,008 | 8.03 |
| 19 | 8 | 4 | 3.5 | 3 / 9 | 0.875 | 0.333 | 0.380 | 3,126 | 4.92 |
| 21 | 8 | 4 | 4 | 4 / 8 | 1.000 | 0.500 | 0.556 | 3,113 | 4.01 |
| 23 | 8 | 4 | 3 | 3 / 6 | 0.750 | 0.500 | 0.536 | 3,127 | 5.13 |
| 25 | 5 | 1 | 1 | 1 / 8 | 1.000 | 0.125 | 0.152 | 3,049 | 5.01 |
| 27 | 6 | 2 | 1 | 1 / 7 | 0.500 | 0.143 | 0.167 | 3,091 | 4.45 |
| 29 | 6 | 2 | 1 | 0 / 6 | 0.500 | 0.000 | 0.000 | 3,122 | 5.15 |
| 31 | 7 | 2 | 1 | 1 / 3 | 0.500 | 0.333 | 0.357 | 3,163 | 6.61 |
| 33 | 6 | 2 | 0 | 0 / 3 | 0.000 | 0.000 | 0.000 | 3,082 | 3.98 |
| 35 | 5 | 1 | 0.5 | 0 / 2 | 0.500 | 0.000 | 0.000 | 3,060 | 4.34 |
| 37 | 6 | 2 | 1 | 1 / 8 | 0.500 | 0.125 | 0.147 | 3,163 | 4.14 |
| Mean | 6.6 | | | | 0.658 | 0.200 | 0.225 | 3,096 | median 4.96 |

</details>

<details><summary>T43: 8 arms, scene by scene</summary>

**`lorebase-high-as-built`**: High Accuracy before its rebuild, first window (control)

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 9 | 4 | 4 | 4 / 11 | 1.000 | 0.364 | 0.417 | 4,484 | 8.75 |
| 13 | 7 | 2 | 2 | 2 / 9 | 1.000 | 0.222 | 0.263 | 3,325 | 6.36 |
| 15 | 9 | 4 | 3 | 2 / 8 | 0.750 | 0.250 | 0.288 | 4,664 | 8.01 |
| 17 | 9 | 4 | 3.5 | 3 / 6 | 0.875 | 0.500 | 0.547 | 4,107 | 6.60 |
| 19 | 9 | 4 | 3.5 | 3 / 9 | 0.875 | 0.333 | 0.380 | 3,623 | 6.68 |
| 21 | 10 | 4 | 4 | 4 / 8 | 1.000 | 0.500 | 0.556 | 4,452 | 5.95 |
| 23 | 10 | 6 | 5 | 4 / 6 | 0.833 | 0.667 | 0.694 | 4,423 | 7.93 |
| 25 | 6 | 2 | 2 | 2 / 8 | 1.000 | 0.250 | 0.294 | 3,653 | 6.26 |
| 27 | 10 | 6 | 3 | 1 / 7 | 0.500 | 0.143 | 0.167 | 4,010 | 7.04 |
| 29 | 7 | 3 | 1.5 | 1 / 6 | 0.500 | 0.167 | 0.192 | 3,793 | 6.86 |
| 31 | 7 | 3 | 1.5 | 1 / 3 | 0.500 | 0.333 | 0.357 | 3,118 | 4.40 |
| 33 | 7 | 3 | 0.5 | 0 / 3 | 0.167 | 0.000 | 0.000 | 3,623 | 6.99 |
| 35 | 8 | 4 | 2.5 | 2 / 2 | 0.625 | 1.000 | 0.893 | 3,687 | 7.92 |
| 37 | 8 | 3 | 2.5 | 2 / 8 | 0.833 | 0.250 | 0.291 | 3,766 | 7.14 |
| Mean | 8.3 | | | | 0.747 | 0.356 | 0.381 | 3,909 | median 6.93 |

**`lorebase-high-short-none`**: Pick by entry numbers alone, reasoning effort none

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 10 | 5 | 4 | 4 / 11 | 0.800 | 0.364 | 0.408 | 6,218 | 0.96 |
| 13 | 8 | 3 | 2 | 2 / 9 | 0.667 | 0.222 | 0.256 | 4,133 | 1.10 |
| 15 | 8 | 3 | 2 | 1 / 8 | 0.667 | 0.125 | 0.149 | 5,392 | 1.00 |
| 17 | 10 | 5 | 3.5 | 3 / 6 | 0.700 | 0.500 | 0.530 | 5,624 | 1.16 |
| 19 | 14 | 9 | 3.5 | 3 / 9 | 0.389 | 0.333 | 0.343 | 5,730 | 1.53 |
| 21 | 14 | 8 | 5 | 4 / 8 | 0.625 | 0.500 | 0.521 | 3,793 | 1.52 |
| 23 | 9 | 5 | 3.5 | 3 / 6 | 0.700 | 0.500 | 0.530 | 3,292 | 1.22 |
| 25 | 8 | 4 | 2 | 2 / 8 | 0.500 | 0.250 | 0.278 | 4,755 | 1.06 |
| 27 | 8 | 4 | 2.5 | 1 / 7 | 0.625 | 0.143 | 0.169 | 6,406 | 0.97 |
| 29 | 9 | 5 | 2.5 | 1 / 6 | 0.500 | 0.167 | 0.192 | 6,222 | 1.20 |
| 31 | 10 | 6 | 2 | 1 / 3 | 0.333 | 0.333 | 0.333 | 4,653 | 1.16 |
| 33 | 9 | 5 | 1 | 0 / 3 | 0.200 | 0.000 | 0.000 | 4,322 | 1.02 |
| 35 | 9 | 5 | 2 | 1 / 2 | 0.400 | 0.500 | 0.476 | 6,372 | 1.12 |
| 37 | 5 | 0 | 0 | 0 / 8 | 0.000 | 0.000 | 0.000 | 2,358 | 0.97 |
| Mean | 9.4 | | | | 0.508 | 0.281 | 0.299 | 4,948 | median 1.11 |

**`lorebase-high-short-none-repeat`**: The same, run again

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 11 | 6 | 3 | 3 / 11 | 0.500 | 0.273 | 0.300 | 5,641 | 1.18 |
| 13 | 9 | 4 | 2 | 2 / 9 | 0.500 | 0.222 | 0.250 | 4,282 | 1.25 |
| 15 | 10 | 5 | 3 | 2 / 8 | 0.600 | 0.250 | 0.283 | 5,866 | 0.97 |
| 17 | 10 | 5 | 3.5 | 3 / 6 | 0.700 | 0.500 | 0.530 | 5,553 | 1.05 |
| 19 | 16 | 11 | 3.5 | 2 / 9 | 0.318 | 0.222 | 0.236 | 4,248 | 1.36 |
| 21 | 13 | 7 | 4.5 | 4 / 8 | 0.643 | 0.500 | 0.523 | 3,448 | 1.48 |
| 23 | 10 | 6 | 4.5 | 3 / 6 | 0.750 | 0.500 | 0.536 | 3,637 | 1.00 |
| 25 | 5 | 1 | 1 | 1 / 8 | 1.000 | 0.125 | 0.152 | 2,575 | 1.18 |
| 27 | 10 | 6 | 3 | 1 / 7 | 0.500 | 0.143 | 0.167 | 6,261 | 1.05 |
| 29 | 10 | 6 | 2.5 | 1 / 6 | 0.417 | 0.167 | 0.189 | 4,977 | 1.19 |
| 31 | 8 | 4 | 2 | 1 / 3 | 0.500 | 0.333 | 0.357 | 4,355 | 1.01 |
| 33 | 16 | 12 | 1 | 0 / 3 | 0.083 | 0.000 | 0.000 | 5,693 | 1.44 |
| 35 | 9 | 5 | 3 | 2 / 2 | 0.600 | 1.000 | 0.882 | 6,312 | 1.08 |
| 37 | 7 | 2 | 1.5 | 1 / 8 | 0.750 | 0.125 | 0.150 | 4,170 | 1.17 |
| Mean | 10.3 | | | | 0.562 | 0.311 | 0.325 | 4,787 | median 1.17 |

**`lorebase-high-short-low`**: Pick by entry numbers alone, reasoning effort low

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 9 | 4 | 4 | 4 / 11 | 1.000 | 0.364 | 0.417 | 5,802 | 3.30 |
| 13 | 9 | 4 | 3 | 3 / 9 | 0.750 | 0.333 | 0.375 | 5,615 | 2.12 |
| 15 | 12 | 7 | 4 | 2 / 8 | 0.571 | 0.250 | 0.282 | 6,670 | 2.58 |
| 17 | 11 | 6 | 5 | 4 / 6 | 0.833 | 0.667 | 0.694 | 6,156 | 2.43 |
| 19 | 16 | 11 | 4 | 3 / 9 | 0.364 | 0.333 | 0.339 | 5,446 | 3.00 |
| 21 | 9 | 3 | 3 | 3 / 8 | 1.000 | 0.375 | 0.429 | 4,000 | 2.22 |
| 23 | 12 | 8 | 6 | 5 / 6 | 0.750 | 0.833 | 0.815 | 6,740 | 3.41 |
| 25 | 9 | 5 | 5 | 5 / 8 | 1.000 | 0.625 | 0.676 | 5,753 | 2.81 |
| 27 | 10 | 6 | 3 | 1 / 7 | 0.500 | 0.143 | 0.167 | 6,261 | 2.36 |
| 29 | 9 | 5 | 2.5 | 1 / 6 | 0.500 | 0.167 | 0.192 | 6,222 | 2.81 |
| 31 | 8 | 4 | 1.5 | 1 / 3 | 0.375 | 0.333 | 0.341 | 3,575 | 2.73 |
| 33 | 10 | 6 | 1.5 | 0 / 3 | 0.250 | 0.000 | 0.000 | 4,806 | 3.60 |
| 35 | 9 | 5 | 2.5 | 2 / 2 | 0.500 | 1.000 | 0.833 | 5,091 | 3.07 |
| 37 | 9 | 4 | 2.5 | 2 / 8 | 0.625 | 0.250 | 0.284 | 6,216 | 2.49 |
| Mean | 10.1 | | | | 0.644 | 0.405 | 0.417 | 5,597 | median 2.77 |

**`lorebase-high-as-built-beside-jev`**: High Accuracy before its rebuild, second window (control)

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 9 | 4 | 4 | 4 / 11 | 1.000 | 0.364 | 0.417 | 4,756 | 6.55 |
| 13 | 8 | 3 | 3 | 3 / 9 | 1.000 | 0.333 | 0.385 | 3,660 | 6.91 |
| 15 | 9 | 4 | 2.5 | 2 / 8 | 0.625 | 0.250 | 0.284 | 4,905 | 6.91 |
| 17 | 11 | 6 | 5.5 | 5 / 6 | 0.917 | 0.833 | 0.849 | 4,860 | 5.49 |
| 19 | 11 | 6 | 2 | 2 / 9 | 0.333 | 0.222 | 0.238 | 3,339 | 4.72 |
| 21 | 10 | 4 | 4 | 4 / 8 | 1.000 | 0.500 | 0.556 | 4,181 | 5.24 |
| 23 | 10 | 6 | 4.5 | 3 / 6 | 0.750 | 0.500 | 0.536 | 4,485 | 7.01 |
| 25 | 6 | 2 | 2 | 2 / 8 | 1.000 | 0.250 | 0.294 | 3,653 | 6.16 |
| 27 | 9 | 5 | 2.5 | 1 / 7 | 0.500 | 0.143 | 0.167 | 3,948 | 7.30 |
| 29 | 7 | 3 | 1.5 | 1 / 6 | 0.500 | 0.167 | 0.192 | 3,249 | 5.48 |
| 31 | 8 | 4 | 3 | 2 / 3 | 0.750 | 0.667 | 0.682 | 3,579 | 7.99 |
| 33 | 8 | 4 | 1 | 0 / 3 | 0.250 | 0.000 | 0.000 | 3,968 | 6.89 |
| 35 | 8 | 4 | 3 | 2 / 2 | 0.750 | 1.000 | 0.938 | 3,516 | 6.39 |
| 37 | 8 | 3 | 2.5 | 2 / 8 | 0.833 | 0.250 | 0.291 | 4,060 | 6.89 |
| Mean | 8.7 | | | | 0.729 | 0.391 | 0.416 | 4,011 | median 6.72 |

**`lorebase-high-full-low`**: Its pick with no review, sent whole within 4,000

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 9 | 4 | 4 | 4 / 11 | 1.000 | 0.364 | 0.417 | 5,802 | 4.86 |
| 13 | 7 | 2 | 2 | 2 / 9 | 1.000 | 0.222 | 0.263 | 3,788 | 3.72 |
| 15 | 8 | 3 | 2.5 | 2 / 8 | 0.833 | 0.250 | 0.291 | 5,323 | 4.07 |
| 17 | 11 | 6 | 5 | 4 / 6 | 0.833 | 0.667 | 0.694 | 6,156 | 4.08 |
| 19 | 16 | 11 | 4 | 3 / 9 | 0.364 | 0.333 | 0.339 | 5,621 | 5.21 |
| 21 | 10 | 4 | 4 | 4 / 8 | 1.000 | 0.500 | 0.556 | 5,482 | 3.31 |
| 23 | 13 | 9 | 6.5 | 5 / 6 | 0.722 | 0.833 | 0.808 | 6,723 | 5.26 |
| 25 | 7 | 3 | 3 | 3 / 8 | 1.000 | 0.375 | 0.429 | 5,328 | 3.30 |
| 27 | 9 | 5 | 2.5 | 1 / 7 | 0.500 | 0.143 | 0.167 | 5,693 | 3.60 |
| 29 | 9 | 5 | 2.5 | 1 / 6 | 0.500 | 0.167 | 0.192 | 6,433 | 3.79 |
| 31 | 9 | 5 | 3.5 | 3 / 3 | 0.700 | 1.000 | 0.921 | 6,067 | 5.01 |
| 33 | 8 | 4 | 1 | 0 / 3 | 0.250 | 0.000 | 0.000 | 4,297 | 3.82 |
| 35 | 8 | 4 | 3 | 2 / 2 | 0.750 | 1.000 | 0.938 | 5,967 | 4.42 |
| 37 | 8 | 3 | 2.5 | 2 / 8 | 0.833 | 0.250 | 0.291 | 5,652 | 3.39 |
| Mean | 9.4 | | | | 0.735 | 0.436 | 0.450 | 5,595 | median 3.94 |

**`lorebase-jev-30-luna-short-low`**: Jev's best 30, then GPT-6 Luna picks among their text

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 11 | 6 | 5.5 | 5 / 11 | 0.917 | 0.455 | 0.506 | 6,163 | 2.98 |
| 13 | 10 | 5 | 2.5 | 2 / 9 | 0.500 | 0.222 | 0.250 | 5,713 | 2.44 |
| 15 | 12 | 7 | 3.5 | 2 / 8 | 0.500 | 0.250 | 0.278 | 6,621 | 2.40 |
| 17 | 12 | 7 | 6 | 5 / 6 | 0.857 | 0.833 | 0.838 | 6,432 | 3.35 |
| 19 | 11 | 6 | 5 | 4 / 9 | 0.833 | 0.444 | 0.490 | 5,972 | 2.85 |
| 21 | 15 | 9 | 7 | 6 / 8 | 0.778 | 0.750 | 0.755 | 5,579 | 2.79 |
| 23 | 13 | 9 | 6.5 | 5 / 6 | 0.722 | 0.833 | 0.808 | 6,755 | 3.13 |
| 25 | 7 | 3 | 3 | 3 / 8 | 1.000 | 0.375 | 0.429 | 4,122 | 3.33 |
| 27 | 10 | 6 | 3 | 1 / 7 | 0.500 | 0.143 | 0.167 | 6,261 | 2.75 |
| 29 | 11 | 7 | 2 | 1 / 6 | 0.286 | 0.167 | 0.182 | 4,707 | 2.82 |
| 31 | 9 | 5 | 1.5 | 1 / 3 | 0.300 | 0.333 | 0.326 | 4,220 | 2.79 |
| 33 | 14 | 10 | 1.5 | 0 / 3 | 0.150 | 0.000 | 0.000 | 6,280 | 3.39 |
| 35 | 8 | 4 | 2.5 | 2 / 2 | 0.625 | 1.000 | 0.893 | 4,830 | 2.63 |
| 37 | 8 | 3 | 1.5 | 1 / 8 | 0.500 | 0.125 | 0.147 | 4,734 | 2.31 |
| Mean | 10.8 | | | | 0.605 | 0.424 | 0.433 | 5,599 | median 2.80 |

**`lorebase-jev-30-luna-short-low-repeat`**: The same, run again

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 11 | 6 | 5.5 | 5 / 11 | 0.917 | 0.455 | 0.506 | 6,163 | 2.75 |
| 13 | 10 | 5 | 3.5 | 3 / 9 | 0.700 | 0.333 | 0.372 | 5,888 | 2.08 |
| 15 | 12 | 7 | 4.5 | 3 / 8 | 0.643 | 0.375 | 0.409 | 6,688 | 2.35 |
| 17 | 12 | 7 | 6 | 5 / 6 | 0.857 | 0.833 | 0.838 | 6,432 | 2.56 |
| 19 | 12 | 7 | 6 | 5 / 9 | 0.857 | 0.556 | 0.598 | 6,617 | 2.49 |
| 21 | 12 | 6 | 5.5 | 5 / 8 | 0.917 | 0.625 | 0.667 | 5,936 | 2.39 |
| 23 | 13 | 9 | 6.5 | 5 / 6 | 0.722 | 0.833 | 0.808 | 6,755 | 3.42 |
| 25 | 8 | 4 | 3 | 3 / 8 | 0.750 | 0.375 | 0.417 | 5,673 | 3.06 |
| 27 | 12 | 8 | 3 | 1 / 7 | 0.375 | 0.143 | 0.163 | 6,829 | 1.47 |
| 29 | 10 | 6 | 2 | 1 / 6 | 0.333 | 0.167 | 0.185 | 4,558 | 2.15 |
| 31 | 9 | 5 | 2 | 1 / 3 | 0.400 | 0.333 | 0.345 | 4,160 | 2.73 |
| 33 | 10 | 6 | 1 | 0 / 3 | 0.167 | 0.000 | 0.000 | 4,610 | 3.15 |
| 35 | 8 | 4 | 2.5 | 2 / 2 | 0.625 | 1.000 | 0.893 | 4,830 | 2.58 |
| 37 | 9 | 4 | 2.5 | 2 / 8 | 0.625 | 0.250 | 0.284 | 5,750 | 2.05 |
| Mean | 10.6 | | | | 0.635 | 0.448 | 0.463 | 5,778 | median 2.52 |

</details>

<details><summary>T44: 10 arms, scene by scene</summary>

**`lorebase-fast-replayed-cut-25-4000`**: Replay: Jev on all 313 entries, above 0.25, within 4,000

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 12 | 7 | 5.5 | 5 / 11 | 0.786 | 0.455 | 0.496 | 6,430 | 0.52 |
| 13 | 14 | 9 | 4 | 4 / 9 | 0.444 | 0.444 | 0.444 | 6,502 | 0.48 |
| 15 | 13 | 8 | 4.5 | 4 / 8 | 0.563 | 0.500 | 0.511 | 6,157 | 0.48 |
| 17 | 13 | 8 | 4 | 3 / 6 | 0.500 | 0.500 | 0.500 | 6,747 | 0.48 |
| 19 | 17 | 12 | 6 | 5 / 9 | 0.500 | 0.556 | 0.543 | 6,727 | 0.52 |
| 21 | 20 | 14 | 8 | 7 / 8 | 0.571 | 0.875 | 0.791 | 6,617 | 0.49 |
| 23 | 19 | 15 | 8.5 | 5 / 6 | 0.567 | 0.833 | 0.762 | 6,824 | 0.47 |
| 25 | 12 | 8 | 6 | 6 / 8 | 0.750 | 0.750 | 0.750 | 6,209 | 0.50 |
| 27 | 14 | 10 | 4 | 2 / 7 | 0.400 | 0.286 | 0.303 | 6,878 | 0.54 |
| 29 | 16 | 12 | 4.5 | 3 / 6 | 0.375 | 0.500 | 0.469 | 6,831 | 0.47 |
| 31 | 16 | 12 | 2.5 | 2 / 3 | 0.208 | 0.667 | 0.463 | 6,905 | 0.46 |
| 33 | 17 | 13 | 2 | 1 / 3 | 0.154 | 0.333 | 0.270 | 6,934 | 0.45 |
| 35 | 12 | 8 | 3.5 | 2 / 2 | 0.438 | 1.000 | 0.795 | 6,682 | 0.51 |
| 37 | 9 | 4 | 2 | 1 / 8 | 0.500 | 0.125 | 0.147 | 6,013 | 0.46 |
| Mean | 14.6 | | | | 0.483 | 0.559 | 0.518 | 6,604 | median 0.48 |

**`lorebase-fast-replayed-cut-25-4000-repeat`**: Replay: the same on Jev's second ask

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 13 | 8 | 5.5 | 5 / 11 | 0.688 | 0.455 | 0.488 | 6,484 | 0.35 |
| 13 | 12 | 7 | 4 | 4 / 9 | 0.571 | 0.444 | 0.465 | 6,318 | 0.38 |
| 15 | 12 | 7 | 4 | 4 / 8 | 0.571 | 0.500 | 0.513 | 4,675 | 0.41 |
| 17 | 16 | 11 | 5 | 4 / 6 | 0.455 | 0.667 | 0.610 | 6,802 | 0.49 |
| 19 | 17 | 12 | 7 | 6 / 9 | 0.583 | 0.667 | 0.648 | 6,711 | 0.40 |
| 21 | 21 | 15 | 8 | 7 / 8 | 0.533 | 0.875 | 0.776 | 6,815 | 0.35 |
| 23 | 19 | 15 | 8.5 | 5 / 6 | 0.567 | 0.833 | 0.762 | 6,824 | 0.48 |
| 25 | 12 | 8 | 6 | 6 / 8 | 0.750 | 0.750 | 0.750 | 6,575 | 0.50 |
| 27 | 14 | 10 | 3 | 1 / 7 | 0.300 | 0.143 | 0.160 | 6,876 | 0.47 |
| 29 | 17 | 13 | 4.5 | 3 / 6 | 0.346 | 0.500 | 0.459 | 6,980 | 0.35 |
| 31 | 13 | 9 | 2.5 | 2 / 3 | 0.278 | 0.667 | 0.521 | 6,715 | 0.41 |
| 33 | 21 | 17 | 2 | 1 / 3 | 0.118 | 0.333 | 0.244 | 7,311 | 0.49 |
| 35 | 12 | 8 | 3 | 2 / 2 | 0.375 | 1.000 | 0.750 | 6,680 | 0.53 |
| 37 | 10 | 5 | 2 | 1 / 8 | 0.400 | 0.125 | 0.145 | 6,162 | 0.34 |
| Mean | 14.9 | | | | 0.467 | 0.568 | 0.521 | 6,566 | median 0.41 |

**`lorebase-fast-replayed-cut-35-4000`**: Replay: the same, above 0.35

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 12 | 7 | 5.5 | 5 / 11 | 0.786 | 0.455 | 0.496 | 6,430 | 0.52 |
| 13 | 9 | 4 | 3 | 3 / 9 | 0.750 | 0.333 | 0.375 | 5,741 | 0.48 |
| 15 | 8 | 3 | 2 | 2 / 8 | 0.667 | 0.250 | 0.286 | 3,801 | 0.48 |
| 17 | 11 | 6 | 4 | 3 / 6 | 0.667 | 0.500 | 0.526 | 6,153 | 0.48 |
| 19 | 17 | 12 | 6 | 5 / 9 | 0.500 | 0.556 | 0.543 | 6,727 | 0.52 |
| 21 | 13 | 7 | 6.5 | 6 / 8 | 0.929 | 0.750 | 0.780 | 4,982 | 0.49 |
| 23 | 9 | 5 | 4 | 3 / 6 | 0.800 | 0.500 | 0.541 | 3,276 | 0.47 |
| 25 | 6 | 2 | 2 | 2 / 8 | 1.000 | 0.250 | 0.294 | 3,905 | 0.50 |
| 27 | 12 | 8 | 3 | 1 / 7 | 0.375 | 0.143 | 0.163 | 6,310 | 0.54 |
| 29 | 9 | 5 | 2 | 1 / 6 | 0.400 | 0.167 | 0.189 | 3,717 | 0.47 |
| 31 | 10 | 6 | 2.5 | 2 / 3 | 0.417 | 0.667 | 0.595 | 5,575 | 0.46 |
| 33 | 11 | 7 | 1 | 0 / 3 | 0.143 | 0.000 | 0.000 | 4,600 | 0.45 |
| 35 | 10 | 6 | 3 | 2 / 2 | 0.500 | 1.000 | 0.833 | 6,011 | 0.51 |
| 37 | 8 | 3 | 1.5 | 1 / 8 | 0.500 | 0.125 | 0.147 | 5,668 | 0.46 |
| Mean | 10.4 | | | | 0.602 | 0.407 | 0.412 | 5,207 | median 0.48 |

**`lorebase-fast-replayed-cut-45-4000`**: Replay: the same, above 0.45

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 12 | 7 | 5.5 | 5 / 11 | 0.786 | 0.455 | 0.496 | 6,430 | 0.52 |
| 13 | 8 | 3 | 3 | 3 / 9 | 1.000 | 0.333 | 0.385 | 5,177 | 0.48 |
| 15 | 6 | 1 | 1 | 1 / 8 | 1.000 | 0.125 | 0.152 | 3,565 | 0.48 |
| 17 | 8 | 3 | 2.5 | 2 / 6 | 0.833 | 0.333 | 0.379 | 5,517 | 0.48 |
| 19 | 14 | 9 | 5 | 4 / 9 | 0.556 | 0.444 | 0.463 | 5,236 | 0.52 |
| 21 | 12 | 6 | 5.5 | 5 / 8 | 0.917 | 0.625 | 0.667 | 4,843 | 0.49 |
| 23 | 6 | 2 | 1.5 | 1 / 6 | 0.750 | 0.167 | 0.197 | 2,743 | 0.47 |
| 25 | 4 | 0 | 0 | 0 / 8 | 0.000 | 0.000 | 0.000 | 2,358 | 0.50 |
| 27 | 11 | 7 | 2.5 | 1 / 7 | 0.357 | 0.143 | 0.162 | 5,965 | 0.54 |
| 29 | 7 | 3 | 1.5 | 1 / 6 | 0.500 | 0.167 | 0.192 | 3,484 | 0.47 |
| 31 | 5 | 1 | 1 | 1 / 3 | 1.000 | 0.333 | 0.385 | 2,575 | 0.46 |
| 33 | 10 | 6 | 1 | 0 / 3 | 0.167 | 0.000 | 0.000 | 4,471 | 0.45 |
| 35 | 6 | 2 | 1.5 | 1 / 2 | 0.750 | 0.500 | 0.536 | 4,389 | 0.51 |
| 37 | 6 | 1 | 1 | 1 / 8 | 1.000 | 0.125 | 0.152 | 3,825 | 0.46 |
| Mean | 8.2 | | | | 0.687 | 0.268 | 0.298 | 4,327 | median 0.48 |

**`lorebase-fast-replayed-cut-55-4000`**: Replay: the same, above 0.55

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 11 | 6 | 5.5 | 5 / 11 | 0.917 | 0.455 | 0.506 | 6,271 | 0.52 |
| 13 | 6 | 1 | 1 | 1 / 9 | 1.000 | 0.111 | 0.135 | 3,565 | 0.48 |
| 15 | 6 | 1 | 1 | 1 / 8 | 1.000 | 0.125 | 0.152 | 3,565 | 0.48 |
| 17 | 7 | 2 | 2 | 2 / 6 | 1.000 | 0.333 | 0.385 | 4,872 | 0.48 |
| 19 | 11 | 6 | 4 | 3 / 9 | 0.667 | 0.333 | 0.370 | 3,776 | 0.52 |
| 21 | 10 | 4 | 4 | 4 / 8 | 1.000 | 0.500 | 0.556 | 3,483 | 0.49 |
| 23 | 5 | 1 | 1 | 1 / 6 | 1.000 | 0.167 | 0.200 | 2,634 | 0.47 |
| 25 | 4 | 0 | 0 | 0 / 8 | 0.000 | 0.000 | 0.000 | 2,358 | 0.50 |
| 27 | 8 | 4 | 1.5 | 0 / 7 | 0.375 | 0.000 | 0.000 | 5,488 | 0.54 |
| 29 | 6 | 2 | 1 | 1 / 6 | 0.500 | 0.167 | 0.192 | 2,920 | 0.47 |
| 31 | 5 | 1 | 1 | 1 / 3 | 1.000 | 0.333 | 0.385 | 2,575 | 0.46 |
| 33 | 8 | 4 | 1 | 0 / 3 | 0.250 | 0.000 | 0.000 | 3,888 | 0.45 |
| 35 | 5 | 1 | 1 | 1 / 2 | 1.000 | 0.500 | 0.556 | 3,825 | 0.51 |
| 37 | 6 | 1 | 1 | 1 / 8 | 1.000 | 0.125 | 0.152 | 3,825 | 0.46 |
| Mean | 7.0 | | | | 0.765 | 0.225 | 0.256 | 3,789 | median 0.48 |

**`lorebase-high-full-low-6000`**: Replay: High Accuracy's pick with no review, whole within 6,000

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 10 | 5 | 5 | 5 / 11 | 1.000 | 0.455 | 0.510 | 7,284 | 4.86 |
| 13 | 7 | 2 | 2 | 2 / 9 | 1.000 | 0.222 | 0.263 | 3,788 | 3.72 |
| 15 | 8 | 3 | 2.5 | 2 / 8 | 0.833 | 0.250 | 0.291 | 5,323 | 4.07 |
| 17 | 11 | 6 | 5 | 4 / 6 | 0.833 | 0.667 | 0.694 | 6,156 | 4.07 |
| 19 | 17 | 12 | 5 | 4 / 9 | 0.417 | 0.444 | 0.439 | 6,928 | 5.20 |
| 21 | 10 | 4 | 4 | 4 / 8 | 1.000 | 0.500 | 0.556 | 5,482 | 3.31 |
| 23 | 13 | 9 | 6.5 | 5 / 6 | 0.722 | 0.833 | 0.808 | 6,723 | 5.26 |
| 25 | 7 | 3 | 3 | 3 / 8 | 1.000 | 0.375 | 0.429 | 5,328 | 3.30 |
| 27 | 10 | 6 | 3.5 | 2 / 7 | 0.583 | 0.286 | 0.318 | 7,175 | 3.60 |
| 29 | 9 | 5 | 2.5 | 1 / 6 | 0.500 | 0.167 | 0.192 | 6,433 | 3.79 |
| 31 | 9 | 5 | 3.5 | 3 / 3 | 0.700 | 1.000 | 0.921 | 6,067 | 5.01 |
| 33 | 8 | 4 | 1 | 0 / 3 | 0.250 | 0.000 | 0.000 | 4,297 | 3.82 |
| 35 | 8 | 4 | 3 | 2 / 2 | 0.750 | 1.000 | 0.938 | 5,967 | 4.42 |
| 37 | 8 | 3 | 2.5 | 2 / 8 | 0.833 | 0.250 | 0.291 | 5,652 | 3.39 |
| Mean | 9.6 | | | | 0.744 | 0.461 | 0.475 | 5,900 | median 3.94 |

**`lorebase-high-full-low-then-jev-4000`**: Replay: its pick, then Jev's entries above 0.25, within 4,000

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 12 | 7 | 6.5 | 6 / 11 | 0.929 | 0.545 | 0.595 | 6,551 | 4.86 |
| 13 | 14 | 9 | 4 | 4 / 9 | 0.444 | 0.444 | 0.444 | 6,502 | 3.72 |
| 15 | 13 | 8 | 4.5 | 4 / 8 | 0.563 | 0.500 | 0.511 | 6,157 | 4.07 |
| 17 | 16 | 11 | 5 | 4 / 6 | 0.455 | 0.667 | 0.610 | 6,802 | 4.07 |
| 19 | 23 | 18 | 7 | 5 / 9 | 0.389 | 0.556 | 0.512 | 7,148 | 5.20 |
| 21 | 16 | 10 | 8.5 | 8 / 8 | 0.850 | 1.000 | 0.966 | 6,658 | 3.31 |
| 23 | 14 | 10 | 7 | 5 / 6 | 0.700 | 0.833 | 0.803 | 6,812 | 5.26 |
| 25 | 12 | 8 | 6 | 6 / 8 | 0.750 | 0.750 | 0.750 | 6,209 | 3.30 |
| 27 | 14 | 10 | 4 | 2 / 7 | 0.400 | 0.286 | 0.303 | 6,878 | 3.60 |
| 29 | 11 | 7 | 3 | 1 / 6 | 0.429 | 0.167 | 0.190 | 6,666 | 3.79 |
| 31 | 13 | 9 | 3.5 | 3 / 3 | 0.389 | 1.000 | 0.761 | 6,633 | 5.01 |
| 33 | 15 | 11 | 2 | 1 / 3 | 0.182 | 0.333 | 0.286 | 6,999 | 3.82 |
| 35 | 11 | 7 | 3 | 2 / 2 | 0.429 | 1.000 | 0.789 | 6,633 | 4.42 |
| 37 | 9 | 4 | 2.5 | 2 / 8 | 0.625 | 0.250 | 0.284 | 6,216 | 3.39 |
| Mean | 13.8 | | | | 0.538 | 0.595 | 0.557 | 6,633 | median 3.94 |

**`lorebase-high-full-low-then-jev-6000`**: Replay: its pick, then Jev's entries above 0.25, within 6,000

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 16 | 11 | 8 | 7 / 11 | 0.727 | 0.636 | 0.653 | 8,672 | 4.86 |
| 13 | 13 | 8 | 3.5 | 3 / 9 | 0.438 | 0.333 | 0.350 | 8,449 | 3.72 |
| 15 | 15 | 10 | 6 | 5 / 8 | 0.600 | 0.625 | 0.620 | 8,191 | 4.07 |
| 17 | 26 | 21 | 6.5 | 5 / 6 | 0.310 | 0.833 | 0.623 | 9,196 | 4.07 |
| 19 | 22 | 17 | 7.5 | 6 / 9 | 0.441 | 0.667 | 0.605 | 9,008 | 5.20 |
| 21 | 21 | 15 | 9 | 8 / 8 | 0.600 | 1.000 | 0.882 | 8,099 | 3.31 |
| 23 | 21 | 17 | 9.5 | 6 / 6 | 0.559 | 1.000 | 0.864 | 8,472 | 5.26 |
| 25 | 13 | 9 | 6 | 6 / 8 | 0.667 | 0.750 | 0.732 | 6,773 | 3.30 |
| 27 | 18 | 14 | 5.5 | 3 / 7 | 0.393 | 0.429 | 0.421 | 9,105 | 3.60 |
| 29 | 15 | 11 | 4.5 | 2 / 6 | 0.409 | 0.333 | 0.346 | 8,949 | 3.79 |
| 31 | 16 | 12 | 3.5 | 3 / 3 | 0.292 | 1.000 | 0.673 | 8,872 | 5.01 |
| 33 | 25 | 21 | 3.5 | 2 / 3 | 0.167 | 0.667 | 0.417 | 9,463 | 3.82 |
| 35 | 15 | 11 | 4 | 2 / 2 | 0.364 | 1.000 | 0.741 | 8,928 | 4.42 |
| 37 | 10 | 5 | 3 | 2 / 8 | 0.600 | 0.250 | 0.283 | 7,495 | 3.39 |
| Mean | 17.6 | | | | 0.469 | 0.680 | 0.586 | 8,548 | median 3.94 |

**`lorebase-high-full-low-then-jev-cut-45-6000`**: Replay: its pick, then Jev's entries above 0.45, within 6,000

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 16 | 11 | 8 | 7 / 11 | 0.727 | 0.636 | 0.653 | 8,672 | 4.86 |
| 13 | 8 | 3 | 3 | 3 / 9 | 1.000 | 0.333 | 0.385 | 5,177 | 3.72 |
| 15 | 8 | 3 | 2.5 | 2 / 8 | 0.833 | 0.250 | 0.291 | 5,323 | 4.07 |
| 17 | 11 | 6 | 5 | 4 / 6 | 0.833 | 0.667 | 0.694 | 6,156 | 4.07 |
| 19 | 21 | 16 | 7.5 | 6 / 9 | 0.469 | 0.667 | 0.615 | 8,978 | 5.20 |
| 21 | 13 | 7 | 6.5 | 6 / 8 | 0.929 | 0.750 | 0.780 | 6,325 | 3.31 |
| 23 | 14 | 10 | 7 | 5 / 6 | 0.700 | 0.833 | 0.803 | 6,832 | 5.26 |
| 25 | 7 | 3 | 3 | 3 / 8 | 1.000 | 0.375 | 0.429 | 5,328 | 3.30 |
| 27 | 12 | 8 | 3.5 | 2 / 7 | 0.438 | 0.286 | 0.307 | 7,447 | 3.60 |
| 29 | 9 | 5 | 2.5 | 1 / 6 | 0.500 | 0.167 | 0.192 | 6,433 | 3.79 |
| 31 | 9 | 5 | 3.5 | 3 / 3 | 0.700 | 1.000 | 0.921 | 6,067 | 5.01 |
| 33 | 11 | 7 | 1 | 0 / 3 | 0.143 | 0.000 | 0.000 | 5,029 | 3.82 |
| 35 | 8 | 4 | 3 | 2 / 2 | 0.750 | 1.000 | 0.938 | 5,967 | 4.42 |
| 37 | 8 | 3 | 2.5 | 2 / 8 | 0.833 | 0.250 | 0.291 | 5,652 | 3.39 |
| Mean | 11.1 | | | | 0.704 | 0.515 | 0.521 | 6,385 | median 3.94 |

**`lorebase-jev-agreeing-luna-none-4000`**: Replay: Jev's entries Luna named at effort none first, within 4,000

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 12 | 7 | 6.5 | 6 / 11 | 0.929 | 0.545 | 0.595 | 6,551 | 0.96 |
| 13 | 9 | 4 | 3 | 3 / 9 | 0.750 | 0.333 | 0.375 | 5,522 | 1.10 |
| 15 | 7 | 2 | 1.5 | 1 / 8 | 0.750 | 0.125 | 0.150 | 5,047 | 1.00 |
| 17 | 10 | 5 | 4 | 3 / 6 | 0.800 | 0.500 | 0.541 | 6,000 | 1.16 |
| 19 | 16 | 11 | 5.5 | 4 / 9 | 0.500 | 0.444 | 0.455 | 6,721 | 1.53 |
| 21 | 14 | 8 | 7 | 6 / 8 | 0.875 | 0.750 | 0.772 | 5,352 | 1.52 |
| 23 | 10 | 6 | 4 | 3 / 6 | 0.667 | 0.500 | 0.526 | 3,401 | 1.22 |
| 25 | 7 | 3 | 2 | 2 / 8 | 0.667 | 0.250 | 0.286 | 4,410 | 1.06 |
| 27 | 11 | 7 | 2.5 | 1 / 7 | 0.357 | 0.143 | 0.162 | 5,965 | 0.97 |
| 29 | 8 | 4 | 2 | 1 / 6 | 0.500 | 0.167 | 0.192 | 4,755 | 1.20 |
| 31 | 9 | 5 | 1.5 | 1 / 3 | 0.300 | 0.333 | 0.326 | 3,382 | 1.16 |
| 33 | 10 | 6 | 1 | 0 / 3 | 0.167 | 0.000 | 0.000 | 4,471 | 1.02 |
| 35 | 7 | 3 | 1.5 | 1 / 2 | 0.500 | 0.500 | 0.500 | 4,808 | 1.12 |
| 37 | 6 | 1 | 1 | 1 / 8 | 1.000 | 0.125 | 0.152 | 3,825 | 0.97 |
| Mean | 9.7 | | | | 0.626 | 0.337 | 0.359 | 5,015 | median 1.11 |

</details>

<details><summary>T45: 4 arms, scene by scene</summary>

**`lorebase-high-as-built-beside-whole`**: High Accuracy before its rebuild, pick plus reviews (control)

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 9 | 4 | 4 | 4 / 11 | 1.000 | 0.364 | 0.417 | 4,211 | 8.84 |
| 13 | 7 | 2 | 2 | 2 / 9 | 1.000 | 0.222 | 0.263 | 3,325 | 4.61 |
| 15 | 8 | 3 | 2.5 | 2 / 8 | 0.833 | 0.250 | 0.291 | 4,156 | 6.72 |
| 17 | 11 | 6 | 5.5 | 5 / 6 | 0.917 | 0.833 | 0.849 | 5,661 | 10.78 |
| 19 | 9 | 4 | 4 | 4 / 9 | 1.000 | 0.444 | 0.500 | 4,063 | 10.87 |
| 21 | 10 | 4 | 4 | 4 / 8 | 1.000 | 0.500 | 0.556 | 3,866 | 6.59 |
| 23 | 9 | 5 | 4 | 3 / 6 | 0.800 | 0.500 | 0.541 | 4,201 | 11.80 |
| 25 | 7 | 3 | 3 | 3 / 8 | 1.000 | 0.375 | 0.429 | 4,496 | 7.16 |
| 27 | 9 | 5 | 2.5 | 1 / 7 | 0.500 | 0.143 | 0.167 | 4,039 | 5.97 |
| 29 | 8 | 4 | 2 | 1 / 6 | 0.500 | 0.167 | 0.192 | 3,770 | 7.12 |
| 31 | 8 | 4 | 2.5 | 2 / 3 | 0.625 | 0.667 | 0.658 | 4,203 | 8.94 |
| 33 | 8 | 4 | 1 | 0 / 3 | 0.250 | 0.000 | 0.000 | 3,699 | 9.42 |
| 35 | 8 | 4 | 3 | 2 / 2 | 0.750 | 1.000 | 0.938 | 3,278 | 6.20 |
| 37 | 8 | 3 | 2.5 | 2 / 8 | 0.833 | 0.250 | 0.291 | 3,766 | 6.40 |
| Mean | 8.5 | | | | 0.786 | 0.408 | 0.435 | 4,052 | median 7.14 |

**`lorebase-high-whole-low-6000`**: High Accuracy rebuilt, before descriptions: its pick with no review, whole within 6,000

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 10 | 5 | 5 | 5 / 11 | 1.000 | 0.455 | 0.510 | 6,147 | 5.47 |
| 13 | 7 | 2 | 2 | 2 / 9 | 1.000 | 0.222 | 0.263 | 3,788 | 3.89 |
| 15 | 8 | 3 | 2.5 | 2 / 8 | 0.833 | 0.250 | 0.291 | 5,323 | 4.26 |
| 17 | 13 | 8 | 7 | 6 / 6 | 0.875 | 1.000 | 0.972 | 7,914 | 4.74 |
| 19 | 16 | 11 | 4 | 3 / 9 | 0.364 | 0.333 | 0.339 | 5,621 | 5.03 |
| 21 | 10 | 4 | 4 | 4 / 8 | 1.000 | 0.500 | 0.556 | 5,482 | 3.50 |
| 23 | 13 | 9 | 6.5 | 5 / 6 | 0.722 | 0.833 | 0.808 | 6,623 | 8.44 |
| 25 | 8 | 4 | 4 | 4 / 8 | 1.000 | 0.500 | 0.556 | 5,604 | 3.65 |
| 27 | 10 | 6 | 3.5 | 2 / 7 | 0.583 | 0.286 | 0.318 | 7,175 | 3.69 |
| 29 | 9 | 5 | 2 | 1 / 6 | 0.400 | 0.167 | 0.189 | 5,215 | 4.96 |
| 31 | 7 | 3 | 2.5 | 2 / 3 | 0.833 | 0.667 | 0.694 | 4,387 | 4.48 |
| 33 | 10 | 6 | 1 | 0 / 3 | 0.167 | 0.000 | 0.000 | 4,880 | 3.90 |
| 35 | 8 | 4 | 3 | 2 / 2 | 0.750 | 1.000 | 0.938 | 5,967 | 3.51 |
| 37 | 8 | 3 | 2.5 | 2 / 8 | 0.833 | 0.250 | 0.291 | 5,652 | 3.71 |
| Mean | 9.8 | | | | 0.740 | 0.462 | 0.480 | 5,698 | median 4.08 |

**`lorebase-high-whole-brief-low-6000`**: The same, a reason of at most 8 words a pick

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 10 | 5 | 5 | 5 / 11 | 1.000 | 0.455 | 0.510 | 7,284 | 3.09 |
| 13 | 8 | 3 | 2 | 2 / 9 | 0.667 | 0.222 | 0.256 | 4,133 | 2.84 |
| 15 | 11 | 6 | 3.5 | 2 / 8 | 0.583 | 0.250 | 0.282 | 6,325 | 2.96 |
| 17 | 11 | 6 | 5.5 | 5 / 6 | 0.917 | 0.833 | 0.849 | 5,787 | 2.43 |
| 19 | 16 | 11 | 3.5 | 2 / 9 | 0.318 | 0.222 | 0.236 | 4,248 | 3.60 |
| 21 | 10 | 4 | 4 | 4 / 8 | 1.000 | 0.500 | 0.556 | 5,482 | 2.57 |
| 23 | 11 | 7 | 5.5 | 5 / 6 | 0.786 | 0.833 | 0.823 | 6,272 | 2.83 |
| 25 | 8 | 4 | 3 | 3 / 8 | 0.750 | 0.375 | 0.417 | 4,467 | 3.32 |
| 27 | 10 | 6 | 3 | 1 / 7 | 0.500 | 0.143 | 0.167 | 6,261 | 3.28 |
| 29 | 8 | 4 | 2 | 1 / 6 | 0.500 | 0.167 | 0.192 | 4,951 | 3.00 |
| 31 | 8 | 4 | 2.5 | 2 / 3 | 0.625 | 0.667 | 0.658 | 4,585 | 3.72 |
| 33 | 10 | 6 | 1 | 0 / 3 | 0.167 | 0.000 | 0.000 | 4,722 | 2.98 |
| 35 | 7 | 3 | 1.5 | 1 / 2 | 0.500 | 0.500 | 0.500 | 3,363 | 7.05 |
| 37 | 9 | 4 | 2.5 | 2 / 8 | 0.625 | 0.250 | 0.284 | 6,216 | 2.88 |
| Mean | 9.8 | | | | 0.638 | 0.387 | 0.409 | 5,293 | median 2.99 |

**`lorebase-high-whole-none-6000`**: The same, reasoning effort none

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 10 | 5 | 4 | 4 / 11 | 0.800 | 0.364 | 0.408 | 6,218 | 2.25 |
| 13 | 9 | 4 | 3 | 3 / 9 | 0.750 | 0.333 | 0.375 | 5,615 | 2.06 |
| 15 | 8 | 3 | 1.5 | 1 / 8 | 0.500 | 0.125 | 0.147 | 5,392 | 1.74 |
| 17 | 10 | 5 | 4.5 | 4 / 6 | 0.900 | 0.667 | 0.703 | 5,511 | 2.43 |
| 19 | 10 | 5 | 4 | 3 / 9 | 0.800 | 0.333 | 0.377 | 4,665 | 2.53 |
| 21 | 11 | 5 | 4.5 | 4 / 8 | 0.900 | 0.500 | 0.549 | 5,827 | 2.25 |
| 23 | 8 | 4 | 2 | 1 / 6 | 0.500 | 0.167 | 0.192 | 3,616 | 1.73 |
| 25 | 7 | 3 | 2 | 2 / 8 | 0.667 | 0.250 | 0.286 | 4,410 | 1.69 |
| 27 | 11 | 7 | 3 | 1 / 7 | 0.429 | 0.143 | 0.165 | 6,680 | 2.62 |
| 29 | 10 | 6 | 3 | 1 / 6 | 0.500 | 0.167 | 0.192 | 6,125 | 2.32 |
| 31 | 7 | 3 | 1.5 | 1 / 3 | 0.500 | 0.333 | 0.357 | 3,084 | 1.98 |
| 33 | 8 | 4 | 0.5 | 0 / 3 | 0.125 | 0.000 | 0.000 | 4,244 | 2.02 |
| 35 | 9 | 5 | 3 | 2 / 2 | 0.600 | 1.000 | 0.882 | 6,080 | 2.16 |
| 37 | 7 | 2 | 1.5 | 1 / 8 | 0.750 | 0.125 | 0.150 | 4,170 | 1.60 |
| Mean | 8.9 | | | | 0.623 | 0.322 | 0.342 | 5,117 | median 2.11 |

</details>

<details><summary>T46: 2 arms, scene by scene</summary>

**`lorebase-high-whole-as-built`**: The same pick as T45, as built in VectFox 3.6.287

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 10 | 5 | 4 | 4 / 11 | 0.800 | 0.364 | 0.408 | 5,985 | 5.18 |
| 13 | 7 | 2 | 2 | 2 / 9 | 1.000 | 0.222 | 0.263 | 3,788 | 3.43 |
| 15 | 11 | 6 | 3.5 | 2 / 8 | 0.583 | 0.250 | 0.282 | 6,325 | 4.61 |
| 17 | 12 | 7 | 6.5 | 6 / 6 | 0.929 | 1.000 | 0.985 | 7,269 | 4.62 |
| 19 | 16 | 11 | 4 | 3 / 9 | 0.364 | 0.333 | 0.339 | 5,621 | 5.05 |
| 21 | 10 | 4 | 4 | 4 / 8 | 1.000 | 0.500 | 0.556 | 5,482 | 3.97 |
| 23 | 13 | 9 | 6 | 5 / 6 | 0.667 | 0.833 | 0.794 | 6,600 | 5.40 |
| 25 | 8 | 4 | 3 | 3 / 8 | 0.750 | 0.375 | 0.417 | 5,673 | 3.19 |
| 27 | 11 | 7 | 4 | 2 / 7 | 0.571 | 0.286 | 0.317 | 7,743 | 3.68 |
| 29 | 8 | 4 | 2 | 1 / 6 | 0.500 | 0.167 | 0.192 | 4,951 | 3.75 |
| 31 | 9 | 5 | 3 | 2 / 3 | 0.600 | 0.667 | 0.652 | 4,723 | 4.23 |
| 33 | 9 | 5 | 1 | 0 / 3 | 0.200 | 0.000 | 0.000 | 4,164 | 4.41 |
| 35 | 9 | 5 | 3 | 2 / 2 | 0.600 | 1.000 | 0.882 | 6,312 | 3.52 |
| 37 | 8 | 3 | 2.5 | 2 / 8 | 0.833 | 0.250 | 0.291 | 5,652 | 2.69 |
| Mean | 10.1 | | | | 0.671 | 0.446 | 0.456 | 5,735 | median 4.10 |

**`lorebase-high-whole-low-6000-beside-built`**: T45's arm, run beside it (control)

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 10 | 5 | 5 | 5 / 11 | 1.000 | 0.455 | 0.510 | 7,284 | 4.08 |
| 13 | 7 | 2 | 2 | 2 / 9 | 1.000 | 0.222 | 0.263 | 3,788 | 3.09 |
| 15 | 8 | 3 | 2.5 | 2 / 8 | 0.833 | 0.250 | 0.291 | 5,323 | 2.67 |
| 17 | 9 | 4 | 3.5 | 3 / 6 | 0.875 | 0.500 | 0.547 | 5,355 | 2.49 |
| 19 | 9 | 4 | 3.5 | 3 / 9 | 0.875 | 0.333 | 0.380 | 4,556 | 4.10 |
| 21 | 10 | 4 | 4 | 4 / 8 | 1.000 | 0.500 | 0.556 | 5,482 | 3.24 |
| 23 | 11 | 7 | 5.5 | 5 / 6 | 0.786 | 0.833 | 0.823 | 6,272 | 4.35 |
| 25 | 8 | 4 | 3 | 3 / 8 | 0.750 | 0.375 | 0.417 | 5,673 | 3.25 |
| 27 | 8 | 4 | 2.5 | 1 / 7 | 0.625 | 0.143 | 0.169 | 5,129 | 2.28 |
| 29 | 7 | 3 | 1.5 | 1 / 6 | 0.500 | 0.167 | 0.192 | 3,484 | 3.56 |
| 31 | 10 | 6 | 3.5 | 3 / 3 | 0.583 | 1.000 | 0.875 | 6,231 | 4.39 |
| 33 | 11 | 7 | 3 | 2 / 3 | 0.429 | 0.667 | 0.600 | 6,145 | 4.75 |
| 35 | 7 | 3 | 2.5 | 2 / 2 | 0.833 | 1.000 | 0.962 | 4,485 | 3.36 |
| 37 | 8 | 3 | 2.5 | 2 / 8 | 0.833 | 0.250 | 0.291 | 5,652 | 3.34 |
| Mean | 8.8 | | | | 0.780 | 0.478 | 0.491 | 5,347 | median 3.35 |

</details>

<details><summary>T48: 6 arms, scene by scene</summary>

**`lorebase-high-t48-control`**: High Accuracy before descriptions, its pick whole within 6,000 (control)

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 10 | 5 | 5 | 5 / 11 | 1.000 | 0.455 | 0.510 | 7,284 | 3.98 |
| 13 | 8 | 3 | 2 | 2 / 9 | 0.667 | 0.222 | 0.256 | 5,095 | 3.06 |
| 15 | 8 | 3 | 1.5 | 1 / 8 | 0.500 | 0.125 | 0.147 | 5,199 | 3.59 |
| 17 | 11 | 6 | 5.5 | 5 / 6 | 0.917 | 0.833 | 0.849 | 6,993 | 4.07 |
| 19 | 16 | 11 | 4 | 3 / 9 | 0.364 | 0.333 | 0.339 | 5,621 | 4.57 |
| 21 | 10 | 4 | 4 | 4 / 8 | 1.000 | 0.500 | 0.556 | 5,482 | 3.44 |
| 23 | 14 | 10 | 6.5 | 5 / 6 | 0.650 | 0.833 | 0.789 | 7,068 | 4.94 |
| 25 | 7 | 3 | 2 | 2 / 8 | 0.667 | 0.250 | 0.286 | 4,191 | 3.06 |
| 27 | 11 | 7 | 4 | 2 / 7 | 0.571 | 0.286 | 0.317 | 7,743 | 4.36 |
| 29 | 7 | 3 | 1.5 | 1 / 6 | 0.500 | 0.167 | 0.192 | 4,402 | 3.25 |
| 31 | 7 | 3 | 1.5 | 1 / 3 | 0.500 | 0.333 | 0.357 | 3,118 | 3.82 |
| 33 | 11 | 7 | 2.5 | 1 / 3 | 0.357 | 0.333 | 0.338 | 6,273 | 4.39 |
| 35 | 8 | 4 | 3 | 2 / 2 | 0.750 | 1.000 | 0.938 | 5,967 | 3.25 |
| 37 | 8 | 3 | 2.5 | 2 / 8 | 0.833 | 0.250 | 0.291 | 5,652 | 2.93 |
| Mean | 9.7 | | | | 0.663 | 0.423 | 0.440 | 5,721 | median 3.71 |

**`lorebase-high-t48-control-repeat`**: The same, asked again (control)

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 11 | 6 | 5 | 5 / 11 | 0.833 | 0.455 | 0.500 | 7,700 | 2.38 |
| 13 | 9 | 4 | 3 | 3 / 9 | 0.750 | 0.333 | 0.375 | 5,615 | 3.51 |
| 15 | 11 | 6 | 3.5 | 2 / 8 | 0.583 | 0.250 | 0.282 | 6,325 | 3.82 |
| 17 | 10 | 5 | 4.5 | 4 / 6 | 0.900 | 0.667 | 0.703 | 5,511 | 4.02 |
| 19 | 17 | 12 | 5 | 4 / 9 | 0.417 | 0.444 | 0.439 | 6,928 | 4.81 |
| 21 | 10 | 4 | 4 | 4 / 8 | 1.000 | 0.500 | 0.556 | 5,482 | 3.34 |
| 23 | 13 | 9 | 6.5 | 5 / 6 | 0.722 | 0.833 | 0.808 | 6,723 | 4.86 |
| 25 | 7 | 3 | 3 | 3 / 8 | 1.000 | 0.375 | 0.429 | 5,328 | 3.27 |
| 27 | 10 | 6 | 3 | 1 / 7 | 0.500 | 0.143 | 0.167 | 6,261 | 4.09 |
| 29 | 9 | 5 | 2.5 | 1 / 6 | 0.500 | 0.167 | 0.192 | 6,433 | 3.60 |
| 31 | 8 | 4 | 2.5 | 2 / 3 | 0.625 | 0.667 | 0.658 | 4,585 | 5.62 |
| 33 | 9 | 5 | 1 | 0 / 3 | 0.200 | 0.000 | 0.000 | 4,461 | 4.87 |
| 35 | 7 | 3 | 2.5 | 2 / 2 | 0.833 | 1.000 | 0.962 | 4,485 | 2.74 |
| 37 | 8 | 3 | 2.5 | 2 / 8 | 0.833 | 0.250 | 0.291 | 5,652 | 4.35 |
| Mean | 9.9 | | | | 0.693 | 0.435 | 0.454 | 5,821 | median 3.92 |

**`lorebase-high-t48-scene-cast`**: Also asked for the characters and the place the scene is in now

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 10 | 5 | 5 | 5 / 11 | 1.000 | 0.455 | 0.510 | 6,240 | 3.88 |
| 13 | 10 | 5 | 3 | 3 / 9 | 0.600 | 0.333 | 0.366 | 6,922 | 3.04 |
| 15 | 12 | 7 | 3.5 | 2 / 8 | 0.500 | 0.250 | 0.278 | 6,438 | 4.38 |
| 17 | 12 | 7 | 6.5 | 6 / 6 | 0.929 | 1.000 | 0.985 | 7,269 | 4.07 |
| 19 | 17 | 12 | 5 | 4 / 9 | 0.417 | 0.444 | 0.439 | 6,928 | 5.07 |
| 21 | 18 | 12 | 7.5 | 6 / 8 | 0.625 | 0.750 | 0.721 | 6,892 | 5.35 |
| 23 | 14 | 10 | 6.5 | 5 / 6 | 0.650 | 0.833 | 0.789 | 7,029 | 4.84 |
| 25 | 9 | 5 | 3 | 3 / 8 | 0.600 | 0.375 | 0.405 | 6,237 | 4.34 |
| 27 | 11 | 7 | 4 | 2 / 7 | 0.571 | 0.286 | 0.317 | 7,743 | 3.83 |
| 29 | 8 | 4 | 2 | 1 / 6 | 0.500 | 0.167 | 0.192 | 4,966 | 4.00 |
| 31 | 10 | 6 | 3.5 | 3 / 3 | 0.583 | 1.000 | 0.875 | 6,412 | 4.43 |
| 33 | 8 | 4 | 1 | 0 / 3 | 0.250 | 0.000 | 0.000 | 4,297 | 3.44 |
| 35 | 9 | 5 | 3 | 2 / 2 | 0.600 | 1.000 | 0.882 | 6,312 | 4.15 |
| 37 | 8 | 3 | 2.5 | 2 / 8 | 0.833 | 0.250 | 0.291 | 5,652 | 3.08 |
| Mean | 11.1 | | | | 0.618 | 0.510 | 0.504 | 6,381 | median 4.11 |

**`lorebase-high-t48-descriptions`**: Each line of the entry list ending in the entry's description

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 10 | 5 | 5 | 5 / 11 | 1.000 | 0.455 | 0.510 | 7,284 | 4.02 |
| 13 | 6 | 1 | 1 | 1 / 9 | 1.000 | 0.111 | 0.135 | 3,565 | 2.58 |
| 15 | 12 | 7 | 4 | 2 / 8 | 0.571 | 0.250 | 0.282 | 6,670 | 3.61 |
| 17 | 11 | 6 | 5.5 | 5 / 6 | 0.917 | 0.833 | 0.849 | 6,993 | 3.22 |
| 19 | 10 | 5 | 4.5 | 4 / 9 | 0.900 | 0.444 | 0.495 | 5,201 | 3.97 |
| 21 | 10 | 4 | 4 | 4 / 8 | 1.000 | 0.500 | 0.556 | 5,482 | 2.74 |
| 23 | 11 | 7 | 6 | 5 / 6 | 0.857 | 0.833 | 0.838 | 6,395 | 3.66 |
| 25 | 9 | 5 | 3 | 3 / 8 | 0.600 | 0.375 | 0.405 | 5,871 | 2.76 |
| 27 | 10 | 6 | 3 | 1 / 7 | 0.500 | 0.143 | 0.167 | 6,261 | 3.07 |
| 29 | 8 | 4 | 1.5 | 1 / 6 | 0.375 | 0.167 | 0.188 | 3,748 | 2.91 |
| 31 | 8 | 4 | 2.5 | 2 / 3 | 0.625 | 0.667 | 0.658 | 5,032 | 3.35 |
| 33 | 10 | 6 | 3 | 2 / 3 | 0.500 | 0.667 | 0.625 | 7,246 | 3.80 |
| 35 | 8 | 4 | 3 | 2 / 2 | 0.750 | 1.000 | 0.938 | 5,967 | 3.94 |
| 37 | 7 | 2 | 2 | 2 / 8 | 1.000 | 0.250 | 0.294 | 5,307 | 2.83 |
| Mean | 9.3 | | | | 0.757 | 0.478 | 0.496 | 5,787 | median 3.29 |

**`lorebase-high-t48-category`**: Each line keeping its entry's category prefix

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 12 | 7 | 6 | 6 / 11 | 0.857 | 0.545 | 0.588 | 8,045 | 3.02 |
| 13 | 10 | 5 | 3 | 3 / 9 | 0.600 | 0.333 | 0.366 | 6,922 | 3.71 |
| 15 | 9 | 4 | 2.5 | 2 / 8 | 0.625 | 0.250 | 0.284 | 5,475 | 3.70 |
| 17 | 11 | 6 | 5.5 | 5 / 6 | 0.917 | 0.833 | 0.849 | 5,787 | 3.81 |
| 19 | 14 | 9 | 2.5 | 2 / 9 | 0.278 | 0.222 | 0.231 | 3,794 | 5.12 |
| 21 | 11 | 5 | 4.5 | 4 / 8 | 0.900 | 0.500 | 0.549 | 5,827 | 3.38 |
| 23 | 11 | 7 | 5.5 | 4 / 6 | 0.786 | 0.667 | 0.687 | 6,335 | 2.64 |
| 25 | 8 | 4 | 2 | 2 / 8 | 0.500 | 0.250 | 0.278 | 4,755 | 2.15 |
| 27 | 9 | 5 | 3 | 1 / 7 | 0.600 | 0.143 | 0.169 | 5,697 | 3.13 |
| 29 | 7 | 3 | 1.5 | 1 / 6 | 0.500 | 0.167 | 0.192 | 3,484 | 3.98 |
| 31 | 8 | 4 | 2.5 | 2 / 3 | 0.625 | 0.667 | 0.658 | 4,551 | 4.26 |
| 33 | 8 | 4 | 2 | 1 / 3 | 0.500 | 0.333 | 0.357 | 5,206 | 4.11 |
| 35 | 7 | 3 | 2.5 | 2 / 2 | 0.833 | 1.000 | 0.962 | 4,485 | 3.19 |
| 37 | 8 | 3 | 2.5 | 2 / 8 | 0.833 | 0.250 | 0.291 | 5,652 | 2.99 |
| Mean | 9.5 | | | | 0.668 | 0.440 | 0.461 | 5,430 | median 3.54 |

**`lorebase-high-t48-all-three`**: All 3 changes together

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 12 | 7 | 6 | 6 / 11 | 0.857 | 0.545 | 0.588 | 8,193 | 4.29 |
| 13 | 10 | 5 | 3 | 3 / 9 | 0.600 | 0.333 | 0.366 | 6,922 | 3.94 |
| 15 | 11 | 6 | 3.5 | 2 / 8 | 0.583 | 0.250 | 0.282 | 6,465 | 4.18 |
| 17 | 12 | 7 | 6 | 5 / 6 | 0.857 | 0.833 | 0.838 | 7,638 | 3.88 |
| 19 | 17 | 12 | 5 | 4 / 9 | 0.417 | 0.444 | 0.439 | 6,266 | 5.99 |
| 21 | 11 | 5 | 4.5 | 4 / 8 | 0.900 | 0.500 | 0.549 | 5,827 | 3.47 |
| 23 | 13 | 9 | 6 | 5 / 6 | 0.667 | 0.833 | 0.794 | 6,806 | 4.11 |
| 25 | 9 | 5 | 3.5 | 3 / 8 | 0.700 | 0.375 | 0.413 | 6,880 | 3.99 |
| 27 | 10 | 6 | 3.5 | 2 / 7 | 0.583 | 0.286 | 0.318 | 7,175 | 3.58 |
| 29 | 9 | 5 | 2.5 | 1 / 6 | 0.500 | 0.167 | 0.192 | 6,433 | 3.93 |
| 31 | 10 | 6 | 3.5 | 3 / 3 | 0.583 | 1.000 | 0.875 | 6,859 | 3.52 |
| 33 | 12 | 8 | 4 | 3 / 3 | 0.500 | 1.000 | 0.833 | 7,627 | 3.94 |
| 35 | 8 | 4 | 3 | 2 / 2 | 0.750 | 1.000 | 0.938 | 5,967 | 3.36 |
| 37 | 8 | 3 | 2.5 | 2 / 8 | 0.833 | 0.250 | 0.291 | 5,652 | 2.90 |
| Mean | 10.9 | | | | 0.666 | 0.558 | 0.551 | 6,765 | median 3.93 |

</details>

<details><summary>T49: 4 arms, scene by scene</summary>

**`lorebase-high-t49-descriptions`**: Descriptions (control)

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 11 | 6 | 6 | 6 / 11 | 1.000 | 0.545 | 0.600 | 7,629 | 5.62 |
| 13 | 8 | 3 | 2 | 2 / 9 | 0.667 | 0.222 | 0.256 | 4,133 | 3.42 |
| 15 | 11 | 6 | 3 | 2 / 8 | 0.500 | 0.250 | 0.278 | 5,836 | 4.08 |
| 17 | 12 | 7 | 6 | 5 / 6 | 0.857 | 0.833 | 0.838 | 7,638 | 4.07 |
| 19 | 13 | 8 | 7 | 6 / 9 | 0.875 | 0.667 | 0.700 | 7,824 | 4.37 |
| 21 | 12 | 6 | 5.5 | 5 / 8 | 0.917 | 0.625 | 0.667 | 6,472 | 3.49 |
| 23 | 13 | 9 | 6 | 5 / 6 | 0.667 | 0.833 | 0.794 | 6,759 | 4.09 |
| 25 | 8 | 4 | 3 | 3 / 8 | 0.750 | 0.375 | 0.417 | 5,673 | 3.41 |
| 27 | 12 | 8 | 4 | 2 / 7 | 0.500 | 0.286 | 0.313 | 7,866 | 4.26 |
| 29 | 6 | 2 | 1 | 1 / 6 | 0.500 | 0.167 | 0.192 | 2,920 | 3.45 |
| 31 | 8 | 4 | 2.5 | 2 / 3 | 0.625 | 0.667 | 0.658 | 4,551 | 3.82 |
| 33 | 11 | 7 | 3 | 2 / 3 | 0.429 | 0.667 | 0.600 | 7,891 | 4.69 |
| 35 | 9 | 5 | 3 | 2 / 2 | 0.600 | 1.000 | 0.882 | 6,312 | 6.19 |
| 37 | 8 | 3 | 2.5 | 2 / 8 | 0.833 | 0.250 | 0.291 | 5,652 | 2.95 |
| Mean | 10.1 | | | | 0.694 | 0.528 | 0.535 | 6,225 | median 4.07 |

**`lorebase-high-t49-descriptions-repeat`**: The same, asked again (control)

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 11 | 6 | 5 | 5 / 11 | 0.833 | 0.455 | 0.500 | 7,689 | 4.47 |
| 13 | 8 | 3 | 3 | 3 / 9 | 1.000 | 0.333 | 0.385 | 5,270 | 4.22 |
| 15 | 11 | 6 | 3.5 | 2 / 8 | 0.583 | 0.250 | 0.282 | 6,325 | 4.91 |
| 17 | 12 | 7 | 6 | 5 / 6 | 0.857 | 0.833 | 0.838 | 7,638 | 3.70 |
| 19 | 12 | 7 | 6 | 5 / 9 | 0.857 | 0.556 | 0.598 | 6,617 | 4.18 |
| 21 | 10 | 4 | 4 | 4 / 8 | 1.000 | 0.500 | 0.556 | 5,482 | 3.45 |
| 23 | 10 | 6 | 4.5 | 4 / 6 | 0.750 | 0.667 | 0.682 | 6,050 | 3.34 |
| 25 | 8 | 4 | 3 | 3 / 8 | 0.750 | 0.375 | 0.417 | 5,673 | 3.27 |
| 27 | 11 | 7 | 4 | 2 / 7 | 0.571 | 0.286 | 0.317 | 7,743 | 4.55 |
| 29 | 8 | 4 | 2 | 1 / 6 | 0.500 | 0.167 | 0.192 | 4,951 | 3.07 |
| 31 | 8 | 4 | 2.5 | 2 / 3 | 0.625 | 0.667 | 0.658 | 4,585 | 3.39 |
| 33 | 10 | 6 | 3 | 2 / 3 | 0.500 | 0.667 | 0.625 | 5,996 | 3.42 |
| 35 | 7 | 3 | 2.5 | 2 / 2 | 0.833 | 1.000 | 0.962 | 4,485 | 4.12 |
| 37 | 8 | 3 | 2.5 | 2 / 8 | 0.833 | 0.250 | 0.291 | 5,652 | 2.57 |
| Mean | 9.6 | | | | 0.750 | 0.500 | 0.522 | 6,011 | median 3.58 |

**`lorebase-high-t49-characters`**: Descriptions, and also asked for the characters in the scene now

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 10 | 5 | 5 | 5 / 11 | 1.000 | 0.455 | 0.510 | 7,284 | 4.57 |
| 13 | 9 | 4 | 3 | 3 / 9 | 0.750 | 0.333 | 0.375 | 5,615 | 3.83 |
| 15 | 11 | 6 | 3.5 | 2 / 8 | 0.583 | 0.250 | 0.282 | 6,325 | 4.29 |
| 17 | 12 | 7 | 6 | 5 / 6 | 0.857 | 0.833 | 0.838 | 7,638 | 4.47 |
| 19 | 13 | 8 | 6.5 | 6 / 9 | 0.813 | 0.667 | 0.691 | 7,804 | 5.56 |
| 21 | 12 | 6 | 5 | 4 / 8 | 0.833 | 0.500 | 0.543 | 8,156 | 3.90 |
| 23 | 14 | 10 | 6.5 | 5 / 6 | 0.650 | 0.833 | 0.789 | 6,921 | 5.40 |
| 25 | 9 | 5 | 4 | 3 / 8 | 0.800 | 0.375 | 0.420 | 8,002 | 4.03 |
| 27 | 10 | 6 | 3.5 | 2 / 7 | 0.583 | 0.286 | 0.318 | 7,175 | 4.31 |
| 29 | 9 | 5 | 2.5 | 1 / 6 | 0.500 | 0.167 | 0.192 | 6,433 | 3.83 |
| 31 | 9 | 5 | 3.5 | 3 / 3 | 0.700 | 1.000 | 0.921 | 6,067 | 4.00 |
| 33 | 9 | 5 | 2 | 1 / 3 | 0.400 | 0.333 | 0.345 | 5,779 | 5.50 |
| 35 | 8 | 4 | 3 | 2 / 2 | 0.750 | 1.000 | 0.938 | 5,967 | 3.67 |
| 37 | 7 | 2 | 2 | 2 / 8 | 1.000 | 0.250 | 0.294 | 5,307 | 2.98 |
| Mean | 10.1 | | | | 0.730 | 0.520 | 0.533 | 6,748 | median 4.16 |

**`lorebase-high-t49-characters-repeat`**: The same, asked again

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 10 | 5 | 5 | 5 / 11 | 1.000 | 0.455 | 0.510 | 7,284 | 6.48 |
| 13 | 7 | 2 | 2 | 2 / 9 | 1.000 | 0.222 | 0.263 | 5,047 | 3.67 |
| 15 | 11 | 6 | 3.5 | 2 / 8 | 0.583 | 0.250 | 0.282 | 6,325 | 4.28 |
| 17 | 12 | 7 | 6 | 5 / 6 | 0.857 | 0.833 | 0.838 | 7,638 | 4.03 |
| 19 | 17 | 12 | 7 | 6 / 9 | 0.583 | 0.667 | 0.648 | 8,252 | 4.75 |
| 21 | 11 | 5 | 4.5 | 4 / 8 | 0.900 | 0.500 | 0.549 | 6,689 | 3.82 |
| 23 | 12 | 8 | 6 | 5 / 6 | 0.750 | 0.833 | 0.815 | 6,593 | 4.65 |
| 25 | 9 | 5 | 3.5 | 3 / 8 | 0.700 | 0.375 | 0.413 | 6,880 | 3.62 |
| 27 | 11 | 7 | 4 | 2 / 7 | 0.571 | 0.286 | 0.317 | 7,743 | 3.99 |
| 29 | 8 | 4 | 2 | 1 / 6 | 0.500 | 0.167 | 0.192 | 5,869 | 3.29 |
| 31 | 9 | 5 | 3.5 | 3 / 3 | 0.700 | 1.000 | 0.921 | 6,326 | 4.23 |
| 33 | 12 | 8 | 4 | 3 / 3 | 0.500 | 1.000 | 0.833 | 7,627 | 4.65 |
| 35 | 9 | 5 | 3 | 2 / 2 | 0.600 | 1.000 | 0.882 | 6,312 | 4.04 |
| 37 | 8 | 3 | 2.5 | 2 / 8 | 0.833 | 0.250 | 0.291 | 5,652 | 2.77 |
| Mean | 10.4 | | | | 0.720 | 0.560 | 0.554 | 6,731 | median 4.03 |

</details>

<details><summary>T50: 6 arms, scene by scene</summary>

**`lorebase-fast-t50-control`**: Fast and Cheap [Jev] asked about all 313 entries, as built (control)

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 14 | 9 | 6 | 5 / 11 | 0.667 | 0.455 | 0.485 | 6,514 | 0.74 |
| 13 | 13 | 8 | 4 | 4 / 9 | 0.500 | 0.444 | 0.455 | 6,467 | 0.37 |
| 15 | 13 | 8 | 4.5 | 4 / 8 | 0.563 | 0.500 | 0.511 | 5,320 | 0.34 |
| 17 | 15 | 10 | 6 | 5 / 6 | 0.600 | 0.833 | 0.773 | 6,761 | 0.41 |
| 19 | 17 | 12 | 6 | 5 / 9 | 0.500 | 0.556 | 0.543 | 6,727 | 0.39 |
| 21 | 21 | 15 | 8 | 7 / 8 | 0.533 | 0.875 | 0.776 | 6,766 | 0.38 |
| 23 | 19 | 15 | 8.5 | 5 / 6 | 0.567 | 0.833 | 0.762 | 6,824 | 0.36 |
| 25 | 12 | 8 | 6 | 6 / 8 | 0.750 | 0.750 | 0.750 | 6,624 | 0.34 |
| 27 | 14 | 10 | 4 | 2 / 7 | 0.400 | 0.286 | 0.303 | 6,878 | 0.39 |
| 29 | 17 | 13 | 4.5 | 3 / 6 | 0.346 | 0.500 | 0.459 | 6,980 | 0.35 |
| 31 | 16 | 12 | 2.5 | 2 / 3 | 0.208 | 0.667 | 0.463 | 6,970 | 0.44 |
| 33 | 17 | 13 | 2 | 1 / 3 | 0.154 | 0.333 | 0.270 | 6,956 | 0.38 |
| 35 | 12 | 8 | 3 | 2 / 2 | 0.375 | 1.000 | 0.750 | 6,680 | 0.34 |
| 37 | 11 | 6 | 2 | 1 / 8 | 0.333 | 0.125 | 0.143 | 6,260 | 0.36 |
| Mean | 15.1 | | | | 0.464 | 0.583 | 0.532 | 6,623 | median 0.37 |

**`lorebase-fast-t50-control-repeat`**: The same, asked again (control)

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 14 | 9 | 6 | 5 / 11 | 0.667 | 0.455 | 0.485 | 6,514 | 0.40 |
| 13 | 13 | 8 | 4 | 4 / 9 | 0.500 | 0.444 | 0.455 | 6,467 | 0.42 |
| 15 | 13 | 8 | 5 | 4 / 8 | 0.625 | 0.500 | 0.521 | 6,457 | 0.35 |
| 17 | 16 | 11 | 5 | 4 / 6 | 0.455 | 0.667 | 0.610 | 6,842 | 0.37 |
| 19 | 17 | 12 | 6 | 5 / 9 | 0.500 | 0.556 | 0.543 | 6,727 | 0.35 |
| 21 | 22 | 16 | 8 | 7 / 8 | 0.500 | 0.875 | 0.761 | 6,964 | 0.34 |
| 23 | 20 | 16 | 8.5 | 5 / 6 | 0.531 | 0.833 | 0.748 | 6,904 | 0.32 |
| 25 | 12 | 8 | 6 | 6 / 8 | 0.750 | 0.750 | 0.750 | 6,209 | 0.43 |
| 27 | 15 | 11 | 3.5 | 1 / 7 | 0.318 | 0.143 | 0.161 | 6,843 | 0.36 |
| 29 | 17 | 13 | 4.5 | 3 / 6 | 0.346 | 0.500 | 0.459 | 6,980 | 0.41 |
| 31 | 19 | 15 | 1.5 | 1 / 3 | 0.100 | 0.333 | 0.227 | 7,056 | 0.45 |
| 33 | 17 | 13 | 2 | 1 / 3 | 0.154 | 0.333 | 0.270 | 7,018 | 0.35 |
| 35 | 12 | 8 | 3.5 | 2 / 2 | 0.438 | 1.000 | 0.795 | 6,682 | 0.36 |
| 37 | 10 | 5 | 2 | 1 / 8 | 0.400 | 0.125 | 0.145 | 6,162 | 0.34 |
| Mean | 15.5 | | | | 0.449 | 0.537 | 0.495 | 6,702 | median 0.36 |

**`lorebase-fast-t50-descriptions`**: Each Jev question ending in its entry's description

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 14 | 9 | 5.5 | 4 / 11 | 0.611 | 0.364 | 0.396 | 6,551 | 0.39 |
| 13 | 9 | 4 | 3 | 3 / 9 | 0.750 | 0.333 | 0.375 | 6,466 | 0.43 |
| 15 | 15 | 10 | 4.5 | 3 / 8 | 0.450 | 0.375 | 0.388 | 6,754 | 0.46 |
| 17 | 10 | 5 | 3 | 3 / 6 | 0.600 | 0.500 | 0.517 | 6,473 | 0.45 |
| 19 | 22 | 17 | 7 | 5 / 9 | 0.412 | 0.556 | 0.519 | 7,153 | 0.44 |
| 21 | 16 | 10 | 7 | 7 / 8 | 0.700 | 0.875 | 0.833 | 6,803 | 0.44 |
| 23 | 20 | 16 | 7.5 | 5 / 6 | 0.469 | 0.833 | 0.721 | 7,039 | 0.57 |
| 25 | 12 | 8 | 5 | 5 / 8 | 0.625 | 0.625 | 0.625 | 6,754 | 0.51 |
| 27 | 14 | 10 | 3 | 2 / 7 | 0.300 | 0.286 | 0.288 | 6,793 | 0.49 |
| 29 | 20 | 16 | 4 | 2 / 6 | 0.250 | 0.333 | 0.313 | 7,054 | 0.46 |
| 31 | 17 | 13 | 3 | 2 / 3 | 0.231 | 0.667 | 0.484 | 7,054 | 0.43 |
| 33 | 14 | 10 | 2.5 | 1 / 3 | 0.250 | 0.333 | 0.313 | 6,973 | 0.44 |
| 35 | 10 | 6 | 2 | 1 / 2 | 0.333 | 0.500 | 0.455 | 6,665 | 0.53 |
| 37 | 11 | 6 | 2.5 | 2 / 8 | 0.417 | 0.250 | 0.272 | 6,665 | 0.40 |
| Mean | 14.6 | | | | 0.457 | 0.488 | 0.464 | 6,800 | median 0.45 |

**`lorebase-fast-t50-descriptions-repeat`**: The same, asked again

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 22 | 17 | 8 | 6 / 11 | 0.471 | 0.545 | 0.529 | 6,950 | 0.43 |
| 13 | 9 | 4 | 3 | 3 / 9 | 0.750 | 0.333 | 0.375 | 6,466 | 0.47 |
| 15 | 15 | 10 | 4.5 | 3 / 8 | 0.450 | 0.375 | 0.388 | 6,754 | 0.47 |
| 17 | 10 | 5 | 3 | 3 / 6 | 0.600 | 0.500 | 0.517 | 6,473 | 0.42 |
| 19 | 15 | 10 | 6 | 5 / 9 | 0.600 | 0.556 | 0.564 | 6,834 | 0.48 |
| 21 | 16 | 10 | 7 | 7 / 8 | 0.700 | 0.875 | 0.833 | 6,757 | 0.42 |
| 23 | 22 | 18 | 8.5 | 5 / 6 | 0.472 | 0.833 | 0.723 | 7,086 | 0.48 |
| 25 | 12 | 8 | 5 | 5 / 8 | 0.625 | 0.625 | 0.625 | 6,754 | 0.49 |
| 27 | 14 | 10 | 2.5 | 1 / 7 | 0.250 | 0.143 | 0.156 | 6,803 | 0.49 |
| 29 | 17 | 13 | 2 | 1 / 6 | 0.154 | 0.167 | 0.164 | 6,970 | 0.45 |
| 31 | 17 | 13 | 3 | 2 / 3 | 0.231 | 0.667 | 0.484 | 7,054 | 0.44 |
| 33 | 14 | 10 | 2.5 | 1 / 3 | 0.250 | 0.333 | 0.313 | 6,973 | 0.44 |
| 35 | 10 | 6 | 2 | 1 / 2 | 0.333 | 0.500 | 0.455 | 6,665 | 0.50 |
| 37 | 12 | 7 | 2.5 | 2 / 8 | 0.357 | 0.250 | 0.266 | 6,668 | 0.43 |
| Mean | 14.6 | | | | 0.446 | 0.479 | 0.456 | 6,801 | median 0.46 |

**`lorebase-fast-t50-characters`**: Descriptions, and Jev told the reply needs the characters in the scene

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 15 | 10 | 6 | 5 / 11 | 0.600 | 0.455 | 0.478 | 6,627 | 0.44 |
| 13 | 14 | 9 | 4 | 4 / 9 | 0.444 | 0.444 | 0.444 | 6,654 | 0.40 |
| 15 | 16 | 11 | 4.5 | 3 / 8 | 0.409 | 0.375 | 0.381 | 6,757 | 0.41 |
| 17 | 15 | 10 | 6.5 | 5 / 6 | 0.650 | 0.833 | 0.789 | 6,792 | 0.43 |
| 19 | 15 | 10 | 6.5 | 5 / 9 | 0.650 | 0.556 | 0.572 | 6,886 | 0.45 |
| 21 | 16 | 10 | 7.5 | 7 / 8 | 0.750 | 0.875 | 0.847 | 6,753 | 0.42 |
| 23 | 12 | 8 | 6 | 5 / 6 | 0.750 | 0.833 | 0.815 | 6,821 | 0.43 |
| 25 | 13 | 9 | 5.5 | 5 / 8 | 0.611 | 0.625 | 0.622 | 6,793 | 0.41 |
| 27 | 13 | 9 | 2.5 | 1 / 7 | 0.278 | 0.143 | 0.158 | 6,784 | 0.40 |
| 29 | 18 | 14 | 2 | 1 / 6 | 0.143 | 0.167 | 0.161 | 7,077 | 0.40 |
| 31 | 16 | 12 | 3 | 2 / 3 | 0.250 | 0.667 | 0.500 | 6,946 | 0.42 |
| 33 | 16 | 12 | 3 | 2 / 3 | 0.250 | 0.667 | 0.500 | 6,971 | 0.41 |
| 35 | 11 | 7 | 2 | 1 / 2 | 0.286 | 0.500 | 0.435 | 6,668 | 0.59 |
| 37 | 12 | 7 | 2.5 | 2 / 8 | 0.357 | 0.250 | 0.266 | 6,668 | 0.43 |
| Mean | 14.4 | | | | 0.459 | 0.528 | 0.498 | 6,800 | median 0.42 |

**`lorebase-fast-t50-characters-repeat`**: The same, asked again

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 15 | 10 | 6 | 5 / 11 | 0.600 | 0.455 | 0.478 | 6,627 | 0.42 |
| 13 | 14 | 9 | 4 | 4 / 9 | 0.444 | 0.444 | 0.444 | 6,654 | 0.45 |
| 15 | 16 | 11 | 4.5 | 3 / 8 | 0.409 | 0.375 | 0.381 | 6,757 | 0.39 |
| 17 | 15 | 10 | 6.5 | 5 / 6 | 0.650 | 0.833 | 0.789 | 6,792 | 0.48 |
| 19 | 16 | 11 | 6.5 | 5 / 9 | 0.591 | 0.556 | 0.562 | 6,889 | 0.46 |
| 21 | 17 | 11 | 7 | 6 / 8 | 0.636 | 0.750 | 0.724 | 6,826 | 0.42 |
| 23 | 12 | 8 | 6 | 5 / 6 | 0.750 | 0.833 | 0.815 | 6,821 | 0.42 |
| 25 | 13 | 9 | 5.5 | 5 / 8 | 0.611 | 0.625 | 0.622 | 6,793 | 0.47 |
| 27 | 14 | 10 | 3 | 2 / 7 | 0.300 | 0.286 | 0.288 | 6,793 | 0.43 |
| 29 | 18 | 14 | 2.5 | 1 / 6 | 0.179 | 0.167 | 0.169 | 7,008 | 0.42 |
| 31 | 16 | 12 | 3 | 2 / 3 | 0.250 | 0.667 | 0.500 | 6,946 | 0.44 |
| 33 | 15 | 11 | 2.5 | 1 / 3 | 0.227 | 0.333 | 0.305 | 6,976 | 0.41 |
| 35 | 11 | 7 | 2 | 1 / 2 | 0.286 | 0.500 | 0.435 | 6,668 | 0.45 |
| 37 | 12 | 7 | 2.5 | 2 / 8 | 0.357 | 0.250 | 0.266 | 6,668 | 0.40 |
| Mean | 14.6 | | | | 0.449 | 0.505 | 0.484 | 6,801 | median 0.43 |

</details>

<details><summary>T52: 4 arms, scene by scene</summary>

**`lorebase-high-t52-two-calls`**: T49's pick, its keys and descriptions from 2 calls (control)

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 10 | 5 | 5 | 5 / 11 | 1.000 | 0.455 | 0.510 | 7,284 | 4.56 |
| 13 | 9 | 4 | 3 | 3 / 9 | 0.750 | 0.333 | 0.375 | 6,577 | 4.75 |
| 15 | 12 | 7 | 3 | 2 / 8 | 0.429 | 0.250 | 0.273 | 6,389 | 4.56 |
| 17 | 12 | 7 | 6.5 | 6 / 6 | 0.929 | 1.000 | 0.985 | 7,269 | 4.61 |
| 19 | 16 | 11 | 4 | 3 / 9 | 0.364 | 0.333 | 0.339 | 5,621 | 5.45 |
| 21 | 12 | 6 | 5 | 4 / 8 | 0.833 | 0.500 | 0.543 | 8,156 | 3.88 |
| 23 | 10 | 6 | 5.5 | 5 / 6 | 0.917 | 0.833 | 0.849 | 6,074 | 3.87 |
| 25 | 10 | 6 | 4.5 | 4 / 8 | 0.750 | 0.500 | 0.536 | 7,156 | 5.10 |
| 27 | 11 | 7 | 4 | 2 / 7 | 0.571 | 0.286 | 0.317 | 7,743 | 4.50 |
| 29 | 10 | 6 | 2.5 | 1 / 6 | 0.417 | 0.167 | 0.189 | 6,697 | 3.94 |
| 31 | 11 | 7 | 4 | 3 / 3 | 0.571 | 1.000 | 0.870 | 7,109 | 5.03 |
| 33 | 9 | 5 | 2 | 1 / 3 | 0.400 | 0.333 | 0.345 | 5,779 | 4.05 |
| 35 | 8 | 4 | 3 | 2 / 2 | 0.750 | 1.000 | 0.938 | 5,967 | 3.81 |
| 37 | 8 | 3 | 2.5 | 2 / 8 | 0.833 | 0.250 | 0.291 | 5,652 | 4.10 |
| Mean | 10.6 | | | | 0.680 | 0.517 | 0.526 | 6,677 | median 4.53 |

**`lorebase-high-t52-two-calls-repeat`**: The same, asked again (control)

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 11 | 6 | 6 | 6 / 11 | 1.000 | 0.545 | 0.600 | 7,629 | 4.56 |
| 13 | 8 | 3 | 3 | 3 / 9 | 1.000 | 0.333 | 0.385 | 5,270 | 4.08 |
| 15 | 12 | 7 | 3.5 | 2 / 8 | 0.500 | 0.250 | 0.278 | 6,481 | 4.93 |
| 17 | 11 | 6 | 5.5 | 5 / 6 | 0.917 | 0.833 | 0.849 | 6,993 | 4.14 |
| 19 | 12 | 7 | 6 | 5 / 9 | 0.857 | 0.556 | 0.598 | 7,179 | 10.23 |
| 21 | 10 | 4 | 4 | 4 / 8 | 1.000 | 0.500 | 0.556 | 5,482 | 3.88 |
| 23 | 12 | 8 | 6 | 5 / 6 | 0.750 | 0.833 | 0.815 | 6,561 | 4.60 |
| 25 | 10 | 6 | 4 | 3 / 8 | 0.667 | 0.375 | 0.411 | 8,347 | 5.29 |
| 27 | 10 | 6 | 3.5 | 2 / 7 | 0.583 | 0.286 | 0.318 | 7,175 | 4.02 |
| 29 | 7 | 3 | 1.5 | 1 / 6 | 0.500 | 0.167 | 0.192 | 4,387 | 3.99 |
| 31 | 9 | 5 | 3.5 | 3 / 3 | 0.700 | 1.000 | 0.921 | 6,326 | 4.27 |
| 33 | 9 | 5 | 1.5 | 1 / 3 | 0.300 | 0.333 | 0.326 | 5,471 | 4.82 |
| 35 | 8 | 4 | 3 | 2 / 2 | 0.750 | 1.000 | 0.938 | 5,967 | 3.81 |
| 37 | 8 | 3 | 2.5 | 2 / 8 | 0.833 | 0.250 | 0.291 | 5,652 | 3.05 |
| Mean | 9.8 | | | | 0.740 | 0.519 | 0.534 | 6,351 | median 4.21 |

**`lorebase-high-t52-one-call`**: High Accuracy as it ships: keys and descriptions from 1 call, and the characters line

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 11 | 6 | 5 | 5 / 11 | 0.833 | 0.455 | 0.500 | 7,467 | 5.15 |
| 13 | 9 | 4 | 3 | 3 / 9 | 0.750 | 0.333 | 0.375 | 5,615 | 3.82 |
| 15 | 12 | 7 | 3.5 | 2 / 8 | 0.500 | 0.250 | 0.278 | 6,481 | 5.31 |
| 17 | 11 | 6 | 5.5 | 5 / 6 | 0.917 | 0.833 | 0.849 | 6,993 | 5.64 |
| 19 | 12 | 7 | 6 | 5 / 9 | 0.857 | 0.556 | 0.598 | 7,179 | 4.47 |
| 21 | 12 | 6 | 5.5 | 5 / 8 | 0.917 | 0.625 | 0.667 | 7,334 | 5.59 |
| 23 | 12 | 8 | 5.5 | 4 / 6 | 0.688 | 0.667 | 0.671 | 6,501 | 4.70 |
| 25 | 12 | 8 | 5.5 | 5 / 8 | 0.688 | 0.625 | 0.637 | 8,196 | 6.02 |
| 27 | 11 | 7 | 4 | 2 / 7 | 0.571 | 0.286 | 0.317 | 7,743 | 4.23 |
| 29 | 9 | 5 | 2.5 | 1 / 6 | 0.500 | 0.167 | 0.192 | 5,953 | 4.65 |
| 31 | 10 | 6 | 3.5 | 3 / 3 | 0.583 | 1.000 | 0.875 | 6,678 | 5.93 |
| 33 | 10 | 6 | 3 | 2 / 3 | 0.500 | 0.667 | 0.625 | 7,246 | 5.10 |
| 35 | 8 | 4 | 3 | 2 / 2 | 0.750 | 1.000 | 0.938 | 5,967 | 6.49 |
| 37 | 8 | 3 | 2.5 | 2 / 8 | 0.833 | 0.250 | 0.291 | 5,652 | 3.46 |
| Mean | 10.5 | | | | 0.706 | 0.551 | 0.558 | 6,786 | median 5.12 |

**`lorebase-high-t52-one-call-repeat`**: The same, asked again

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 10 | 5 | 5 | 5 / 11 | 1.000 | 0.455 | 0.510 | 7,284 | 3.98 |
| 13 | 9 | 4 | 3 | 3 / 9 | 0.750 | 0.333 | 0.375 | 5,615 | 4.81 |
| 15 | 9 | 4 | 2.5 | 2 / 8 | 0.625 | 0.250 | 0.284 | 5,475 | 4.26 |
| 17 | 10 | 5 | 5 | 5 / 6 | 1.000 | 0.833 | 0.862 | 6,648 | 4.13 |
| 19 | 12 | 7 | 6.5 | 6 / 9 | 0.929 | 0.667 | 0.707 | 7,715 | 6.20 |
| 21 | 11 | 5 | 4.5 | 4 / 8 | 0.900 | 0.500 | 0.549 | 5,827 | 4.02 |
| 23 | 12 | 8 | 6.5 | 5 / 6 | 0.813 | 0.833 | 0.829 | 6,557 | 5.11 |
| 25 | 8 | 4 | 3.5 | 3 / 8 | 0.875 | 0.375 | 0.423 | 6,535 | 3.40 |
| 27 | 11 | 7 | 4 | 2 / 7 | 0.571 | 0.286 | 0.317 | 7,743 | 5.36 |
| 29 | 8 | 4 | 2 | 1 / 6 | 0.500 | 0.167 | 0.192 | 5,869 | 4.34 |
| 31 | 9 | 5 | 3.5 | 3 / 3 | 0.700 | 1.000 | 0.921 | 6,326 | 4.51 |
| 33 | 10 | 6 | 3 | 2 / 3 | 0.500 | 0.667 | 0.625 | 7,246 | 4.99 |
| 35 | 9 | 5 | 3 | 2 / 2 | 0.600 | 1.000 | 0.882 | 6,312 | 4.20 |
| 37 | 7 | 2 | 2 | 2 / 8 | 1.000 | 0.250 | 0.294 | 5,307 | 2.69 |
| Mean | 9.6 | | | | 0.769 | 0.544 | 0.555 | 6,461 | median 4.30 |

</details>

<details><summary>T53: 4 arms, scene by scene</summary>

**`lorebase-high-t53-as-built`**: High Accuracy as built in VectFox 4.0.0: its own keys and descriptions, and its own pick

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 10 | 5 | 5 | 5 / 11 | 1.000 | 0.455 | 0.510 | 7,284 | 5.72 |
| 13 | 10 | 5 | 3 | 3 / 9 | 0.600 | 0.333 | 0.366 | 6,922 | 3.79 |
| 15 | 10 | 5 | 3 | 2 / 8 | 0.600 | 0.250 | 0.283 | 6,120 | 4.32 |
| 17 | 12 | 7 | 6 | 5 / 6 | 0.857 | 0.833 | 0.838 | 7,638 | 4.70 |
| 19 | 15 | 10 | 5.5 | 5 / 9 | 0.550 | 0.556 | 0.554 | 7,680 | 5.52 |
| 21 | 10 | 4 | 4 | 4 / 8 | 1.000 | 0.500 | 0.556 | 5,482 | 3.08 |
| 23 | 15 | 11 | 7.5 | 6 / 6 | 0.682 | 1.000 | 0.915 | 7,566 | 5.61 |
| 25 | 9 | 5 | 3.5 | 3 / 8 | 0.700 | 0.375 | 0.413 | 6,880 | 4.53 |
| 27 | 11 | 7 | 4 | 2 / 7 | 0.571 | 0.286 | 0.317 | 7,743 | 4.35 |
| 29 | 8 | 4 | 2 | 1 / 6 | 0.500 | 0.167 | 0.192 | 5,869 | 4.37 |
| 31 | 11 | 7 | 3.5 | 3 / 3 | 0.500 | 1.000 | 0.833 | 6,792 | 5.32 |
| 33 | 10 | 6 | 3 | 2 / 3 | 0.500 | 0.667 | 0.625 | 7,246 | 4.70 |
| 35 | 9 | 5 | 3 | 2 / 2 | 0.600 | 1.000 | 0.882 | 6,080 | 4.43 |
| 37 | 8 | 3 | 2.5 | 2 / 8 | 0.833 | 0.250 | 0.291 | 5,652 | 3.78 |
| Mean | 10.6 | | | | 0.678 | 0.548 | 0.541 | 6,782 | median 4.48 |

**`lorebase-high-t53-as-built-repeat`**: The same, asked again

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 10 | 5 | 5 | 5 / 11 | 1.000 | 0.455 | 0.510 | 7,284 | 4.84 |
| 13 | 9 | 4 | 3 | 3 / 9 | 0.750 | 0.333 | 0.375 | 6,577 | 4.00 |
| 15 | 10 | 5 | 2.5 | 2 / 8 | 0.500 | 0.250 | 0.278 | 5,631 | 4.05 |
| 17 | 13 | 8 | 7 | 6 / 6 | 0.875 | 1.000 | 0.972 | 7,914 | 4.61 |
| 19 | 11 | 6 | 5.5 | 5 / 9 | 0.917 | 0.556 | 0.603 | 7,070 | 5.29 |
| 21 | 11 | 5 | 5 | 5 / 8 | 1.000 | 0.625 | 0.676 | 6,127 | 3.75 |
| 23 | 12 | 8 | 7 | 6 / 6 | 0.875 | 1.000 | 0.972 | 6,881 | 5.15 |
| 25 | 10 | 6 | 4 | 3 / 8 | 0.667 | 0.375 | 0.411 | 8,347 | 5.49 |
| 27 | 10 | 6 | 3 | 1 / 7 | 0.500 | 0.143 | 0.167 | 6,261 | 3.90 |
| 29 | 8 | 4 | 2 | 1 / 6 | 0.500 | 0.167 | 0.192 | 5,869 | 3.69 |
| 31 | 11 | 7 | 3.5 | 3 / 3 | 0.500 | 1.000 | 0.833 | 6,792 | 6.22 |
| 33 | 12 | 8 | 4 | 3 / 3 | 0.500 | 1.000 | 0.833 | 7,493 | 5.17 |
| 35 | 8 | 4 | 3 | 2 / 2 | 0.750 | 1.000 | 0.938 | 5,967 | 5.09 |
| 37 | 8 | 3 | 2.5 | 2 / 8 | 0.833 | 0.250 | 0.291 | 5,652 | 3.61 |
| Mean | 10.2 | | | | 0.726 | 0.582 | 0.575 | 6,705 | median 4.72 |

**`lorebase-high-t53-one-call-beside-built`**: T52's 1-call pick, run beside it (control)

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 10 | 5 | 5 | 5 / 11 | 1.000 | 0.455 | 0.510 | 7,284 | 4.52 |
| 13 | 10 | 5 | 3 | 3 / 9 | 0.600 | 0.333 | 0.366 | 6,922 | 3.63 |
| 15 | 11 | 6 | 3.5 | 2 / 8 | 0.583 | 0.250 | 0.282 | 6,325 | 5.17 |
| 17 | 12 | 7 | 6 | 5 / 6 | 0.857 | 0.833 | 0.838 | 7,638 | 4.19 |
| 19 | 10 | 5 | 4.5 | 4 / 9 | 0.900 | 0.444 | 0.495 | 5,763 | 4.90 |
| 21 | 13 | 7 | 5.5 | 4 / 8 | 0.786 | 0.500 | 0.539 | 8,501 | 5.47 |
| 23 | 12 | 8 | 7 | 6 / 6 | 0.875 | 1.000 | 0.972 | 7,040 | 4.22 |
| 25 | 10 | 6 | 5 | 4 / 8 | 0.833 | 0.500 | 0.543 | 8,278 | 5.92 |
| 27 | 11 | 7 | 4 | 2 / 7 | 0.571 | 0.286 | 0.317 | 7,743 | 4.25 |
| 29 | 8 | 4 | 2 | 1 / 6 | 0.500 | 0.167 | 0.192 | 5,869 | 4.01 |
| 31 | 11 | 7 | 3.5 | 3 / 3 | 0.500 | 1.000 | 0.833 | 7,135 | 4.36 |
| 33 | 12 | 8 | 3.5 | 2 / 3 | 0.438 | 0.667 | 0.603 | 7,755 | 5.05 |
| 35 | 8 | 4 | 3 | 2 / 2 | 0.750 | 1.000 | 0.938 | 5,967 | 3.77 |
| 37 | 7 | 2 | 2 | 2 / 8 | 1.000 | 0.250 | 0.294 | 5,307 | 1.70 |
| Mean | 10.4 | | | | 0.728 | 0.549 | 0.552 | 6,966 | median 4.30 |

**`lorebase-high-t53-one-call-beside-built-repeat`**: The same, asked again (control)

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 11 | 6 | 5 | 5 / 11 | 0.833 | 0.455 | 0.500 | 7,525 | 4.90 |
| 13 | 9 | 4 | 3 | 3 / 9 | 0.750 | 0.333 | 0.375 | 5,615 | 4.74 |
| 15 | 10 | 5 | 3 | 2 / 8 | 0.600 | 0.250 | 0.283 | 6,120 | 4.35 |
| 17 | 13 | 8 | 7 | 6 / 6 | 0.875 | 1.000 | 0.972 | 7,421 | 6.00 |
| 19 | 11 | 6 | 5.5 | 5 / 9 | 0.917 | 0.556 | 0.603 | 7,070 | 4.75 |
| 21 | 10 | 4 | 4 | 4 / 8 | 1.000 | 0.500 | 0.556 | 5,482 | 3.77 |
| 23 | 13 | 9 | 6 | 5 / 6 | 0.667 | 0.833 | 0.794 | 6,806 | 5.43 |
| 25 | 10 | 6 | 4 | 3 / 8 | 0.667 | 0.375 | 0.411 | 8,347 | 5.20 |
| 27 | 10 | 6 | 3.5 | 2 / 7 | 0.583 | 0.286 | 0.318 | 7,175 | 6.44 |
| 29 | 8 | 4 | 2 | 1 / 6 | 0.500 | 0.167 | 0.192 | 5,869 | 3.26 |
| 31 | 10 | 6 | 4 | 3 / 3 | 0.667 | 1.000 | 0.909 | 6,464 | 5.21 |
| 33 | 11 | 7 | 4 | 3 / 3 | 0.571 | 1.000 | 0.870 | 7,463 | 5.15 |
| 35 | 10 | 6 | 3 | 2 / 2 | 0.500 | 1.000 | 0.833 | 6,425 | 4.41 |
| 37 | 8 | 3 | 2.5 | 2 / 8 | 0.833 | 0.250 | 0.291 | 5,652 | 3.38 |
| Mean | 10.3 | | | | 0.712 | 0.572 | 0.565 | 6,674 | median 4.82 |

</details>

<details><summary>T54: 12 arms, scene by scene</summary>

**`lorebase-fast-t54-control`**: Fast and Cheap [Jev] asked about all 313 entries, on the keys before VectFox 4.0.0 (control)

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 14 | 9 | 6 | 5 / 11 | 0.667 | 0.455 | 0.485 | 6,514 | 0.74 |
| 13 | 10 | 5 | 3 | 3 / 9 | 0.600 | 0.333 | 0.366 | 6,442 | 0.39 |
| 15 | 11 | 6 | 4 | 4 / 8 | 0.667 | 0.500 | 0.526 | 4,330 | 0.39 |
| 17 | 15 | 10 | 6 | 5 / 6 | 0.600 | 0.833 | 0.773 | 6,805 | 0.37 |
| 19 | 17 | 12 | 6 | 5 / 9 | 0.500 | 0.556 | 0.543 | 6,727 | 0.44 |
| 21 | 20 | 14 | 8 | 7 / 8 | 0.571 | 0.875 | 0.791 | 6,617 | 0.43 |
| 23 | 20 | 16 | 8.5 | 5 / 6 | 0.531 | 0.833 | 0.748 | 6,973 | 0.38 |
| 25 | 13 | 9 | 6 | 6 / 8 | 0.667 | 0.750 | 0.732 | 6,554 | 0.45 |
| 27 | 14 | 10 | 4 | 2 / 7 | 0.400 | 0.286 | 0.303 | 6,878 | 0.40 |
| 29 | 17 | 13 | 4.5 | 3 / 6 | 0.346 | 0.500 | 0.459 | 6,980 | 0.37 |
| 31 | 13 | 9 | 2.5 | 2 / 3 | 0.278 | 0.667 | 0.521 | 6,715 | 0.40 |
| 33 | 18 | 14 | 2 | 1 / 3 | 0.143 | 0.333 | 0.263 | 7,056 | 0.39 |
| 35 | 12 | 8 | 3 | 2 / 2 | 0.375 | 1.000 | 0.750 | 6,680 | 0.43 |
| 37 | 9 | 4 | 2 | 1 / 8 | 0.500 | 0.125 | 0.147 | 6,013 | 0.41 |
| Mean | 14.5 | | | | 0.489 | 0.575 | 0.529 | 6,520 | median 0.40 |

**`lorebase-fast-t54-control-repeat`**: The same, asked again (control)

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 13 | 8 | 5.5 | 5 / 11 | 0.688 | 0.455 | 0.488 | 6,460 | 0.39 |
| 13 | 12 | 7 | 4 | 4 / 9 | 0.571 | 0.444 | 0.465 | 6,332 | 0.39 |
| 15 | 12 | 7 | 5 | 5 / 8 | 0.714 | 0.625 | 0.641 | 5,719 | 0.36 |
| 17 | 16 | 11 | 5 | 4 / 6 | 0.455 | 0.667 | 0.610 | 6,802 | 0.37 |
| 19 | 17 | 12 | 6 | 5 / 9 | 0.500 | 0.556 | 0.543 | 6,727 | 0.39 |
| 21 | 20 | 14 | 8 | 7 / 8 | 0.571 | 0.875 | 0.791 | 6,905 | 0.41 |
| 23 | 20 | 16 | 8.5 | 5 / 6 | 0.531 | 0.833 | 0.748 | 6,973 | 0.39 |
| 25 | 12 | 8 | 6 | 6 / 8 | 0.750 | 0.750 | 0.750 | 6,624 | 0.39 |
| 27 | 15 | 11 | 3 | 1 / 7 | 0.273 | 0.143 | 0.158 | 6,828 | 0.43 |
| 29 | 12 | 8 | 3.5 | 2 / 6 | 0.438 | 0.333 | 0.350 | 6,724 | 0.43 |
| 31 | 18 | 14 | 2.5 | 2 / 3 | 0.179 | 0.667 | 0.431 | 6,946 | 0.43 |
| 33 | 17 | 13 | 2 | 1 / 3 | 0.154 | 0.333 | 0.270 | 6,934 | 0.41 |
| 35 | 12 | 8 | 3 | 2 / 2 | 0.375 | 1.000 | 0.750 | 6,680 | 0.39 |
| 37 | 9 | 4 | 2 | 1 / 8 | 0.500 | 0.125 | 0.147 | 6,013 | 0.37 |
| Mean | 14.6 | | | | 0.478 | 0.558 | 0.510 | 6,619 | median 0.39 |

**`lorebase-fast-t54-one-call-keys`**: The same, on the keys VectFox 4.0.0 writes

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 12 | 7 | 4.5 | 4 / 11 | 0.643 | 0.364 | 0.398 | 6,543 | 0.37 |
| 13 | 12 | 7 | 5 | 5 / 9 | 0.714 | 0.556 | 0.581 | 6,720 | 0.47 |
| 15 | 13 | 8 | 4.5 | 3 / 8 | 0.563 | 0.375 | 0.402 | 6,469 | 0.41 |
| 17 | 9 | 4 | 3 | 3 / 6 | 0.750 | 0.500 | 0.536 | 6,489 | 0.36 |
| 19 | 16 | 11 | 7.5 | 6 / 9 | 0.682 | 0.667 | 0.670 | 6,774 | 0.49 |
| 21 | 17 | 11 | 7.5 | 7 / 8 | 0.682 | 0.875 | 0.828 | 6,771 | 0.42 |
| 23 | 17 | 13 | 7 | 4 / 6 | 0.538 | 0.667 | 0.636 | 6,601 | 0.38 |
| 25 | 11 | 7 | 6 | 6 / 8 | 0.857 | 0.750 | 0.769 | 6,060 | 0.52 |
| 27 | 12 | 8 | 2.5 | 1 / 7 | 0.313 | 0.143 | 0.160 | 6,653 | 0.38 |
| 29 | 16 | 12 | 4 | 2 / 6 | 0.333 | 0.333 | 0.333 | 6,757 | 0.37 |
| 31 | 13 | 9 | 3 | 3 / 3 | 0.333 | 1.000 | 0.714 | 6,762 | 0.40 |
| 33 | 16 | 12 | 2 | 1 / 3 | 0.167 | 0.333 | 0.278 | 7,051 | 0.43 |
| 35 | 12 | 8 | 3.5 | 2 / 2 | 0.438 | 1.000 | 0.795 | 6,682 | 0.55 |
| 37 | 9 | 4 | 2 | 1 / 8 | 0.500 | 0.125 | 0.147 | 6,013 | 0.40 |
| Mean | 13.2 | | | | 0.537 | 0.549 | 0.518 | 6,596 | median 0.41 |

**`lorebase-fast-t54-one-call-keys-repeat`**: The same, asked again

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 13 | 8 | 6.5 | 6 / 11 | 0.813 | 0.545 | 0.584 | 6,674 | 0.38 |
| 13 | 9 | 4 | 3 | 3 / 9 | 0.750 | 0.333 | 0.375 | 6,466 | 0.36 |
| 15 | 14 | 9 | 3.5 | 3 / 8 | 0.389 | 0.375 | 0.378 | 6,558 | 0.36 |
| 17 | 9 | 4 | 3 | 3 / 6 | 0.750 | 0.500 | 0.536 | 6,489 | 0.43 |
| 19 | 16 | 11 | 7 | 6 / 9 | 0.636 | 0.667 | 0.660 | 6,787 | 0.39 |
| 21 | 17 | 11 | 7.5 | 7 / 8 | 0.682 | 0.875 | 0.828 | 6,771 | 0.47 |
| 23 | 18 | 14 | 7.5 | 5 / 6 | 0.536 | 0.833 | 0.750 | 6,956 | 0.40 |
| 25 | 12 | 8 | 6 | 6 / 8 | 0.750 | 0.750 | 0.750 | 6,624 | 0.40 |
| 27 | 12 | 8 | 2.5 | 1 / 7 | 0.313 | 0.143 | 0.160 | 6,653 | 0.44 |
| 29 | 14 | 10 | 5 | 3 / 6 | 0.500 | 0.500 | 0.500 | 6,650 | 0.38 |
| 31 | 13 | 9 | 3 | 3 / 3 | 0.333 | 1.000 | 0.714 | 6,762 | 0.38 |
| 33 | 16 | 12 | 2 | 1 / 3 | 0.167 | 0.333 | 0.278 | 7,051 | 0.42 |
| 35 | 12 | 8 | 3 | 2 / 2 | 0.375 | 1.000 | 0.750 | 6,606 | 0.39 |
| 37 | 11 | 6 | 2 | 1 / 8 | 0.333 | 0.125 | 0.143 | 6,260 | 0.37 |
| Mean | 13.3 | | | | 0.523 | 0.570 | 0.529 | 6,665 | median 0.39 |

**`lorebase-fast-t54-characters`**: Those keys, and Jev told the reply also needs the characters in the scene

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 18 | 13 | 6 | 5 / 11 | 0.462 | 0.455 | 0.456 | 6,802 | 0.38 |
| 13 | 15 | 10 | 4 | 4 / 9 | 0.400 | 0.444 | 0.435 | 6,757 | 0.59 |
| 15 | 15 | 10 | 5.5 | 4 / 8 | 0.550 | 0.500 | 0.509 | 6,744 | 0.38 |
| 17 | 10 | 5 | 3 | 3 / 6 | 0.600 | 0.500 | 0.517 | 6,492 | 0.45 |
| 19 | 17 | 12 | 7 | 6 / 9 | 0.583 | 0.667 | 0.648 | 6,793 | 0.38 |
| 21 | 18 | 12 | 7.5 | 7 / 8 | 0.625 | 0.875 | 0.810 | 6,774 | 0.38 |
| 23 | 15 | 11 | 7 | 6 / 6 | 0.636 | 1.000 | 0.897 | 6,787 | 0.37 |
| 25 | 13 | 9 | 7.5 | 7 / 8 | 0.833 | 0.875 | 0.866 | 6,732 | 0.50 |
| 27 | 16 | 12 | 4.5 | 3 / 7 | 0.375 | 0.429 | 0.417 | 6,783 | 0.38 |
| 29 | 18 | 14 | 4 | 2 / 6 | 0.286 | 0.333 | 0.323 | 6,879 | 0.45 |
| 31 | 19 | 15 | 2.5 | 2 / 3 | 0.167 | 0.667 | 0.417 | 6,961 | 0.39 |
| 33 | 17 | 13 | 2 | 1 / 3 | 0.154 | 0.333 | 0.270 | 7,054 | 0.44 |
| 35 | 15 | 11 | 3 | 2 / 2 | 0.273 | 1.000 | 0.652 | 6,769 | 0.39 |
| 37 | 14 | 9 | 3.5 | 3 / 8 | 0.389 | 0.375 | 0.378 | 6,685 | 0.42 |
| Mean | 15.7 | | | | 0.452 | 0.604 | 0.543 | 6,787 | median 0.39 |

**`lorebase-fast-t54-characters-repeat`**: The same, asked again

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 15 | 10 | 6 | 5 / 11 | 0.600 | 0.455 | 0.478 | 6,755 | 0.40 |
| 13 | 17 | 12 | 6 | 6 / 9 | 0.500 | 0.667 | 0.625 | 6,804 | 0.40 |
| 15 | 15 | 10 | 5.5 | 4 / 8 | 0.550 | 0.500 | 0.509 | 6,744 | 0.38 |
| 17 | 10 | 5 | 3 | 3 / 6 | 0.600 | 0.500 | 0.517 | 6,492 | 0.38 |
| 19 | 18 | 13 | 7 | 6 / 9 | 0.538 | 0.667 | 0.636 | 6,848 | 0.39 |
| 21 | 18 | 12 | 7.5 | 7 / 8 | 0.625 | 0.875 | 0.810 | 6,774 | 0.46 |
| 23 | 14 | 10 | 6.5 | 5 / 6 | 0.650 | 0.833 | 0.789 | 6,801 | 0.38 |
| 25 | 13 | 9 | 7.5 | 7 / 8 | 0.833 | 0.875 | 0.866 | 6,732 | 0.45 |
| 27 | 16 | 12 | 4.5 | 3 / 7 | 0.375 | 0.429 | 0.417 | 6,783 | 0.38 |
| 29 | 16 | 12 | 5 | 3 / 6 | 0.417 | 0.500 | 0.481 | 6,719 | 0.46 |
| 31 | 19 | 15 | 2.5 | 2 / 3 | 0.167 | 0.667 | 0.417 | 7,000 | 0.40 |
| 33 | 16 | 12 | 2 | 1 / 3 | 0.167 | 0.333 | 0.278 | 7,090 | 0.38 |
| 35 | 15 | 11 | 3 | 2 / 2 | 0.273 | 1.000 | 0.652 | 6,769 | 0.45 |
| 37 | 14 | 9 | 3.5 | 3 / 8 | 0.389 | 0.375 | 0.378 | 6,685 | 0.40 |
| Mean | 15.4 | | | | 0.477 | 0.620 | 0.561 | 6,785 | median 0.40 |

**`lorebase-fast-t54-control-stopping-4000`**: Replay: the control's ratings, stopping at the first entry that doesn't fit in 4,000

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 11 | 6 | 5.5 | 5 / 11 | 0.917 | 0.455 | 0.506 | 6,271 | 0.73 |
| 13 | 8 | 3 | 3 | 3 / 9 | 1.000 | 0.333 | 0.385 | 5,177 | 0.39 |
| 15 | 11 | 6 | 4 | 4 / 8 | 0.667 | 0.500 | 0.526 | 4,330 | 0.39 |
| 17 | 14 | 9 | 5 | 4 / 6 | 0.556 | 0.667 | 0.641 | 6,529 | 0.37 |
| 19 | 16 | 11 | 6 | 5 / 9 | 0.545 | 0.556 | 0.554 | 6,697 | 0.44 |
| 21 | 20 | 14 | 8 | 7 / 8 | 0.571 | 0.875 | 0.791 | 6,617 | 0.43 |
| 23 | 19 | 15 | 8.5 | 5 / 6 | 0.567 | 0.833 | 0.762 | 6,824 | 0.38 |
| 25 | 12 | 8 | 6 | 6 / 8 | 0.750 | 0.750 | 0.750 | 6,209 | 0.44 |
| 27 | 10 | 6 | 2.5 | 1 / 7 | 0.417 | 0.143 | 0.164 | 5,816 | 0.40 |
| 29 | 12 | 8 | 3.5 | 2 / 6 | 0.438 | 0.333 | 0.350 | 5,355 | 0.37 |
| 31 | 12 | 8 | 2.5 | 2 / 3 | 0.313 | 0.667 | 0.543 | 6,566 | 0.40 |
| 33 | 16 | 12 | 2 | 1 / 3 | 0.167 | 0.333 | 0.278 | 6,699 | 0.39 |
| 35 | 12 | 8 | 3 | 2 / 2 | 0.375 | 1.000 | 0.750 | 6,680 | 0.43 |
| 37 | 9 | 4 | 2 | 1 / 8 | 0.500 | 0.125 | 0.147 | 6,013 | 0.41 |
| Mean | 13.0 | | | | 0.556 | 0.541 | 0.510 | 6,127 | median 0.40 |

**`lorebase-fast-t54-control-stopping-4000-repeat`**: Replay: the same on the control's second ask

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 12 | 7 | 5.5 | 5 / 11 | 0.786 | 0.455 | 0.496 | 6,430 | 0.38 |
| 13 | 8 | 3 | 3 | 3 / 9 | 1.000 | 0.333 | 0.385 | 5,177 | 0.39 |
| 15 | 12 | 7 | 5 | 5 / 8 | 0.714 | 0.625 | 0.641 | 5,719 | 0.36 |
| 17 | 12 | 7 | 5 | 4 / 6 | 0.714 | 0.667 | 0.676 | 6,291 | 0.36 |
| 19 | 17 | 12 | 6 | 5 / 9 | 0.500 | 0.556 | 0.543 | 6,727 | 0.39 |
| 21 | 19 | 13 | 8 | 7 / 8 | 0.615 | 0.875 | 0.807 | 6,341 | 0.40 |
| 23 | 18 | 14 | 8.5 | 5 / 6 | 0.607 | 0.833 | 0.776 | 6,479 | 0.39 |
| 25 | 12 | 8 | 6 | 6 / 8 | 0.750 | 0.750 | 0.750 | 6,624 | 0.39 |
| 27 | 10 | 6 | 2.5 | 1 / 7 | 0.417 | 0.143 | 0.164 | 5,816 | 0.43 |
| 29 | 12 | 8 | 3.5 | 2 / 6 | 0.438 | 0.333 | 0.350 | 6,724 | 0.43 |
| 31 | 13 | 9 | 2.5 | 2 / 3 | 0.278 | 0.667 | 0.521 | 6,269 | 0.43 |
| 33 | 14 | 10 | 2 | 1 / 3 | 0.200 | 0.333 | 0.294 | 6,488 | 0.41 |
| 35 | 11 | 7 | 3 | 2 / 2 | 0.429 | 1.000 | 0.789 | 6,430 | 0.39 |
| 37 | 9 | 4 | 2 | 1 / 8 | 0.500 | 0.125 | 0.147 | 6,013 | 0.37 |
| Mean | 12.8 | | | | 0.568 | 0.550 | 0.524 | 6,252 | median 0.39 |

**`lorebase-fast-t54-one-call-keys-stopping-4000`**: Replay: the 4.0.0 keys' ratings, stopping at the first entry that doesn't fit in 4,000

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 10 | 5 | 4 | 4 / 11 | 0.800 | 0.364 | 0.408 | 6,435 | 0.36 |
| 13 | 8 | 3 | 3 | 3 / 9 | 1.000 | 0.333 | 0.385 | 5,177 | 0.46 |
| 15 | 10 | 5 | 3.5 | 3 / 8 | 0.700 | 0.375 | 0.413 | 5,506 | 0.41 |
| 17 | 8 | 3 | 3 | 3 / 6 | 1.000 | 0.500 | 0.556 | 6,354 | 0.36 |
| 19 | 13 | 8 | 6 | 5 / 9 | 0.750 | 0.556 | 0.586 | 6,290 | 0.48 |
| 21 | 17 | 11 | 7.5 | 7 / 8 | 0.682 | 0.875 | 0.828 | 6,771 | 0.42 |
| 23 | 16 | 12 | 7 | 4 / 6 | 0.583 | 0.667 | 0.648 | 6,256 | 0.37 |
| 25 | 11 | 7 | 6 | 6 / 8 | 0.857 | 0.750 | 0.769 | 6,060 | 0.52 |
| 27 | 10 | 6 | 2.5 | 1 / 7 | 0.417 | 0.143 | 0.164 | 5,816 | 0.37 |
| 29 | 13 | 9 | 3.5 | 2 / 6 | 0.389 | 0.333 | 0.343 | 6,076 | 0.37 |
| 31 | 10 | 6 | 3 | 3 / 3 | 0.500 | 1.000 | 0.833 | 6,474 | 0.39 |
| 33 | 15 | 11 | 2 | 1 / 3 | 0.182 | 0.333 | 0.286 | 7,021 | 0.42 |
| 35 | 11 | 7 | 3.5 | 2 / 2 | 0.500 | 1.000 | 0.833 | 6,569 | 0.55 |
| 37 | 7 | 2 | 1.5 | 1 / 8 | 0.750 | 0.125 | 0.150 | 5,104 | 0.40 |
| Mean | 11.4 | | | | 0.651 | 0.525 | 0.515 | 6,136 | median 0.41 |

**`lorebase-fast-t54-one-call-keys-stopping-4000-repeat`**: Replay: the same on its second ask

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 10 | 5 | 5 | 5 / 11 | 1.000 | 0.455 | 0.510 | 6,085 | 0.38 |
| 13 | 8 | 3 | 3 | 3 / 9 | 1.000 | 0.333 | 0.385 | 6,436 | 0.36 |
| 15 | 12 | 7 | 3.5 | 3 / 8 | 0.500 | 0.375 | 0.395 | 6,415 | 0.35 |
| 17 | 8 | 3 | 3 | 3 / 6 | 1.000 | 0.500 | 0.556 | 6,354 | 0.43 |
| 19 | 13 | 8 | 6 | 5 / 9 | 0.750 | 0.556 | 0.586 | 6,465 | 0.39 |
| 21 | 17 | 11 | 7.5 | 7 / 8 | 0.682 | 0.875 | 0.828 | 6,771 | 0.46 |
| 23 | 16 | 12 | 7.5 | 5 / 6 | 0.625 | 0.833 | 0.781 | 6,531 | 0.40 |
| 25 | 12 | 8 | 6 | 6 / 8 | 0.750 | 0.750 | 0.750 | 6,624 | 0.40 |
| 27 | 10 | 6 | 2.5 | 1 / 7 | 0.417 | 0.143 | 0.164 | 5,816 | 0.44 |
| 29 | 13 | 9 | 4.5 | 3 / 6 | 0.500 | 0.500 | 0.500 | 6,537 | 0.37 |
| 31 | 10 | 6 | 3 | 3 / 3 | 0.500 | 1.000 | 0.833 | 6,474 | 0.38 |
| 33 | 15 | 11 | 2 | 1 / 3 | 0.182 | 0.333 | 0.286 | 7,021 | 0.41 |
| 35 | 11 | 7 | 3 | 2 / 2 | 0.429 | 1.000 | 0.789 | 6,356 | 0.39 |
| 37 | 7 | 2 | 1.5 | 1 / 8 | 0.750 | 0.125 | 0.150 | 5,104 | 0.37 |
| Mean | 11.6 | | | | 0.649 | 0.556 | 0.537 | 6,356 | median 0.39 |

**`lorebase-fast-t54-one-call-keys-stopping-5000`**: Replay: the same, within 5,000

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 14 | 9 | 6.5 | 6 / 11 | 0.722 | 0.545 | 0.574 | 7,634 | 0.36 |
| 13 | 9 | 4 | 4 | 4 / 9 | 1.000 | 0.444 | 0.500 | 6,659 | 0.46 |
| 15 | 11 | 6 | 4.5 | 4 / 8 | 0.750 | 0.500 | 0.536 | 6,895 | 0.41 |
| 17 | 11 | 6 | 3.5 | 3 / 6 | 0.583 | 0.500 | 0.515 | 7,334 | 0.36 |
| 19 | 14 | 9 | 7 | 6 / 9 | 0.778 | 0.667 | 0.686 | 7,772 | 0.48 |
| 21 | 18 | 12 | 8 | 7 / 8 | 0.667 | 0.875 | 0.824 | 7,116 | 0.42 |
| 23 | 17 | 13 | 8 | 5 / 6 | 0.615 | 0.833 | 0.778 | 7,738 | 0.37 |
| 25 | 11 | 7 | 6 | 6 / 8 | 0.857 | 0.750 | 0.769 | 6,060 | 0.52 |
| 27 | 11 | 7 | 2.5 | 1 / 7 | 0.357 | 0.143 | 0.162 | 6,912 | 0.37 |
| 29 | 14 | 10 | 4.5 | 3 / 6 | 0.450 | 0.500 | 0.489 | 7,182 | 0.37 |
| 31 | 14 | 10 | 3 | 3 / 3 | 0.300 | 1.000 | 0.682 | 7,829 | 0.39 |
| 33 | 21 | 17 | 2 | 1 / 3 | 0.118 | 0.333 | 0.244 | 8,200 | 0.42 |
| 35 | 12 | 8 | 3.5 | 2 / 2 | 0.438 | 1.000 | 0.795 | 6,819 | 0.55 |
| 37 | 10 | 5 | 3 | 2 / 8 | 0.600 | 0.250 | 0.283 | 7,495 | 0.40 |
| Mean | 13.4 | | | | 0.588 | 0.596 | 0.560 | 7,260 | median 0.41 |

**`lorebase-fast-t54-one-call-keys-stopping-5000-repeat`**: Replay: the same on its second ask

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 14 | 9 | 6.5 | 6 / 11 | 0.722 | 0.545 | 0.574 | 7,634 | 0.38 |
| 13 | 10 | 5 | 5 | 5 / 9 | 1.000 | 0.556 | 0.610 | 7,206 | 0.36 |
| 15 | 16 | 11 | 5 | 4 / 8 | 0.455 | 0.500 | 0.490 | 7,039 | 0.35 |
| 17 | 10 | 5 | 3.5 | 3 / 6 | 0.700 | 0.500 | 0.530 | 7,199 | 0.43 |
| 19 | 14 | 9 | 7 | 6 / 9 | 0.778 | 0.667 | 0.686 | 7,772 | 0.39 |
| 21 | 18 | 12 | 8 | 7 / 8 | 0.667 | 0.875 | 0.824 | 7,116 | 0.46 |
| 23 | 18 | 14 | 8.5 | 6 / 6 | 0.607 | 1.000 | 0.885 | 7,882 | 0.40 |
| 25 | 12 | 8 | 6 | 6 / 8 | 0.750 | 0.750 | 0.750 | 6,624 | 0.40 |
| 27 | 11 | 7 | 2.5 | 1 / 7 | 0.357 | 0.143 | 0.162 | 6,912 | 0.44 |
| 29 | 13 | 9 | 4.5 | 3 / 6 | 0.500 | 0.500 | 0.500 | 6,537 | 0.37 |
| 31 | 13 | 9 | 3 | 3 / 3 | 0.333 | 1.000 | 0.714 | 7,308 | 0.38 |
| 33 | 19 | 15 | 2 | 1 / 3 | 0.133 | 0.333 | 0.256 | 8,083 | 0.41 |
| 35 | 13 | 9 | 3.5 | 2 / 2 | 0.389 | 1.000 | 0.761 | 7,559 | 0.39 |
| 37 | 10 | 5 | 2.5 | 2 / 8 | 0.500 | 0.250 | 0.278 | 7,299 | 0.37 |
| Mean | 13.6 | | | | 0.564 | 0.616 | 0.573 | 7,298 | median 0.39 |

</details>

<details><summary>T55: 6 arms, scene by scene</summary>

**`lorebase-fast-t55-as-built`**: Fast and Cheap [Jev] in VectFox 4.0.0 before T55's fill: the search's 100, then Jev, each next entry that fits (control)

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 13 | 8 | 6.5 | 6 / 11 | 0.813 | 0.545 | 0.584 | 6,647 | 2.34 |
| 13 | 8 | 3 | 3 | 3 / 9 | 1.000 | 0.333 | 0.385 | 6,436 | 1.05 |
| 15 | 11 | 6 | 3 | 2 / 8 | 0.500 | 0.250 | 0.278 | 6,592 | 1.21 |
| 17 | 9 | 4 | 3 | 3 / 6 | 0.750 | 0.500 | 0.536 | 6,503 | 0.99 |
| 19 | 15 | 10 | 7.5 | 6 / 9 | 0.750 | 0.667 | 0.682 | 6,744 | 0.90 |
| 21 | 15 | 9 | 7.5 | 7 / 8 | 0.833 | 0.875 | 0.866 | 6,618 | 1.03 |
| 23 | 17 | 13 | 7.5 | 5 / 6 | 0.577 | 0.833 | 0.765 | 6,876 | 1.87 |
| 25 | 9 | 5 | 4 | 4 / 8 | 0.800 | 0.500 | 0.541 | 5,802 | 0.84 |
| 27 | 12 | 8 | 3.5 | 1 / 7 | 0.438 | 0.143 | 0.165 | 6,762 | 0.91 |
| 29 | 12 | 8 | 3 | 2 / 6 | 0.375 | 0.333 | 0.341 | 6,763 | 0.99 |
| 31 | 11 | 7 | 3 | 3 / 3 | 0.429 | 1.000 | 0.789 | 6,583 | 1.07 |
| 33 | 15 | 11 | 2 | 1 / 3 | 0.182 | 0.333 | 0.286 | 7,054 | 0.88 |
| 35 | 12 | 8 | 3.5 | 2 / 2 | 0.438 | 1.000 | 0.795 | 6,682 | 0.99 |
| 37 | 10 | 5 | 2 | 1 / 8 | 0.400 | 0.125 | 0.145 | 6,162 | 1.19 |
| Mean | 12.1 | | | | 0.592 | 0.531 | 0.511 | 6,587 | median 1.01 |

**`lorebase-fast-t55-as-built-repeat`**: The same, asked again (control)

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 11 | 6 | 5.5 | 5 / 11 | 0.917 | 0.455 | 0.506 | 6,535 | 4.52 |
| 13 | 8 | 3 | 3 | 3 / 9 | 1.000 | 0.333 | 0.385 | 6,436 | 0.87 |
| 15 | 11 | 6 | 3.5 | 2 / 8 | 0.583 | 0.250 | 0.282 | 6,233 | 1.17 |
| 17 | 9 | 4 | 3 | 3 / 6 | 0.750 | 0.500 | 0.536 | 6,503 | 1.06 |
| 19 | 15 | 10 | 7 | 6 / 9 | 0.700 | 0.667 | 0.673 | 6,692 | 0.96 |
| 21 | 16 | 10 | 7.5 | 7 / 8 | 0.750 | 0.875 | 0.847 | 6,816 | 1.03 |
| 23 | 17 | 13 | 7.5 | 5 / 6 | 0.577 | 0.833 | 0.765 | 6,665 | 1.01 |
| 25 | 9 | 5 | 4 | 4 / 8 | 0.800 | 0.500 | 0.541 | 5,802 | 0.89 |
| 27 | 11 | 7 | 2.5 | 1 / 7 | 0.357 | 0.143 | 0.162 | 6,656 | 0.93 |
| 29 | 12 | 8 | 3.5 | 2 / 6 | 0.438 | 0.333 | 0.350 | 6,457 | 1.03 |
| 31 | 14 | 10 | 2 | 2 / 3 | 0.200 | 0.667 | 0.455 | 6,793 | 0.93 |
| 33 | 15 | 11 | 2 | 1 / 3 | 0.182 | 0.333 | 0.286 | 7,054 | 1.03 |
| 35 | 12 | 8 | 3 | 2 / 2 | 0.375 | 1.000 | 0.750 | 6,596 | 1.75 |
| 37 | 10 | 5 | 2 | 1 / 8 | 0.400 | 0.125 | 0.145 | 6,162 | 1.91 |
| Mean | 12.1 | | | | 0.573 | 0.501 | 0.477 | 6,529 | median 1.03 |

**`lorebase-fast-t55-stopping-book-ties`**: Replay: its ratings, stopping at the first entry that doesn't fit, ties in the book's order

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 11 | 6 | 6 | 6 / 11 | 1.000 | 0.545 | 0.600 | 6,473 | 2.33 |
| 13 | 8 | 3 | 3 | 3 / 9 | 1.000 | 0.333 | 0.385 | 6,436 | 1.04 |
| 15 | 10 | 5 | 3 | 2 / 8 | 0.600 | 0.250 | 0.283 | 6,028 | 1.21 |
| 17 | 8 | 3 | 3 | 3 / 6 | 1.000 | 0.500 | 0.556 | 6,354 | 0.98 |
| 19 | 13 | 8 | 6 | 5 / 9 | 0.750 | 0.556 | 0.586 | 6,290 | 0.90 |
| 21 | 15 | 9 | 7.5 | 7 / 8 | 0.833 | 0.875 | 0.866 | 6,618 | 1.02 |
| 23 | 15 | 11 | 7.5 | 5 / 6 | 0.682 | 0.833 | 0.798 | 6,392 | 1.87 |
| 25 | 9 | 5 | 4 | 4 / 8 | 0.800 | 0.500 | 0.541 | 5,802 | 0.84 |
| 27 | 9 | 5 | 2.5 | 1 / 7 | 0.500 | 0.143 | 0.167 | 5,693 | 0.90 |
| 29 | 11 | 7 | 3 | 2 / 6 | 0.429 | 0.333 | 0.349 | 6,344 | 0.99 |
| 31 | 10 | 6 | 3 | 3 / 3 | 0.500 | 1.000 | 0.833 | 6,474 | 1.07 |
| 33 | 14 | 10 | 2 | 1 / 3 | 0.200 | 0.333 | 0.294 | 6,898 | 0.88 |
| 35 | 11 | 7 | 3.5 | 2 / 2 | 0.500 | 1.000 | 0.833 | 6,569 | 0.99 |
| 37 | 7 | 2 | 1.5 | 1 / 8 | 0.750 | 0.125 | 0.150 | 5,104 | 1.19 |
| Mean | 10.8 | | | | 0.682 | 0.523 | 0.517 | 6,248 | median 1.01 |

**`lorebase-fast-t55-stopping-book-ties-repeat`**: Replay: the same on its second ask

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 11 | 6 | 5.5 | 5 / 11 | 0.917 | 0.455 | 0.506 | 6,535 | 4.52 |
| 13 | 8 | 3 | 3 | 3 / 9 | 1.000 | 0.333 | 0.385 | 6,436 | 0.86 |
| 15 | 8 | 3 | 2.5 | 2 / 8 | 0.833 | 0.250 | 0.291 | 5,270 | 1.16 |
| 17 | 8 | 3 | 3 | 3 / 6 | 1.000 | 0.500 | 0.556 | 6,354 | 1.05 |
| 19 | 13 | 8 | 6 | 5 / 9 | 0.750 | 0.556 | 0.586 | 6,465 | 0.96 |
| 21 | 15 | 9 | 7.5 | 7 / 8 | 0.833 | 0.875 | 0.866 | 6,618 | 1.03 |
| 23 | 16 | 12 | 7.5 | 5 / 6 | 0.625 | 0.833 | 0.781 | 6,320 | 1.01 |
| 25 | 9 | 5 | 4 | 4 / 8 | 0.800 | 0.500 | 0.541 | 5,802 | 0.89 |
| 27 | 9 | 5 | 2.5 | 1 / 7 | 0.500 | 0.143 | 0.167 | 5,693 | 0.93 |
| 29 | 11 | 7 | 3 | 2 / 6 | 0.429 | 0.333 | 0.349 | 6,344 | 1.02 |
| 31 | 10 | 6 | 2 | 2 / 3 | 0.333 | 0.667 | 0.556 | 5,275 | 0.92 |
| 33 | 14 | 10 | 2 | 1 / 3 | 0.200 | 0.333 | 0.294 | 6,898 | 1.03 |
| 35 | 10 | 6 | 3 | 2 / 2 | 0.500 | 1.000 | 0.833 | 6,011 | 1.74 |
| 37 | 7 | 2 | 1.5 | 1 / 8 | 0.750 | 0.125 | 0.150 | 5,104 | 1.90 |
| Mean | 10.6 | | | | 0.676 | 0.493 | 0.490 | 6,080 | median 1.02 |

**`lorebase-fast-t55-stopping-search-ties`**: Replay: the same, ties in the search's order. Fast and Cheap [Jev] as it ships in VectFox 4.0.0

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 11 | 6 | 6 | 6 / 11 | 1.000 | 0.545 | 0.600 | 6,473 | 2.33 |
| 13 | 8 | 3 | 3 | 3 / 9 | 1.000 | 0.333 | 0.385 | 6,436 | 1.04 |
| 15 | 9 | 4 | 2.5 | 2 / 8 | 0.625 | 0.250 | 0.284 | 5,383 | 1.21 |
| 17 | 8 | 3 | 3 | 3 / 6 | 1.000 | 0.500 | 0.556 | 6,354 | 0.98 |
| 19 | 13 | 8 | 6 | 5 / 9 | 0.750 | 0.556 | 0.586 | 6,290 | 0.90 |
| 21 | 15 | 9 | 7.5 | 7 / 8 | 0.833 | 0.875 | 0.866 | 6,618 | 1.02 |
| 23 | 14 | 10 | 7 | 5 / 6 | 0.700 | 0.833 | 0.803 | 6,071 | 1.87 |
| 25 | 9 | 5 | 4 | 4 / 8 | 0.800 | 0.500 | 0.541 | 5,802 | 0.84 |
| 27 | 9 | 5 | 2.5 | 1 / 7 | 0.500 | 0.143 | 0.167 | 5,693 | 0.90 |
| 29 | 11 | 7 | 3 | 2 / 6 | 0.429 | 0.333 | 0.349 | 6,344 | 0.99 |
| 31 | 10 | 6 | 3 | 3 / 3 | 0.500 | 1.000 | 0.833 | 6,474 | 1.07 |
| 33 | 14 | 10 | 2 | 1 / 3 | 0.200 | 0.333 | 0.294 | 6,898 | 0.88 |
| 35 | 10 | 6 | 3 | 2 / 2 | 0.500 | 1.000 | 0.833 | 6,011 | 0.99 |
| 37 | 7 | 2 | 1.5 | 1 / 8 | 0.750 | 0.125 | 0.150 | 5,104 | 1.19 |
| Mean | 10.6 | | | | 0.685 | 0.523 | 0.518 | 6,139 | median 1.01 |

**`lorebase-fast-t55-stopping-search-ties-repeat`**: Replay: the same on its second ask

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 11 | 6 | 5.5 | 5 / 11 | 0.917 | 0.455 | 0.506 | 6,535 | 4.52 |
| 13 | 8 | 3 | 3 | 3 / 9 | 1.000 | 0.333 | 0.385 | 6,436 | 0.86 |
| 15 | 8 | 3 | 2.5 | 2 / 8 | 0.833 | 0.250 | 0.291 | 5,270 | 1.16 |
| 17 | 8 | 3 | 3 | 3 / 6 | 1.000 | 0.500 | 0.556 | 6,354 | 1.05 |
| 19 | 13 | 8 | 6 | 5 / 9 | 0.750 | 0.556 | 0.586 | 6,465 | 0.96 |
| 21 | 15 | 9 | 7.5 | 7 / 8 | 0.833 | 0.875 | 0.866 | 6,618 | 1.03 |
| 23 | 15 | 11 | 7.5 | 5 / 6 | 0.682 | 0.833 | 0.798 | 6,181 | 1.01 |
| 25 | 9 | 5 | 4 | 4 / 8 | 0.800 | 0.500 | 0.541 | 5,802 | 0.89 |
| 27 | 9 | 5 | 2.5 | 1 / 7 | 0.500 | 0.143 | 0.167 | 5,693 | 0.93 |
| 29 | 11 | 7 | 3 | 2 / 6 | 0.429 | 0.333 | 0.349 | 6,344 | 1.02 |
| 31 | 10 | 6 | 3 | 3 / 3 | 0.500 | 1.000 | 0.833 | 6,474 | 0.92 |
| 33 | 14 | 10 | 2 | 1 / 3 | 0.200 | 0.333 | 0.294 | 6,898 | 1.03 |
| 35 | 10 | 6 | 3 | 2 / 2 | 0.500 | 1.000 | 0.833 | 6,011 | 1.74 |
| 37 | 7 | 2 | 1.5 | 1 / 8 | 0.750 | 0.125 | 0.150 | 5,104 | 1.90 |
| Mean | 10.6 | | | | 0.692 | 0.517 | 0.511 | 6,156 | median 1.02 |

</details>

<details><summary>T56: 6 arms, scene by scene</summary>

**`lorebase-high-t56-characters`**: High Accuracy's pick as it ships, run by the test script on the keys and descriptions VectFox 4.0.0 wrote: "Also pick the characters in the scene now." (control)

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 11 | 6 | 5 | 5 / 11 | 0.833 | 0.455 | 0.500 | 8,509 | 6.41 |
| 13 | 8 | 3 | 3 | 3 / 9 | 1.000 | 0.333 | 0.385 | 5,270 | 4.41 |
| 15 | 10 | 5 | 3 | 2 / 8 | 0.600 | 0.250 | 0.283 | 6,120 | 3.70 |
| 17 | 12 | 7 | 6.5 | 6 / 6 | 0.929 | 1.000 | 0.985 | 7,269 | 4.00 |
| 19 | 10 | 5 | 4 | 3 / 9 | 0.800 | 0.333 | 0.377 | 4,665 | 3.69 |
| 21 | 10 | 4 | 4 | 4 / 8 | 1.000 | 0.500 | 0.556 | 5,482 | 4.63 |
| 23 | 13 | 9 | 6 | 5 / 6 | 0.667 | 0.833 | 0.794 | 6,759 | 5.29 |
| 25 | 10 | 6 | 4 | 3 / 8 | 0.667 | 0.375 | 0.411 | 8,347 | 4.59 |
| 27 | 11 | 7 | 4 | 2 / 7 | 0.571 | 0.286 | 0.317 | 7,743 | 3.92 |
| 29 | 9 | 5 | 2.5 | 1 / 6 | 0.500 | 0.167 | 0.192 | 6,433 | 3.81 |
| 31 | 10 | 6 | 3.5 | 3 / 3 | 0.583 | 1.000 | 0.875 | 6,971 | 3.71 |
| 33 | 10 | 6 | 3 | 2 / 3 | 0.500 | 0.667 | 0.625 | 7,246 | 3.96 |
| 35 | 9 | 5 | 3 | 2 / 2 | 0.600 | 1.000 | 0.882 | 6,312 | 4.66 |
| 37 | 8 | 3 | 2.5 | 2 / 8 | 0.833 | 0.250 | 0.291 | 5,652 | 3.06 |
| Mean | 10.1 | | | | 0.720 | 0.532 | 0.534 | 6,627 | median 3.98 |

**`lorebase-high-t56-characters-repeat`**: The same, asked again (control)

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 11 | 6 | 5 | 5 / 11 | 0.833 | 0.455 | 0.500 | 7,525 | 4.97 |
| 13 | 9 | 4 | 3 | 3 / 9 | 0.750 | 0.333 | 0.375 | 5,615 | 3.42 |
| 15 | 12 | 7 | 3.5 | 2 / 8 | 0.500 | 0.250 | 0.278 | 6,481 | 4.46 |
| 17 | 12 | 7 | 6 | 5 / 6 | 0.857 | 0.833 | 0.838 | 7,638 | 5.09 |
| 19 | 10 | 5 | 4.5 | 4 / 9 | 0.900 | 0.444 | 0.495 | 5,201 | 3.64 |
| 21 | 11 | 5 | 5 | 5 / 8 | 1.000 | 0.625 | 0.676 | 5,591 | 3.69 |
| 23 | 12 | 8 | 6 | 5 / 6 | 0.750 | 0.833 | 0.815 | 6,434 | 5.61 |
| 25 | 8 | 4 | 3 | 3 / 8 | 0.750 | 0.375 | 0.417 | 5,673 | 5.77 |
| 27 | 12 | 8 | 4 | 2 / 7 | 0.500 | 0.286 | 0.313 | 7,866 | 4.11 |
| 29 | 8 | 4 | 2 | 1 / 6 | 0.500 | 0.167 | 0.192 | 5,869 | 3.97 |
| 31 | 9 | 5 | 3.5 | 3 / 3 | 0.700 | 1.000 | 0.921 | 6,326 | 3.96 |
| 33 | 13 | 9 | 4 | 3 / 3 | 0.444 | 1.000 | 0.800 | 7,888 | 5.25 |
| 35 | 8 | 4 | 3 | 2 / 2 | 0.750 | 1.000 | 0.938 | 5,967 | 3.90 |
| 37 | 8 | 3 | 2.5 | 2 / 8 | 0.833 | 0.250 | 0.291 | 5,652 | 6.32 |
| Mean | 10.2 | | | | 0.719 | 0.561 | 0.560 | 6,409 | median 4.29 |

**`lorebase-high-t56-any-kind`**: The same pick, its characters line replaced by "Also pick whoever and whatever the scene now involves, of any kind, not a place it only happens in."

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 13 | 8 | 6.5 | 6 / 11 | 0.813 | 0.545 | 0.584 | 7,948 | 7.69 |
| 13 | 9 | 4 | 3 | 3 / 9 | 0.750 | 0.333 | 0.375 | 6,577 | 3.73 |
| 15 | 11 | 6 | 3.5 | 2 / 8 | 0.583 | 0.250 | 0.282 | 6,329 | 5.36 |
| 17 | 11 | 6 | 5.5 | 5 / 6 | 0.917 | 0.833 | 0.849 | 6,993 | 5.98 |
| 19 | 12 | 7 | 6 | 5 / 9 | 0.857 | 0.556 | 0.598 | 7,179 | 4.81 |
| 21 | 11 | 5 | 5 | 5 / 8 | 1.000 | 0.625 | 0.676 | 6,127 | 3.47 |
| 23 | 15 | 11 | 7.5 | 6 / 6 | 0.682 | 1.000 | 0.915 | 7,713 | 5.92 |
| 25 | 12 | 8 | 5.5 | 5 / 8 | 0.688 | 0.625 | 0.637 | 8,365 | 5.22 |
| 27 | 10 | 6 | 4 | 2 / 7 | 0.667 | 0.286 | 0.323 | 7,179 | 5.29 |
| 29 | 9 | 5 | 2.5 | 1 / 6 | 0.500 | 0.167 | 0.192 | 6,433 | 3.51 |
| 31 | 10 | 6 | 2.5 | 2 / 3 | 0.417 | 0.667 | 0.595 | 5,757 | 5.30 |
| 33 | 12 | 8 | 4.5 | 3 / 3 | 0.563 | 1.000 | 0.865 | 7,408 | 4.52 |
| 35 | 9 | 5 | 3 | 2 / 2 | 0.600 | 1.000 | 0.882 | 6,312 | 3.88 |
| 37 | 7 | 2 | 2 | 2 / 8 | 1.000 | 0.250 | 0.294 | 5,307 | 2.80 |
| Mean | 10.8 | | | | 0.717 | 0.581 | 0.576 | 6,831 | median 5.02 |

**`lorebase-high-t56-any-kind-repeat`**: The same, asked again

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 10 | 5 | 5 | 5 / 11 | 1.000 | 0.455 | 0.510 | 7,284 | 5.39 |
| 13 | 10 | 5 | 3 | 3 / 9 | 0.600 | 0.333 | 0.366 | 6,922 | 4.56 |
| 15 | 10 | 5 | 3 | 2 / 8 | 0.600 | 0.250 | 0.283 | 6,120 | 4.35 |
| 17 | 12 | 7 | 6.5 | 6 / 6 | 0.929 | 1.000 | 0.985 | 7,269 | 4.68 |
| 19 | 11 | 6 | 5.5 | 5 / 9 | 0.917 | 0.556 | 0.603 | 6,408 | 4.77 |
| 21 | 10 | 4 | 4 | 4 / 8 | 1.000 | 0.500 | 0.556 | 5,482 | 4.10 |
| 23 | 13 | 9 | 6 | 5 / 6 | 0.667 | 0.833 | 0.794 | 6,759 | 6.24 |
| 25 | 10 | 6 | 5 | 5 / 8 | 0.833 | 0.625 | 0.658 | 6,594 | 3.88 |
| 27 | 10 | 6 | 3.5 | 2 / 7 | 0.583 | 0.286 | 0.318 | 7,175 | 3.98 |
| 29 | 8 | 4 | 2 | 1 / 6 | 0.500 | 0.167 | 0.192 | 5,869 | 5.72 |
| 31 | 9 | 5 | 3.5 | 3 / 3 | 0.700 | 1.000 | 0.921 | 6,067 | 4.99 |
| 33 | 13 | 9 | 4.5 | 3 / 3 | 0.500 | 1.000 | 0.833 | 7,972 | 5.20 |
| 35 | 8 | 4 | 3 | 2 / 2 | 0.750 | 1.000 | 0.938 | 5,967 | 4.26 |
| 37 | 8 | 3 | 2.5 | 2 / 8 | 0.833 | 0.250 | 0.291 | 5,652 | 3.96 |
| Mean | 10.1 | | | | 0.744 | 0.590 | 0.589 | 6,539 | median 4.62 |

**`lorebase-high-t56-any-kind-listed`**: The same line naming the kinds: "(a character, creature, group, nation, place, title, item, idea)"

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 11 | 6 | 6 | 6 / 11 | 1.000 | 0.545 | 0.600 | 7,629 | 4.42 |
| 13 | 10 | 5 | 3 | 3 / 9 | 0.600 | 0.333 | 0.366 | 6,922 | 4.69 |
| 15 | 10 | 5 | 2.5 | 2 / 8 | 0.500 | 0.250 | 0.278 | 5,631 | 3.80 |
| 17 | 11 | 6 | 5.5 | 5 / 6 | 0.917 | 0.833 | 0.849 | 6,993 | 4.08 |
| 19 | 16 | 11 | 6 | 5 / 9 | 0.545 | 0.556 | 0.554 | 7,789 | 5.96 |
| 21 | 11 | 5 | 4.5 | 4 / 8 | 0.900 | 0.500 | 0.549 | 5,827 | 3.55 |
| 23 | 13 | 9 | 5.5 | 4 / 6 | 0.611 | 0.667 | 0.655 | 6,846 | 4.79 |
| 25 | 8 | 4 | 3 | 3 / 8 | 0.750 | 0.375 | 0.417 | 5,673 | 3.50 |
| 27 | 12 | 8 | 4 | 2 / 7 | 0.500 | 0.286 | 0.313 | 7,866 | 4.41 |
| 29 | 8 | 4 | 2 | 1 / 6 | 0.500 | 0.167 | 0.192 | 4,951 | 3.36 |
| 31 | 11 | 7 | 3.5 | 3 / 3 | 0.500 | 1.000 | 0.833 | 7,023 | 4.96 |
| 33 | 10 | 6 | 3 | 2 / 3 | 0.500 | 0.667 | 0.625 | 7,246 | 6.16 |
| 35 | 8 | 4 | 3 | 2 / 2 | 0.750 | 1.000 | 0.938 | 5,967 | 3.70 |
| 37 | 8 | 3 | 2.5 | 2 / 8 | 0.833 | 0.250 | 0.291 | 5,652 | 2.95 |
| Mean | 10.5 | | | | 0.672 | 0.531 | 0.533 | 6,573 | median 4.25 |

**`lorebase-high-t56-any-kind-listed-repeat`**: The same, asked again

| Scene | Entries sent | Graded | Credit | Needed sent / needed | Precision | Recall | F2 | Tokens | Seconds |
|---|---|---|---|---|---|---|---|---|---|
| 11 | 10 | 5 | 5 | 5 / 11 | 1.000 | 0.455 | 0.510 | 7,284 | 4.74 |
| 13 | 9 | 4 | 3 | 3 / 9 | 0.750 | 0.333 | 0.375 | 5,615 | 3.64 |
| 15 | 11 | 6 | 3.5 | 2 / 8 | 0.583 | 0.250 | 0.282 | 6,325 | 4.27 |
| 17 | 13 | 8 | 7 | 6 / 6 | 0.875 | 1.000 | 0.972 | 7,421 | 4.81 |
| 19 | 17 | 12 | 4.5 | 3 / 9 | 0.375 | 0.333 | 0.341 | 5,730 | 4.93 |
| 21 | 11 | 5 | 5 | 5 / 8 | 1.000 | 0.625 | 0.676 | 6,127 | 4.23 |
| 23 | 14 | 10 | 7 | 6 / 6 | 0.700 | 1.000 | 0.921 | 7,551 | 5.51 |
| 25 | 9 | 5 | 3.5 | 3 / 8 | 0.700 | 0.375 | 0.413 | 6,880 | 4.35 |
| 27 | 11 | 7 | 4 | 2 / 7 | 0.571 | 0.286 | 0.317 | 7,743 | 3.62 |
| 29 | 7 | 3 | 1.5 | 1 / 6 | 0.500 | 0.167 | 0.192 | 4,387 | 3.29 |
| 31 | 10 | 6 | 3.5 | 3 / 3 | 0.583 | 1.000 | 0.875 | 6,356 | 4.97 |
| 33 | 11 | 7 | 4 | 3 / 3 | 0.571 | 1.000 | 0.870 | 7,463 | 5.21 |
| 35 | 9 | 5 | 3 | 2 / 2 | 0.600 | 1.000 | 0.882 | 6,312 | 5.95 |
| 37 | 8 | 3 | 2.5 | 2 / 8 | 0.833 | 0.250 | 0.291 | 5,652 | 3.31 |
| Mean | 10.7 | | | | 0.689 | 0.577 | 0.566 | 6,489 | median 4.54 |

</details>

## How to check this page yourself

Everything above can be recomputed from the tables on this page:

1. In any scene row, check precision = Credit ÷ Graded, recall = Needed sent ÷ needed, and F2 = 5PR ÷ (4P + R).
2. Check each arm's mean row: precision, recall, F2, tokens and entries are plain means of its 14 rows, and its wait is their median.
3. Check the top table's High Accuracy and Fast and Cheap rows: each the mean of its 2 runs. A sign test against an arm run twice uses each scene's mean of the 2 runs.
4. Redo a sign test from 2 arms' scene rows: count the scenes each wins, drop the ties, and take the exact two-sided binomial p.
5. Redo a bill from its tokens and the prices in [How every number is computed](#how-every-number-is-computed).
6. Add up the needed entries of the 14 scenes: 94, and 46 on the second book.

What this page can't let you check is the grades themselves, since they need the chat's text, and the chat is private. But every tool of the method is public, so you can run the whole test again on your own chat, your own book and your own extension. The next section is how.

## How to run it on your own extension

This is the exact pipeline behind every number above. Each tool is a WorldsApart arm: a list of the entries it would send in each scene. WorldsApart's own capture makes 2 arms, its own and SillyTavern's keywords. Every other tool, LoreBase and DeepLore included, was added as an arm the same way you'd add yours.

You need SillyTavern with WorldsApart 1.1.0 and its server plugin installed, a clone of [WorldsApart's repo](https://github.com/siliconlotus/st-worldsapart) for its `eval/` tools (Node 22 or later), a chat, and its lorebook.

### 1. Capture the scenes

Pick your cut points: the user messages whose replies you want lore for. I used 14 user messages in a row, chat messages 11 to 37.

For each one, open the chat ending at that message, with WorldsApart's Relevance ranking on, and run `/wa-versus`. It downloads a capture bundle in WorldsApart's v3 format (`eval/bundle-schema.md`), one scene with 2 arms: what WorldsApart delivers, and what SillyTavern's own keywords and Vector Storage would, each at its own budget. Put the bundles in the clone's `eval/eval-data/`.

Each scene records the exact messages it read (`sceneChats`). Every other tool must read those same messages, so check that your copy of the chat cut at that scene ends in them before you run anything.

### 2. Add your extension as an arm

On each scene, run your extension's selection on those messages, with nothing generated and no settings saved, and record every entry it would send. Then count each sent entry's tokens with SillyTavern's own tokenizer, on the same SillyTavern that made the bundles, so every tool is counted the same way. Then add an arm to each bundle's `arms` list:

```jsonc
{
  "name": "my-extension",
  "params": { "selector": "my-extension", "version": "1.2.3", "budgetTokens": 6000, "seconds": 2.41 },
  "scenes": {
    "<the scene's id>": {
      "candidates": [
        { "book": "<the book's name>", "uid": 17, "title": "…", "tokens": 512, "cut": false },
        { "book": "<the book's name>", "uid": 3, "title": "…", "tokens": 840, "cut": false }
      ]
    }
  }
}
```

- `book` and `uid` name the entry, as the scene's `entries` name them. The score matches on both.
- `tokens` is that entry's count as SillyTavern counts it.
- `cut: false` marks an entry as sent. The score reads only a cell's `candidates`, and of those only the ones not cut, so leave out what your extension would drop, or mark it `cut: true`.
- List the book's always-on entries too, if your extension sends them. They count in your tokens, and they have no grade, so they never count in your precision or recall.
- `params` is open. I kept each scene's seconds there, from asking to having the picks, for the median wait.

Run each setting you report twice, as a control, so you know how much your own numbers move by chance.

### 3. Grade what's new

An entry is graded once per scene, whichever tool sent it, so only the entries no arm has sent before need the judge. List them as rows of `{bundle, book, uid}`, `bundle` being the bundle's file name, then:

```
node eval/synthetic-data/grade-pending.mjs build --rows rows.json --jobs <jobs folder>
```

Each job holds one scene's text and a batch of entries, each its title and text, and never says which tool sent them. Run each job through the judge, `.claude/agents/scene-relevance.md`, as Claude Sonnet 5.5, and write its answer to the job's `out` file. Then merge the grades into the bundles:

```
node eval/synthetic-data/grade-pending.mjs merge --jobs <jobs folder> --results <jobs folder> --model claude-sonnet-5-5 --write
```

A new grade of 3 or 4 adds a needed entry to its scene, and that changes every arm's recall there, not only yours. That's why this page shows every arm on the final grades.

### 4. Score

```
node eval/versus-score.mjs eval/eval-data/*.json
```

It prints every scene's precision, recall and F2 for every arm, then a sign test of each arm against the first arm in the file. An arm's numbers on this page are the plain means of its scene values, and its wait the median of its scenes' seconds.

### 5. Make it fair

- Run every tool at its own default, then at the same spend: set each budget so the tools send about the same tokens a reply, and report both.
- Give every tool the same book. If your extension keeps its own copy, check that every entry's title, keys and content match.
- If a tool sees only the entries whose keys fire, look for entries with no keys that the other tools can still pick, and give them a trigger word in that tool's copy, as I did for DeepLore in T60.
- Check that each tool's search ran. A query longer than its embedding model takes fails quietly: in WorldsApart's capture, a row with no similarity score means its search didn't run. And where a tool's budget pays for the book's always-on entries first, add them up against its default budget: if they fill it, the tool sends no lore as installed and your book can't measure it. If they leave room, a budget at another tool's spend is those entries plus that spend.
- Use a judge that is no picker's own model.
- Time the whole selection, from asking to having the picks, on the route a user's reply takes.
- Bill each model call from its usage at your provider's real prices, a new reply and a swipe apart, since some tools reuse their answer on a swipe and some pick again.

## What these numbers can't tell you

- **One chat, one book, 14 scenes.** It shows how the tools compare on that ground, not on every book. With 14 scenes, only a large gap is beyond chance. A change can gain on one book and lose on another: the line asking for every kind came out ahead here and lost on a second book ([Asking for every kind, on a second book](#asking-for-every-kind-on-a-second-book)).
- **One judge.** It grades topical relevance, not whether an entry makes the reply better. A more lenient judge favours a picker that sends more. In an earlier test of mine on 13 scenes of the same chat (T35), a second judge, Claude Haiku 5.5, put WorldsApart at its default ahead of LoreBase on F2, where the first judge had put it behind.
- **DeepLore at its defaults and 1 more budget.** Its summaries were written by GPT-6 Luna, and Luna picked from them. A user's own summaries or another model could do better or worse. And its AI sees only the entries the book's keys let through: on the second book, 2 style rules with no keys never reached it until I added a trigger word, and 4 of the 46 needed entries never did. A book with better or worse keys moves it.
- **WorldsApart's search didn't run on the first chat.** Its query, its last 10 messages as one text, was longer than bge-m3 takes, so its T41 numbers are its keywords alone. Its own embedding model, or one that takes longer text, could do better. And it has no numbers on the second book, whose always-on entries fill its default budget ([WorldsApart on the second book](#worldsapart-on-the-second-book)).
- **One model call varies.** The same High Accuracy call scored precision 0.706 and 0.769 over 2 runs in one window, VectFox itself 0.678 and 0.726 in T53, and the pick before descriptions 0.671 to 0.780 over 3 runs.
- **Choices were made on these scenes.** T44's cut of 0.45 was chosen on the same 14 scenes it scores, and High Accuracy's line asking for the characters in the scene was worded after T48's results on them, as were T56's lines asking for every kind, which keep T48's finding that the place a scene happens in is not its subject. On a second book, which played no part in writing them, both lines lost (T57, T58). Fast and Cheap's fill, stopping at the first entry that doesn't fit, was found on T54's ratings of these scenes, then checked on T55's with its rule fixed before. Putting ties in the search's order changed 5 of T55's 28 scene runs and sent 1 more needed entry.
- **Prices and waits are a snapshot.** The prices are OpenRouter's for GPT-6 Luna on 2026-11-28 and Jev's bills on 2026-12-01, and the waits were measured through OpenRouter from one home connection. A provider with no cache bills High Accuracy as cold every time, $0.00319 a reply.
- **The recall shown is on the final grades.** A late grade, in T44, made a sixth entry needed in scene 29. So T41's to T43's recalls read 0.002 to 0.012 lower here than on the grades their tests had when they ran.

Basically, the data is all here. If a number on this page doesn't add up from its rows, the page is wrong, and I want to know.
