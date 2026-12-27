/**
 * LoreBase's delivery through SillyTavern's World Info scan, the pure rules (plan §5.7 and D14 of InternalProject/
 * Vectfox/plans/executed/lorebook-semantic-overhaul-passage-index.md): the picks a scan sends, each whole, and how a scan is
 * armed with them. In the scan's copy of the books, every entry LoreBase decides loses its keys, so SillyTavern's keyword
 * step skips it, and the picks go in as one <VectLorebook> block for each place in the prompt they take, so the prompt
 * shows what LoreBase sent: each pick inside a tag of its own, and the block force-activated as its most needed pick, which
 * SillyTavern loaded, so it goes where that entry goes. The scan takes or leaves a block by that one entry's filters,
 * delay and Ignore budget, so picks that differ in those go in blocks of their own (sharedBlockKey), and one kept out
 * takes no other with it. The book file is never changed. What the scan then did with each pick is read from the end of
 * each of its loops, by the block that carries the pick (pickOutcomeIn). And which books added to the chat through
 * LoreBase a scan still lacks, with their entries as SillyTavern's chat lore holds them (L1 of
 * InternalProject/Vectfox/plans/entity-lore.md). Pure: no SillyTavern, no network.
 */
import { withoutDecoratorLines } from './lorebase-decorators-core.js';
import { isDecidedEntry } from './lorebase-reply-core.js';

/** The tag LoreBase's block of picks goes inside, in the prompt. */
export const LOREBOOK_TAG = 'VectLorebook';

/** The lists of the books a scan loads, as SillyTavern's WORLDINFO_ENTRIES_LOADED carries them. */
const SCAN_LISTS = ['globalLore', 'characterLore', 'chatLore', 'personaLore'];
// SillyTavern's World Info positions that take more than the position to place an entry: at a depth, by its depth and
// role, and an outlet, by its name.
const AT_DEPTH_POSITION = 4;
const OUTLET_POSITION = 7;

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
 * How SillyTavern's scan names an entry, in its forced activations and in what it activated.
 * @param {string} bookName
 * @param {number|string} uid
 * @returns {string}
 */
export function scanKey(bookName, uid) {
    return `${bookName}.${uid}`;
}

/**
 * The picks a scan sends, keyed by scanKey, most needed first (§5.6, D18): each the whole entry, as the scan loads it,
 * with its title and whether it has wrapper tags, for its place in the block, and Jev's chance of yes, for the reply
 * lore list.
 * @param {Array<{bookName: string, uid: number, title: string, hasFrame: boolean, jevChance?: number}>} sentPicks -
 *   From loreForReply, or loreForReplyByJev, whose picks alone carry Jev's chance
 * @returns {Map<string, {title: string, hasFrame: boolean, jevChance: number|null}>}
 */
export function scanDeliveries(sentPicks) {
    return new Map(sentPicks.map(({ bookName, uid, title, hasFrame, jevChance = null }) => [scanKey(bookName, uid), { title, hasFrame, jevChance }]));
}

/** Where SillyTavern puts an entry in the prompt: its position, with the depth and role, or outlet, that position reads. */
function placementOf(entry) {
    const isAtDepth = entry.position === AT_DEPTH_POSITION;
    return [
        entry.position ?? null,
        isAtDepth ? entry.depth ?? null : null,
        isAtDepth ? entry.role ?? null : null,
        entry.position === OUTLET_POSITION ? entry.outletName ?? null : null,
    ];
}

/**
 * An entry's generation triggers or character filter as set, or null when it filters nothing: an empty list, or, as
 * SillyTavern before 1.20 holds a character filter, one with no name and no tag.
 */
function filterInUse(filter) {
    const isInUse = Array.isArray(filter) ? filter.length > 0 : Boolean(filter?.names?.length || filter?.tags?.length);
    return isInUse ? filter : null;
}

/**
 * What the picks of one block share, as the scan takes or leaves a block by the one entry that carries it: the place in
 * the prompt, the filters and the delay, and whether the World Info budget counts it.
 * @param {object} entry
 * @returns {string} The same for two entries that can share a block
 */
function sharedBlockKey(entry) {
    return JSON.stringify([
        placementOf(entry), filterInUse(entry.triggers), filterInUse(entry.characterFilter), Number(entry.delay) || 0, Boolean(entry.ignoreBudget),
    ]);
}

