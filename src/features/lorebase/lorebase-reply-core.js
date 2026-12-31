/**
 * LoreBase on a reply, the pure rules (plan §5.6, §5.8, D8 and D18 of InternalProject/Vectfox/plans/
 * executed/lorebook-semantic-overhaul-passage-index.md): which generations it serves, the books taking part and the
 * entries it decides in them, the Accuracy choices and which of them Jev picks on, the pick on a call the caller supplies,
 * timed for the tester (§5.10), the Pick timeout each of its model calls gets on every choice, its picks sent whole within
 * the lore budget, but for one as big as SillyTavern's whole World Info budget, which no scan has room for, the Pick limit
 * and Lore budget each Accuracy choice starts from, what a failed pick says, for a reply that goes on without its lore
 * (D14) or for Try a pick, and when a reply says it leaves out selected entries that have no keys (D17). Pure: no
 * SillyTavern, no network.
 */
import { counted } from '../../shared/counted.js';
import { isQuietToLoud } from '../../shared/last-generation-core.js';
import { ACTIVATE_DECORATOR, DONT_ACTIVATE_DECORATOR, activationDecoratorOf } from './lorebase-decorators-core.js';
import { PICK_LIMIT_DEFAULT, PICK_LIMIT_MAX, pickMessages, readPicks, tableOfContents } from './lorebase-pick-core.js';
import { selectedUidsOf } from './lorebase-selections-core.js';
import { entryPassages } from './lorebase-splitter.js';

// Replies (D8): normal sends, swipes, regenerates and continues, and a quiet generation only when it is quiet-to-loud.
// Never impersonate: the pick's prompt (the reply answers the user's last message) was never tested on it.
const REPLY_GENERATION_TYPES = new Set(['normal', 'swipe', 'regenerate', 'continue']);

// The trials' requests (route_trials.py): room for the answer, and room for a thinking model to reason before it.
export const THINKING_TOKEN_ALLOWANCE = 8000;
const PICK_MAX_TOKENS = 1500 + THINKING_TOKEN_ALLOWANCE;
// The pick runs at low reasoning effort (D6); T43 measured that its answer at effort none loses lore.
const REASONING_EFFORT = 'low';
/**
 * The lorebase_accuracy values (plan §2 of InternalProject/Vectfox/plans/executed/lorebook-multi-vector.md): Fast and Cheap
 * [Jev], the default, Jev in place of Luna's pick (D16); Accurate and Fast [Jev], Jev again, which then also rates the
 * parts of the best entries (InternalProject/Vectfox/plans/lorebase-accurate-and-fast.md); and High Accuracy, Luna's pick
 * (D18).
 */
const FAST_AND_CHEAP = 'fast';
export const ACCURATE_AND_FAST = 'accurate';
const HIGH_ACCURACY = 'high';
const JEV_ACCURACIES = new Set([FAST_AND_CHEAP, ACCURATE_AND_FAST]);

/** The Lore budget on the WorldInfo page, the most tokens a reply's picks send (Q4 of lorebook-multi-vector.md): 4,000 by default, and its bounds. */
export const LORE_BUDGET_DEFAULT = 4000;
export const LORE_BUDGET_MIN = 1000;
export const LORE_BUDGET_MAX = 12000;
// High Accuracy's Lore budget, T43's: a ceiling its picks rarely reach, so it seldom leaves one out.
const HIGH_ACCURACY_LORE_BUDGET = 6000;

/**
 * The Pick limit and Lore budget each Accuracy choice starts from, set when the user picks it in the dropdown, which
 * they may move after (D18): High Accuracy's those T43 measured, the Jev choices' the defaults, which both were measured
 * at. The Jev choices read no Pick limit; its default is put back so High Accuracy's never stays behind them.
 */
const JEV_PRESET = Object.freeze({ pickLimit: PICK_LIMIT_DEFAULT, loreBudget: LORE_BUDGET_DEFAULT });
const ACCURACY_PRESETS = Object.freeze({
    [FAST_AND_CHEAP]: JEV_PRESET,
    [ACCURATE_AND_FAST]: JEV_PRESET,
    [HIGH_ACCURACY]: Object.freeze({ pickLimit: PICK_LIMIT_MAX, loreBudget: HIGH_ACCURACY_LORE_BUDGET }),
});

