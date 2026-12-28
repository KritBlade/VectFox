# FAQ and troubleshooting

The questions people ask the most, and what to check when something breaks.

## What's on this page

- [Questions](#questions)
- [When something breaks](#when-something-breaks)

## Questions

### What does VectFox search?

Your chat history, through EventBase. That's the live chat, and chat files you vectorized, stored as events. Each reply searches the event collections locked to its chat.

Your lorebooks only through LoreBase, and only the entries you gave it. On **Fast and Cheap [Jev]**, a reply searches their vectors when the books locked to the chat or its character hold more than 100 ready entries. LoreBase picks the entries a reply needs, and SillyTavern's own World Info sends them.

### Can I change the CJK tokenizer in the middle of a chat?

No, don't. The tokenizer is locked into each Qdrant collection when its first events are stored. Switch it after that, and the next search shows a "Tokenizer mismatch" warning. Your only real choices then are:

1. Switch back to the old one, and keep your events.
2. Vectorize the chat again from scratch with the new one, and lose every event it had.

It's because the keywords were split by the old tokenizer, and the new one splits them differently, so the 2 never match. The same goes for the embedding model. Pick both before you vectorize a chat, and stick with them.

### How do I delete a collection safely?

ALWAYS in VectFox's **Database Browser**: the **Action** page, then **Open browser**, then the red trash button on the collection's row. That deletes it from the vector database AND from VectFox's own records.

Never delete a collection in Qdrant's web page, or by editing SillyTavern's `settings.json`. Either one leaves VectFox's records behind, and that causes sync conflicts, "collection not found" errors and other strange things later.

### My lorebook vectors from VectHare or an older VectFox don't work anymore. Why?

LoreBase is built from the ground up, and those old vectors can't work with it. So VectFox deletes those old lorebook collections once, at start, and tells you which books they came from. Until you set those books up in LoreBase, they keep working as plain SillyTavern lorebooks, with their keys. [LoreBase](../features/lorebase.md#before-you-turn-it-on) shows how to set them up.

### Where did the "scene" settings go? VectHare had them.

Scenes are gone. They came from the days when chats were stored as raw chunks, and every chat now goes through EventBase. Grouping events into scenes didn't make much sense on top of that. StoryArc does the useful part of it way better: it follows the story's threads across the whole chat.

### Is VectFox safe for more than 1 user, or on the internet?

No. VectFox and the Similharity plugin are made for your own computer, or a private network you trust. 2 reasons:

- **Qdrant** has no per-user access control in its default install. Anyone who can reach its port can read and write every collection. So 2 users on 1 Qdrant can read and change each other's memories.
- **The Similharity plugin** has no per-user login either. It passes embedding and search requests on to your backend for whoever asks.

Adding that is a big job, way outside what a memory extension should do. If you need users kept apart, run a separate Qdrant and a separate SillyTavern for each user.

SillyTavern itself can keep users apart, with `enableUserAccounts: true`. That covers its own chats, settings and characters, but not a Qdrant they share.

### My model only has 4k to 8k of context. What should I turn on?

1 or 2 things, NOT everything.

The memories and the lore share 1 context with your chat, and SillyTavern gives them their room before your older messages. So the more you turn on, the less of your chat the AI still sees.

Think of a small suitcase. You can pack for the beach, or you can pack for the snow. Pack half of each, and you're not ready for either.

So on 8k, here's where I'd start:

- **Keep the search.** It's the part that brings the old events back. With the default **DenseText** format, 10 events are roughly 2,000 tokens on an English story, and more than double that on my Chinese one. Set **Injection format** on the **ChatHistory** page to **Summary only**, and the same 10 English events are roughly 800. You lose the who, where and when under each one. Or keep them, and lower **Events per reply** on the same page, in the **Advanced** view.
- **Leave Summarizer Injection and Ghosting off.** Your last few turns are already in the prompt word for word, so a recap of them mostly says the same thing 2 times.
- **Leave StoryArc off.** Its block holds up to 10 lines on a short story and up to 40 on a long one, and that's made for a bigger context.
- **Turn on LoreBase only if your lorebook matters that much to the story.** It already can't take over your context. Its picks have to fit in SillyTavern's own World Info budget, **Context %**, 25% by default, together with your other entries. On 8k that's a bit under 2,000 tokens. Only the most needed pick can go past it.

On 4k, I'd run the search alone.

What I would NOT do is turn everything on and squeeze each one until it fits. I tested that on LoreBase, with a book of long entries. At a lore budget of 4,500 tokens, it kept 70% of the lore the scenes needed. At 3,000 it was 57%. At 1,500, only 36%.

So, in short, 1 memory that works beats 3 that are starving.

### This all sounds way too technical!

I agree. VectFox might be overkill for a typical SillyTavern chat. Who chats for 10,000+ replies? But on a long story, the quality of what comes back really does matter. And you don't have to understand any of it to use it: set it up once, and play.

## When something breaks

### "No embeddings available"

Open VectFox, go to **Core**, then **Embedding**, and press **Test connection**. On a profile, the line under **Profile** says what the server needs. Then run **Diagnostics** on the **Action** page. It checks the plugin, the backend and the embedding call, and lists what passes, warns or fails.

### Memories don't come back

- Open the chat first, not SillyTavern's lobby.
- Open the **Database Browser** and find the chat's collection. Its row should say it's locked to this chat. If it doesn't, open its settings and turn on **Active for this chat**.
- Press **Test a query** on the **Action** page, type a message, and run it. It shows what EventBase would put in for that message, or why it finds nothing, without sending anything to the chat.

Also check how you word your message. The search reads your words. "Kai, do you remember why I paid off your debt?" pulls in every event of the debt story. "Kai, do you remember why I paid 2,000 bucks?" mostly finds events that say 2,000. So when you want a scene back, use the words that matter in that scene, not a stray number.

### "Can't reach Qdrant" or "Backend health check failed"

Similharity asked Qdrant and got no answer. Make sure Qdrant is running at the address the toast names, and that **Host** and **Port** on **Core** point at it, or the **Cluster URL** for Qdrant Cloud. The Similharity plugin has to be installed too. **Backend health** on the **Action** page shows what the backend says.

### "Qdrant's stored data is damaged"

Qdrant can't read part of what it stored for that collection, so searching or listing it fails. The damage is in Qdrant's own files, and VectFox can't repair it.

Most of the time, Qdrant keeps its data in a Windows folder mounted into Docker. [Why a Docker volume, not a folder](qdrant-local.md#why-a-docker-volume-not-a-folder) explains it, and [the section after it](qdrant-local.md#qdrant-already-keeps-its-data-in-a-windows-folder) moves your data into a volume. Then delete the damaged collection in the Database Browser and vectorize it again.

### "Qdrant failed"

Qdrant answered with an error from inside itself, not from VectFox. Its own log says why: run `docker logs qdrant`. That log is also what to share when you ask for help.

### "System message must be at the beginning", or "roles must alternate"

These come from your local model's chat template, not from VectFox. The template takes only 1 system message, at the very top, or wants you and the AI to take turns. SillyTavern sends several system messages, and starts the chat with the AI's greeting. So a model like that refuses the prompt, with VectFox or without it.

In SillyTavern's **API Connections**, set **Prompt Post-Processing** to **Strict**. SillyTavern then reshapes the whole prompt for the model, VectFox's memory included, and it goes through.

There's also a **Role** for VectFox's blocks: pick the **Advanced** view, go to **Core**, then **Injection**. It says who the memory speaks as in the chat: **System**, which is the default, **User** or **Assistant**. It's there when **Position** is **In chat, at a depth**. Changing it alone won't fix these errors, since SillyTavern's own system messages are still in the prompt. So set **Strict** first.

### Vectorizing is slow

VectFox limits the embedding calls to 60 a minute by default, to protect free tiers. To go faster, pick the **Advanced** view, go to **Core**, then **Embedding**, and set **Max calls** to 0, which means no limit. On your own Qdrant you can also go to 100+ calls a minute, as long as your server keeps up.

Also raise **Windows at once** on Vectorize Content's Chat page, so EventBase reads several windows at the same time. [Vectorizing a chat](../features/vectorizing.md#windows-at-once) explains how far to go.

### Long waits or "500" errors while vectorizing

In the **Advanced** view, lower **Insert batch size**, under **Core**, then **Embedding**, to 10.

VectFox packs a batch of texts, 50 by default, into 1 request to your embedding provider. That's fast and cheap while everything is healthy. But when the provider, or a gateway in front of it like OpenRouter, has a bad moment, a big request can hang or come back as a `500`, and the whole batch fails together.

At 10, each request is smaller, so it comes back sooner, and a text that fails takes only a few others with it. It's 5 times the requests: 500 texts are 50 requests, still under the default rate limit of 60 a minute. Set it back to 50 once the provider is fine again.

A call that just hangs is a job for [Hedge slow calls](#what-does-hedge-slow-calls-do), which is on by default.

### What does "Hedge slow calls" do?

It's a safety net for stuck embedding calls, and it's on by default. It sits under **Core**, then **Embedding**, in the **Advanced** view. Sometimes a call to a cloud provider doesn't fail, it just hangs, stuck on a frozen worker, until SillyTavern gives up about 2 minutes later.

With hedging, a call that's silent for 15 seconds is sent again on a fresh connection, without cancelling the first one. Whichever answers first wins. The fresh one usually lands on a healthy worker, so you're back in seconds, not minutes. Sending the same text twice is harmless, since the second copy just writes the exact same thing.

Leave it on. It only does anything when something is already going wrong. It works on OpenRouter, vLLM and a Custom profile, and it's skipped for Transformers, Ollama, llama.cpp and KoboldCpp, where a second connection lands on the same server anyway.

### Replies got slow

Switch to Qdrant if you're on Standard. Then lower **Events per reply** on the **ChatHistory** page, in the **Advanced** view. And use an API embedding provider, which embeds in parallel, instead of a local GPU, which embeds one at a time.

[Back to the README](../../README.md)
