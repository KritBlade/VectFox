// SillyTavern's World Info scan as LoreBase's delivery meets it, for the tests: the loops of its checkWorldInfo
// (world-info.js, 1.15.0 to 1.20.1). The lists are sorted by Order and joined by the Insertion Strategy, the chat's and
// the persona's first, and copied. Each loop activates the entries its filters let past that are constant or whose key is
// in the text scanned, which recursion adds the activated entries' texts to, less those that prevent it. It pays for them
// from the World Info budget, here a word a token, until one does not fit, after which only entries on Ignore budget go
// in; past the first loop, SillyTavern counts of the entries before it only those that may wake others. The loop's end is
// told, and the scan goes on with what its listeners left there: another loop while recursion woke one, or an entry's
// Delay until recursion level is still closed, up to Max Recursion Steps. A scan its listeners keep going for ever, which
// would hang SillyTavern's page, throws here. The prompt holds what went in by Order, one place for all, a later one of
// the same Order above an earlier.

// Far past the loops of any scan a test runs.
const MOST_LOOPS = 50;
const byOrder = (a, b) => b.order - a.order;
const wordCount = text => text.split(/\s+/u).filter(Boolean).length;
const keyOf = entry => `${entry.world}.${entry.uid}`;

/** SillyTavern's scan_state: what a loop of the scan is. */
export const SCAN_STATES = Object.freeze({ NONE: 0, INITIAL: 1, RECURSION: 2, MIN_ACTIVATIONS: 3 });

/** What an entry stands for once the scan judged it, its macros replaced as SillyTavern replaces them. */
export const replaceMacros = text => text.replaceAll('{{user}}', 'Wren');

/**
 * The entries of a loaded scan in the order SillyTavern judges them, each a copy.
 * @param {{globalLore?: object[], characterLore?: object[], chatLore?: object[], personaLore?: object[]}} loaded
 * @param {'evenly'|'character_first'|'global_first'} [strategy]
 * @returns {object[]}
 */
export function sortedForScan({ globalLore = [], characterLore = [], chatLore = [], personaLore = [] }, strategy = 'evenly') {
    const rest = {
        evenly: () => [...globalLore, ...characterLore].sort(byOrder),
        character_first: () => [...characterLore.sort(byOrder), ...globalLore.sort(byOrder)],
        global_first: () => [...globalLore.sort(byOrder), ...characterLore.sort(byOrder)],
    }[strategy]();
    return structuredClone([...chatLore.sort(byOrder), ...personaLore.sort(byOrder), ...rest]);
}

/**
 * A whole scan, and the prompt built from it.
 * @param {object} loaded - WORLDINFO_ENTRIES_LOADED's data, as the listeners left it
 * @param {(scanDone: object) => void} atLoopEnd - Told each loop's end, WORLDINFO_SCAN_DONE's data
 * @param {{budget?: number, strategy?: string, chatText?: string, loopLimit?: number, passesFilters?: (entry: object) =>
 *   boolean}} [scan] - loopLimit: Max Recursion Steps, 0 for no limit
 * @returns {{entries: Map<string, object>, prompt: string[], loops: string[][]}} What the scan activated, its own map;
 *   the texts of the prompt from top to bottom; and the scan keys of the entries each loop looked at
 */
export function runScan(loaded, atLoopEnd, { budget = Infinity, strategy = 'evenly', chatText = '', loopLimit = 0, passesFilters = () => true } = {}) {
    const sortedEntries = sortedForScan(loaded, strategy);
    const levels = [...new Set(sortedEntries.map(entry => Number(entry.delayUntilRecursion ?? 0)).filter(Boolean))].sort((a, b) => a - b);
    const entries = new Map();
    const loops = [];
    let openLevel = levels.shift() ?? 0;
    let recursedText = '';
    let countedText = '';
    let isOverflowed = false;
    let state = SCAN_STATES.INITIAL;
    while (state !== SCAN_STATES.NONE && !(loopLimit && loopLimit <= loops.length)) {
        if (loops.length === MOST_LOOPS) throw new Error(`The scan never ends: its listeners still ask for a loop after ${MOST_LOOPS}.`);
        const isRecursion = state === SCAN_STATES.RECURSION;
        const textScanned = `${chatText} ${recursedText}`;
        const isDelayed = entry => Boolean(entry.delayUntilRecursion) && (!isRecursion || Number(entry.delayUntilRecursion) > openLevel);
        loops.push(sortedEntries.map(keyOf));
        const all = sortedEntries.filter(entry => !entries.has(keyOf(entry)) && passesFilters(entry) && !isDelayed(entry)
            && !(isRecursion && entry.excludeRecursion) && (entry.constant || (entry.key ?? []).some(key => textScanned.includes(key))));
        let text = '';
        for (const entry of all) {
            if (isOverflowed && !entry.ignoreBudget) continue;
            entry.content = replaceMacros(entry.content);
            text += `${entry.content}\n`;
            if (!entry.ignoreBudget && wordCount(countedText) + wordCount(text) >= budget) isOverflowed = true;
            else entries.set(keyOf(entry), entry);
        }
        const wakingText = all.filter(entry => !entry.preventRecursion).map(entry => entry.content).join('\n');
        let next = wakingText && !isOverflowed ? SCAN_STATES.RECURSION : SCAN_STATES.NONE;
        if (next === SCAN_STATES.NONE && levels.length) {
            next = SCAN_STATES.RECURSION;
            openLevel = levels.shift();
        }
        if (next !== SCAN_STATES.NONE) {
            recursedText += ` ${wakingText}`;
            countedText = `${wakingText}\n${countedText}`;
        }
        const scanDone = {
            state: { current: state, next, loopCount: loops.length }, new: { all, successful: [...all] }, activated: { entries, text: countedText },
            sortedEntries, budget: { current: budget, overflowed: isOverflowed },
        };
        atLoopEnd(scanDone);
        state = scanDone.state.next;
        countedText = scanDone.activated.text;
        isOverflowed = scanDone.budget.overflowed;
    }
    const prompt = [];
    for (const entry of [...entries.values()].sort(byOrder)) prompt.unshift(entry.content);
    return { entries, prompt, loops };
}