/**
 * The Pick timeout on the WorldInfo page, in seconds: how long each model call of the pick, Jev's rating, its rating of
 * the parts or the LoreBase model's pick, may take before it fails (§5.8), 30 by default, as the trials' slowest pick took
 * 4.8, and up to 300 for a slow model on the user's own machine, which reads the whole table of contents on every pick.
 */
export const PICK_TIMEOUT_SECONDS_DEFAULT = 30;
export const PICK_TIMEOUT_SECONDS_MIN = 10;
export const PICK_TIMEOUT_SECONDS_MAX = 300;

const UNREADABLE_ANSWER = 'its answer could not be read';
// Room in the toast for a provider's own error text, or for the message of a pick's run that ended, which can name two
// of its steps and what to change for each (describeRunEnd in src/shared/timed-run.js), as the retrieval toast holds.
const DETAIL_CHARACTERS = 480;

/**
 * Whether a generation is a reply LoreBase picks lore for (D8).
 * @param {string} type - The generation's type, as SillyTavern passes the generation interceptor
 * @param {import('../../shared/last-generation-core.js').GenerationPastCommands|null} lastGeneration - The last
 *   generation past its slash commands, the one place SillyTavern says whether a quiet generation is quiet-to-loud
 * @returns {boolean}
 */
export function isReplyGeneration(type, lastGeneration) {
    return REPLY_GENERATION_TYPES.has(type) || isQuietToLoud(type, lastGeneration);
}

/**
 * The books a scan loads for a generation, each once, in the order they load (world-info.js, getSortedEntries): the
 * global books, the character's own and extra books, the chat's book, then the persona's, as SillyTavern loads them;
 * then the books added to the chat through LoreBase's Add to this chat, which LoreBase adds to the scan after
 * SillyTavern loaded its own (lorebase-delivery.js). A character's book that is also the chat's or the persona's loads
 * as that one, the chat's or the persona's book that is also global loads as global, and an added book SillyTavern
 * loads already loads as SillyTavern's.
 * @param {{globalBooks: string[], characterBooks: string[], chatBook: string|null, personaBook: string|null,
 *   addedBooks?: string[]}} sources
 * @returns {string[]}
 */
export function activeBookNames({ globalBooks, characterBooks, chatBook, personaBook, addedBooks = [] }) {
    const isGlobal = name => globalBooks.includes(name);
    const names = [...globalBooks];
    for (const name of characterBooks) {
        if (!isGlobal(name) && name !== chatBook && name !== personaBook) names.push(name);
    }
    if (chatBook && !isGlobal(chatBook)) names.push(chatBook);
    if (personaBook && personaBook !== chatBook && !isGlobal(personaBook)) names.push(personaBook);
    names.push(...addedBooks);
    return [...new Set(names.filter(Boolean))];
}

/**
 * Why LoreBase cannot decide an entry, so it cannot be selected (§5.2), or null. SillyTavern keeps it its own when it is
 * constant, which it always sends; has sticky or cooldown, whose timers it finds again by a hash of the entry as
 * scanned, which a pick's block changes; or an @@activate or @@dont_activate line opens it (activationDecoratorOf), by
 * which its scan sends it every time or never, whatever its keys. An entry with no text has nothing to key, pick or send
 * ('empty'), so its keys would fail at every writing. The one list of these: isDecidedEntry and the selection screen's
 * rows (undecidableReason) both read it.
 * @param {{content?: string, constant?: boolean, sticky?: number, cooldown?: number}} entry
 * @returns {'constant'|'sticky'|'cooldown'|'activate_decorator'|'dont_activate_decorator'|'empty'|null}
 */
export function undecidableReasonOf(entry) {
    if (entry.constant) return 'constant';
    if (Number(entry.sticky) > 0) return 'sticky';
    if (Number(entry.cooldown) > 0) return 'cooldown';
    const decorator = activationDecoratorOf(entry.content);
    if (decorator === ACTIVATE_DECORATOR) return 'activate_decorator';
    if (decorator === DONT_ACTIVATE_DECORATOR) return 'dont_activate_decorator';
    if (!String(entry.content ?? '').trim()) return 'empty';
    return null;
}

/**
 * Whether LoreBase decides an entry (§5.2): the user selected it, SillyTavern has it enabled, as it never sends a
 * disabled one, and nothing keeps it from LoreBase (undecidableReasonOf). The one rule: the reply, the scan, every
 * writing, prune and count read it, and the selection screen's rows by isDecidedRow.
 * @param {{uid: number|string, content?: string, disable?: boolean, constant?: boolean, sticky?: number, cooldown?: number}} entry
 * @param {Set<string>} selectedUids - The selected uids of the book's selection in use, or of every one of them
 * @returns {boolean}
 */
