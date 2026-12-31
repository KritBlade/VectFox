/**
 * The lore of a reply, the pure rules: the lorebook entries SillyTavern's World Info scan put in the latest
 * reply's prompt, by book, each marked by what chose it: LoreBase's picks, each with Jev's chance of yes on a Jev choice
 * and the parts sent of one that went in part, and SillyTavern's own entries, each with what fired it as the scan said:
 * its keyword, a constant entry or another of its rules, and the loop it went in. Pure: no SillyTavern.
 */

/** What chose an entry: LoreBase's pick, or SillyTavern's own World Info. */
export const LOREBASE_SOURCE = 'lorebase';
export const SILLYTAVERN_SOURCE = 'sillytavern';

/**
 * @typedef {import('../../sillytavern/world-info-activations-core.js').EntryActivation} EntryActivation
 * @typedef {{indexes: number[], count: number}} SentParts - The parts' places in the entry, from 0, and how many it has
 * @typedef {{uid: number|string, title: string, source: string, jevChance: number|null, sentParts: SentParts|null,
 *   activation: EntryActivation|null}} ReplyLoreEntry - jevChance on LoreBase's picks of a Jev choice only; sentParts on
 *   its picks that went in part only; activation on SillyTavern's own entries only, null when the scan's lines were not
 *   read
 * @typedef {{bookName: string, entries: ReplyLoreEntry[]}} ReplyLoreBook
 */

/**
 * The reply's entries by book, the books and their entries in the order SillyTavern activated them.
 * @param {object[]|null} activatedEntries - WORLD_INFO_ACTIVATED's entries
 * @param {(entry: object) => {title: string, jevChance: number|null, sentParts: SentParts|null}|null} loreBasePickOf -
 *   LoreBase's pick an activated entry is, or null for one of SillyTavern's own
 * @param {(entry: object) => string} titleOf - An entry's title
 * @param {(entry: object) => EntryActivation|null} [activationOf] - What fired one of SillyTavern's own entries
 * @returns {ReplyLoreBook[]}
 */
export function replyLoreBooks(activatedEntries, loreBasePickOf, titleOf, activationOf = () => null) {
    const books = new Map();
    for (const entry of activatedEntries ?? []) {
        if (!entry) continue;
        const bookName = String(entry.world ?? '');
        const pick = loreBasePickOf(entry);
        if (!books.has(bookName)) books.set(bookName, []);
        books.get(bookName).push(pick
            ? { uid: entry.uid, title: pick.title, source: LOREBASE_SOURCE, jevChance: pick.jevChance, sentParts: pick.sentParts, activation: null }
            : { uid: entry.uid, title: titleOf(entry), source: SILLYTAVERN_SOURCE, jevChance: null, sentParts: null, activation: activationOf(entry) ?? null });
    }
    return [...books].map(([bookName, entries]) => ({ bookName, entries }));
}

/**
 * How many of the reply's entries each source chose.
 * @param {ReplyLoreBook[]} books
 * @returns {{loreBase: number, sillyTavern: number}}
 */
export function replyLoreCounts(books) {
    const entries = books.flatMap(book => book.entries);
    const loreBase = entries.filter(entry => entry.source === LOREBASE_SOURCE).length;
    return { loreBase, sillyTavern: entries.length - loreBase };
}
