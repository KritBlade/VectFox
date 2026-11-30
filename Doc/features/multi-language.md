# Multi-language support

VectFox works in any language, and that's the reason I made it in the first place. Nothing in it hardcodes English: no English trigger words, no English regex, for any step.

## What's on this page

- [Why that's harder than it sounds](#why-thats-harder-than-it-sounds)
- [Pick your tokenizer](#pick-your-tokenizer)
- [Stop words](#stop-words)
- [A lorebook in another language](#a-lorebook-in-another-language)

## Why that's harder than it sounds

A lot of languages are built completely differently from English. Chinese, Japanese and Thai don't put spaces between words. Korean glues small words onto the end of the word before them. German glues whole words together into one long word, like `Drachenschwert`, "dragon sword". Spanish has letters English doesn't, like the ñ in `niño`, and a search made for English letters cuts the word there, into `ni` and `o`. Hindi and other Indian languages write most of their vowels as marks on the letters, so the same kind of search breaks `युद्ध`, "war", into pieces. So a search that splits text into words with English in mind has a very high chance to break in them.

And even code that works with any language doesn't promise the results make sense. During development I found that AI has no clue whether the results of a search make sense or not. So I read the results of searches in non-English stories myself, by hand, a LOT of them, to make sure the logic holds in English and in languages with a completely different structure.

That's how EventBase's 2 kinds of vectors, meaning and words, and LoreBase's picks work the same in every language.

## Pick your tokenizer

The meaning half of the search works in any language as it is. The words half has to split text into words first, and that's what the tokenizer does. You pick it on the **Core** page, under **Keywords**, in **CJK tokenizer**:

| Choice | For |
| --- | --- |
| **Intl.Segmenter (English / Latin)**, the default | English and other Latin scripts. It also suits Chinese and Korean, with nothing to download |
| **Simplified Chinese (Jieba WASM)** | Simplified Chinese |
| **Traditional Chinese (Jieba WASM)** | Traditional Chinese. It downloads a dictionary of 2 to 5 MB once |
| **Japanese (TinySegmenter)** | Japanese |
| **Korean (Intl.Segmenter)** | Korean |
| **Others (Intl.Segmenter)** | Every other language: Spanish, German, Thai, Arabic, Hindi, and so on |

Pick it before you vectorize a chat, and stick with it. Each Qdrant collection locks the tokenizer it was written with. Switch later, and a warning tells you the 2 don't match, since the old keywords were split one way and the new search splits them another. The [FAQ](../getting-started/faq.md#can-i-change-the-cjk-tokenizer-in-the-middle-of-a-chat) has what to do then.

Whatever you pick, the events are still written in your chat's own language. The tokenizer only changes how their keywords are split.

Languages with combining marks, like Hindi, Tamil, Bengali and Arabic with its vowel marks, keep each word whole. So `युद्ध`, "war", is stored as 1 word, instead of breaking into pieces.

## Stop words

Stop words are the little words a search should skip, like "the", "is" and "of" in English. 5 languages have their own list, next to English:

| Language | Stop words |
| --- | --- |
| English | 667 |
| Japanese | 672, with particles like 「は・を・の」 |
| Korean | 679, with particles like 「의・은・는」 |
| Simplified Chinese | 1,160 |
| Traditional Chinese | 1,073 |

Each tokenizer uses English plus its own language's list, never all of them at once. So a Korean chat never drops a Korean word just because it happens to match a Chinese grammar word. The other languages tokenize and search fine, with the English list only, since they don't have their own list yet.

Adding a language's list is small: the word list, 1 line in the language registry, and 1 line in the tokenizer table.

## A lorebook in another language

You can play in English with a Chinese lorebook, or the other way around.

SillyTavern's keys only match the exact word, so an English key never fires on a Chinese scene. LoreBase doesn't wait for a word. It picks by what the scene needs, so the language of the book doesn't matter. If you play in another language than your book, turn more of its entries over to LoreBase, since those are exactly the ones the keys would miss.

Entity-Lore does the same for names. When your chat writes a character's name in another language than a lorebook that already has them, its name check links the 2, instead of writing a second entry. [Entity-Lore](entity-lore.md#who-gets-an-entry) has the details.

[Back to the README](../../README.md)