export function isDecidedEntry(entry, selectedUids) {
    return selectedUids.has(String(entry.uid)) && !entry.disable && undecidableReasonOf(entry) === null;
}

/**
 * The entries LoreBase decides in a book (isDecidedEntry), in the book's own order.
 * @param {{entries?: object}|null} book - The book as loadWorldInfo returns it
 * @param {{selectedEntries: string[]}|null} selection - One of the book's selections, or every entry they hold together
 * @returns {object[]}
 */
export function decidedEntries(book, selection) {
    const selected = new Set(selectedUidsOf(selection));
    return Object.values(book?.entries ?? {}).filter(entry => isDecidedEntry(entry, selected));
}

/**
 * Whether Jev picks on a lorebase_accuracy value: on Fast and Cheap [Jev] and Accurate and Fast [Jev]. On any other
 * LoreBase's own model picks.
 * @param {unknown} value - The lorebase_accuracy setting
 * @returns {boolean}
 */
export function isJevAccuracy(value) {
    return JEV_ACCURACIES.has(value);
}

/**
 * The choice a lorebase_accuracy value runs: each Jev choice on its own value, High Accuracy on any other. So a profile
 * still holding a value the dropdown no longer offers runs High Accuracy, and the dropdown shows it, until it is set
 * (plan §2 of lorebook-multi-vector.md).
 * @param {unknown} value - The lorebase_accuracy setting
 * @returns {'fast'|'accurate'|'high'}
 */
export function loreBaseAccuracyOf(value) {
    return isJevAccuracy(value) ? value : HIGH_ACCURACY;
}

/**
 * The Pick limit and Lore budget an Accuracy choice starts from (ACCURACY_PRESETS), for the value as it runs
 * (loreBaseAccuracyOf).
 * @param {unknown} value - A lorebase_accuracy value
 * @returns {{pickLimit: number, loreBudget: number}}
 */
export function accuracyPresetOf(value) {
    return ACCURACY_PRESETS[loreBaseAccuracyOf(value)];
}

/**
 * The Lore budget from its saved value: a whole number of tokens from the least to the most, or the default for a
 * setting that holds no number.
 * @param {unknown} value - The lorebase_lore_budget_tokens setting
 * @returns {number}
 */
export function loreBudgetOf(value) {
    const tokens = Number.parseInt(value, 10);
    return Number.isFinite(tokens) ? Math.min(LORE_BUDGET_MAX, Math.max(LORE_BUDGET_MIN, tokens)) : LORE_BUDGET_DEFAULT;
}

/**
 * The Pick timeout from its saved value: a whole number of seconds from the least to the most, or the default for a
 * setting that holds no number.
 * @param {unknown} value - The lorebase_pick_timeout_seconds setting
 * @returns {number}
 */
export function pickTimeoutSecondsOf(value) {
    const seconds = Number.parseInt(value, 10);
    return Number.isFinite(seconds)
        ? Math.min(PICK_TIMEOUT_SECONDS_MAX, Math.max(PICK_TIMEOUT_SECONDS_MIN, seconds))
        : PICK_TIMEOUT_SECONDS_DEFAULT;
}

/**
 * The picks that go in within the lore budget (T37's budgeted_entries), on every choice, entries whole or, on Accurate
 * and Fast [Jev], their parts one by one: in the order given, most needed first, the first always, and each next one when
 * it keeps the lore within the budget. On High Accuracy one that would pass the budget is skipped and the next tried; a
 * Jev choice's fill stops there (shouldStopAtFirstMisfit), as the smaller entries Jev rates lower that would still fit are
 * mostly off the scene's topic (T54, T55 in InternalProject/Vectfox/plans/executed/lorebase-vector-test.md). A pick of no
 * tokens, one that sends nothing (pickSizes), always stays, and neither fills the budget nor ends the fill.
 * @template {object} Pick
 * @param {Pick[]} picks - Most needed first
 * @param {(pick: Pick) => number} tokensOf - A pick's tokens, as it goes in
 * @param {number} budget - The lore budget, in those tokens
 * @param {{shouldStopAtFirstMisfit?: boolean}} [options] - shouldStopAtFirstMisfit: stop at the first pick that would
 *   pass the budget, rather than skip it and try the next
 * @returns {Pick[]}
 */
