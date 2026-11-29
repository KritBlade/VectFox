# Install

VectFox comes in 2 halves, plus a database. The extension runs in your browser, inside SillyTavern. The Similharity plugin runs on SillyTavern's server. And Qdrant is the database that keeps your memories.

Why a plugin? Your browser can't talk to Qdrant by itself, and some embedding servers can't be reached from the browser either. The plugin sits on SillyTavern's server and does that talking. It's the waiter between your table and the kitchen.

## What's on this page

- [1. Pick where Qdrant runs](#1-pick-where-qdrant-runs)
- [2. Install the extension](#2-install-the-extension)
- [3. Install the Similharity plugin](#3-install-the-similharity-plugin)
- [What you get without Qdrant or the plugin](#what-you-get-without-qdrant-or-the-plugin)
- [Updates](#updates)

## 1. Pick where Qdrant runs

You have 2 choices, and both are free.

**Qdrant Cloud** is the easiest. Register at [qdrant.tech](https://qdrant.tech/), and the free cluster gives you 4 GB of storage, which fits 100,000+ messages. After you register, you get an **API URL** and an **API key**. You paste both into VectFox's **Core** page, under **Vector backend**, with **Use Qdrant Cloud** on. No server to look after.

**Qdrant on your own computer** is faster, since nothing goes over the internet. It runs in Docker, and [Qdrant on your own computer](qdrant-local.md) walks through it on Windows, Linux and macOS.

You can skip Qdrant and use the **Standard** backend, which is SillyTavern's own vector storage. But StoryArc, LoreBase, Entity-Lore and Agent Mode all need Qdrant, and the search is way better on it. [The search](../features/search.md) explains why.

## 2. Install the extension

1. Open SillyTavern in your browser.
2. Open the **Extensions** panel, the puzzle piece icon.
3. Press **Install Extension**.
4. Paste this URL, and press **Install**:

   ```
   https://github.com/KritBlade/VectFox
   ```

That's it. SillyTavern downloads VectFox and turns it on.

## 3. Install the Similharity plugin

You need the plugin if you use Qdrant, or embed on a llama.cpp, KoboldCPP or Custom profile. That includes OpenRouter's embedding models, since they come in through a Custom profile. On the Standard backend with any other embedding, it's optional, but it still unlocks more (see the table below).

### First time on Windows? Install Git and Node.js first

The commands below use `git` and `npm`. On Windows you install those once. If you already run SillyTavern from source, you have Node.js already, and you may only need Git.

1. Press the **Windows key**, type `cmd`, and press **Enter**. A black Command Prompt window opens.
2. Type these 2 commands, one at a time, pressing **Enter** after each and letting it finish:

   ```bat
   winget install Git.Git
   winget install OpenJS.NodeJS.LTS
   ```

   `winget` is built into Windows 10 and 11, so there's nothing else to install.
3. **Close the Command Prompt and open a new one**, so it picks up the new commands.
4. Check them: type `git --version`, then `npm --version`. Each one should print a version number.

On Linux or macOS, install Git and Node.js with your package manager instead, like `sudo apt install git nodejs npm` or `brew install git node`.

### The plugin itself

Open the Command Prompt on Windows, the Terminal on Linux or macOS, or the console on Docker, and run:

```bash
cd SillyTavern/plugins
git clone -b Similharity-Plugin https://github.com/KritBlade/VectFox.git similharity
cd similharity
npm install
```

Then open SillyTavern's `config.yaml`, find this line, and set it to `true`:

```yaml
enableServerPlugins: true
```

On Windows the file is at `SillyTavern\config.yaml`. On Linux and macOS it's at `SillyTavern/config/config.yaml`.

Restart SillyTavern, and the plugin is in.

Install it with `git clone`, like above, and NOT from a ZIP. A ZIP can't update itself, and a plugin that is silently out of date is the most common cause of bugs that are really hard to trace. [Updates](#updates) explains why.

## What you get without Qdrant or the plugin

On the Standard backend without the plugin, the search and the injection still work. Here's what changes:

| Feature | Standard, no plugin | Standard, with the plugin | Qdrant, cloud or local |
| --- | --- | --- | --- |
| Event search and injection | Yes | Yes | Yes |
| Summarizer Injection | No, it needs each event's details | Yes | Yes |
| Embedding on a llama.cpp, KoboldCPP or Custom profile | No | Yes | Yes |
| Keywords | Kept in each event's text | Stored in the database | Stored in the database |
| Event importance | Lost | Stored, not used to rank | Stored and used to rank |
| View and edit events in the Database Browser | No | Yes | Yes |
| StoryArc, LoreBase, Entity-Lore, Agent Mode | No | No | Yes |
| Search path | A1 or A2 | A1 or A2 | A3, the best one |
| A long story | Gets worse as it grows | Gets worse as it grows | Stays fast at 10,000+ messages |

So if you want the good stuff, Qdrant it is.

## Updates

VectFox's 2 halves update separately. Updating the extension does NOT update the plugin, and an old plugin under a new extension breaks in confusing ways. So keep both current.

**The extension** updates itself. Its manifest has `auto_update: true`, so SillyTavern checks for updates and applies them. You can also press **Check for Updates** in the Extensions panel.

**The plugin** updates every time you restart SillyTavern, as long as you installed it with `git clone`. SillyTavern runs `git pull` on every plugin folder that is a git repository when it starts, and that's on by default.

If you installed the plugin from a ZIP, it never updates, because there's no `.git` folder to pull. To fix it:

1. Delete the `SillyTavern/plugins/similharity` folder.
2. Install it again with `git clone`, as in [step 3](#the-plugin-itself).

Your settings and your memories live elsewhere, so nothing is lost.

Leave both server plugin settings in `config.yaml` on. `enableServerPlugins: true` is what lets the plugin run at all. `enableServerPluginsAutoUpdate` defaults to `true`, and turning it off freezes the plugin at the version you installed, while the extension keeps updating. Nothing tells you it went stale. You only find out much later, when a fix you never got causes a failure that's really hard to trace back.

Next: [First setup](first-setup.md).

[Back to the README](../../README.md)
