/**
 * LoreBase's tester, the pure rules (plan §5.10 of InternalProject/Vectfox/plans/
 * executed/lorebook-semantic-overhaul-passage-index.md): one reply's report, built from its lore as the pick left it: each
 * pick with Luna's reasons or Jev's ratings, and whether it went in, whole or in part, the lore budget left it out, or it
 * is as big as SillyTavern's whole World Info budget; the selected entries the pick skipped; on a Jev choice the search
 * before Jev, or that none ran, and on Accurate and Fast [Jev] the parts Jev then read; on High Accuracy the pick's prompt
 * tokens and those read from the provider's cache; and the seconds, the search's among them. Its token counts come from a
 * counter the caller supplies, and what SillyTavern's keys would send from the entries a scan as SillyTavern alone
 * activated. Pure: no SillyTavern, no network.
 */
import { withoutDecoratorLines } from './lorebase-decorators-core.js';
import { scanKey } from './lorebase-delivery-core.js';
import { textOfSentParts } from './lorebase-jev-parts-core.js';
import { entryTitle } from './lorebase-splitter.js';

/**
 * @typedef {object} ReportPick
 * @property {string} bookName
 * @property {number} uid
 * @property {string} title
 * @property {string} basis - Why Luna picked it: "named in the chat", "in the scene, not named", ...
 * @property {boolean|null} certain - Whether Luna said the reply will certainly draw on it
 * @property {string} why - Luna's one sentence on why the reply needs it
 * @property {string} needs - What Luna wanted from it
 * @property {number|null} yes - On a Jev choice, Jev's chance of yes for it (D16); null for Luna's picks
 * @property {number[]|null} partChances - On Accurate and Fast [Jev], Jev's chance for each part of it, in the parts'
 *   order; null on the other choices
 * @property {string} wholeText - The entry as SillyTavern sends it whole
 * @property {{indexes: number[], count: number, text: string}|null} sentParts - The parts it sends: their places in the
 *   entry, from 0, how many parts the entry has, and their text; null for a pick that sends the entry whole, or nothing
 * @property {boolean} isChangedSincePick - Whether it chose parts and the reply's scan sent the entry whole, as it had
 *   changed since; false until the reply ends
 * @property {boolean} isSent - Whether it goes to the reply's World Info scan
 * @property {boolean} isOversized - Whether it does not as it is as big as SillyTavern's whole World Info budget; a pick
 *   neither sent nor oversized is one the lore budget leaves out
 * @property {import('./lorebase-delivery-core.js').PickOutcome|null} scanOutcome - What that scan did with a pick that
 *   went to it; null until the reply ends, or when no scan of the reply was read
 */

/**
 * @typedef {object} ReplyReportBody
 * @property {number} contentCount - Selected entries the pick read
 * @property {ReportPick[]} picks - Most needed first
 * @property {Array<{bookName: string, uid: number, title: string}>} skipped - Selected entries the pick left out
 * @property {number} unreadItemCount - Items of the pick's answer that named no entry
 * @property {{detail: string}|null} failure - What the failed pick reported, or null
 * @property {{seats: number, poolCount: number|null}|null} search - On a Jev choice, the search before Jev: the most
 *   entries Jev is asked about, and how many the search kept, null when nothing was searched; null on High Accuracy
 * @property {{entryCount: number, partCount: number, seconds: number}|null} partsRead - On Accurate and Fast [Jev], the
 *   entries whose parts Jev read, how many parts they have, and how long it took; null when it read none
 * @property {{prompt: number|null, cached: number|null}|null} pickTokens - On High Accuracy, the pick's prompt tokens
 *   and those the provider read from its cache, each null where it did not report them; null on a Jev choice, or when
 *   the pick's call reported no counts
 * @property {{search: number|null, pick: number|null, total: number}} seconds
 */

/**
 * One reply's report from its lore.
 * @param {object} turn
 * @param {import('./lorebase-reply-core.js').ReplyLore} turn.lore - From loreForReply or loreForReplyByJev
 * @param {Array<{bookName: string, entries: object[]}>} turn.books - The books taking part, as the pick read them
 * @param {number} turn.seconds - LoreBase's whole time on the reply
 * @returns {ReplyReportBody}
 */
