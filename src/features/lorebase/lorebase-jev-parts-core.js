/**
 * The parts of LoreBase's Accurate and Fast [Jev] choice (InternalProject/Vectfox/plans/lorebase-accurate-and-fast.md): once
 * Jev has rated the entries, a second request shows it the best of them cut into their parts, up to twice the Lore
 * budget, and asks whether the next reply will use each part. The parts it rates 0.3 or more go in, best first, until
 * the first that would pass the Lore budget, each entry sending its own in their order; an entry whose every part is
 * chosen goes whole. The request is T61's word for word and the fill T66's (`balanceRequest` and `ranked_parts` in
 * tools/lorebase-benchmark/high-accuracy-variants/high_accuracy_runs_in_tab.js). The pick and the World Info scan's
 * delivery both cut an entry with entryParts, so a part's place names the same text in both. Pure: no SillyTavern, no
 * network.
 */
import { withoutDecoratorLines } from './lorebase-decorators-core.js';
import { pickedEntryOf, withinLoreBudget } from './lorebase-reply-core.js';
import { hasTemplateCode } from './lorebase-selection-core.js';
import { entryPassages } from './lorebase-splitter.js';

/** The parts Jev rates at this chance of being used or more go in (T61). */
export const JEV_PART_CUT = 0.3;
// The closing tag of a SillyTavern macro around text, such as {{/if}}, its flags before the slash. {{// a note}} is a
// comment on its own, and {{///}} closes one around text.
const MACRO_CLOSING_TAG = /\{\{[\s!?~#>]*\/(?!\/(?!\/))/;

/**
 * The most tokens of entries whose parts one reply asks Jev about: twice the Lore budget, 8,000 at its default, as T64 to
 * T67 measured.
 * @param {number} loreBudget - In tokens, from loreBudgetOf
 * @returns {number}
 */
export function partsReadLimit(loreBudget) {
    return 2 * loreBudget;
}

/**
 * The parts of a pick that goes in part: their places in the entry, from 0, in order, how many parts the entry has, and
 * the tokens of those that go in, by the splitter's count.
 * @typedef {{indexes: number[], count: number, tokens: number}} SentParts
 */

/**
 * An entry whose parts Jev reads.
 * @typedef {object} ReadEntry
 * @property {{bookName: string, uid: number, title: string, yes: number}} pick - The entry as Jev rated it
 * @property {boolean} isIgnoringWorldInfoBudget - Whether SillyTavern's Ignore budget is on for it
 * @property {Array<{text: string, passageIndex: number, tokens: number}>} parts - From entryParts
 */

const tokensOfParts = parts => parts.reduce((total, part) => total + part.tokens, 0);

/** Whether a text opens a macro with {{ that it does not close, as one written over several lines and cut inside does. */
function leavesMacroOpen(text) {
    let openCount = 0;
    for (const [braces] of text.matchAll(/\{\{|\}\}/g)) openCount = braces === '{{' ? openCount + 1 : Math.max(0, openCount - 1);
    return openCount > 0;
}

/** Whether cutting an entry breaks its code: template code, a macro around text, or a macro that a cut falls inside. */
const isBrokenByCutting = (content, passages) => hasTemplateCode(content) || MACRO_CLOSING_TAG.test(content)
    || passages.some(passage => leavesMacroOpen(passage.text));

/**
 * An entry's parts, as Jev rates them and the scan sends them: the splitter's cut of the text SillyTavern sends, without
 * the decorator lines that open it, and the wrapper tags around the whole entry, when it has them. An entry whose code
 * the cut would break is one part, so it goes whole or not at all: its code can open in one part and close in another,
 * and a part would then go in without the condition around it, with half a macro as plain text, or break the template of
 * the prompt message it lands in.
 * @param {{uid: number|string, comment?: string, content?: string}} entry
 * @returns {{frame: {open: string, close: string}|null, parts: ReadEntry['parts']}}
 */
function entryParts(entry) {
    const content = withoutDecoratorLines(entry.content);
    const { frame, passages } = entryPassages({ ...entry, content });
    if (passages.length > 1 && isBrokenByCutting(content, passages)) {
        return { frame: null, parts: [{ text: content.trim(), passageIndex: 0, tokens: tokensOfParts(passages) }] };
    }
    return { frame, parts: passages };
}

/**
 * The entries whose parts Jev reads: those it rated above its cut, best first, the best always, then each next while
 * they stay within partsReadLimit, stopping at the first that would pass it. One with no part, as an empty pair of
 * wrapper tags, has nothing to ask about.
 * @param {ReadEntry['pick'][]} ratedAboveCut - Best first
 * @param {Array<{bookName: string, entries: object[]}>} books - The books taking part
 * @param {number} loreBudget - In tokens, from loreBudgetOf
 * @returns {ReadEntry[]}
 */
export function entriesToRead(ratedAboveCut, books, loreBudget) {
    const entries = ratedAboveCut.map(pick => {
        const entry = pickedEntryOf(books, pick);
        return { pick, isIgnoringWorldInfoBudget: Boolean(entry.ignoreBudget), parts: entryParts(entry).parts };
    }).filter(({ parts }) => parts.length);
    return withinLoreBudget(entries, ({ parts }) => tokensOfParts(parts), partsReadLimit(loreBudget), { shouldStopAtFirstMisfit: true });
}

const partQuestionName = (entryIndex, partIndex) => `p${entryIndex + 1}_${partIndex + 1}`;

/**
 * Jev's second request: the rating's state with the entries read after it, each cut into its numbered parts, and one
 * question per part, named by its entry's number and its own.
 * @param {string} sceneState - The rating's state, from jevState
 * @param {ReadEntry[]} readEntries - From entriesToRead
 * @returns {{state: string, questions: Record<string, {type: string, instructions: string}>}}
 */
export function jevPartsRequest(sceneState, readEntries) {
    const entryTexts = readEntries.map(({ pick, parts }, entryIndex) => {
        const partTexts = parts.map((part, partIndex) => `[${entryIndex + 1}.${partIndex + 1}] ${part.text}`);
        return `Lorebook entry ${entryIndex + 1}, "${pick.title}", cut into numbered parts:\n\n${partTexts.join('\n\n')}`;
    });
    const questions = Object.fromEntries(readEntries.flatMap(({ pick, parts }, entryIndex) => parts.map((_, partIndex) => [
        partQuestionName(entryIndex, partIndex),
        {
            type: 'noul',
            instructions: `Will the next reply use part [${entryIndex + 1}.${partIndex + 1}] of the lorebook entry "${pick.title}": `
                + 'is it about the people, place or topic at hand?',
        },
    ])));
    return { state: [sceneState, ...entryTexts].join('\n\n'), questions };
}

/**
 * Jev's chance for each part of each entry it read, in the parts' order.
 * @param {Record<string, number>} yes - Its answer to jevPartsRequest: each question's chance of yes, by question name
 * @param {ReadEntry[]} readEntries - The entries that request showed
 * @returns {number[][]} One list per entry read
 * @throws {Error} When a part has no chance, which fails the pick as an answer that cannot be read does
 */
export function partChances(yes, readEntries) {
    return readEntries.map(({ pick, parts }, entryIndex) => parts.map((_, partIndex) => {
        const chance = yes?.[partQuestionName(entryIndex, partIndex)];
        if (!Number.isFinite(chance)) throw new Error(`Jev gave no rating for part ${partIndex + 1} of "${pick.title}"`);
        return chance;
    }));
}

/**
 * The picks the parts make: every part Jev rated JEV_PART_CUT or more, best first, a tie in the order the request showed
 * them; the best always, then each next while the lore stays within the Lore budget, stopping at the first that would
 * pass it (withinLoreBudget). A part that would make its entry as big as SillyTavern's whole World Info budget, which no
 * scan has room for, is passed over, unless SillyTavern's Ignore budget is on for the entry; an entry left with none by
 * that is oversized.
 * @param {ReadEntry[]} readEntries
 * @param {number[][]} chances - From partChances
 * @param {{loreBudget: number, worldInfoBudget: number}} budgets - In tokens; worldInfoBudget is SillyTavern's
 * @returns {Array<ReadEntry['pick'] & {isOversized: boolean, sentParts?: SentParts}>} One per entry, the entry of the best
 *   part first; sentParts absent on an entry that goes whole, every part of it chosen, and on an oversized one
 */
export function jevPartsFill(readEntries, chances, { loreBudget, worldInfoBudget }) {
    // The sort keeps equal chances in this order: the entry shown earlier first, then the part earlier in its entry.
    const chosen = readEntries
        .flatMap((entry, entryIndex) => entry.parts.map((part, partIndex) => ({ entry, part, chance: chances[entryIndex][partIndex] })))
        .filter(({ chance }) => chance >= JEV_PART_CUT)
        .sort((a, b) => b.chance - a.chance);
    const fittingTokens = new Map();
    const fitting = chosen.filter(({ entry, part }) => {
        const tokens = (fittingTokens.get(entry) ?? 0) + part.tokens;
        if (!entry.isIgnoringWorldInfoBudget && tokens >= worldInfoBudget) return false;
        fittingTokens.set(entry, tokens);
        return true;
    });
    const sentIndexes = new Map();
    for (const { entry, part } of withinLoreBudget(fitting, ({ part }) => part.tokens, loreBudget, { shouldStopAtFirstMisfit: true })) {
        sentIndexes.set(entry, [...(sentIndexes.get(entry) ?? []), part.passageIndex]);
    }
    const entriesBestFirst = [...new Set(chosen.map(({ entry }) => entry))];
    return entriesBestFirst.filter(entry => sentIndexes.has(entry) || !fittingTokens.has(entry)).map((entry) => {
        const { pick, parts } = entry;
        const indexes = (sentIndexes.get(entry) ?? []).sort((a, b) => a - b);
        const isInPart = indexes.length > 0 && indexes.length < parts.length;
        const sentParts = isInPart ? { indexes, count: parts.length, tokens: tokensOfParts(indexes.map(index => parts[index])) } : null;
        return { ...pick, isOversized: !indexes.length, ...(sentParts ? { sentParts } : {}) };
    });
}

/**
 * The text a pick in part sends of its entry: its parts, a blank line between them, inside the entry's own wrapper tags
 * when it has them.
 * @param {{uid: number|string, content?: string}} entry - As the pick read it, or as a World Info scan loaded it
 * @param {SentParts} sentParts
 * @returns {{text: string, hasFrame: boolean}|null} null when the entry does not cut into the number of parts the pick
 *   read, as when another extension changed it since, or put template code around it: a part's place would then name
 *   other text
 */
export function textOfSentParts(entry, { indexes, count }) {
    const { frame, parts } = entryParts(entry);
    if (parts.length !== count) return null;
    const text = indexes.map(index => parts[index].text).join('\n\n');
    return { text: frame ? `${frame.open}\n${text}\n${frame.close}` : text, hasFrame: Boolean(frame) };
}
