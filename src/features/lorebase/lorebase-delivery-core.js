/**
 * LoreBase's delivery through SillyTavern's World Info scan, the pure rules (plan §5.7 and D14 of InternalProject/
 * Vectfox/plans/executed/lorebook-semantic-overhaul-passage-index.md): the picks a scan sends, each whole or, on Accurate and
 * Fast [Jev], the parts it chose, and how a scan is armed with them. In the scan's copy of the books, every entry LoreBase
 * decides loses its keys, so SillyTavern's keyword step skips it, and each pick becomes an entry SillyTavern sends without
 * keys, its text in a <VectLorebook> block of its own, so the prompt shows what LoreBase sent. The scan takes or leaves
 * each pick by its entry's own filters, delay and Ignore budget. It judges every entry of SillyTavern's own first, those
 * recursion wakes too, then the picks, in a loop of their own (givePicksTheirTurn), most needed first, so a full World
 * Info budget cuts the least needed picks. At the end of that loop the picks are settled (settlePicksScan): the most
 * needed one goes in even when the budget cut it, each stands where its entry's own Order puts it, and what the scan did
 * with each is kept (pickOutcomeIn), with what a reply says of those cut (cutPicksMessage). The book file is never
 * changed. And which books added to the chat through LoreBase a scan still lacks, with their entries as SillyTavern's
 * chat lore holds them (L1 of InternalProject/Vectfox/plans/entity-lore.md). Pure: no SillyTavern, no network.
 */
import { withoutDecoratorLines } from './lorebase-decorators-core.js';
import { textOfSentParts } from './lorebase-jev-parts-core.js';
import { isDecidedEntry } from './lorebase-reply-core.js';

// The tag each of LoreBase's picks goes inside, in the prompt.
const LOREBOOK_TAG = 'VectLorebook';

/** The lists of the books a scan loads, as SillyTavern's WORLDINFO_ENTRIES_LOADED carries them. */
const SCAN_LISTS = ['globalLore', 'characterLore', 'chatLore', 'personaLore'];
// The Order the most needed pick is scanned at, each next one lower: below the Order of any entry of SillyTavern's own, as
// its scan reads a list from the highest Order to the lowest.
const FIRST_PICK_SCAN_ORDER = -1_000_000;
// The Order SillyTavern gives an entry that holds none (newWorldInfoEntryDefinition in its world-info.js).
const DEFAULT_ORDER = 100;

/**
 * The books added to the chat through LoreBase that a scan still lacks (L1 of entity-lore.md): each once, in the order
 * they were added, less those a list of SillyTavern's loaded already, so a book the user also binds in SillyTavern is
 * scanned once, as SillyTavern's.
 * @param {string[]} addedBookNames - The chat's added books, addedChatBookNames in lorebase-chat-books.js
 * @param {{[list: string]: object[]}} loaded - WORLDINFO_ENTRIES_LOADED's data
 * @returns {string[]}
 */
export function addedBooksToLoad(addedBookNames, loaded) {
    const loadedBooks = new Set(SCAN_LISTS.flatMap(list => loaded[list] ?? []).map(entry => entry.world));
    return [...new Set(addedBookNames)].filter(bookName => !loadedBooks.has(bookName));
}

/**
 * A book's entries as a scan's chat lore holds them, built as SillyTavern's getChatLore builds its Chat Lorebook's
 * (world-info.js): a copy of each entry, its uid first and its book as its world, so the scan reads them as it reads
 * SillyTavern's, and the book is never changed.
 * @param {string} bookName
 * @param {{entries?: Record<string, object>}|null} book - As loadWorldInfo gives it
 * @returns {object[]}
 */
export function chatLoreEntriesOf(bookName, book) {
    return Object.values(book?.entries ?? {}).map(({ uid, ...rest }) => ({ uid, world: bookName, ...rest }));
}

/**
 * How SillyTavern's scan names an entry, in what it activated.
 * @param {string} bookName
 * @param {number|string} uid
 * @returns {string}
 */
export function scanKey(bookName, uid) {
    return `${bookName}.${uid}`;
}

