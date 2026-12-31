# LoreBase

LoreBase picks the lorebook entries each reply needs, instead of letting their keys fire them. You choose which entries it decides. Every entry you don't give it stays SillyTavern's, and fires by its keys like it always did.

## What it does

A key only knows a word. SillyTavern fires an entry whenever one of its keys shows up in the chat, whether the scene is about it or not.

Say your book Harbor Atlas has an entry Lighthouse of Vell, 1,500 tokens, with the key "lighthouse". Every time someone says "lighthouse", all 1,500 tokens go in. Even when Wren only says "I can see the lighthouse from here".

Give that entry to LoreBase, and its keys stop firing it. Before each reply, LoreBase reads the last few messages and picks the entries the reply needs. So when Keeper Orrin is about to tell the lighthouse's history, Lighthouse of Vell goes in, whole. When nobody needs it, nothing goes in.

It's like asking a librarian instead of a search box. The search box gives you every book with "lighthouse" on its cover, whole. The librarian asks what you are working on, and hands you the 2 books you need.

On the first scene I tested, the keys fired 64 of the entries I gave LoreBase, 23,361 tokens. LoreBase on High Accuracy sent 6 entries, 5,109 tokens, and 5 of the 6 were ones the scene needed.

In the prompt, every entry LoreBase sends sits inside a `<VectLorebook>` block of its own, in a tag named after it, like `<Lighthouse_of_Vell>`. So you can tell it apart from SillyTavern's own entries, and so can the AI. The block goes right where that entry would go by its own position and **Order** in World Info.

Who an entry is for, and when it may go in, is still up to its own settings in World Info. Say Orrin's Secret has a character filter, so it's only for Keeper Orrin. If LoreBase picks it in another character's chat, SillyTavern still keeps it out. ONLY that one, the other picks of the reply go in like normal. It's the same with generation triggers and a delay. And an entry on **Ignore budget** still goes in when SillyTavern's World Info budget is full.

The settings about its keys don't count anymore, like **Trigger %**, **Inclusion Group** and **Delay until recursion**. They only decide what happens once the keys fire, and LoreBase turned those keys off. So when LoreBase picks the entry, it goes in.

Everything is on VectFox's **WorldInfo** page. The **Main** tab has the **LoreBase books** card, for your books and their entries, and the **LoreBase model** card, for how it picks. The **LoreBase tester** tab shows what it did on each reply.

## Quick start

This is the short way in. You choose the entries, turn LoreBase on, and it writes everything it needs by itself. The rest of this page is the how and the why, for when you want it.