export function withinLoreBudget(picks, tokensOf, budget, { shouldStopAtFirstMisfit = false } = {}) {
    const kept = [];
    let tokens = 0;
    for (const pick of picks) {
        const size = tokensOf(pick);
        if (size && tokens && tokens + size > budget) {
            if (shouldStopAtFirstMisfit) break;
            continue;
        }
        kept.push(pick);
        tokens += size;
    }
    return kept;
}

/**
 * A picked entry in the books taking part.
 * @param {Array<{bookName: string, entries: object[]}>} books
 * @param {{bookName: string, uid: number}} pick
 * @returns {object}
 */
export function pickedEntryOf(books, pick) {
    return books.find(book => book.bookName === pick.bookName).entries.find(entry => entry.uid === pick.uid);
}

/**
 * An entry's tokens as it goes whole, the splitter's count of its parts: what the lore budget is filled by.
 * @param {{content?: string}} entry
 * @returns {number}
 */
export function wholeEntryTokens(entry) {
    return entryPassages(entry).passages.reduce((total, passage) => total + passage.tokens, 0);
}

/**
 * How big a reply's picks are for its two budgets, on the choices that send them whole. SillyTavern's World Info budget
 * never has room for an entry as big as all of it, so such a pick is oversized: it sends nothing, and takes none of the
 * lore budget from the picks that go in. One with SillyTavern's Ignore budget on goes in past that budget, whatever its
 * size.
 * @param {Array<{bookName: string, entries: object[]}>} books - The books taking part
 * @param {number} worldInfoBudget - SillyTavern's World Info budget, in tokens
 * @returns {{isOversized: (pick: {bookName: string, uid: number}) => boolean,
 *   loreTokensOf: (pick: {bookName: string, uid: number}) => number}} loreTokensOf: what a pick takes of the lore budget
 */
export function pickSizes(books, worldInfoBudget) {
    const isOversized = (pick) => {
        const entry = pickedEntryOf(books, pick);
        return !entry.ignoreBudget && wholeEntryTokens(entry) >= worldInfoBudget;
    };
    return { isOversized, loreTokensOf: pick => (isOversized(pick) ? 0 : wholeEntryTokens(pickedEntryOf(books, pick))) };
}

/**
 * A pick as it goes in, whole: its entry, and whether the entry has wrapper tags, for its block.
 * @param {{bookName: string, uid: number, title: string}} pick
 * @param {Array<{bookName: string, entries: object[]}>} books - The books taking part
 * @returns {{bookName: string, uid: number, title: string, hasFrame: boolean}}
 */
export function sentPickOf(pick, books) {
    const { frame } = entryPassages(pickedEntryOf(books, pick));
    return { bookName: pick.bookName, uid: pick.uid, title: pick.title, hasFrame: Boolean(frame) };
}

/**
 * What a failed call's toast says went wrong: the call's own error, except for an answer with nothing to read. A call
 * past the Pick timeout ends the pick's run, whose message tells it (describeRunEnd in src/shared/timed-run.js).
 * @param {unknown} error
 * @returns {string}
 */
export function callFailureDetail(error) {
    if (error?.kind === 'parse') return UNREADABLE_ANSWER;
    return String(error?.message || error).replace(/\s+/g, ' ').trim();
}

const secondsSince = startedAt => (performance.now() - startedAt) / 1000;