/**
 * What a scan sends of one pick (scanDeliveries).
 * @typedef {object} PickDelivery
 * @property {string} title
 * @property {boolean} hasFrame - Whether its entry has wrapper tags of its own, for its block
 * @property {number|null} [jevChance] - Jev's chance of yes, for the reply lore list; none on High Accuracy
 * @property {import('./lorebase-jev-parts-core.js').SentParts|null} [sentParts] - The parts it chose, none on one that
 *   goes whole
 */

/**
 * The picks a scan sends, keyed by scanKey, most needed first (§5.6, D18).
 * @param {Array<{bookName: string, uid: number} & PickDelivery>} sentPicks - From loreForReply, or loreForReplyByJev,
 *   whose picks alone carry Jev's chance and, on Accurate and Fast [Jev], their parts
 * @returns {Map<string, PickDelivery>}
 */
export function scanDeliveries(sentPicks) {
    return new Map(sentPicks.map(({ bookName, uid, title, hasFrame, jevChance = null, sentParts = null }) => [
        scanKey(bookName, uid), { title, hasFrame, jevChance, sentParts },
    ]));
}

/**
 * A pick's tag in its block: the words of its title joined by underscores, as Lighthouse_of_Vell, with no apostrophe,
 * so the tag that opens it also closes it; entry_ and the uid when the title has no word, and entry_ before a name that
 * starts with a digit.
 * @param {string} title
 * @param {number|string} uid
 * @returns {string}
 */
