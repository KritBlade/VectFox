/**
 * LoreBase's delivery through SillyTavern's World Info scan, the pure rules (src/features/lorebase/
 * lorebase-delivery-core.js, plan §5.7 and D14 of InternalProject/Vectfox/plans/executed/lorebook-semantic-overhaul-passage-
 * index.md): the picks a scan sends, each whole or, on Accurate and Fast [Jev], the parts it chose, unless its entry has
 * changed since; and how a scan is armed: the keys of every entry LoreBase decides blanked in the scan's copy, never in
 * SillyTavern's cached book, and each pick an entry sent without keys, in a <VectLorebook> block of its own. Then the picks
 * through a scan, run as SillyTavern runs it (world-info-scan.js): they wait until none of SillyTavern's own entries is
 * left to judge, recursion's included, get a loop of their own, most needed first, and are settled at its end. So a full
 * World Info budget cuts the least needed picks, never an entry of SillyTavern's own, and never the most needed pick the
 * filters let past; each pick stands where its own Order puts it; what the scan did with each is known; and what a reply
 * says of those cut.
 */
import { describe, expect, it } from 'vitest';
import {
    addedBooksToLoad, armScan, chatLoreEntriesOf, cutPicksMessage, givePicksTheirTurn, isLoopOfPicksScan, pickOutcomeIn, scanDeliveries, scanKey,
    settlePicksScan, unsettledPicksScan,
} from '../src/features/lorebase/lorebase-delivery-core.js';
import { SCAN_STATES, replaceMacros, runScan, sortedForScan } from './world-info-scan.js';

const sentPick = (uid, extra = {}) => ({ bookName: 'Harbor Atlas', uid, title: `entry ${uid}`, hasFrame: false, ...extra });

// The books added to the chat through LoreBase's Add to this chat (L1 of InternalProject/Vectfox/plans/entity-lore.md).
describe('addedBooksToLoad', () => {
    const loaded = () => ({
        globalLore: [{ uid: 0, world: 'Harbor Atlas' }],
        characterLore: [{ uid: 7, world: 'Keeper Notes' }],
        chatLore: [{ uid: 3, world: 'Voyage Log' }],
        personaLore: [],
    });

    it('keeps the added books the scan lacks, each once, in the order they were added', () => {
        expect(addedBooksToLoad(['Tide Tables', 'Coral Index', 'Tide Tables'], loaded())).toEqual(['Tide Tables', 'Coral Index']);
    });

    it("leaves out a book any list of SillyTavern's loaded already, so it is scanned once, as SillyTavern's", () => {
        expect(addedBooksToLoad(['Harbor Atlas', 'Keeper Notes', 'Voyage Log', 'Tide Tables'], loaded())).toEqual(['Tide Tables']);
        expect(addedBooksToLoad([], loaded())).toEqual([]);
    });
});

describe('chatLoreEntriesOf', () => {
    it("copies each entry as SillyTavern's chat lore holds it, its uid first and the book as its world, the book left as it was", () => {
        const book = { entries: { 4: { uid: 4, key: ['reef'], content: 'The reef breaks at low tide.' }, 9: { uid: 9, key: [], content: 'Coral grows slowly.' } } };
        const entries = chatLoreEntriesOf('Coral Index', book);
        expect(entries).toEqual([
            { uid: 4, world: 'Coral Index', key: ['reef'], content: 'The reef breaks at low tide.' },
            { uid: 9, world: 'Coral Index', key: [], content: 'Coral grows slowly.' },
        ]);
        expect(Object.keys(entries[0])).toEqual(['uid', 'world', 'key', 'content']);
        entries[0].key = [];
        expect(book.entries[4]).toEqual({ uid: 4, key: ['reef'], content: 'The reef breaks at low tide.' });
    });

    it('gives nothing for a book with no entries, or none at all', () => {
        expect(chatLoreEntriesOf('Coral Index', { entries: {} })).toEqual([]);
        expect(chatLoreEntriesOf('Coral Index', null)).toEqual([]);
    });
});

describe('scanKey', () => {
    it("names an entry as SillyTavern's scan does: its book, a dot, its uid", () => {
        expect(scanKey('Harbor Atlas', 3)).toBe('Harbor Atlas.3');
        expect(scanKey('Harbor Atlas', '3')).toBe('Harbor Atlas.3');
    });
});