export function replyReport({ lore, books, seconds }) {
    const entryOf = (bookName, uid) => books.find(book => book.bookName === bookName)?.entries.find(entry => entry.uid === uid);
    const sent = new Set(lore.sentPicks.map(pick => scanKey(pick.bookName, pick.uid)));
    const oversized = new Set(lore.oversizedPicks.map(pick => scanKey(pick.bookName, pick.uid)));
    const readEntries = lore.partsRating?.entries ?? [];
    const partChances = new Map(readEntries.map(({ bookName, uid, chances }) => [scanKey(bookName, uid), chances]));
    const picks = lore.picks.map(({ bookName, uid, title, basis, certain, why, needs, yes, sentParts }) => ({
        bookName, uid, title, basis, certain, why, needs, yes: Number.isFinite(yes) ? yes : null,
        partChances: partChances.get(scanKey(bookName, uid)) ?? null,
        wholeText: withoutDecoratorLines(entryOf(bookName, uid)?.content),
        sentParts: sentParts ? { indexes: sentParts.indexes, count: sentParts.count, text: textOfSentParts(entryOf(bookName, uid), sentParts).text } : null,
        isChangedSincePick: false, isSent: sent.has(scanKey(bookName, uid)), isOversized: oversized.has(scanKey(bookName, uid)), scanOutcome: null,
    }));
    const picked = new Set(picks.map(pick => scanKey(pick.bookName, pick.uid)));
    const skipped = books.flatMap(({ bookName, entries }) => entries
        .filter(entry => !picked.has(scanKey(bookName, entry.uid)))
        .map(entry => ({ bookName, uid: entry.uid, title: entryTitle(entry) })));
    const finiteOrNull = value => (Number.isFinite(value) ? value : null);
    return {
        contentCount: lore.contentCount,
        picks,
        skipped,
        unreadItemCount: lore.unreadItemCount,
        failure: lore.failure ? { detail: lore.failure.detail } : null,
        search: lore.search ? { seats: lore.search.seats, poolCount: finiteOrNull(lore.search.poolCount) } : null,
        partsRead: readEntries.length
            ? { entryCount: readEntries.length, partCount: readEntries.reduce((total, { chances }) => total + chances.length, 0), seconds: lore.partsRating.seconds }
            : null,
        pickTokens: lore.pickTokens ? { prompt: finiteOrNull(lore.pickTokens.prompt), cached: finiteOrNull(lore.pickTokens.cached) } : null,
        seconds: { search: finiteOrNull(lore.search?.seconds), pick: finiteOrNull(lore.pickSeconds), total: seconds },
    };
}

/**
 * The reply's picks in tokens, each whole or, for one that goes in part, its parts: those that went in, those of every
 * pick, the ones left out among them, and each pick's.
 * @param {ReplyReportBody} report
 * @param {(text: string) => Promise<number>} countTokens
 * @returns {Promise<{sent: number, picked: number, picks: number[]}>}
 */
export async function pickTokens(report, countTokens) {
    const picks = await Promise.all(report.picks.map(pick => countTokens(pick.sentParts?.text ?? pick.wholeText)));
    return {
        sent: picks.reduce((total, tokens, index) => total + (report.picks[index].isSent ? tokens : 0), 0),
        picked: picks.reduce((total, tokens) => total + tokens, 0),
        picks,
    };
}

/**
 * The texts SillyTavern's keys would send of the entries the pick read: those of them a scan as SillyTavern alone
 * activated, each whole, as SillyTavern sends it.
 * @param {ReplyReportBody} report
 * @param {Iterable<{world: string, uid: number, content?: string}>} activatedEntries - What that scan activated
 * @returns {string[]}
 */
export function selectedTextsSentByKeys(report, activatedEntries) {
    const selected = new Set([...report.picks, ...report.skipped].map(entry => scanKey(entry.bookName, entry.uid)));
    return [...activatedEntries].filter(entry => selected.has(scanKey(entry.world, entry.uid))).map(entry => withoutDecoratorLines(entry.content));
}
