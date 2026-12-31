/**
 * LoreBase's pick (plan §5.6 and D6 of InternalProject/Vectfox/plans/executed/lorebook-semantic-overhaul-passage-index.md):
 * GPT-6 Luna reads the scene and the titles of the selected entries, each followed by the keys and the description
 * LoreBase's model wrote for it (D17; T49 of InternalProject/Vectfox/plans/lorebase-vector-test.md), and picks the
 * entries the scene is about or rests on, at most the Pick limit. It is asked about the scene, all its messages, and not
 * about what the next reply needs: Luna reads that as what the user's last message is about, and leaves out the lore only
 * earlier messages turn on. The rest of the prompt is the route trials' toc_focus (InternalProject/Vectfox/tools/
 * lorebase-benchmark/route_trials.py), the limit in place of their 6, with T49's line asking for the characters in the
 * scene, and the table of contents at the end of the system prompt as T28's luna_keys_table_in_system asked it, its lines
 * T20's luna_keys lines (segment_trials.py) each ending in its description as T48's withDescriptions arm wrote it
 * (high_accuracy_runs_in_tab.js in tools/lorebase-benchmark/high-accuracy-variants); tests/lorebase-pick.test.js holds
 * it. Pure: no SillyTavern, no network.
 */
import { chatHead } from './lorebase-scene-core.js';
import { entryTitle, openingWords } from './lorebase-splitter.js';

/** The Pick limit on the WorldInfo page, the most entries the pick names a reply: by default the trials' 6, and its bounds. */
export const PICK_LIMIT_DEFAULT = 6;
export const PICK_LIMIT_MIN = 1;
export const PICK_LIMIT_MAX = 12;

/**
 * The Pick limit from its saved value: a whole number from the least to the most, or the default for a setting that
 * holds no number.
 * @param {unknown} value - The lorebase_pick_limit setting
 * @returns {number}
 */
export function pickLimitOf(value) {
    const count = Number.parseInt(value, 10);
    return Number.isFinite(count) ? Math.min(PICK_LIMIT_MAX, Math.max(PICK_LIMIT_MIN, count)) : PICK_LIMIT_DEFAULT;
}

const PICK_SYSTEM_PROMPT = 'You help a roleplay app look things up in its lorebook before the next reply. '
    + "You never see the lorebook's text. Treat the world as one you do not know: use only what the chat says, "
    + 'and add no facts of your own. Return JSON only.';

const pickInstructions = pickLimit => [
    `Pick the entries the scene is about or rests on, most relevant first, at most ${pickLimit}: `
        + 'what its messages, not only the last one, are doing, talking about or reaching back for. '
        + 'Also pick the characters in the scene now. '
        + 'Leave out what is only mentioned in passing, and pick none when nothing fits.',
    'For each pick, give:',
    '- basis: why you picked it, one of "named in the chat", "in the scene, not named", '
        + '"the character speaking or spoken to", "background for the reply", "other";',
    '- certain: true when the next reply will certainly draw on it, false when it only might;',
    '- why: one sentence on what in the scene turns on it;',
    '- needs: what in that entry the scene rests on, in a few words.',
    'Write why and needs in English.',
    'Return {"entries": [{"number": <number>, "basis": "...", "certain": true, "why": "...", "needs": "..."}, ...]}',
].join('\n');

/**
 * What a line of the table of contents calls an entry: its title, or the words its text opens with when it has none.
 * Never entryTitle's "entry <uid>": beside the line's own number, Luna answers with the UID.
 * @param {{uid: number, comment?: string, content?: string}} entry
 * @returns {string}
 */
export function contentsTitle(entry) {
    return (entry.comment ?? '').trim() ? entryTitle(entry) : openingWords(entry) || 'Untitled';
}

/**
 * The table of contents the pick reads: every selected entry of the books taking part this turn, numbered across
 * books in book order, each with what its line calls it, its keys and its description, empty when it has none. Its
 * `title` is what Jev's questions, the console and the page call it.
 * @param {Array<{bookName: string, entries: Array<{uid: number, comment?: string, content?: string}>, keysByUid?: Record<string, string[]>,
 *   descriptionsByUid?: Record<string, string>}>} books - In book order, each with its selected entries in the book's own
 *   order, and their keys and descriptions by uid
 * @returns {Array<{number: number, bookName: string, uid: number, title: string, contentsTitle: string, keys: string[],
 *   description: string}>}
 */