describe('scanDeliveries', () => {
    it('keys each pick by its scan key, most needed first, with its title and whether its entry has wrapper tags', () => {
        const deliveries = scanDeliveries([sentPick(2), sentPick(0, { hasFrame: true })]);
        expect([...deliveries.keys()]).toEqual(['Harbor Atlas.2', 'Harbor Atlas.0']);
        expect(deliveries.get('Harbor Atlas.0')).toEqual({ title: 'entry 0', hasFrame: true, jevChance: null, sentParts: null });
    });

    it("keeps Jev's chance of yes on a pick of a Jev choice, for the reply lore list, and the parts it chose", () => {
        const sentParts = { indexes: [1], count: 3, tokens: 40 };
        const deliveries = scanDeliveries([sentPick(5, { jevChance: 0.7 }), sentPick(6, { jevChance: 0.4, sentParts })]);
        expect([...deliveries.values()].map(delivery => [delivery.jevChance, delivery.sentParts])).toEqual([[0.7, null], [0.4, sentParts]]);
    });

    it('sends nothing when nothing was picked', () => {
        expect(scanDeliveries([]).size).toBe(0);
    });
});

describe('armScan', () => {
    const harborKeys = ['lighthouse'];
    const loadedScan = () => ({
        globalLore: [
            { uid: 0, world: 'Harbor Atlas', key: harborKeys, keysecondary: ['night'], content: 'The lamp burns all night.', position: 4, order: 300, depth: 2, group: 'lights', probability: 80, useProbability: true },
            { uid: 1, world: 'Harbor Atlas', key: ['tide'], content: 'The tide turns at noon.' },
            { uid: 2, world: 'Harbor Atlas', key: ['bell'], content: 'Not selected.' },
            { uid: 5, world: 'Harbor Atlas', key: ['fog'], content: 'Always sent.', constant: true },
            { uid: 6, world: 'Harbor Atlas', key: ['gull'], content: 'Timed.', cooldown: 3 },
        ],
        characterLore: [{ uid: 7, world: 'Keeper Notes', key: ['oil'], content: '@@if lamp_lit\nOil lasts a week.' }],
        chatLore: [{ uid: 0, world: 'Voyage Log', key: ['lighthouse'], content: 'Not taking part here.' }],
        personaLore: [],
    });
    const selections = { 'Harbor Atlas': new Set(['0', '1', '5', '6']), 'Keeper Notes': new Set(['7']) };
    const takingPartUidsOf = bookName => selections[bookName] ?? null;
    const whole = title => ({ title, hasFrame: false });
    /** A loaded scan armed with these picks, most needed first, and the picks it holds. */
    const armed = (deliveries, loaded = loadedScan(), { listReadLast = 'globalLore', loopLimit = Infinity } = {}) => ({
        loaded, picks: armScan(loaded, { takingPartUidsOf, deliveries: deliveries && new Map(deliveries), listReadLast, loopLimit }),
    });
    const uidsOf = list => list.map(entry => entry.uid);

    it('blanks the keys of every entry LoreBase decides, in every list, and no other', () => {
        const { loaded } = armed(null);
        const keysOf = list => list.map(entry => entry.key);
        expect(keysOf(loaded.globalLore)).toEqual([[], [], ['bell'], ['fog'], ['gull']]);
        expect(keysOf(loaded.characterLore)).toEqual([[]]);
        expect(keysOf(loaded.chatLore)).toEqual([['lighthouse']]);
    });

    it("gives a blanked entry a new key list, leaving the list SillyTavern's cached book shares with it", () => {
        const { loaded } = armed(null);
        expect(loaded.globalLore[0].key).toEqual([]);
        expect(harborKeys).toEqual(['lighthouse']);
    });

    it('makes a pick an entry sent without keys, whole in a VectLorebook block of its own, its place in the prompt kept', () => {
        const { loaded, picks } = armed([['Harbor Atlas.0', whole('Lantern Room')]]);
        const entry = loaded.globalLore.at(-1);
        expect(entry).toEqual({
            uid: 0, world: 'Harbor Atlas', key: [], keysecondary: ['night'], constant: false, delayUntilRecursion: false, excludeRecursion: false,
            content: '<VectLorebook>\n<Lantern_Room>\nThe lamp burns all night.\n</Lantern_Room>\n</VectLorebook>',
            position: 4, order: expect.any(Number), depth: 2, group: '', probability: 80, useProbability: false,
        });
        expect([...picks]).toEqual([['Harbor Atlas.0', {
            bookName: 'Harbor Atlas', uid: 0, title: 'Lantern Room', jevChance: null, sentParts: null, order: 300, scanOrder: entry.order,
        }]]);
    });

    describe('with a pick in part, on Accurate and Fast [Jev]', () => {
        const lanternRoom = '[Lamp]\nThe lamp burns all night.\n[Glass]\nIts glass is cut in Vell.\n[Stairs]\nThe stairs creak.';
        const lampAndStairs = { indexes: [0, 2], count: 3, tokens: 20 };
        /** The block sent of the Lantern Room, its entry's text as the scan loaded it, and the pick. */
        const sentWith = (content, sentParts = lampAndStairs, hasFrame = false) => {
            const loaded = loadedScan();
            loaded.globalLore[0].content = content;
            const { picks } = armed([['Harbor Atlas.0', { title: 'Lantern Room', hasFrame, sentParts }]], loaded);
            return { block: loaded.globalLore.at(-1).content, pick: picks.get('Harbor Atlas.0') };
        };
        const blockOf = (tag, text) => `<VectLorebook>\n<${tag}>\n${text}\n</${tag}>\n</VectLorebook>`;
        const chosenText = '[Lamp]\nThe lamp burns all night.\n\n[Stairs]\nThe stairs creak.';

        it('sends the parts it chose, in their order, inside the tag named by its title, and keeps which they are', () => {
            const { block, pick } = sentWith(lanternRoom);
            expect(block).toBe(blockOf('Lantern_Room', chosenText));
            expect(pick.sentParts).toEqual(lampAndStairs);
        });

        it("sends them inside the entry's own wrapper tags when it has them, with no tag of LoreBase's around those", () => {
            expect(sentWith(`<lantern_room>\n${lanternRoom}\n</lantern_room>`, lampAndStairs, true).block).toBe(blockOf('lantern_room', chosenText));
        });

        it('sends none of the decorator lines that open the entry, whose parts are counted without them', () => {
            const { block, pick } = sentWith(`@@if lamp_lit\n${lanternRoom}`);
            expect([block, pick.sentParts]).toEqual([blockOf('Lantern_Room', chosenText), lampAndStairs]);
        });

        it('sends the entry whole, told as whole, once it no longer cuts into as many parts as Jev read', () => {
            const withBell = `${lanternRoom}\n[Bell]\nThe bell rings in fog.`;
            const { block, pick } = sentWith(withBell);
            expect([block, pick.sentParts]).toEqual([blockOf('Lantern_Room', withBell), null]);
            expect(sentWith('The room is gone.')).toEqual({ block: blockOf('Lantern_Room', 'The room is gone.'), pick: expect.objectContaining({ sentParts: null }) });
        });

        it('sends the parts of the entry as it is now while it still cuts into as many, as when a template filled in a name', () => {
            expect(sentWith(lanternRoom.replace('The stairs', "Orrin's stairs")).block).toBe(blockOf('Lantern_Room', chosenText.replace('The stairs', "Orrin's stairs")));
        });
    });

    it('keeps a pick waiting for its turn, neither keyed nor constant, and makes it constant at once for a scan of one loop', () => {
        const pickAt = loopLimit => armed([['Harbor Atlas.0', whole('Lantern Room')]], loadedScan(), { loopLimit }).loaded.globalLore.at(-1);
        expect([Infinity, 2, 1].map(loopLimit => pickAt(loopLimit).constant)).toEqual([false, false, true]);
        expect(pickAt(1).key).toEqual([]);
    });

    it("keeps Jev's chance of yes and each entry's own Order, SillyTavern's 100 when it holds none", () => {
        const { picks } = armed([['Keeper Notes.7', { ...whole("Oil's Store"), jevChance: 0.9 }], ['Harbor Atlas.0', whole('Lantern Room')]]);
        expect([...picks.values()].map(pick => [pick.title, pick.jevChance, pick.order])).toEqual([["Oil's Store", 0.9, 100], ['Lantern Room', null, 300]]);
    });

    it.each(['globalLore', 'characterLore'])("moves the picks of every list to the end of the one read last (%s), most needed first, SillyTavern's own left in place", (listReadLast) => {
        const { loaded } = armed([['Keeper Notes.7', whole("Oil's Store")], ['Harbor Atlas.1', whole('Tide Tables')], ['Harbor Atlas.0', whole('Lantern Room')]], loadedScan(), { listReadLast });
        const left = { globalLore: [2, 5, 6], characterLore: [] };
        expect(uidsOf(loaded.globalLore)).toEqual(listReadLast === 'globalLore' ? [...left.globalLore, 7, 1, 0] : left.globalLore);
        expect(uidsOf(loaded.characterLore)).toEqual(listReadLast === 'characterLore' ? [7, 1, 0] : left.characterLore);
        expect(uidsOf(loaded.chatLore)).toEqual([0]);
        const orders = loaded[listReadLast].slice(-3).map(entry => entry.order);
        expect(orders).toEqual([...orders].sort((a, b) => b - a));
        expect(orders[0]).toBeLessThan(-9999);
    });

    it('sends a pick less its opening decorator lines, and one in its own wrapper tags as it is', () => {
        const loaded = loadedScan();
        loaded.globalLore[0].content = '<lamp>\nThe lamp burns.\n</lamp>';
        armed([['Keeper Notes.7', whole("Oil's Store")], ['Harbor Atlas.0', { title: 'Lantern Room', hasFrame: true }]], loaded);
        expect(loaded.globalLore.slice(-2).map(entry => entry.content)).toEqual([
            '<VectLorebook>\n<Oils_Store>\nOil lasts a week.\n</Oils_Store>\n</VectLorebook>',
            '<VectLorebook>\n<lamp>\nThe lamp burns.\n</lamp>\n</VectLorebook>',
        ]);
    });

    it("names a pick's tag by the words of its title, so it closes as it opens", () => {
        const tagOf = title => armed([['Harbor Atlas.1', whole(title)]]).loaded.globalLore.at(-1).content.split('\n').slice(1, -1);
        expect(tagOf('═══════[Tide Tables]═══════')).toEqual(['<Tide_Tables>', 'The tide turns at noon.', '</Tide_Tables>']);
        expect(tagOf('3 Bells')).toEqual(['<entry_3_Bells>', 'The tide turns at noon.', '</entry_3_Bells>']);
        expect(tagOf('[☰]')).toEqual(['<entry_1>', 'The tide turns at noon.', '</entry_1>']);
        expect(tagOf('Wren’s Map')).toEqual(['<Wrens_Map>', 'The tide turns at noon.', '</Wrens_Map>']);
    });

    it('clears Delay until recursion on every entry LoreBase decides, as LoreBase wakes it and no recursion does, and on no other', () => {
        const loaded = loadedScan();
        for (const entry of loaded.globalLore) entry.delayUntilRecursion = 2;
        armed(null, loaded);
        expect(loaded.globalLore.map(entry => [entry.uid, entry.delayUntilRecursion])).toEqual([[0, false], [1, false], [2, 2], [5, 2], [6, 2]]);
    });

    it('sends no pick the scan does not hold, or no longer leaves to LoreBase, and leaves the latter its keys', () => {
        const { loaded, picks } = armed([['Harbor Atlas.9', whole('Lost')], ['Harbor Atlas.5', whole('Fog')], ['Voyage Log.0', whole('Log')]]);
        expect(picks.size).toBe(0);
        expect(uidsOf(loaded.globalLore)).toEqual([0, 1, 2, 5, 6]);
        expect(loaded.globalLore[3].key).toEqual(['fog']);
        expect(loaded.chatLore[0].key).toEqual(['lighthouse']);
    });

    it('leaves SillyTavern a selected entry an @@activate or @@dont_activate line opens: its keys kept, never sent', () => {
        const loaded = {
            globalLore: [
                { uid: 0, world: 'Harbor Atlas', key: ['lamp'], content: '@@activate\nThe lamp burns all night.' },
                { uid: 1, world: 'Harbor Atlas', key: ['tide'], content: '@@if wren_is_here\n@@dont_activate\nThe tide turns at noon.' },
                { uid: 2, world: 'Harbor Atlas', key: ['bell'], content: 'The bell rings at dusk.' },
            ],
        };
        const deliveries = new Map([['Harbor Atlas.0', whole('Lamp')], ['Harbor Atlas.1', whole('Tide')], ['Harbor Atlas.2', whole('Bell')]]);
        const picks = armScan(loaded, { takingPartUidsOf: () => new Set(['0', '1', '2']), deliveries, listReadLast: 'globalLore', loopLimit: 1 });
        expect([...picks.keys()]).toEqual(['Harbor Atlas.2']);
        expect(loaded.globalLore.map(entry => [entry.key, entry.constant])).toEqual([[['lamp'], undefined], [['tide'], undefined], [[], true]]);
    });
});