/**
 * @typedef {object} ReplyLore
 * @property {number} contentCount - Entries in the table of contents the pick read
 * @property {object[]} picks - Most needed first: on High Accuracy Luna's, from readPicks, those the lore budget left
 *   out among them; on Fast and Cheap [Jev] Jev's, from jevPicks, and on Accurate and Fast [Jev] those its parts make, from
 *   jevPartsFill, all within the budget; on every choice the oversized ones too
 * @property {number} unreadItemCount - Items of the pick's answer that named no entry of the table
 * @property {number|null} pickSeconds - How long the pick took to answer, or to fail, both of Jev's calls on Accurate and
 *   Fast [Jev]; null when it was not asked, as when a Jev choice's search failed or found nothing
 * @property {{prompt: number|null, cached: number|null}|null} [pickTokens] - On High Accuracy, the pick's prompt
 *   tokens and those the provider read from its cache, each null where it did not report them (§7.5 of
 *   lorebook-multi-vector.md); null when the call reported no counts or none came back; absent on a Jev choice
 * @property {{seats: number, poolCount: number|null, seconds: number|null}} [search] - On a Jev choice, the
 *   search before Jev: the most entries Jev is asked about, how many the search kept, null when the entries were no
 *   more than the seats and nothing was searched, and how long it took (§5 of lorebook-multi-vector.md); absent on
 *   High Accuracy
 * @property {Array<{bookName: string, uid: number, title: string, hasFrame: boolean, jevChance?: number,
 *   sentParts?: import('./lorebase-jev-parts-core.js').SentParts}>} sentPicks - The picks that go in, most needed first,
 *   within the lore budget (sentPickOf), each whole but for one with sentParts, which goes in part, on Accurate and Fast
 *   [Jev] alone; on a Jev choice each with Jev's chance of yes, for the reply lore list
 * @property {Array<{bookName: string, uid: number, title: string}>} oversizedPicks - The picks that send nothing, each as
 *   big as SillyTavern's whole World Info budget (pickSizes), or on Accurate and Fast [Jev] with no chosen part under it
 * @property {{detail: string, error?: unknown}|null} failure - The failed pick, which sends no lore, or null; `error`
 *   is what the call threw, and an answer that could not be read has none
 * @property {Array<{bookName: string, uid: number, title: string, yes: number, searchRank?: number}>} [jevRatings] - On
 *   a Jev choice, every entry Jev rated, with its chance of yes, best first, for the console; empty when Jev was not
 *   asked, absent when the pick failed and on High Accuracy
 * @property {{seconds: number, entries: Array<{bookName: string, uid: number, title: string, chances: number[]}>}}
 *   [partsRating] - On Accurate and Fast [Jev], Jev's second call: how long it took, and each entry whose parts it read,
 *   best rated first, with the chance of each part, in the parts' order; absent when it was not asked, when the pick
 *   failed and on the other choices
 */

/**
 * The lore for one reply on High Accuracy (D18): the pick of at most `pickLimit` entries over the table of contents of
 * the books taking part, at low reasoning effort, its picks sent whole, most needed first, within the lore budget
 * (withinLoreBudget), the oversized ones passed over (pickSizes). A failed pick leaves every selected entry out (D14).
 * @param {object} turn
 * @param {string} turn.scene - From sceneText
 * @param {Array<{bookName: string, entries: object[], keysByUid?: Record<string, string[]>,
 *   descriptionsByUid?: Record<string, string>}>} turn.books - The books taking part, in book order, each with the
 *   entries LoreBase decides in it (decidedEntries), and their keys and descriptions
 * @param {(messages: Array<{role: string, content: string}>, request: {maxTokens: number, reasoningEffort: string,
 *   identKeys: string[]}) => Promise<unknown[]>} turn.ask - Sends one call and returns its answer's entries, as
 *   parseJsonArrayFromLlm reads them; throws when the call fails
 * @param {number} turn.pickLimit - The most entries the pick names, from pickLimitOf
 * @param {number} turn.loreBudget - In tokens, from loreBudgetOf
 * @param {number} turn.worldInfoBudget - SillyTavern's World Info budget, in tokens
 * @returns {Promise<ReplyLore>}
 */
export async function loreForReply({ scene, books, ask, pickLimit, loreBudget, worldInfoBudget }) {
    const contents = tableOfContents(books);
    let picked;
    let pickTokens = null;
    const onUsage = usage => {
        if (usage) pickTokens = { prompt: usage.prompt_tokens ?? null, cached: usage.cached_tokens ?? null };
    };
    const pickStartedAt = performance.now();
    try {
        const items = await ask(pickMessages(scene, contents, pickLimit), { maxTokens: PICK_MAX_TOKENS, reasoningEffort: REASONING_EFFORT, identKeys: ['number'], onUsage });
        picked = readPicks(items, contents, pickLimit);
    } catch (error) {
        return {
            contentCount: contents.length, picks: [], unreadItemCount: 0, pickSeconds: secondsSince(pickStartedAt), pickTokens,
            sentPicks: [], oversizedPicks: [], failure: { detail: callFailureDetail(error), error },
        };
    }
    const pickSeconds = secondsSince(pickStartedAt);
    const { isOversized, loreTokensOf } = pickSizes(books, worldInfoBudget);
    const sent = withinLoreBudget(picked.picks, loreTokensOf, loreBudget).filter(pick => !isOversized(pick));
    return {
        contentCount: contents.length,
        picks: picked.picks,
        unreadItemCount: picked.unreadItemCount,
        pickSeconds,
        pickTokens,
        sentPicks: sent.map(pick => sentPickOf(pick, books)),
        oversizedPicks: picked.picks.filter(isOversized).map(({ bookName, uid, title }) => ({ bookName, uid, title })),
        failure: null,
    };
}

