/**
 * LoreBase's Jev choices (plan D16 and §5.6 of InternalProject/Vectfox/plans/
 * executed/lorebook-semantic-overhaul-passage-index.md, §5 of lorebook-multi-vector.md): Jev, a decisions model, reads the scene
 * and one yes-or-no question per entry, its title and keys, and answers each with its chance of yes. On Fast and Cheap
 * [Jev] the entries above 0.25 go whole, best first, until the first that would pass the lore budget (jevPicks), one as big
 * as SillyTavern's whole World Info budget passed over (pickSizes in lorebase-reply-core.js); on Accurate and Fast [Jev]
 * Jev then reads the parts of the best of them, and the parts it rates high enough go in (lorebase-jev-parts-core.js). Above
 * POOL_SEATS entries, a search first finds the POOL_SEATS that Jev is asked about, and its ranks order the entries Jev
 * rates the same. The state and questions are T22's word for word (`decision_state` and `decision_pick_questions` in
 * tools/lorebase-benchmark/segment_trials.py), the budget T37's (`budgeted_entries`), and the fill T55's (stopping at the
 * first pick that does not fit, ties in the search's order); tests/lorebase-jev-core.test.js holds them to its own
 * rendering. Pure: no SillyTavern, no network.
 */
import { entriesToRead, jevPartsFill, jevPartsRequest, partChances } from './lorebase-jev-parts-core.js';
import { tableOfContents } from './lorebase-pick-core.js';
import { callFailureDetail, pickSizes, sentPickOf, withinLoreBudget } from './lorebase-reply-core.js';

/** The entries Jev rates above this chance of yes are picked (the user, 2026-11-17, after T22's samples). */
export const JEV_PICK_CUT = 0.25;
/** The search's seats (§5 of lorebook-multi-vector.md): Jev is asked about the search's this many best entries, and
 * about every entry when the books taking part have no more, as a search would then keep them all. */
export const POOL_SEATS = 100;
/** The kind of askJev's error when Google's input filter blocked Jev's request, which regenerating sends again. */
export const INPUT_FILTER_REFUSAL = 'input_filter_refusal';
// Similharity's words for a request Google's input filter blocked, with the filter's reason (blockedError in its
// lorebase-decisions.js).
const INPUT_FILTER_WORDS = /Google's input filter blocked the request \(([a-z_]+)\)/u;
const CHAT_INTRO = "The chat so far. The last message is the user's; the next reply answers it.";

/**
 * The filter's reason when Similharity's answer to a failed request says Google's input filter blocked it.
 * @param {string} detail - Similharity's answer
 * @returns {string|null} Such as `prohibited_content`; null for any other failure
 */
export function inputFilterReasonOf(detail) {
    return INPUT_FILTER_WORDS.exec(detail)?.[1] ?? null;
}

/**
 * Jev's state: the scene after the line that opens the pick's, as T22 sent it.
 * @param {string} scene - From sceneText
 * @returns {string}
 */
export function jevState(scene) {
    return `${CHAT_INTRO}\n\n${scene}`;
}

const questionName = number => `e${number}`;

/**
 * Jev's questions: one per entry of the table of contents, named by its number.
 * @param {Array<{number: number, title: string, keys: string[]}>} contents - From tableOfContents
 * @returns {Record<string, {type: string, instructions: string}>}
 */
export function jevQuestions(contents) {
    return Object.fromEntries(contents.map(item => [questionName(item.number), {
        type: 'noul',
        instructions: `Does the next reply need the lorebook entry "${item.title}"${item.keys.length ? ` (about: ${item.keys.join(', ')})` : ''}?`,
    }]));
}

// Two entries Jev rates the same, as its chances come in hundredths: the search's better first when it ranked both
// (searchPool's searchRank), else the table's earlier.
const tieOrder = (a, b) => (Number.isFinite(a.searchRank) && Number.isFinite(b.searchRank) ? a.searchRank - b.searchRank : a.number - b.number);

/**
 * The entries Jev picks: those it rates above 0.25, best first, a tie in the search's order when the search ranked
 * them, else in the table's; the best always, then each next while the lore stays within the budget, stopping at the
 * first that would pass it (withinLoreBudget), as the smaller entries rated lower that would still fit are mostly off
 * the scene's topic (T54, T55).
 * @param {Record<string, number>} yes - Each question's chance of yes, by question name
 * @param {Array<{number: number, bookName: string, uid: number, title: string, keys: string[], searchRank?: number}>}
 *   contents - The entries Jev was asked about, with their searchRank when a search chose them (searchPool)
 * @param {(item: {bookName: string, uid: number}) => number} tokensOf - What an entry takes of the lore budget
 * @param {number} budget - The lore budget, in tokens
 * @returns {Array<{number: number, bookName: string, uid: number, title: string, keys: string[], yes: number}>}
 */