describe("a reply's picks through SillyTavern's scan", () => {
    // Texts of a word each are short of a block's tags, so sizes are in words: a pick is its words and the 4 words of its tags.
    const words = (word, count) => Array(count).fill(word).join(' ');
    const own = (uid, word, count, settings = {}) => ({ uid, world: 'Harbor Atlas', key: ['x'], constant: true, order: 100, content: words(word, count), ...settings });
    const picked = (uid, word, count, settings = {}) => ({ uid, world: 'Harbor Atlas', key: ['x'], order: 100, content: words(word, count), ...settings });
    const pickWords = 4;
    /** The picks of Harbor Atlas a loaded scan takes, most needed first, before its first loop. */
    const armedPicks = (loaded, neededUids, { listReadLast = 'globalLore', loopLimit = Infinity } = {}) => unsettledPicksScan(armScan(loaded, {
        takingPartUidsOf: () => new Set(neededUids.map(String)), deliveries: scanDeliveries(neededUids.map(uid => sentPick(uid))), listReadLast, loopLimit,
    }), loopLimit);
    /**
     * A reply's scan, armed, its picks given their turn and settled.
     * @param {object} lists - The scan's lists
     * @param {number[]} neededUids - The picks of Harbor Atlas, most needed first
     * @param {object} [scan] - For runScan; and atLoopEnd, another extension's listener at each loop's end
     */
    const scanWith = (lists, neededUids, { atLoopEnd = () => {}, ...scan } = {}) => {
        const loaded = { globalLore: [], characterLore: [], chatLore: [], personaLore: [], ...lists };
        const listReadLast = scan.strategy === 'character_first' ? 'globalLore' : 'characterLore';
        const picksScan = armedPicks(loaded, neededUids, { listReadLast, loopLimit: scan.loopLimit || Infinity });
        let isSettled = false;
        const { entries, prompt, loops } = runScan(loaded, (scanDone) => {
            expect(isLoopOfPicksScan(picksScan, scanDone)).toBe(true);
            if (picksScan.isPicksTurn && !isSettled) {
                isSettled = true;
                settlePicksScan(picksScan, scanDone, replaceMacros);
            }
            atLoopEnd(scanDone);
            if (!isSettled) givePicksTheirTurn(picksScan, scanDone, SCAN_STATES);
        }, scan);
        return {
            picksScan, entries, prompt, loops,
            uidsIn: [...entries.values()].map(entry => entry.uid).sort((a, b) => a - b),
            // Each text of the prompt by its own word, a pick's less its tags.
            wordsInPrompt: prompt.map(text => text.split('\n').find(line => !line.startsWith('<')).split(' ')[0]),
            outcomes: neededUids.map(uid => pickOutcomeIn(picksScan, { bookName: 'Harbor Atlas', uid })),
        };
    };

    describe.each(['evenly', 'character_first', 'global_first'])('with the Insertion Strategy %s', (strategy) => {
        it("pays SillyTavern's own entries first, wherever they load and whatever the picks' Order, then the picks, most needed first", () => {
            const { uidsIn, outcomes } = scanWith({
                chatLore: [picked(10, 'chat', 30, { order: 900 })],
                personaLore: [own(1, 'persona', 30)],
                characterLore: [picked(11, 'keeper', 30, { order: 800 }), own(2, 'character', 30)],
                globalLore: [picked(12, 'harbor', 30, { order: 700 }), own(3, 'global', 30, { order: 5 })],
            }, [12, 10, 11], { strategy, budget: 90 + 2 * (30 + pickWords) + 1 });
            expect(uidsIn).toEqual([1, 2, 3, 10, 12]);
            expect(outcomes).toEqual(['in_prompt', 'in_prompt', 'cut']);
        });

        it("pays for SillyTavern's own entries that hold no Order first too, in a scan of one loop", () => {
            const { uidsIn, outcomes } = scanWith({
                characterLore: [own(1, 'character', 20, { order: undefined }), picked(10, 'a', 10), own(2, 'keeper', 20, { order: undefined })],
                globalLore: [own(3, 'global', 20), picked(11, 'b', 10), own(4, 'harbor', 20, { order: undefined })],
            }, [10, 11], { strategy, budget: 81, loopLimit: 1 });
            expect(uidsIn).toEqual([1, 2, 3, 4, 10]);
            expect(outcomes).toEqual(['in_prompt', 'cut']);
        });
    });

    it('cuts the least needed picks alone, each by itself, so one that does not fit takes no other with it', () => {
        const { uidsIn, outcomes } = scanWith({ globalLore: [own(1, 'own', 50), picked(10, 'a', 10), picked(11, 'b', 10), picked(12, 'c', 10)] }, [11, 12, 10], { budget: 80 });
        expect(uidsIn).toEqual([1, 11, 12]);
        expect(outcomes).toEqual(['in_prompt', 'in_prompt', 'cut']);
    });

    it('sends the most needed pick whatever is left of the budget, its macros replaced, and no other past it', () => {
        const { uidsIn, outcomes, entries } = scanWith({
            globalLore: [own(1, 'own', 50), own(2, 'over', 50), picked(10, '{{user}}', 40), picked(11, 'b', 2)],
        }, [10, 11], { budget: 60 });
        expect(uidsIn).toEqual([1, 10]);
        expect(outcomes).toEqual(['in_prompt', 'cut']);
        expect(entries.get('Harbor Atlas.10').content).toContain('Wren Wren');
        expect(entries.get('Harbor Atlas.10').content).not.toContain('{{user}}');
    });

    it('gives that place to the next pick when the most needed one is kept out by its own filters', () => {
        const { uidsIn, outcomes } = scanWith({ globalLore: [own(1, 'own', 70), picked(10, 'a', 5, { triggers: ['swipe'] }), picked(11, 'b', 5), picked(12, 'c', 5)] }, [10, 11, 12], {
            budget: 60, passesFilters: entry => !entry.triggers,
        });
        expect(uidsIn).toEqual([11]);
        expect(outcomes).toEqual(['filtered', 'in_prompt', 'cut']);
    });

    it('leaves a pick on Ignore budget to it, past a full budget too, with the most needed one', () => {
        const { uidsIn, outcomes } = scanWith({ globalLore: [own(1, 'own', 70), picked(10, 'a', 5), picked(11, 'b', 5), picked(12, 'c', 5, { ignoreBudget: true })] }, [10, 11, 12], { budget: 60 });
        expect(uidsIn).toEqual([10, 12]);
        expect(outcomes).toEqual(['in_prompt', 'cut', 'in_prompt']);
    });

    it("puts each pick where its entry's own Order puts it, the most needed above the others of its Order and SillyTavern's own", () => {
        const { wordsInPrompt, entries } = scanWith({
            globalLore: [own(1, 'low', 3, { order: 10 }), own(2, 'same', 3), own(3, 'high', 3, { order: 200 }), picked(10, 'second', 3), picked(11, 'first', 3), picked(12, 'deep', 3, { order: 150 })],
        }, [11, 10, 12]);
        expect(wordsInPrompt).toEqual(['low', 'first', 'second', 'same', 'deep', 'high']);
        expect([10, 11, 12].map(uid => [entries.get(`Harbor Atlas.${uid}`).order, entries.get(`Harbor Atlas.${uid}`).constant])).toEqual([[100, false], [100, false], [150, false]]);
    });

    it('says the filters kept out a pick the scan never reached, over budget or not, and says nothing before its picks were judged', () => {
        const passesFilters = entry => entry.uid !== 10;
        const lists = { globalLore: [picked(10, 'a', 5), picked(11, 'b', 5)] };
        expect(scanWith(structuredClone(lists), [10, 11], { passesFilters }).outcomes).toEqual(['filtered', 'in_prompt']);
        expect(scanWith(structuredClone(lists), [10], { passesFilters, budget: 1 }).outcomes).toEqual(['filtered']);
        const unsettled = armedPicks(structuredClone(lists), [10]);
        expect([10, 11].map(uid => pickOutcomeIn(unsettled, { bookName: 'Harbor Atlas', uid }))).toEqual([null, 'removed']);
    });

    it("blames neither the budget nor the filters for a pick another extension took out of what the scan activated: 'removed', one kept past the budget too", () => {
        const { picksScan, entries } = scanWith({ globalLore: [own(1, 'own', 70), picked(10, 'a', 5), picked(11, 'b', 5)] }, [10, 11], { budget: 60 });
        entries.delete('Harbor Atlas.10');
        expect([10, 11].map(uid => pickOutcomeIn(picksScan, { bookName: 'Harbor Atlas', uid }))).toEqual(['removed', 'cut']);
    });

    it('leaves out the most needed pick when another extension took it out of a loop with room before VectFox read it', () => {
        const picksScan = armedPicks({ globalLore: [picked(10, 'a', 5)] }, [10]);
        const entries = new Map();
        settlePicksScan(picksScan, { sortedEntries: [], new: { all: [picked(10, 'a', 5)] }, activated: { entries }, budget: { overflowed: false } }, replaceMacros);
        expect(entries.size).toBe(0);
        expect(pickOutcomeIn(picksScan, { bookName: 'Harbor Atlas', uid: 10 })).toBe('removed');
    });

    it('settles a pick another extension activated itself in the loop that judges the picks, in its own place, as the scan holds that one', () => {
        const picksScan = armedPicks({ globalLore: [picked(10, 'a', 5)] }, [10], { loopLimit: 1 });
        const forced = picked(10, 'forced', 5, { order: 40 });
        const entries = new Map([['Harbor Atlas.10', forced]]);
        settlePicksScan(picksScan, { sortedEntries: [], new: { all: [forced] }, activated: { entries }, budget: { overflowed: false } }, replaceMacros);
        expect(entries.get('Harbor Atlas.10')).toBe(forced);
        expect(forced.order).toBe(100);
        expect(pickOutcomeIn(picksScan, { bookName: 'Harbor Atlas', uid: 10 })).toBe('in_prompt');
    });

    it("tells the loops of the scan that took the picks from any other scan's of the same books, its later ones by its list of entries", () => {
        const lists = { globalLore: [own(1, 'own', 5), picked(10, 'a', 5)], characterLore: [], chatLore: [], personaLore: [] };
        const [taking, armedOnly, untouched] = [structuredClone(lists), structuredClone(lists), structuredClone(lists)];
        const picksScan = armedPicks(taking, [10]);
        armScan(armedOnly, { takingPartUidsOf: () => new Set(['10']), deliveries: null, listReadLast: 'globalLore', loopLimit: Infinity });
        const isIts = sortedEntries => isLoopOfPicksScan(picksScan, { sortedEntries });
        const itsEntries = sortedForScan(taking);
        const others = [sortedForScan(armedOnly), sortedForScan(untouched), [{ world: 'Tide Tables', uid: 1 }]];
        expect(others.map(isIts)).toEqual([false, false, false]);
        expect(isIts(itsEntries)).toBe(true);
        // Once known, by the list itself: its picks taken out of it, or their Orders in another list, change nothing.
        expect(isIts(structuredClone(itsEntries))).toBe(false);
        itsEntries.pop();
        expect([isIts(itsEntries), ...others.map(isIts)]).toEqual([true, false, false, false]);
    });

    describe("once SillyTavern has none of its own entries left to judge, recursion's included", () => {
        // An entry the chat fires by its key, or that another entry's text wakes.
        const woken = (uid, key, word, count, settings = {}) => own(uid, word, count, { key: [key], constant: false, ...settings });
        const uidsOf = keys => keys.map(key => Number(key.split('.').pop()));

        it('pays for the entries recursion wakes, one after the other, before any pick', () => {
            const { uidsIn, outcomes, loops } = scanWith({
                globalLore: [
                    woken(1, 'harbor', 'bell', 20), woken(2, 'bell', 'tide', 20), woken(3, 'tide', 'reef', 20),
                    picked(10, 'a', 10), picked(11, 'b', 10),
                ],
            }, [10, 11], { chatText: 'the harbor', budget: 60 + 10 + pickWords + 1 });
            expect(uidsIn).toEqual([1, 2, 3, 10]);
            expect(outcomes).toEqual(['in_prompt', 'cut']);
            // Loops 1 to 4 are SillyTavern's own, the last of them waking nothing more, and the 5th judges the picks alone.
            expect(loops.map(uidsOf)).toEqual([[1, 2, 3, 10, 11], [1, 2, 3, 10, 11], [1, 2, 3, 10, 11], [1, 2, 3, 10, 11], [10, 11]]);
        });

        it('waits for every Delay until recursion level, past a budget its own entries filled too', () => {
            const lists = () => ({
                globalLore: [own(1, 'own', 20), own(2, 'late', 5, { delayUntilRecursion: 1 }), own(3, 'later', 5, { delayUntilRecursion: 2, ignoreBudget: true }), picked(10, 'a', 10)],
            });
            expect(scanWith(lists(), [10], { budget: 60 }).uidsIn).toEqual([1, 2, 3, 10]);
            const full = scanWith(lists(), [10], { budget: 20 });
            expect(full.uidsIn).toEqual([3, 10]);
            expect(uidsOf(full.loops.at(-1))).toEqual([10]);
        });

        it("charges the picks for every entry the scan activated, those SillyTavern's own count leaves out after its first loop too", () => {
            const lists = () => ({ globalLore: [own(1, 'quiet', 50, { preventRecursion: true }), picked(10, 'a', 5), picked(11, 'b', 5)] });
            expect(scanWith(lists(), [10, 11], { budget: 50 + 2 * (5 + pickWords) + 1 }).outcomes).toEqual(['in_prompt', 'in_prompt']);
            expect(scanWith(lists(), [10, 11], { budget: 50 + 2 * (5 + pickWords) }).outcomes).toEqual(['in_prompt', 'cut']);
        });

        it("puts SillyTavern's own entries back once the picks are judged, so a pick's text can still wake one, paid from what is left", () => {
            const lists = () => ({ globalLore: [own(1, 'own', 10), woken(2, 'lamp', 'keeper', 10), picked(10, 'lamp', 10, { excludeRecursion: true })] });
            const { uidsIn, loops } = scanWith(lists(), [10], { budget: 60 });
            expect(uidsIn).toEqual([1, 2, 10]);
            expect(loops.map(uidsOf)).toEqual([[1, 2, 10], [1, 2, 10], [10], [1, 2, 10], [1, 2, 10]]);
            expect(scanWith(lists(), [10], { budget: 30 }).uidsIn).toEqual([1, 10]);
            const quiet = { globalLore: lists().globalLore.map(entry => (entry.uid === 10 ? { ...entry, preventRecursion: true } : entry)) };
            expect(scanWith(quiet, [10], { budget: 60 }).uidsIn).toEqual([1, 10]);
        });

        it('waits while SillyTavern looks further back in the chat for its Min Activations', () => {
            const loaded = { globalLore: [own(1, 'own', 5), picked(10, 'a', 5)] };
            const picksScan = armedPicks(loaded, [10]);
            const sortedEntries = sortedForScan(loaded);
            const activated = { entries: new Map([['Harbor Atlas.1', sortedEntries[0]]]), text: '' };
            const turnAfter = (next, loopCount) => {
                const state = { next, loopCount };
                givePicksTheirTurn(picksScan, { state, sortedEntries, activated }, SCAN_STATES);
                return [state.next, sortedEntries.map(entry => entry.uid)];
            };
            expect(turnAfter(SCAN_STATES.MIN_ACTIVATIONS, 1)).toEqual([SCAN_STATES.MIN_ACTIVATIONS, [1, 10]]);
            expect(turnAfter(SCAN_STATES.NONE, 2)).toEqual([SCAN_STATES.INITIAL, [10]]);
        });

        it.each([
            [1, [[1, 2, 10, 11]], [1, 10]],
            [2, [[1, 2, 10, 11], [1, 2, 10, 11]], [1, 2, 10]],
            [3, [[1, 2, 10, 11], [1, 2, 10, 11], [1, 2, 10, 11]], [1, 2, 10]],
        ])("judges them after SillyTavern's own in the last loop Max Recursion Steps %i allows, while recursion still goes on", (loopLimit, loops, uidsIn) => {
            const got = scanWith({
                globalLore: [woken(1, 'harbor', 'bell', 20), woken(2, 'bell', 'tide', 20), picked(10, 'a', 10, { excludeRecursion: true }), picked(11, 'b', 10)],
            }, [10, 11], { chatText: 'the harbor', budget: loopLimit === 1 ? 35 : 55, loopLimit });
            expect(got.loops.map(uidsOf)).toEqual(loops);
            expect(got.uidsIn).toEqual(uidsIn);
            expect(got.outcomes).toEqual(['in_prompt', 'cut']);
        });

        it('gives them a loop of their own within Max Recursion Steps when nothing wakes', () => {
            const { uidsIn, loops } = scanWith({ globalLore: [own(1, 'own', 5, { preventRecursion: true }), picked(10, 'a', 5)] }, [10], { loopLimit: 2 });
            expect(uidsIn).toEqual([1, 10]);
            expect(loops.map(uidsOf)).toEqual([[1, 10], [10]]);
        });

        it("gives no turn to a pick another extension took out of the scan's list, says it was removed, and the next one is the most needed", () => {
            const takeOut = (...uids) => ({ sortedEntries }) => {
                for (let index = sortedEntries.length - 1; index >= 0; index -= 1) if (uids.includes(sortedEntries[index].uid)) sortedEntries.splice(index, 1);
            };
            const lists = () => ({ globalLore: [own(1, 'own', 70), picked(10, 'a', 5), picked(11, 'b', 5)] });
            const one = scanWith(lists(), [10, 11], { budget: 60, atLoopEnd: takeOut(10) });
            expect(one.uidsIn).toEqual([11]);
            expect(one.outcomes).toEqual(['removed', 'in_prompt']);
            const both = scanWith(lists(), [10, 11], { budget: 60, atLoopEnd: takeOut(10, 11) });
            expect(both.uidsIn).toEqual([]);
            expect(both.outcomes).toEqual(['removed', 'removed']);
            // No loop is asked for with nothing to judge in it.
            expect(both.loops).toHaveLength(1);
        });
    });
});