Before you start, VectFox needs Qdrant as its vector backend, an embedding model that works, and a model on the **LoreBase model** card. On the default, Fast and Cheap [Jev], that card needs a Jev profile too. [Before you turn it on](#before-you-turn-it-on) has the whole list, and the notice at the top of the model card names anything missing.

### 1. Press Choose entries

It's on VectFox's **WorldInfo** page, **Main** tab, in the **LoreBase books** card, which lists the lorebooks your chat loads. Your book isn't there? Add it with **Add a lorebook**, under the list, and the screen opens on it by itself.

![The LoreBase books card and its Choose entries button](../../image/lorebase-choose-entries-button.webp)

### 2. Turn on the entries LoreBase decides

The quick way is the wand on each category, on the left. 1 press turns on the whole category, and its pill says **All on**.

![Each category's wand](../../image/lorebase-category-wands.webp)

Most lorebooks are plain lore: characters, places, items, history. For those, I just press every wand. It's pretty safe, as the wands skip what SillyTavern has to keep, like constant entries, and the entries that drive a game engine.

The one kind to look at first is a book with template code, the `<% %>` blocks a game card's book carries. Its rows say **Template code**. Before you press every wand on a book like that, read [How I choose entries](#how-i-choose-entries).

Rather pick them yourself? Narrow the list with the filters (1): a word to search, a size, a badge. Then press the wand of each entry you want (4). Or press **Tick all matching** (2), which ticks every entry the filters show, then **Turn on** (3), which turns every ticked one on.

![The filters, Tick all matching, Turn on and each entry's wand](../../image/lorebase-pick-by-hand.webp)

A tick alone does nothing, though. It only marks a row for those buttons. The wand is what turns an entry on, see [Ticked is NOT on](#ticked-is-not-on).

### 3. Close the screen

**Close** is at the bottom right. Every wand saved as you pressed it, so there's nothing else to save.

### 4. Turn on Use LoreBase

It's the switch at the top of the same card. VectFox asks before it writes anything: press **Write keys and vectors**.

![The question when you turn Use LoreBase on](../../image/lorebase-write-keys-question.webp)

That's where LoreBase does the work for you. Its model reads each entry you turned on and writes its keys, the people, places, things and events in it, and a one-line description of what the entry is and when a reply needs it, both in 1 call per entry. VectFox's embedding model makes its vectors. A progress panel counts them as they go, and each entry gets them only once.

Use LoreBase is on right away (1). Once the writing is done, the book's row says **Ready** and **Locked to this chat** (2). LoreBase locked the book to the chat you have open, so only this chat changes.

![The book ready and locked to this chat](../../image/lorebase-book-ready.webp)

Basically, that's it. Send your next message, and LoreBase picks the entries for that reply. The **LoreBase tester** tab, next to **Main**, shows what it picked and why.

## How it picks

You choose how on the **LoreBase model** card, under **Accuracy**: **Fast and Cheap [Jev]**, the default, or **High Accuracy**.

![The LoreBase model card](../../image/lorebase.webp)

Think of the librarian from before, working 2 different ways. On High Accuracy, the librarian reads down the list of titles, thinks about what you're working on, and hands you the books you need, the most needed first. On Fast and Cheap, a quick assistant goes down the same list asking "does this one help?" for every book, and hands you the likely ones, the best first. Either way, you get every book WHOLE, and they stop when your bag is full. That bag is the **Lore budget**.

Each choice comes with its own numbers, and the dropdown sets them for you. Choose High Accuracy, and the **Pick limit** goes to 12 entries and the Lore budget to 6,000 tokens. Choose Fast and Cheap, and the Lore budget goes back to 4,000 tokens. Jev has no limit but the Lore budget, so the card hides the Pick limit there.

You can still move both yourself after. Just know that choosing in the dropdown again puts them back.

Both start the same way, before every send, swipe, regenerate and continue. Never on impersonate. LoreBase reads the scene, which is the last 6 messages, up to and including yours. Hidden messages are skipped, and each one goes through your **Text Cleaning** first, with the AI's thinking and any game-system blocks taken out.

Then it gathers the entries you turned on that are ready, with their keys and vectors. The rest sit out, and a toast tells you how many, once per chat and again when that number changes.

### Fast and Cheap [Jev]

Jev is a small model that only answers yes or no questions, with how sure it is. It answers in under a second, for a fraction of what a normal model costs. It runs on a profile of its own, in the model card's **Jev** group: a Custom one with the model `jev-latest`, on OpenRouter's URL or on Typesafe's own. Google's Gemini Decision, `models/gemini-decision-1` on Google's API, answers the same questions, but it isn't for adult chats. Google's input filter refuses explicit scenes, so those replies get none of your LoreBase entries. In my test on an adult chat, it refused 3 of 14 scenes, which Jev all answered. On the scenes it did answer, it found less of the lore they needed than Jev did. [Jev, for LoreBase](../getting-started/first-setup.md#jev-for-lorebase) has all three.

1. **The search, only above 100 entries.** When the books locked here have more than 100 ready entries in all, a search narrows them down to 100 first. It searches with your last message and the one before it, usually the AI's last reply, both in 1 request to your embedding model. An entry scores by its best part, and the 100 best stay. With 100 entries or fewer, there's no search, and Jev gets all of them.
2. **Jev's questions.** Jev reads the scene, and one question per entry, made from its title and its keys:
   ```
   Does the next reply need the lorebook entry "Lighthouse of Vell" (about: lighthouse, Vell, keeper)?
   ```
   It answers every question with its chance of yes, from 0 to 1, all in 1 call.
3. **The cut.** Every entry Jev rates above 0.25 is a candidate. The rest are out.
4. **The lore budget.** The candidates go in whole, the best first, until the next one doesn't fit in the **Lore budget** on the model card. Choosing Fast and Cheap sets it to 4,000 tokens, and you can move it from 1,000 to 12,000 tokens. The best one always goes in, even when it's bigger than the Lore budget, unless it's too big for [SillyTavern's own budget](#sillytaverns-own-budget). After that, the first one that doesn't fit ends it. The smaller ones Jev rated lower stay out, even when they'd still fit: in my test, they were mostly off the scene's topic.

   Jev's ratings come in hundredths, so 2 candidates often tie. Then the one the search ranked higher goes first. With 100 entries or fewer there's no search, so the one higher up in your book goes first.

Say Jev rated these 4 above 0.25, with the budget at 3,000 tokens:

| Entry | Jev's rating | Size | What happens |
|---|---|---|---|
| Lighthouse of Vell | 0.9 | 1,200 tokens | Goes in, 1,200 tokens so far |
| Keeper Orrin | 0.7 | 900 tokens | Goes in, 2,100 tokens so far |
| Harbor Tides | 0.4 | 1,500 tokens | Doesn't fit, it would make 3,600 tokens, so the fill stops here |
| Vell Market | 0.3 | 400 tokens | Stays out, though it would fit. 2,100 tokens in all |

### High Accuracy

On High Accuracy, the LoreBase model picks the entries itself, in 1 call per reply.

1. **The pick.** The LoreBase model reads a list of every ready entry, one line each, with its number, its title, and the keys and the description it wrote for it:
   ```
   12. Lighthouse of Vell (lighthouse, Vell, keeper) — The lighthouse at the mouth of Vell harbor; use when ships come in at night or the keeper is around.
   ```
   Next to the scene, it picks the entries the scene is about, and the characters in it, most relevant first, or none. It picks at most the **Pick limit** on the model card. Choosing High Accuracy sets it to 12 entries, and you can move it from 1 to 12 entries.

   I mean the WHOLE scene, all 6 messages, not only your last one. Say Keeper Orrin warned you about the flooded road 2 replies ago, and now you only write "I keep walking". Your message names nothing, but the scene is still about that road, so the road's entry can go in. Something that was only mentioned in passing stays out.

   The description is what tells the pick what an entry is for. Keys only list the names in it, so a character's entry that names a rival and a sword can look like an entry about them. The description says it's that character's sheet, needed whenever they're in the scene.
2. **The cache.** The list sits at the very end of the pick's system prompt, and it's the exact same text every reply, until your selection, a title, the keys or a description change. So after the first reply, a provider that caches reads it from its cache, which costs way less. The Pick limit isn't in that part, so changing it keeps the cache. The **LoreBase tester** shows how much it saves, like `Pick read from the cache: 18,257 of the pick's 23,212 prompt tokens`.
3. **The lore budget.** The picks go in whole, the most needed first, until the **Lore budget** is full. The first one always goes in, like on Fast and Cheap. But here a pick that doesn't fit is skipped, and the next one gets its turn. Choosing High Accuracy sets it to 6,000 tokens. In my test, it left out 3 of 86 picks over the 14 scenes on one run, and 1 of 72 on the other. It's there for a book with long entries, where 12 picks can run past 6,000 tokens. The **LoreBase tester** marks a pick the budget left out as **Over the Lore budget**.

It's slower than Jev because of how it picks. For every pick, it thinks first, then writes down what in the scene turns on it, and what in that entry matters here. That's what makes it pick well, and you can read every one of those reasons in the **LoreBase tester**. In my test, asking for shorter reasons saved about 1 second, and turning its thinking off saved about 2, but both picked worse.

High Accuracy never searches, so it never uses the vectors. Every entry still needs them, though, so you can switch between the 2 any time and no entry drops out.

### SillyTavern's own budget

The Lore budget is LoreBase's. SillyTavern has a budget of its own too, for everything World Info puts in a reply: the entries you left to SillyTavern, and LoreBase's picks. It's **Context %** in SillyTavern's World Info settings, and **Budget Cap** if you set one.

Your own entries get their room first, ALL of them: the constant ones, the ones the chat fires by their keys, and the ones another entry fires through recursion. Then the picks go in, the most needed first, until that budget is full. So a pick never pushes one of your entries out.

Think of a restaurant with 10 seats. The guests with a reservation sit down first, then LoreBase's guests take the seats that are left. And when there's no seat left at all, the waiter still brings 1 extra chair, for the most important guest.

That's the most needed pick. It goes in even when SillyTavern's budget is already full, so a reply NEVER goes without its best lore.

Say that budget is 4,000 tokens, your own entries take 3,000 of them, and LoreBase picked these 3:

| Entry | Size | What happens |
|---|---|---|
| Lighthouse of Vell | 700 tokens | Goes in, 3,700 tokens so far |
| Keeper Orrin | 600 tokens | Doesn't fit, it would make 4,300 tokens, so SillyTavern cuts it |
| Vell Market | 200 tokens | Cut too. After the first one that doesn't fit, SillyTavern takes no more |

When that happens, a toast tells you how many picks were cut, and what to raise to fit them all. You get it once per chat, and again when you change that budget. The **LoreBase tester** marks every one of them, on every reply.

There's 1 kind of pick SillyTavern has no chair for: an entry as big as that whole budget. LoreBase skips it, and the next pick takes its place. An entry on **Ignore budget** goes in at any size.

And 1 kind of your own entries comes after the picks: the ones only a PICK fires. Say LoreBase picks Keeper Orrin, the text of that entry says "bell", and "bell" is a key of your Bell of Vell entry. The bell only comes in because Orrin did. So it goes in after the picks, if there's still room.

On a SillyTavern older than 1.15.0, there's no extra chair, and every entry recursion fires comes after the picks. The most needed pick can be cut like any other there, and neither the toast nor the tester can tell you.

### When a call fails

The reply goes on without that lore, and a toast tells you which step failed or was too slow, and what to check. A failed search, Jev call or pick leaves out every entry you turned on, for that reply. Regenerating the message tries again. The one exception is Google's input filter on Gemini Decision: it refuses the same messages again, so its toast tells you to switch to Jev instead.

Jev or the LoreBase model gets the **Pick timeout** to answer, the last setting on the model card. It's 30 seconds unless you change it, and you can set it from 10 to 300 seconds. The whole pick, with its reads and its search, gets your **Retrieval timeout** on top of that, on the Core page in the **Advanced** view. So a stuck search or call never holds your reply longer than the 2 together.

Raise it for a model on your own machine. On High Accuracy, the LoreBase model reads the line of every entry you turned on, every single reply, and a big local model can take way longer than 30 seconds for that. When the toast says the pick took longer than its limit, that's the one to raise. Your reply waits that much longer for its lore, though.

### Which one to choose

I tested both on the same book, with 313 entries turned on, on 14 scenes of one chat. Each one ran at the numbers the dropdown sets. [Benchmarking](../technical/benchmarking.md) has the whole test, every number scene by scene, and how both compare with DeepLore and WorldsApart.

Fast and Cheap cost about $0.0005 a reply, and the whole step took about 1.8 seconds. The search was 1.3 seconds of that. High Accuracy cost about $0.0011 a reply, with about 3 in 4 of its prompt read from the cache, and the reply waited 4.3 to 5.1 seconds for its pick.

Then I had a judge model grade every entry they sent against its scene. About 6 in 10 of what High Accuracy sent was needed. For Fast and Cheap, it was a little over 5 in 10.

Both send about as many entries, and they catch about as much. Of the 94 entries those 14 scenes needed, Fast and Cheap sent 44 or 45, and High Accuracy 45 or 46.

High Accuracy also sent a few more tokens: about 4,300 lore tokens a reply, where Fast and Cheap sent about 3,800. Your chat model reads every one of those tokens, so Fast and Cheap came out the cheaper one in all, at any chat model price.

So, Fast and Cheap is the quick, cheap one, and it costs about the same on a small book or a huge one. High Accuracy takes about 3 seconds more and costs a bit more, and a bit more of what it sends is what the reply needs.

## How many LLM calls it makes

There are 2 kinds. The calls that get an entry ready, which happen once. And the calls on every reply.

**Getting an entry ready.** Every entry you turn on needs keys and a description, and the LoreBase model writes both, 1 call per entry. The keys are what the pick reads next to each title, and the words in Jev's questions. The description is the line the pick reads after them, on High Accuracy. Jev never sees it. It happens once. A book of 313 entries is 313 calls, and then never again for those entries. If an answer comes back broken, it asks again, up to 3 times in all.

LoreBase writes its own keys from the entry's text, so every entry gets the same kind of list: the people, places, things and events it holds. It doesn't need the author's keys at all, so an entry with none works just as well.

Its vectors come from VectFox's embedding model, the same one your chat memory uses. That's not an LLM call, and it costs almost nothing.

**Entries at once**, on the **LoreBase books** card, is how many entries get their keys and descriptions written at the same time: 6 entries by default, and 1 to 8 entries. More is faster, but it can run into your provider's rate limits.

**Nothing rewrites keys on its own.** Edit an entry in World Info, and VectFox writes the vectors of the parts you changed again, by itself. Its keys and its description stay as they are. When you want new ones, that's the pencil on its row, or **Regenerate keys**, 1 call per entry for both. The one exception is [Entity-Lore](entity-lore.md), which writes its own entries again as your story goes on, and their keys and descriptions with them.

**Every reply.** On Fast and Cheap [Jev], a reply is 1 call, to Jev. Above 100 ready entries, the search adds 1 request to your embedding model, which isn't an LLM call.

On High Accuracy, a reply is 1 call too, the pick.

And every reply means EVERY one. Swipe 5 times, and that's 5 picks. In a group chat, each member who answers gets a pick of their own. **Try a pick**, on the **LoreBase tester** tab, costs the same as one reply's pick, and sends no reply.

Say you turn on 200 entries in Harbor Atlas and play 100 replies. Getting them ready is 200 calls, once. On Fast and Cheap, the 100 replies are 100 calls to Jev. On High Accuracy, they're 100 picks.

| What | LLM calls | How often |
|---|---|---|
| Keys and description of an entry you turn on | 1 | Once |
| Its vectors | None, that's the embedding model | Once, and again for each part you edit |
| A reply on Fast and Cheap [Jev] | 1, to Jev | Every reply |
| A reply on High Accuracy | 1, the pick | Every reply |
| Regenerate in the pencil, or Regenerate keys | 1 per entry | When you press it |
| Import of a lorebook, keys or vectors file | None | When you press it |

**What costs nothing.** An entry you don't turn on. Every reply while **Use LoreBase** is off, or in a chat with no book locked to it. And Import, which puts saved keys and vectors back with no call at all.

## Before you turn it on

A few things have to be set first:

- VectFox runs on Qdrant, the vector backend you pick on the **Core** page. LoreBase keeps every entry's keys and vectors there.
- VectFox's embedding model works (**Core** > **Embedding**, the same one your chat memory uses).
- The **LoreBase model** card has a model. It writes the keys and descriptions, whichever way LoreBase picks. I tested LoreBase on GPT-6 Luna.
- On Fast and Cheap [Jev], the card's **Jev** group has a profile for Jev too.
- SillyTavern's Vector Storage has **Enabled for World Info** off. That one sends whole entries on its own, whatever LoreBase picks, and LoreBase can't take them back. VectFox asks about it when you turn LoreBase on.

If something is missing, the notice at the top of the model card names it.

With those set, the [Quick start](#quick-start) takes it from there.

With **Use LoreBase** off, every entry fires by its keys again, like SillyTavern does. Your selections and locks are all kept, so turning it back on picks up where you left off.

## How I choose entries

I go through a book in the same order every time. Even a book of 300+ entries is quick, because you mostly click categories, not entries.

**1. Start with the categories.** The author already sorted the book for you. Ask each category one question: does a reply need this only when the story is about it? Characters, places, monsters, items, magic, history, that's lore. Turn the whole category on with its wand.

**2. Leave the rules to SillyTavern.** World rules, writing style, the card's setting... every reply must follow those, whatever the scene is about. Most of them are constant anyway, so the screen won't even let you turn them on. Engine entries stay SillyTavern's too, which is why the category wands skip them.

**3. Go through No category by hand.** Authors park their odd entries there: credits, dividers, rules, and lore they never sorted. Turn on the lore, and leave the credits and dividers off. Every entry you turn on is one more line the pick reads, or one more question Jev answers, on every single reply. An empty one says **Empty**, and can't even be turned on.

**4. Leave the big overviews to SillyTavern.** Some books have an overview for each topic, like one entry that explains how all the magic works. The LoreBase model picks the specific entries first, so it often skips an overview. In my test, the magic overview was needed in 4 of the 14 scenes, and High Accuracy sent it in 1 or 2 of those 4. If your story needs those overviews, leave them to SillyTavern.

**5. On Fast and Cheap, leave the main character to SillyTavern.** I mean the one every reply is about, usually the one you play. Their sheet is needed in most replies, so it works like a rule. In my test the main character's sheet was needed in 11 of 14 scenes. High Accuracy asks for the characters in the scene, and sent it in all 11. Fast and Cheap sent it in only 2 of those.

**6. Turn on the small ones too.** Monster and item entries are often 100 tokens or so, but their keys are common words like "King" or "dog". With keys, they ride along on lots of replies just because someone said the word. Turned on, they go in only when the scene is about them. On High Accuracy, each one adds its title, keys and description to every pick, about 60 tokens on my test book, and the line at the bottom of the screen adds them up for you.

**7. Try it on one chat first.** Writing the keys locks the book to the chat you're in, and only that one. Play 10 replies or so there, and open the **LoreBase tester** tab. It shows what was picked and why, which picks went in, and the tokens next to what SillyTavern's keys would have sent. Happy with it? Lock the book to the character too.

## What to expect

LoreBase is picky. I tested it on a book with 313 of its 320 entries turned on, on 14 scenes of one chat. SillyTavern's keys would have fired about 67 of those entries on every reply, 19,000 to 39,000 tokens, and a judge model said fewer than 1 in 10 of them was needed. LoreBase sent about 6 entries a reply on High Accuracy and about 9 on Fast and Cheap, 2,000 to 5,800 tokens.

But picky cuts both ways. Of the 94 entries those scenes needed, the keys sent 88, because they send almost everything. LoreBase sent 45 or 46 of them on High Accuracy, over 2 runs, and 48 on Fast and Cheap. It sends what it is sure the next reply needs, and sometimes it leaves out something that would have helped, most often when a scene has many people or many topics at once.

So if a reply forgets something, open the tester and look. If LoreBase left that entry out, you can leave it to SillyTavern.

And if LoreBase did pick it? Then it got stuck on the way to the prompt. It's like the librarian hands you the right book, and the guard at the door takes it back. The tester puts a pill on that pick, and the pill tells you who stopped it.

| Pill | Who stopped it | What you can do |
|---|---|---|
| **Over the Lore budget** | LoreBase. The other picks filled the budget. | Raise the **Lore budget** on the model card. |
| **Cut by SillyTavern's budget** | SillyTavern. [Its own World Info budget](#sillytaverns-own-budget) had no room left for it, or the entry is as big as that whole budget. | Raise **Context %** in SillyTavern's World Info settings, and **Budget Cap** if you set one. |
| **Kept out by its filters** | The entry itself. Its character filter, generation triggers or delay in World Info say "not in this reply". | Change them on the entry, if you want it there. |
| **Taken out of the scan** | Most of the time, another extension. It turned the entry off or took it out AFTER LoreBase picked it. | Check your other extensions. |

If you play in another language than your book, like Chinese against an English book, turn on more. Keys miss across languages. The LoreBase model doesn't.

The rest of this page goes through the Choose entries screen and the **LoreBase books** card, button by button, for when you need it.

## The Choose entries screen

**Choose entries**, on the **LoreBase books** card, opens the screen on the first book of your chat, and the list button on a book's row opens that book. Both open on the selection your chat uses, or on the book's first if it uses none. Selections are explained in **More than one selection of a book**, below.

### Ticked is NOT on

This is the part that confuses everyone, so I'll say it first. Each entry row has 2 controls, and they do different things.

- The **wand button** on the right of the row turns LoreBase on or off for that entry. Pressed means on. It saves right away.
- The **checkbox** on the left only ticks the row. A tick does nothing on its own. It's a mark for the buttons above the list, so you can change many entries at once.

It works like the checkboxes in your email inbox. Ticking 20 emails doesn't delete anything. Pressing Delete does.

2 pills tell them apart. The **selected** pill at the top right counts the entries that are on in the selection you see. The **ticked** pill above the list counts your ticks.

Ticks are never saved. They go away when you switch to another book or close the screen. Everything else saves as you click it: the wands, Turn on and Turn off, and the locks.

### Categories

LoreBase reads a category from the start of an entry's title in World Info. "[Places] Lighthouse of Vell" is in the category [Places], with the title "Lighthouse of Vell". A title starting with 【…】, or with a short word and a colon like "People:", works too. Entries with none are under **No category**, at the bottom.

Each category row says how many entries it has and how many are on, with a pill: **Off** when none is on, **Some on**, or **All on**.

- The **filter button** shows only that category's entries in the list. **All categories**, at the top, shows them all again.
- The **wand button** turns LoreBase on for every entry in the category. On an All on category it does the opposite, and turns the whole category off, any engine entry you turned on by hand included.

The category's wand skips engine entries (see the pills below), and entries SillyTavern keeps. You turn engine entries on one by one. So a category of nothing but those has its wand greyed out.

Nothing is saved per category. An entry you add to [Places] later shows up off, with a New pill, so you decide on it yourself.

### Finding entries

The dropdown at the top lists every lorebook in SillyTavern. The books your open chat loads come first, marked "(this chat)", then the rest by name. A book with entries on says how many of them LoreBase decides, the same number its row on the card shows, like "Harbor Atlas (this chat), 12 selected".

The row under the locks narrows the list. Filters only change what you see. They never turn anything on or off, and they stay as you set them until you close the screen.

| Filter | What it shows |
|---|---|
| Search | Entries with every word you type somewhere in their title, keys or text. Case doesn't matter. |
| Any size | Only entries of at least 300, 1,000 or 3,000 tokens. |
| Ready or not | Only the entries you turned on that are ready, or only those still without keys or vectors. Handy after a run where some failed. |
| Any badge | Only entries with one badge. The badges are explained below. |
| All entries | Pick "New since last opened" to see only the entries added to the book since you last opened it here. |

### The entries list

Each row shows the entry's title, its category, its size in tokens, how many keys it has in SillyTavern, and its pills. Its buttons: the **eye** shows the whole entry, with what each of its pills means. The **pencil** opens its LoreBase keys and description, on an entry you turned on. And the **wand** turns it on or off.

An entry you turned on also shows where its keys and vectors stand: **Writing keys** or **Vectorizing** while a run writes them, **No keys or vectors yet**, **No keys yet** or **No vectors yet** before that, and **Vectors from another model** after you switch your embedding model. If its writing failed, it says **Keys failed** or **Vectors failed**, with the reason under the title. A ready entry shows the keys the LoreBase model wrote for it instead, or **No keys found** when the model found nothing in it to key.

The pencil's dialog holds the entry's LoreBase keys, one per line, and under them its description, and you can type your own in both. **Regenerate** asks the LoreBase model for new ones, 1 call for both, and puts them in the boxes so you can read them first. Nothing is kept until you press **Save keys**.

The buttons above the list work on your ticks:

- **Tick all matching** ticks every entry your filters show, even the ones further down that the list hasn't drawn yet. It skips engine entries and the ones SillyTavern keeps.
- **Untick all** clears every tick.
- **Invert** flips the tick of every entry your filters show. It never ticks an engine entry, or one SillyTavern keeps.
- **Turn on** and **Turn off** turn LoreBase on or off for every ticked entry.
- **Regenerate keys** writes new keys and descriptions for every ticked entry you turned on, 1 call each, under the progress panel. Keys and descriptions you typed by hand get replaced too.

Hold Shift and click a checkbox, and every row between it and the last one you clicked gets the same tick.

One thing to watch. A tick stays when a filter hides its row. If you tick 10 entries in [Places], then show [People] and press Turn on, the 10 in [Places] are turned on too. The ticked pill always counts them all. When in doubt, press Untick all first.

The list draws 100 entries at a time. **Show more** draws the next 100. A search starts again from its first 100, and once you clear it, the list comes back as far as you had scrolled.

At the bottom, a line says what your entries cost each reply, counting the ready ones, the only ones a reply sends. On High Accuracy, it's how many titles the LoreBase model reads from this book, each with its keys and its description, and about how many tokens that adds to every pick. On Fast and Cheap [Jev], it's how many ready entries Jev is asked about: every one while the books locked to this chat have 100 or fewer ready, and above that the 100 a search finds best. If the selection you see isn't the one this chat uses, the line says it takes no part here. After it, the screen counts where the keys and vectors stand, like `Keys and vectors: 300 ready, 13 not written yet.`

### The pills on a row

Some pills say why an entry can't be turned on. The rest are there to help you choose.

| Pill | What it means |
|---|---|
| Constant, Sticky, Cooldown | SillyTavern keeps this entry. A constant entry always goes in, and sticky and cooldown timers only work when SillyTavern fires the entry itself. So it can't be turned on, and it can't be ticked. |
| `@@activate`, `@@dont_activate` | SillyTavern keeps this entry too. That line at the top of the entry tells SillyTavern to send it on every reply, or never, and SillyTavern follows it whatever LoreBase sends. So it can't be turned on, and it can't be ticked. |
| Empty | It has no text, so LoreBase has nothing to key, pick or send. It can't be turned on, and it can't be ticked. |
| Disabled | Turned off in World Info. You can turn it on here, but LoreBase skips it until you enable it again. |
| New | Added to the book since you last opened it on this screen. The first time you open a book, nothing is new. |
| Template code | Has template code, like `<% %>` blocks. |
| Mostly code | At least half of it is template code. |
| Engine | A game engine's entry, like MVU's state entries. |
| Code keys | Every key looks like a code, such as `#0765792`, not a word. |
| No keys | Fine for LoreBase. It reads the title, and the keys and description its own model writes, not SillyTavern's keys. Turned on, LoreBase can even send an entry no key ever fired. |
| Long | 1,000 tokens or more. Every pick goes in whole, so it takes a big bite of the lore budget. |
| No title | High Accuracy reads the first words of its text instead, up to 60 characters. Jev sees only "entry" and its UID. Both still read its keys, but a title tells them more, so give it one in World Info first. |

If an entry was on before SillyTavern kept it, or before it went empty, you can still turn it off.

Engine, Code keys and Mostly code are what I call engine entries. They drive a game rather than tell lore, so Tick all matching, Invert and a category's wand skip them. You can still turn one on with its own wand, or tick it by hand.

## The lock: where LoreBase decides

Turning entries on says WHICH entries LoreBase decides. Locking says WHERE. LoreBase decides a book's entries only in a chat, or with a character, that one of its selections is locked to. Everywhere else the whole book fires by its keys, and your selection just waits.

- **Lock to this chat**: LoreBase decides this selection's entries in the chat you have open.
- **Lock to this character**: the same in every chat with this character.

You don't have to lock the chat yourself. Once LoreBase writes the keys of the entries you turned on, it locks their book to the chat you have open. That's when you close Choose entries and press **Write keys and vectors**, turn on **Use LoreBase**, or press **Generate keys** or **Generate all**. The card's status line tells you, like `Locked "Harbor Atlas" to this chat.` It only does that for a book with 1 selection. Once a book has more, which one a chat uses is your call.

A book already locked to this chat or this character stays as it is. And if you changed a lock on the screen, closing it keeps your choice, so a lock you turned off there stays off. Locking to the character is always your call.

So you can turn on 50 entries in Harbor Atlas in your Wren chat to try them. Only that chat changes, your other chats don't. If you like it, lock it to the character too.

In a group chat, a book a member loads, their own lorebook or one of their Additional Lorebooks, locks to that member. The note under the switches names who, and the lock works on that member's turns. The card lists every member's books too. A book no member loads, like one in the global list or the Chat Lorebook, can only be locked to the chat. With no chat open, neither lock can.

## More than one selection of a book

A selection is the entries you turn on in a book, with its locks. Every book starts with 1, named after the book. Make another when you want a different set of the same book in another chat. Say all of Harbor Atlas in your Wren chat, but only its harbor entries in your Orrin chat. Then you don't turn entries off and on again each time you switch chats.

All the selections of a book share its keys and vectors. So a new selection writes nothing for the entries the book already has ready.

The row under the book's dropdown is for them. Its list has the book's selections, and the one this chat uses says "(in use here)".

- Picking another one in that list only shows it, so you can change it. It doesn't put it in use.
- **New selection** copies the one you see, its entries but not its locks, as "Harbor Atlas 2". The copy goes in use in this chat right away.
- **Rename** gives the one you see a new name.
- **Delete** deletes the one you see, after asking, with the vectors no other selection needs. A book's last selection can't be deleted.

A chat uses 1 selection of a book at most. Lock one to this chat, and this chat's lock comes off the book's other selections. The same goes for the character. When the chat and the character lock different ones, the chat's lock wins. So you can lock your usual selection to Keeper Orrin, and another one to the one chat that needs it.

You don't even need the screen to switch. On the card, each book's row starts with **Selection in use here**. Pick a selection there, and this chat uses it from the next reply on. Its last choice, **New selection**, makes the copy and opens the screen on it. While no selection of the book is in use here, it says **None in use here**, and the book fires by its keys in this chat.

## A book your chat doesn't load yet

LoreBase only decides books your chat loads. If the book you want isn't on the **LoreBase books** card, add it with **Add a lorebook**, under the list of books. Its list has every lorebook your chat doesn't load yet.

Pick the book, then one of the 2 buttons:

- **Add to this chat** adds it to this chat only. You can add as many books as you like this way, and LoreBase locks each one to this chat.
- **Add to this character** puts it in the character's Additional Lorebooks. It loads in every chat with this character, and LoreBase locks it to the character.

Right after you add a book, the screen opens on it, with nothing turned on. You pick its entries like any other book's. A group chat has no one character, so it only gets **Add to this chat**.

A book you add to this chat belongs to LoreBase, not to SillyTavern. So it only loads while **Use LoreBase** is on. Turn LoreBase off, and nothing from it goes into your prompt. Whatever you set up in SillyTavern itself keeps working exactly like before, LoreBase on or off.

Why not SillyTavern's Chat Lorebook? Because a chat only gets 1 of those, and a lot of you already use it. I didn't want **Add to this chat** to kick your book out of that slot, or to leave you stuck at 1 book. And it doesn't use **Active World(s) for all chats** either. That one loads a book in EVERY chat, so a book for this story would show up in all your other stories too.

To take it out again, press **Unlink**, the broken-link button on its row, which **Taking a book out** explains below. A book you added to the character can also be taken out in SillyTavern, like any other book, but then LoreBase keeps what it had for it.

If you rename or delete a book in SillyTavern after adding it to this chat, its row says **Missing from SillyTavern**, and it sends nothing. Press **Unlink** on it to clear it out, then add the book again under its new name.

## Getting entries ready

An entry you turn on takes part only once it has its keys and its vectors. Until then, it sends nothing. The entries that are ready keep working meanwhile.

So when you close Choose entries with new entries on, VectFox asks to write them, and a progress panel counts them. Say **Not now**, and LoreBase goes on with the ready ones. It only turns off when no entry is ready at all.

The Generate buttons on the **LoreBase books** card write whatever is missing later. **Generate all** writes both. **Generate keys** writes just the missing keys, and **Generate vectors** just the missing vectors. Generate vectors never calls the LoreBase model, so it costs almost nothing. It's the one to press after you switch your embedding model.

If your new embedding model makes vectors of another size, like 4,096 dimensions where the old one made 1,024, the new vectors can't sit beside the old ones. So when Generate vectors meets them, VectFox asks to delete every LoreBase vector of your account, and tells you how many parts of how many lorebooks that is. Press **Delete and write again**, and it writes them all again with your new model. Your keys and selections stay, so that's no LoreBase model call either. With **One shared collection** on, your LoreBase vectors share a collection with your chat memory, so VectFox can't delete them for you. Switch back to the model you used instead.

Don't delete `vectfox_lorebase_keys` in Qdrant yourself. It holds your keys, not vectors, so a new embedding model never needs it gone, and deleting it loses every key LoreBase wrote. Export them first if you want a copy.

Each book's row on the card tells you where its selection in use here stands, like `313 selected, 313 with keys, 300 with vectors`. Its pill says what that means: **Ready**, or what the rest still need, like `13 need vectors`. While a run writes the book, the pill counts along, like `Vectorizing, 120 of 313`. If some entries failed, it says how many, and the line under the numbers gives the first reason. After you switch your embedding model, it says **Vectors from another embedding model**.

Under the books, one line adds up the books locked to this chat, like `2 books locked here: 312 entries ready, 40 entries waiting for keys or vectors.` So a book that still waits shows right there, while LoreBase goes on with the rest.

You don't have to keep them up to date yourself. Edit an entry in World Info, and VectFox writes the vectors of the parts you changed again. Turn an entry off, and its vectors are deleted when you close Choose entries, unless another selection of the book still has it on. Its keys stay, in case you turn it back on. Delete an entry in World Info while LoreBase is on, and its keys and vectors go with it. So the next entry you make there gets keys of its own, never the old one's.

## Saving your keys, and getting them back

Keys and descriptions are the part worth saving, since each entry's took a LoreBase model call. The keys file holds both. A book of 313 entries is 313 calls. Export them once, and after a reinstall, a new PC or a delete you regret, Import brings them all back with no LLM call at all. Vectors work the same way, and Import puts them back with no embedding call.

It's all in the **Database Browser**, under the type LoreBase, right after your chat collections. Each book you use with LoreBase has a row there, like a chat collection: its name, how many entries its selections turn on, and where its vectors are stored. A book with more than 1 selection says how many, like `Selected entries: 312, in 2 selections`. Under it sit 2 rows, its keys and its vectors, like `313 entries with keys` and `504 parts`.

The book's own row has an **Export** too, and that's the one to use when you move a book to another account or another install. It saves the whole book in 1 file: the lorebook itself, every entry, then its keys and descriptions, its vectors, and its selections. The selections go without their locks, since those name your chats and characters here. Give that file to **Import a collection**, at the top of the list, and it brings the lot in at once:

- **The lorebook.** If SillyTavern has no lorebook of that name, Import makes it. If it has one, Import writes the file's entries over it, and tells you first how many entries change, get added, get removed and stay the same. A removed entry's keys and vectors go with it, as after a delete in World Info. The lorebook keeps its links to your characters, chats, persona and the global list. SillyTavern's own import deletes the old book first, which drops those links, so this one doesn't.
- **Its keys and vectors**, the same as their own imports below: what matches goes on, with no LLM call.
- **Its selections**, added next to the ones the book has. One whose name is taken gets a number, like `Harbor Atlas 2`. If a chat is open and it loads that book, and the file holds just 1 selection, Import locks it to that chat, so LoreBase uses it there right away. If the chat already uses a selection of that book, that one stays in use, and the new one comes in locked nowhere. A file with 2 or more selections brings them all in locked nowhere too, as VectFox can't tell which one you want. Import's confirm tells you which of these happens. Lock one to your chat or character on the WorldInfo page, and it's in use. Until then they still count as selected, so the next write keeps the vectors you just brought in.

Each of the 2 rows under the book has its own Export, Import and Delete too, for when you want just one kind. Export saves that one kind to a file. Import puts a file back. Delete removes that kind, of that book, and nothing else. Your selections stay, LoreBase stays on, and those entries just sit out of your replies until Generate keys or Generate vectors writes them again.

Import only writes what still matches. A keys file goes onto an entry only when its number AND its title match, because every book numbers its entries 0, 1, 2. That's what keeps another book's keys off your entries. A vectors file goes onto a part only when that part still has the same text.

Before it writes, Import tells you how many it writes, how many of those replace what the book has, and how many it skips. Say Cancel, and nothing changes. Both kinds go onto an entry whether a selection has it on or not. But the next write erases the vectors of an entry no selection has on, so Import tells you how many of those there are.

If you switched your embedding model since the export, Import says so, and embeds those parts again with your current model, the same as Generate vectors. Only the entries your selections have on get embedded. To use the saved vectors as they are, switch back to the model the file names first.

After a fresh install, a book isn't in the list at all, since it has nothing stored and you never opened it in Choose entries. That's what **Import a collection**, at the top of the list, is for. So after a fresh install, or on another account:

1. Open the chat that uses the book, then import the book's lorebook file with Import a collection. It brings the lorebook, its keys, its vectors and its selections. With 1 selection in the file and none in use in that chat, it's locked to the chat, and you're done.
2. Otherwise, on the WorldInfo page, lock one of its selections to your chat or character. Its entries already have their keys and vectors, so nothing gets written for them, and no model gets called.

Only have a keys or vectors file? Bring the lorebook into SillyTavern first, as always. Then give Import a collection the keys file, then the vectors file: each goes into the lorebook it names, with the same check before it writes. Then select its entries.

See a ⚠ next to a book's name? None of its selections has an entry on, so LoreBase leaves the whole book out of your replies. Its keys stay. Its vectors don't: the next write erases them, like the next time you change its selection, unless you select their entries first. Hover the ⚠ and it tells you the same. On a phone, tap it.

Both rows also have an eye button. On the keys row, it opens **Choose entries** on that book, on the selection this chat uses, or the book's first. There you read each entry's keys and description, and edit them with its pencil. Closing it works the same as on the WorldInfo page. On the vectors row, the eye is **View chunks**. It opens the book's chunks the way a chat collection's open, one chunk for each part of an entry: the entry's title, then that part's text. They're listed by entry and part, and you can search them.

You can't edit a chunk itself, since LoreBase writes them from your entries. To change one, open it and press **Edit entry**. That opens the entry it came from, its title and its text. **Save** writes them into the lorebook, then writes that entry's vectors again, so the chunks you see after it are the new ones. That works even while LoreBase is off. The entry's LoreBase keys and description stay as they are, the same as after an edit in World Info.

Some keys and vectors LoreBase can't use here at all: those of a book you deleted from SillyTavern, vectors marked "Not read" that sit in the other collection from before you switched One shared collection, and points that name no book. They wait behind **Show leftovers**, under the list, which only shows up when there are some. Each one has Export, Delete and View chunks, so you can keep a copy and clean up. There's no Import, Choose entries or Edit entry there: those books aren't in SillyTavern, or LoreBase doesn't read those vectors.

## Taking a book out

There are 4 ways, from small to big. Each one asks first, and says what goes before it goes.

- **Delete**, in Choose entries, deletes 1 selection: its entries and locks, and the vectors no other selection needs. The book and its other selections stay. On the **LoreBase books** card, the trash on a book's row does the same, when the book has 2 or more selections and one of them is in use here.
- **Remove from LoreBase** deletes everything LoreBase keeps for the book: all its selections, with their entries and locks, its keys AND its vectors. It's the trash on the book's own row in the Database Browser, and the card's trash on any other book. The book stays in SillyTavern and in your chat, so its entries just fire by their keys again.
- **Unlink**, the broken-link button right before the card's trash, deletes everything Remove from LoreBase deletes, and takes the book out of the chat too. It's on each book your chat loads through **Add to this chat**, its Chat Lorebook, the character's Additional Lorebooks or SillyTavern's global list. So it's gone from the card, and **Add a lorebook** offers it again. Careful with the global list: a book there loads in EVERY chat, so it leaves all of them. The character's own lorebook and your persona's have no Unlink, since they load in other chats too. Take those out in SillyTavern.
- **Delete all**, on the **LoreBase books** card, deletes every LoreBase key and vector in every book, and turns **Use LoreBase** off. Your selections stay, but keys and descriptions you typed by hand are gone.

Leftovers don't get these buttons. You clean those up one row at a time, under **Show leftovers**.

Basically, turn on the lore, leave the rules, the overviews and the main character to SillyTavern, and let LoreBase decide what goes in. It costs 1 call per entry once, then 1 call or a few on every reply, and everything you don't turn on keeps working the old way.