/**
 * What a failed pick says (D14, §5.8), worded for its turn: a reply goes on without the entries selected for LoreBase,
 * and regenerating the message tries again; Try a pick sends no reply, so it says what failed alone.
 * @param {string} detail - What failed, from callFailureDetail or the message of the pick's run
 * @param {{isReply: boolean}} turn - A reply's pick, or Try a pick's
 * @returns {string}
 */
export function couldNotPickMessage(detail, { isReply }) {
    const details = `Details: ${detail.slice(0, DETAIL_CHARACTERS)}`;
    if (!isReply) return `LoreBase could not pick the lore for the next reply. ${details}`;
    return 'LoreBase could not pick the lore for this reply, so none of the entries selected for LoreBase go in. '
        + `Regenerate the message to try again. ${details}`;
}

/**
 * What a pick that Google's input filter blocked says, on Gemini Decision, worded for its turn as couldNotPickMessage
 * words it: trying again sends the same messages, so it names the profile that answers instead.
 * @param {string} filterReason - The filter's reason, such as `prohibited_content`
 * @param {{isReply: boolean}} turn - A reply's pick, or Try a pick's
 * @returns {string}
 */
export function inputFilterRefusalMessage(filterReason, { isReply }) {
    const refused = isReply
        ? `Google's input filter refused LoreBase's request for this reply (${filterReason}), so none of the entries selected `
            + 'for LoreBase go in. Regenerating sends the same messages, which it refuses again.'
        : `Google's input filter refused LoreBase's request for the next reply (${filterReason}). Trying again sends the same `
            + 'messages, which it refuses again.';
    return `${refused} Jev on OpenRouter or Typesafe does not go through that filter: choose such a profile in the Jev group `
        + 'of the LoreBase model card on the WorldInfo page.';
}

/** The toast for selected entries a reply leaves out because they have no keys or vectors yet, with where to write them. */
function unreadyEntriesMessage(unreadyBooks) {
    const total = unreadyBooks.reduce((sum, { count }) => sum + count, 0);
    const isOne = total === 1;
    const where = unreadyBooks.length === 1
        ? `of the lorebook "${unreadyBooks[0].bookName}"`
        : `in ${unreadyBooks.length} lorebooks (${unreadyBooks.map(({ bookName }) => `"${bookName}"`).join(', ')})`;
    return `${counted(total, 'selected entry', 'selected entries')} ${where} ${isOne ? 'has' : 'have'} no keys or vectors yet, so `
        + `LoreBase leaves ${isOne ? 'it' : 'them'} out of every reply. Generate all on VectFox's WorldInfo page writes what ${isOne ? 'it lacks' : 'they lack'}.`;
}

/**
 * Whether a reply says it leaves out selected entries that are not ready, with no keys or no vectors from the embedding
 * model set now (D17, §4.4 of lorebook-multi-vector.md): once per chat, and again when the books or their counts change,
 * so a selection whose keys or vectors were never written, or were lost with Qdrant, does not go quiet. A reply that
 * leaves none out is remembered too, so entries that lose them later are said again.
 *
 * @param {{chatId: string|null, signature: string}|null} lastNotice - What the last reply remembered
 * @param {string|null} chatId - The open chat
 * @param {Array<{bookName: string, count: number}>} unreadyBooks - Each book taking part that has selected entries not ready
 * @returns {{notice: {chatId: string|null, signature: string}, message: string|null}} What to remember, and the toast
 *   to show, or null
 */
export function unreadyEntriesNotice(lastNotice, chatId, unreadyBooks) {
    const signature = JSON.stringify(unreadyBooks.map(({ bookName, count }) => [bookName, count]));
    const isNew = !lastNotice || lastNotice.chatId !== chatId || lastNotice.signature !== signature;
    return { notice: { chatId, signature }, message: isNew && unreadyBooks.length ? unreadyEntriesMessage(unreadyBooks) : null };
}