export function jevPicks(yes, contents, tokensOf, budget) {
    return withinLoreBudget(ratedAboveCut(ratedByJev(yes, contents)), tokensOf, budget, { shouldStopAtFirstMisfit: true });
}

/** Every entry Jev rated, with its chance of yes, best first, a tie ordered as jevPicks orders it. */
function ratedByJev(yes, contents) {
    return contents
        .map(item => ({ ...item, yes: yes[questionName(item.number)] }))
        .filter(item => Number.isFinite(item.yes))
        .sort((a, b) => b.yes - a.yes || tieOrder(a, b));
}

const ratedAboveCut = rated => rated.filter(item => item.yes > JEV_PICK_CUT);

const secondsSince = startedAt => (performance.now() - startedAt) / 1000;

/**
 * Fast and Cheap [Jev]'s picks: the entries it rated above the cut, whole, within the lore budget (jevPicks), each marked
 * oversized or not (pickSizes).
 * @param {Record<string, number>} yes - The rating's answer
 * @param {object[]} asked - The entries Jev was asked about
 * @param {Array<{bookName: string, entries: object[]}>} books - The books taking part
 * @param {{loreBudget: number, worldInfoBudget: number}} budgets - In tokens
 * @returns {{picks: Array<ReturnType<typeof jevPicks>[number] & {isOversized: boolean}>}}
 */
function picksWhole(yes, asked, books, { loreBudget, worldInfoBudget }) {
    const { isOversized, loreTokensOf } = pickSizes(books, worldInfoBudget);
    return { picks: jevPicks(yes, asked, loreTokensOf, loreBudget).map(pick => ({ ...pick, isOversized: isOversized(pick) })) };
}

/**
 * Accurate and Fast [Jev]'s picks: Jev reads the parts of the best entries it rated above the cut (entriesToRead), and
 * the parts it rates high enough go in within the lore budget (jevPartsFill). With no such entry it is not asked again.
 * @param {string} sceneState - The rating's state
 * @param {ReturnType<typeof ratedByJev>} rated
 * @param {Array<{bookName: string, entries: object[]}>} books - The books taking part
 * @param {(state: string, questions: object) => Promise<{yes: Record<string, number>}>} askParts
 * @param {{loreBudget: number, worldInfoBudget: number}} budgets - In tokens
 * @returns {Promise<{picks: ReturnType<typeof jevPartsFill>, partsRating?: import('./lorebase-reply-core.js').ReplyLore['partsRating']}>}
 * @throws {Error} When the request fails, or its answer lacks a part
 */
async function picksInParts(sceneState, rated, books, askParts, budgets) {
    const readEntries = entriesToRead(ratedAboveCut(rated), books, budgets.loreBudget);
    if (!readEntries.length) return { picks: [] };
    const { state, questions } = jevPartsRequest(sceneState, readEntries);
    const startedAt = performance.now();
    const { yes } = await askParts(state, questions);
    const seconds = secondsSince(startedAt);
    const chances = partChances(yes, readEntries);
    const entries = readEntries.map(({ pick: { bookName, uid, title } }, index) => ({ bookName, uid, title, chances: chances[index] }));
    return { picks: jevPartsFill(readEntries, chances, budgets), partsRating: { seconds, entries } };
}

/**
 * A reply's lore from Jev's picks, shaped as loreForReply's: every pick sent but the oversized, whole or its chosen
 * parts, keeping Jev's chance of yes for the reply lore list, and every rating Jev gave, for the console and the tester.
 * @param {object} turn
 * @param {Array<{bookName: string, uid: number, title: string, yes: number, isOversized: boolean,
 *   sentParts?: import('./lorebase-jev-parts-core.js').SentParts}>} turn.picks - Most needed first
 * @param {Array<{bookName: string, entries: object[]}>} turn.books - The books taking part
 * @param {number} turn.contentCount - The books' entries in the table of contents
 * @param {number|null} turn.pickSeconds - How long Jev took; null when it was not asked
 * @param {{seats: number, poolCount: number|null, seconds: number|null}} turn.search - The search before Jev
 * @param {ReturnType<typeof ratedByJev>} [turn.rated] - Every entry Jev rated, best first; none when it was not asked
 * @param {import('./lorebase-reply-core.js').ReplyLore['partsRating']} [turn.partsRating] - Jev's ratings of the parts,
 *   when it was asked for them
 * @returns {import('./lorebase-reply-core.js').ReplyLore}
 */