function pickTagName(title, uid) {
    const words = String(title ?? '').replace(/['’]/gu, '').match(/[\p{L}\p{N}]+/gu) ?? [];
    const joined = words.join('_');
    if (!joined) return `entry_${uid}`;
    return /^\p{N}/u.test(joined) ? `entry_${joined}` : joined;
}

/**
 * What a pick sends of its entry as the scan loaded it: the parts it chose, or the entry whole, which also goes when it
 * no longer cuts into as many parts as the pick read (textOfSentParts).
 * @param {{content?: string, uid: number|string}} entry
 * @param {PickDelivery} delivery
 * @returns {{text: string, hasFrame: boolean, sentParts: import('./lorebase-jev-parts-core.js').SentParts|null}}
 *   sentParts: those in the text, null for the entry whole
 */
function sentTextOf(entry, { hasFrame, sentParts }) {
    const parts = sentParts ? textOfSentParts(entry, sentParts) : null;
    return parts ? { ...parts, sentParts } : { text: withoutDecoratorLines(entry.content), hasFrame, sentParts: null };
}

/**
 * A pick's block in the prompt: its text inside the LOREBOOK_TAG, in a tag named by its title, or in its own wrapper tags
 * when it has them.
 * @param {{text: string, hasFrame: boolean}} sent - From sentTextOf
 * @param {{title: string, uid: number|string}} pick
 * @returns {string}
 */
function pickBlock({ text, hasFrame }, { title, uid }) {
    const tag = pickTagName(title, uid);
    return [`<${LOREBOOK_TAG}>`, hasFrame ? text : `<${tag}>\n${text}\n</${tag}>`, `</${LOREBOOK_TAG}>`].join('\n');
}

/**
 * One of a reply's picks in the scan that took it.
 * @typedef {object} ScanPick
 * @property {string} bookName
 * @property {number|string} uid
 * @property {string} title
 * @property {number|null} jevChance - Jev's chance of yes, on a pick of a Jev choice
 * @property {import('./lorebase-jev-parts-core.js').SentParts|null} sentParts - The parts it sends, null for the entry
 *   whole
 * @property {number} order - Its entry's own Order, which decides its place in the prompt
 * @property {number} scanOrder - The Order the scan judges it by, until it is settled
 */

/**
 * Arm one scan: blank the keys of every entry LoreBase decides in it, and make each pick it holds an entry SillyTavern
 * sends without keys. Keys are blanked by giving the entry a new empty list, as the scan's entries share their key lists
 * with SillyTavern's cached book. Its Delay until recursion is cleared too: with it, the scan keeps an entry for a
 * recursion to wake, while LoreBase alone wakes these entries. A pick is its entry as the scan loaded it, its position,
 * depth, role, filters, delay and Ignore budget kept, with its text in its block (sentTextOf, pickBlock); with no
 * inclusion group or chance, so neither keeps it out (§5.7), and never Non-recursable, as a recursion's loop may be the
 * one that judges it; and at the end of the list the scan reads last, most needed first, by an Order below every other's
 * until it is settled (settlePicksScan). With no key it waits, skipped by the scan's loops, until its turn makes it
 * constant, which is how SillyTavern sends an entry with no key: givePicksTheirTurn, or here when the scan's first loop is
 * its only one. A delivery whose entry the scan does not hold, or no longer decides, is not sent.
 * @param {{[list: string]: object[]}} loaded - WORLDINFO_ENTRIES_LOADED's data; its lists and entries are changed in place
 * @param {object} lore
 * @param {(bookName: string) => Set<string>|null} lore.takingPartUidsOf - A book's selected uids where it takes part in
 *   this scan (D11), or null where LoreBase decides none of its entries
 * @param {Map<string, PickDelivery>|null} lore.deliveries - From scanDeliveries, for this scan's reply, or null for a
 *   scan that is not one
 * @param {string} lore.listReadLast - The list the scan reads last, from loreListReadLast in sillytavern/world-info.js
 * @param {number} lore.loopLimit - The most loops of the scan that can judge the picks, Infinity for no limit
 * @returns {Map<string, ScanPick>} The picks this scan holds, most needed first, by scan key
 */
export function armScan(loaded, { takingPartUidsOf, deliveries, listReadLast, loopLimit }) {
    const pickedEntries = new Map();
    for (const list of SCAN_LISTS) {
        for (const entry of loaded[list] ?? []) {
            const selectedUids = takingPartUidsOf(entry.world);
            if (!selectedUids || !isDecidedEntry(entry, selectedUids)) continue;
            entry.key = [];
            entry.delayUntilRecursion = false;
            const key = scanKey(entry.world, entry.uid);
            if (deliveries?.has(key)) pickedEntries.set(key, { entry, entriesOfList: loaded[list] });
        }
    }
    const picks = new Map();
    for (const [key, delivery] of deliveries ?? []) {
        if (!pickedEntries.has(key)) continue;
        const { entry, entriesOfList } = pickedEntries.get(key);
        const scanOrder = FIRST_PICK_SCAN_ORDER - picks.size;
        const sent = sentTextOf(entry, delivery);
        const pick = {
            bookName: entry.world, uid: entry.uid, title: delivery.title, jevChance: delivery.jevChance ?? null, sentParts: sent.sentParts,
            order: entry.order ?? DEFAULT_ORDER, scanOrder,
        };
        picks.set(key, pick);
        Object.assign(entry, {
            content: pickBlock(sent, pick), constant: loopLimit === 1, group: '', useProbability: false, excludeRecursion: false, order: scanOrder,
        });
        entriesOfList.splice(entriesOfList.indexOf(entry), 1);
        loaded[listReadLast].push(entry);
    }
    return picks;
}

/**
 * What SillyTavern's World Info scan did with a pick LoreBase gave it. `in_prompt`: it went in. `cut`: the World Info
 * budget had no room for it. `filtered`: its character filter, generation triggers or delay kept it out. `removed`: the
 * scan's books no longer held the pick, or another extension took it out of what the scan activated.
 * @typedef {'in_prompt'|'cut'|'filtered'|'removed'} PickOutcome
 */

/**
 * A scan that took a reply's picks.
 * @typedef {object} PicksScan
 * @property {Map<string, ScanPick>} picks - From armScan, less those another extension took out before their turn
 * @property {number} loopLimit - The most loops of the scan that can judge them, Infinity for no limit
 * @property {boolean} isPicksTurn - Whether the loop running judges them, or the next one at a loop's end
 * @property {object[]|null} sortedEntries - The scan's list of entries, one list for all its loops; null before its first
 *   loop ended
 * @property {object[]} ownEntries - SillyTavern's own entries, while they are out of that list for the picks' own loop
 * @property {Set<string>} reachedKeys - The picks the scan let past their filters, by scan key
 * @property {Set<string>} cutKeys - Those of them the World Info budget had no room for
 * @property {Map<string, object>|null} activatedEntries - What the scan activated, by scan key; null before its picks
 *   were settled. It is the scan's own map, never a copy, as another extension may take an entry out after that
 */

/**
 * A scan that took a reply's picks, before its first loop.
 * @param {Map<string, ScanPick>} picks - From armScan
 * @param {number} loopLimit - The most loops of the scan that can judge them, as armScan had it
 * @returns {PicksScan}
 */
export function unsettledPicksScan(picks, loopLimit) {
    return {
        picks, loopLimit, isPicksTurn: loopLimit === 1, sortedEntries: null, ownEntries: [], reachedKeys: new Set(), cutKeys: new Set(), activatedEntries: null,
    };
}

/**
 * Whether a loop's end is of the scan that took these picks. SillyTavern gives a scan no identity: its first loop is told
 * by the Orders the picks were armed with, which only that scan's entries hold, and the later ones by its list of
 * entries, kept from the first.
 * @param {PicksScan} picksScan - Its sortedEntries is set at the first loop
 * @param {{sortedEntries: object[]}} scanDone - WORLDINFO_SCAN_DONE's data
 * @returns {boolean}
 */
export function isLoopOfPicksScan(picksScan, { sortedEntries }) {
    const { picks } = picksScan;
    const hasArmedPick = () => sortedEntries.some(entry => {
        const pick = picks.get(scanKey(entry.world, entry.uid));
        return pick !== undefined && entry.order === pick.scanOrder;
    });
    if (!picksScan.sortedEntries && hasArmedPick()) picksScan.sortedEntries = sortedEntries;
    return picksScan.sortedEntries === sortedEntries;
}

/**
 * Give a scan's picks their turn at the end of the loop SillyTavern would end the scan with, every entry of its own
 * judged: those its recursion wakes, those delayed until one, and those its Min Activations looks further back for. So
 * the picks change nothing about which of those go in. They get a loop of their own: SillyTavern's entries leave the
 * scan's list until it ends (settlePicksScan), so none is judged a second time, and the World Info budget is charged for
 * everything the scan activated, where SillyTavern counts, after its first loop, only the entries that may wake others.
 * When the scan goes on and its next loop is the last it may take, the picks join that one, after SillyTavern's own by
 * their Order. A pick another extension took out of the scan's list is no longer one of its picks.
 * @param {PicksScan} picksScan - Changed in place
 * @param {{state: {next: number, loopCount: number}, sortedEntries: object[], activated: {entries: Map<string, object>,
 *   text: string}}} scanDone - WORLDINFO_SCAN_DONE's data as its other listeners left it, changed in place
 * @param {{NONE: number, INITIAL: number}} scanStates - SillyTavern's scan_state
 */
export function givePicksTheirTurn(picksScan, { state, sortedEntries, activated }, scanStates) {
    const isGoingOn = state.next !== scanStates.NONE;
    if (isGoingOn && state.loopCount + 1 < picksScan.loopLimit) return;
    const { picks } = picksScan;
    const isPick = entry => picks.has(scanKey(entry.world, entry.uid));
    const pickEntries = sortedEntries.filter(isPick);
    const keysLeft = new Set(pickEntries.map(entry => scanKey(entry.world, entry.uid)));
    for (const key of picks.keys()) if (!keysLeft.has(key)) picks.delete(key);
    for (const entry of pickEntries) entry.constant = true;
    picksScan.isPicksTurn = true;
    if (isGoingOn || !pickEntries.length) return;
    picksScan.ownEntries = sortedEntries.filter(entry => !isPick(entry));
    sortedEntries.splice(0, sortedEntries.length, ...pickEntries);
    activated.text = [...activated.entries.values()].map(entry => entry.content).join('\n');
    state.next = scanStates.INITIAL;
}

/**
 * Settle a scan's picks at the end of the loop that judged them, SillyTavern's own entries back in the scan's list, ahead
 * of the picks. The most needed of the picks their filters let past goes in when the World Info budget cut it, its macros
 * replaced as SillyTavern replaces them on the entries it activates, so a reply never goes without its best pick; the
 * budget keeps out the others it cut. Each pick in the prompt takes its entry's own Order back, which places it, and is
 * no longer constant. They go last in the scan's map, the least needed first, as SillyTavern puts the later of two
 * entries with the same place and Order higher in the prompt.
 * @param {PicksScan} picksScan - Changed in place
 * @param {{sortedEntries: object[], new: {all: object[]}, activated: {entries: Map<string, object>}, budget: {overflowed:
 *   boolean}}} scanDone - WORLDINFO_SCAN_DONE's data; its list and its activated entries are changed in place, which the
 *   scan goes on with
 * @param {(text: string) => string} replaceMacros - SillyTavern's substituteParams
 */
export function settlePicksScan(picksScan, { sortedEntries, new: { all: reachedEntries }, activated: { entries: activatedEntries }, budget }, replaceMacros) {
    const { picks, ownEntries, reachedKeys, cutKeys } = picksScan;
    sortedEntries.unshift(...ownEntries.splice(0));
    picksScan.activatedEntries = activatedEntries;
    const reached = new Map(reachedEntries.map(entry => [scanKey(entry.world, entry.uid), entry]));
    for (const key of picks.keys()) if (reached.has(key)) reachedKeys.add(key);
    const isCut = key => budget.overflowed && !activatedEntries.has(key);
    const [mostNeededKey] = reachedKeys;
    if (mostNeededKey !== undefined && isCut(mostNeededKey)) {
        const entry = reached.get(mostNeededKey);
        entry.content = replaceMacros(entry.content);
        activatedEntries.set(mostNeededKey, entry);
    }
    for (const key of [...reachedKeys].reverse()) {
        if (isCut(key)) cutKeys.add(key);
        const entry = activatedEntries.get(key);
        if (!entry) continue;
        entry.order = picks.get(key).order;
        entry.constant = false;
        activatedEntries.delete(key);
        activatedEntries.set(key, entry);
    }
}

/**
 * What the scan did with a pick, by its scan key: never by its text, as SillyTavern replaces the macros in the text of
 * every entry it activates.
 * @param {PicksScan} picksScan
 * @param {{bookName: string, uid: number|string}} pick
 * @returns {PickOutcome|null} Null for a pick the scan holds, before its picks were settled
 */
export function pickOutcomeIn({ picks, reachedKeys, cutKeys, activatedEntries }, { bookName, uid }) {
    const key = scanKey(bookName, uid);
    if (!picks.has(key)) return 'removed';
    if (!activatedEntries) return null;
    if (activatedEntries.has(key)) return 'in_prompt';
    if (cutKeys.has(key)) return 'cut';
    return reachedKeys.has(key) ? 'removed' : 'filtered';
}

/**
 * What a reply says when SillyTavern's World Info budget had no room for some of its picks: how many, and what to raise
 * to fit them all.
 * @param {object} cut
 * @param {number} cut.cutCount - The picks it had no room for
 * @param {number} cut.pickCount - Every pick the reply would send
 * @param {number} cut.budgetTokens - The scan's World Info budget
 * @param {'context_percent'|'budget_cap'|'context_size'} cut.setBy - What sets that budget, from worldInfoBudget in
 *   sillytavern/world-info.js
 * @returns {string}
 */
export function cutPicksMessage({ cutCount, pickCount, budgetTokens, setBy }) {
    const isOne = pickCount === 1;
    let which = `${cutCount} of LoreBase's ${pickCount} picks`;
    if (cutCount === pickCount) which = isOne ? "LoreBase's only pick" : `any of LoreBase's ${pickCount} picks`;
    const advice = {
        context_percent: "Raise Context % in SillyTavern's World Info settings",
        budget_cap: "Raise Budget Cap in SillyTavern's World Info settings",
        context_size: 'Context % is already at 100%, so raise Context Size, or turn off some World Info entries,',
    }[setBy];
    return `SillyTavern's World Info budget (${budgetTokens.toLocaleString('en-US')} tokens) had no room for ${which} for this reply. `
        + `${advice} to fit ${isOne ? 'it' : 'them all'}.`;
}