/**
 * A pick's tag in its block: the words of its title joined by underscores, as Lighthouse_of_Vell, with no apostrophe,
 * so the tag that opens it also closes it; entry_ and the uid when the title has no word, entry_ before a name that
 * starts with a digit, and a number after a name the block already holds.
 * @param {string} title
 * @param {number|string} uid
 * @param {Set<string>} taken - The names the block holds so far; the new one is added
 * @returns {string}
 */
function pickTagName(title, uid, taken) {
    const words = String(title ?? '').replace(/['’]/gu, '').match(/[\p{L}\p{N}]+/gu) ?? [];
    const joined = words.join('_');
    const name = !joined ? `entry_${uid}` : /^\p{N}/u.test(joined) ? `entry_${joined}` : joined;
    let unique = name;
    for (let count = 2; taken.has(unique); count += 1) unique = `${name}_${count}`;
    taken.add(unique);
    return unique;
}

/**
 * A block's text: the LOREBOOK_TAG around the picks, most needed first, each inside a tag named by its title, or
 * inside its own wrapper tags when it has them.
 * @param {Array<{text: string, title: string, uid: number|string, hasFrame: boolean}>} picks
 * @returns {string}
 */
function lorebookBlock(picks) {
    const taken = new Set();
    const lines = picks.map(({ text, title, uid, hasFrame }) => {
        if (hasFrame) return text;
        const tag = pickTagName(title, uid, taken);
        return `<${tag}>\n${text}\n</${tag}>`;
    });
    return [`<${LOREBOOK_TAG}>`, ...lines, `</${LOREBOOK_TAG}>`].join('\n');
}

/**
 * Arm one scan: blank the keys of every entry LoreBase decides in it, and return the forced activations of the picks
 * it holds. Keys are blanked by giving the entry a new empty list, as the scan's entries share their key lists with
 * SillyTavern's cached book. Its Delay until recursion is cleared too: with it, the scan keeps an entry, and a block
 * forced in its place, for a recursion to wake, while LoreBase alone wakes these entries. The picks go in as one block
 * for each place in the prompt they take, those there whose filters, delay or Ignore budget differ in blocks of their
 * own (sharedBlockKey), most needed first (lorebookBlock): a block is its most needed pick as the scan loaded it, its
 * own keys, position, depth, role and order kept, so it goes where that entry goes, with the block as its content, and
 * no inclusion group or chance, so the block goes in whole (§5.7). A delivery whose entry the scan does not hold, or no
 * longer decides, is not sent.
 * @param {{[list: string]: object[]}} loaded - WORLDINFO_ENTRIES_LOADED's data; its entries are changed in place
 * @param {object} lore
 * @param {(bookName: string) => Set<string>|null} lore.takingPartUidsOf - A book's selected uids where it takes part in
 *   this scan (D11), or null where LoreBase decides none of its entries
 * @param {Map<string, {title: string, hasFrame: boolean, jevChance?: number|null}>|null} lore.deliveries - From
 *   scanDeliveries, for this scan's reply, or null for a scan that is not one
 * @returns {{forced: object[], sentCount: number, blocks: Array<{key: string, picks: Array<{bookName: string,
 *   uid: number|string, title: string, jevChance: number|null}>}>}} The blocks' forced activations, for
 *   WORLDINFO_FORCE_ACTIVATE; how many picks they carry; and each block's picks, most needed first, by the scan key of
 *   the entry that carries it, for the reply lore list
 */
export function armScan(loaded, { takingPartUidsOf, deliveries }) {
    const sent = new Map();
    for (const list of SCAN_LISTS) {
        for (const entry of loaded[list] ?? []) {
            const selectedUids = takingPartUidsOf(entry.world);
            if (!selectedUids || !isDecidedEntry(entry, selectedUids)) continue;
            const key = scanKey(entry.world, entry.uid);
            const delivery = deliveries?.get(key);
            // Copied before its keys are blanked, so the block keeps the entry as the scan loaded it.
            if (delivery) sent.set(key, { entry: { ...entry }, delivery });
            entry.key = [];
            entry.delayUntilRecursion = false;
        }
    }
    const blocks = new Map();
    for (const key of deliveries?.keys() ?? []) {
        const pick = sent.get(key);
        if (!pick) continue;
        const blockKey = sharedBlockKey(pick.entry);
        if (!blocks.has(blockKey)) blocks.set(blockKey, []);
        blocks.get(blockKey).push(pick);
    }
    const forced = [...blocks.values()].map(picks => ({
        ...picks[0].entry,
        content: lorebookBlock(picks.map(({ entry, delivery }) => ({
            text: withoutDecoratorLines(entry.content), title: delivery.title, uid: entry.uid, hasFrame: delivery.hasFrame,
        }))),
        group: '',
        useProbability: false,
    }));
    const carried = [...blocks.values()].map(picks => ({
        key: scanKey(picks[0].entry.world, picks[0].entry.uid),
        picks: picks.map(({ entry, delivery }) => ({
            bookName: entry.world, uid: entry.uid, title: delivery.title, jevChance: delivery.jevChance ?? null,
        })),
    }));
    return { forced, sentCount: sent.size, blocks: carried };
}

/**
 * What SillyTavern's World Info scan did with a pick LoreBase gave it. `in_prompt`: it activated the block that carries
 * the pick. `cut`: its World Info budget had no room for that block. `filtered`: its character filter, generation
 * triggers or delay kept it out, the same for every pick of its block. `removed`: the scan's books no longer held the
 * pick, or another extension took its block out of what the scan activated.
 * @typedef {'in_prompt'|'cut'|'filtered'|'removed'} PickOutcome
 */

/**
 * A scan that took a reply's picks, read loop by loop.
 * @typedef {object} PicksScan
 * @property {Map<string, Array<{bookName: string, uid: number|string, title: string, jevChance: number|null}>>} blocks -
 *   The picks each block carries, by the scan key of the entry that carries it
 * @property {Set<string>} reachedKeys - The blocks a loop let past their entry's filters, by the same key
 * @property {Set<string>} cutKeys - Those of them the World Info budget had no room for
 * @property {Map<string, object>|null} activatedEntries - What the scan activated, by scan key; null before its first
 *   loop ended. It is the scan's own map, never a copy, as another extension may take an entry out after the last loop
 */

/**
 * A scan that took a reply's picks, before its first loop.
 * @param {Array<{key: string, picks: object[]}>} blocks - From armScan
 * @returns {PicksScan}
 */
export function unreadPicksScan(blocks) {
    return { blocks: new Map(blocks.map(({ key, picks }) => [key, picks])), reachedKeys: new Set(), cutKeys: new Set(), activatedEntries: null };
}

/**
 * Read the end of one of the scan's loops: the blocks it let past their entry's filters, and those of them the World
 * Info budget had no room for.
 * @param {PicksScan} picksScan - Changed in place
 * @param {{new: {all: object[]}, activated: {entries: Map<string, object>}, budget: {overflowed: boolean}}} scanDone -
 *   WORLDINFO_SCAN_DONE's data
 */
export function readPicksScanLoop(picksScan, { new: { all: reachedEntries }, activated, budget }) {
    picksScan.activatedEntries = activated.entries;
    for (const entry of reachedEntries) {
        const key = scanKey(entry.world, entry.uid);
        if (!picksScan.blocks.has(key)) continue;
        picksScan.reachedKeys.add(key);
        if (budget.overflowed && !activated.entries.has(key)) picksScan.cutKeys.add(key);
    }
}

/**
 * What the scan did with a pick, by the block that carries it: never by its text, as SillyTavern replaces the macros in
 * the text of every entry it activates.
 * @param {PicksScan} picksScan
 * @param {{bookName: string, uid: number|string}} pick
 * @returns {PickOutcome|null} Null for a pick the scan holds, before the scan's first loop ended
 */
export function pickOutcomeIn({ blocks, reachedKeys, cutKeys, activatedEntries }, pick) {
    const pickKey = scanKey(pick.bookName, pick.uid);
    const blockKey = [...blocks.keys()].find(key => blocks.get(key).some(carried => scanKey(carried.bookName, carried.uid) === pickKey));
    if (blockKey === undefined) return 'removed';
    if (!activatedEntries) return null;
    if (activatedEntries.has(blockKey)) return 'in_prompt';
    if (cutKeys.has(blockKey)) return 'cut';
    return reachedKeys.has(blockKey) ? 'removed' : 'filtered';
}