function jevReplyLore({ picks, books, contentCount, pickSeconds, search, rated = [], partsRating }) {
    const sentPicks = picks.filter(pick => !pick.isOversized)
        .map(pick => ({ ...sentPickOf(pick, books), jevChance: pick.yes, ...(pick.sentParts ? { sentParts: pick.sentParts } : {}) }));
    const oversizedPicks = picks.filter(pick => pick.isOversized).map(({ bookName, uid, title }) => ({ bookName, uid, title }));
    const jevRatings = rated.map(({ bookName, uid, title, yes, searchRank }) => ({ bookName, uid, title, yes, searchRank }));
    return {
        contentCount, picks, unreadItemCount: 0, pickSeconds, search, sentPicks, oversizedPicks, failure: null, jevRatings,
        ...(partsRating ? { partsRating } : {}),
    };
}

/**
 * The lore for one reply on a Jev choice (§5 of lorebook-multi-vector.md): at POOL_SEATS entries or fewer in the table of
 * contents of the books taking part, Jev is asked about every one; above, the search's POOL_SEATS best, in the table's
 * order, each with its searchRank. On Fast and Cheap [Jev] its picks go whole within the lore budget (jevPicks), the
 * books sharing it; on Accurate and Fast [Jev] it is asked once more, about their parts (picksInParts). A failed search, as
 * either failed request to Jev, is a failed pick, which leaves every selected entry out (D14).
 * @param {object} turn
 * @param {string} turn.scene - From sceneText
 * @param {Array<{bookName: string, entries: object[], keysByUid?: Record<string, string[]>}>} turn.books - The books
 *   taking part, in book order, each with its ready entries and their keys
 * @param {(state: string, questions: object) => Promise<{yes: Record<string, number>}>} turn.ask - Asks Jev to rate the
 *   entries; throws when the request fails
 * @param {((state: string, questions: object) => Promise<{yes: Record<string, number>}>)|null} [turn.askParts] - On
 *   Accurate and Fast [Jev], asks Jev to rate the parts, and throws as ask does; none on Fast and Cheap [Jev]
 * @param {(contents: object[]) => Promise<object[]>} turn.searchPool - The search's pool of the table of contents,
 *   each item with its searchRank (searchReplyPool); throws when the search fails
 * @param {number} turn.loreBudget - In tokens, from loreBudgetOf
 * @param {number} turn.worldInfoBudget - SillyTavern's World Info budget, in tokens
 * @returns {Promise<import('./lorebase-reply-core.js').ReplyLore>}
 */
export async function loreForReplyByJev({ scene, books, ask, askParts = null, searchPool, loreBudget, worldInfoBudget }) {
    const contents = tableOfContents(books);
    const search = { seats: POOL_SEATS, poolCount: null, seconds: null };
    const failed = (detail, error, pickSeconds) => ({
        contentCount: contents.length, picks: [], unreadItemCount: 0, pickSeconds, search, sentPicks: [], oversizedPicks: [],
        failure: { detail, error },
    });
    let asked = contents;
    if (contents.length > POOL_SEATS) {
        const searchStartedAt = performance.now();
        try {
            asked = await searchPool(contents);
        } catch (error) {
            search.seconds = secondsSince(searchStartedAt);
            return failed(`the search failed: ${callFailureDetail(error)}`, error, null);
        }
        search.seconds = secondsSince(searchStartedAt);
        search.poolCount = asked.length;
        // A search that found no part of a ready entry leaves Jev nothing to be asked.
        if (!asked.length) return jevReplyLore({ picks: [], books, contentCount: contents.length, pickSeconds: null, search });
    }
    const budgets = { loreBudget, worldInfoBudget };
    const startedAt = performance.now();
    try {
        const sceneState = jevState(scene);
        const { yes } = await ask(sceneState, jevQuestions(asked));
        const rated = ratedByJev(yes, asked);
        const { picks, partsRating } = askParts
            ? await picksInParts(sceneState, rated, books, askParts, budgets)
            : picksWhole(yes, asked, books, budgets);
        return jevReplyLore({ picks, books, contentCount: contents.length, pickSeconds: secondsSince(startedAt), search, rated, partsRating });
    } catch (error) {
        return failed(callFailureDetail(error), error, secondsSince(startedAt));
    }
}