export function tableOfContents(books) {
    const contents = [];
    for (const { bookName, entries, keysByUid = {}, descriptionsByUid = {} } of books) {
        for (const entry of entries) {
            const uid = String(entry.uid);
            contents.push({
                number: contents.length + 1, bookName, uid: entry.uid, title: entryTitle(entry), contentsTitle: contentsTitle(entry),
                keys: keysByUid[uid] ?? [], description: descriptionsByUid[uid] ?? '',
            });
        }
    }
    return contents;
}

/**
 * One line of the table of contents: what it calls the entry, then its keys in brackets, as T20's luna_keys arm wrote
 * it, then its description after a dash, as T48's withDescriptions arm wrote it.
 * @param {{contentsTitle: string, keys?: string[], description?: string}} item
 * @returns {string}
 */
export function contentsLine({ contentsTitle: title, keys = [], description = '' }) {
    const line = keys.length ? `${title} (${keys.join(', ')})` : title;
    return description ? `${line} — ${description}` : line;
}

/**
 * The pick's messages for a turn: the system prompt ending with the table of contents, one line per entry, its number,
 * title, keys and description; then the scene and the instructions, which ask for at most `pickLimit` entries. The table
 * stays the same from turn to turn while the selection, the titles, the keys and the descriptions do, and a provider
 * reads its cache back only for text at the end of the system message, so every turn after the first reads the table
 * from the cache (T28, T30, plan §3 of InternalProject/Vectfox/plans/executed/lorebook-multi-vector.md); the limit sits
 * in the user message, so a changed limit leaves the cache whole.
 * @param {string} scene - From sceneText
 * @param {Array<{number: number, contentsTitle: string, keys?: string[], description?: string}>} contents - From tableOfContents
 * @param {number} pickLimit - From pickLimitOf
 * @returns {Array<{role: string, content: string}>}
 */
export function pickMessages(scene, contents, pickLimit) {
    const lines = contents.map(item => `${item.number}. ${contentsLine(item)}`).join('\n');
    const system = `${PICK_SYSTEM_PROMPT}\n\nThe lorebook's table of contents, one entry per line: its number and title.\n\n${lines}`.replace(/\n+$/, '');
    return [{ role: 'system', content: system }, { role: 'user', content: `${chatHead(scene)}${pickInstructions(pickLimit)}` }];
}

const textOf = value => (typeof value === 'string' ? value.trim() : '');

/**
 * The picks in the pick's answer, most needed first: at most `pickLimit`, each entry once, each named by a whole number
 * in the table of contents, as the trials read them. An item that names no entry of the table is not read, and counted.
 * @param {unknown[]} items - The answer's entries, as parseJsonArrayFromLlm reads them
 * @param {Array<{number: number, bookName: string, uid: number, title: string}>} contents - The table the pick read
 * @param {number} pickLimit - From pickLimitOf, the limit the pick was asked for
 * @returns {{picks: Array<{number: number, bookName: string, uid: number, title: string, basis: string, why: string,
 *   needs: string, certain: boolean|null}>, unreadItemCount: number}}
 */
export function readPicks(items, contents, pickLimit) {
    const picks = [];
    let unreadItemCount = 0;
    for (const item of items) {
        const number = item?.number;
        if (!Number.isInteger(number) || number < 1 || number > contents.length) {
            unreadItemCount += 1;
            continue;
        }
        if (picks.some(pick => pick.number === number)) continue;
        picks.push({
            ...contents[number - 1],
            basis: textOf(item.basis).toLowerCase(),
            why: textOf(item.why),
            needs: textOf(item.needs),
            certain: typeof item.certain === 'boolean' ? item.certain : null,
        });
    }
    return { picks: picks.slice(0, pickLimit), unreadItemCount };
}