describe('cutPicksMessage', () => {
    it("says how many picks SillyTavern's World Info budget had no room for, and raises Context %, Budget Cap or Context Size, whichever sets it", () => {
        const message = setBy => cutPicksMessage({ cutCount: 3, pickCount: 5, budgetTokens: 3840, setBy });
        const noRoom = "SillyTavern's World Info budget (3,840 tokens) had no room for 3 of LoreBase's 5 picks for this reply. ";
        expect(message('context_percent')).toBe(`${noRoom}Raise Context % in SillyTavern's World Info settings to fit them all.`);
        expect(message('budget_cap')).toBe(`${noRoom}Raise Budget Cap in SillyTavern's World Info settings to fit them all.`);
        expect(message('context_size')).toBe(`${noRoom}Context % is already at 100%, so raise Context Size, or turn off some World Info entries, to fit them all.`);
    });

    it('says so when it had room for none of them, or for the only one', () => {
        const message = pickCount => cutPicksMessage({ cutCount: pickCount, pickCount, budgetTokens: 500, setBy: 'context_percent' });
        expect(message(2)).toBe("SillyTavern's World Info budget (500 tokens) had no room for any of LoreBase's 2 picks for this reply. Raise Context % in SillyTavern's World Info settings to fit them all.");
        expect(message(1)).toBe("SillyTavern's World Info budget (500 tokens) had no room for LoreBase's only pick for this reply. Raise Context % in SillyTavern's World Info settings to fit it.");
    });
});
