const listWords = new Intl.ListFormat('en', { type: 'conjunction' });

/**
 * Which parts of its lorebook entry a LoreBase pick sends, numbered from 1, as the LoreBase tester, Last reply's lore and
 * the console say it: "part 3 of 7", "parts 1, 3, and 4 of 7". Pure.
 *
 * @param {{indexes: number[], count: number}} sentParts - The parts' places in the entry, from 0, in order, and how many
 *   parts the entry has
 * @returns {string}
 */
export function sentPartsLabel({ indexes, count }) {
    return `${indexes.length === 1 ? 'part' : 'parts'} ${listWords.format(indexes.map(index => String(index + 1)))} of ${count}`;
}
