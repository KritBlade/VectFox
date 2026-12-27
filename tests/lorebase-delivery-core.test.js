/**
 * LoreBase's delivery through SillyTavern's World Info scan, the pure rules (src/features/lorebase/
 * lorebase-delivery-core.js, plan §5.7 and D14 of InternalProject/Vectfox/plans/lorebook-semantic-overhaul-passage-
 * index.md): the picks a scan sends, each whole, and how a scan is armed: the keys of every entry LoreBase decides
 * blanked in the scan's copy, never in SillyTavern's cached book, and the picks force-activated in one <VectLorebook>
 * block for each place in the prompt they take, each pick in a tag of its own, and one whose filters, delay or Ignore
 * budget differ in a block of its own; and what the scan did with each pick, read from the end of each of its loops by
 * the block that carries the pick.
 */
import { describe, expect, it } from 'vitest';
import {
    addedBooksToLoad, armScan, chatLoreEntriesOf, pickOutcomeIn, readPicksScanLoop, scanDeliveries, scanKey, unreadPicksScan,
} from '../src/features/lorebase/lorebase-delivery-core.js';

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
        expect(deliveries.get('Harbor Atlas.0')).toEqual({ title: 'entry 0', hasFrame: true, jevChance: null });
    });

    it("keeps Jev's chance of yes on a pick of Fast and Cheap [Jev], for the reply lore list", () => {
        expect(scanDeliveries([sentPick(5, { jevChance: 0.7 })]).get('Harbor Atlas.5').jevChance).toBe(0.7);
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

    it('blanks the keys of every entry LoreBase decides, in every list, and no other', () => {
        const loaded = loadedScan();
        armScan(loaded, { takingPartUidsOf, deliveries: null });
        const keysOf = list => list.map(entry => entry.key);
        expect(keysOf(loaded.globalLore)).toEqual([[], [], ['bell'], ['fog'], ['gull']]);
        expect(keysOf(loaded.characterLore)).toEqual([[]]);
        expect(keysOf(loaded.chatLore)).toEqual([['lighthouse']]);
    });

    it("gives a blanked entry a new key list, leaving the list SillyTavern's cached book shares with it", () => {
        const loaded = loadedScan();
        armScan(loaded, { takingPartUidsOf, deliveries: null });
        expect(loaded.globalLore[0].key).toEqual([]);
        expect(harborKeys).toEqual(['lighthouse']);
    });

    const whole = title => ({ title, hasFrame: false });
    // The block two picks that go to the same place in the prompt make, titled as given.
    const blockOfTwo = (firstTitle, secondTitle) => armScan(loadedScan(), {
        takingPartUidsOf, deliveries: new Map([['Harbor Atlas.1', whole(firstTitle)], ['Keeper Notes.7', whole(secondTitle)]]),
    }).forced[0].content;

    it('sends a pick whole inside a VectLorebook block, as the scan loaded the entry, which goes in whole', () => {
        const deliveries = new Map([['Harbor Atlas.0', whole('Lantern Room')]]);
        const { forced, sentCount } = armScan(loadedScan(), { takingPartUidsOf, deliveries });
        expect(sentCount).toBe(1);
        expect(forced).toEqual([{
            uid: 0, world: 'Harbor Atlas', key: ['lighthouse'], keysecondary: ['night'],
            content: '<VectLorebook>\n<Lantern_Room>\nThe lamp burns all night.\n</Lantern_Room>\n</VectLorebook>',
            position: 4, order: 300, depth: 2, group: '', probability: 80, useProbability: false,
        }]);
    });

    it('says which picks each block carries, by the entry that carries it, for the reply lore list', () => {
        const deliveries = new Map([
            ['Keeper Notes.7', { ...whole("Oil's Store"), jevChance: 0.9 }],
            ['Harbor Atlas.1', whole('Tide Tables')],
            ['Harbor Atlas.0', whole('Lantern Room')],
        ]);
        expect(armScan(loadedScan(), { takingPartUidsOf, deliveries }).blocks).toEqual([
            {
                key: 'Keeper Notes.7',
                picks: [
                    { bookName: 'Keeper Notes', uid: 7, title: "Oil's Store", jevChance: 0.9 },
                    { bookName: 'Harbor Atlas', uid: 1, title: 'Tide Tables', jevChance: null },
                ],
            },
            { key: 'Harbor Atlas.0', picks: [{ bookName: 'Harbor Atlas', uid: 0, title: 'Lantern Room', jevChance: null }] },
        ]);
    });

    it('carries the picks that go to one place in one block, most needed first, a whole pick less its opening decorator lines', () => {
        const deliveries = new Map([['Keeper Notes.7', whole("Oil's Store")], ['Harbor Atlas.1', whole('Tide Tables')]]);
        const { forced, sentCount } = armScan(loadedScan(), { takingPartUidsOf, deliveries });
        expect(sentCount).toBe(2);
        expect(forced.map(entry => [entry.world, entry.uid, entry.content])).toEqual([[
            'Keeper Notes', 7,
            '<VectLorebook>\n<Oils_Store>\nOil lasts a week.\n</Oils_Store>\n<Tide_Tables>\nThe tide turns at noon.\n</Tide_Tables>\n</VectLorebook>',
        ]]);
    });

    it('sends a block for each place in the prompt the picks take, and keeps a pick in its own wrapper tags as they are', () => {
        const loaded = loadedScan();
        loaded.globalLore[0].content = '<lamp>\nThe lamp burns.\n</lamp>';
        const deliveries = new Map([['Harbor Atlas.1', whole('Tide Tables')], ['Harbor Atlas.0', { title: 'Lantern Room', hasFrame: true }]]);
        expect(armScan(loaded, { takingPartUidsOf, deliveries }).forced.map(entry => [entry.uid, entry.position, entry.content])).toEqual([
            [1, undefined, '<VectLorebook>\n<Tide_Tables>\nThe tide turns at noon.\n</Tide_Tables>\n</VectLorebook>'],
            [0, 4, '<VectLorebook>\n<lamp>\nThe lamp burns.\n</lamp>\n</VectLorebook>'],
        ]);
    });

    // Two picks for one place in the prompt, each with the given settings in World Info: the uids each block carries.
    const blocksOf = (firstSettings, secondSettings = {}) => armScan({
        globalLore: [
            { uid: 0, world: 'Harbor Atlas', key: ['lamp'], content: 'The lamp burns all night.', position: 0, ...firstSettings },
            { uid: 1, world: 'Harbor Atlas', key: ['tide'], content: 'The tide turns at noon.', position: 0, ...secondSettings },
        ],
    }, { takingPartUidsOf, deliveries: new Map([['Harbor Atlas.0', whole('Lamp')], ['Harbor Atlas.1', whole('Tide')]]) })
        .blocks.map(block => block.picks.map(pick => pick.uid));

    it.each([
        ['generation triggers', { triggers: ['swipe'] }],
        ['a character filter', { characterFilter: [{ type: 'character', name: 'keeper-orrin', state: 'oneOf' }] }],
        ['a character filter as SillyTavern before 1.20 holds it', { characterFilter: { isExclude: false, names: ['keeper-orrin'], tags: [] } }],
        ['a tag filter as SillyTavern before 1.20 holds it', { characterFilter: { isExclude: true, names: [], tags: ['harbor'] } }],
        ['a delay', { delay: 4 }],
        ['Ignore budget', { ignoreBudget: true }],
    ])("sends a pick with %s in no other pick's block, so the scan takes or leaves it alone, but with one set the same", (setting, settings) => {
        expect(blocksOf(settings)).toEqual([[0], [1]]);
        expect(blocksOf({}, settings)).toEqual([[0], [1]]);
        expect(blocksOf(settings, structuredClone(settings))).toEqual([[0, 1]]);
    });

    it('sends picks whose settings keep nothing out in one block, however SillyTavern holds a filter that is not set', () => {
        for (const settings of [
            { triggers: [], characterFilter: [], delay: 0, ignoreBudget: false },
            { triggers: null, characterFilter: null, delay: null, ignoreBudget: null },
            { characterFilter: { isExclude: false, names: [], tags: [] } },
        ]) expect(blocksOf(settings)).toEqual([[0, 1]]);
    });

    it('clears Delay until recursion on every entry LoreBase decides, as LoreBase wakes it and no recursion does, and on no other', () => {
        const loaded = loadedScan();
        for (const entry of loaded.globalLore) entry.delayUntilRecursion = 2;
        armScan(loaded, { takingPartUidsOf, deliveries: null });
        expect(loaded.globalLore.map(entry => [entry.uid, entry.delayUntilRecursion])).toEqual([[0, false], [1, false], [2, 2], [5, 2], [6, 2]]);
    });

    it("names a pick's tag by the words of its title, so it closes as it opens, and never twice in a block", () => {
        expect(blockOfTwo('═══════[Tide Tables]═══════', '3 Bells')).toBe(
            '<VectLorebook>\n<Tide_Tables>\nThe tide turns at noon.\n</Tide_Tables>\n<entry_3_Bells>\nOil lasts a week.\n</entry_3_Bells>\n</VectLorebook>');
        expect(blockOfTwo('[☰]', 'Wren’s Map')).toContain('<entry_1>\nThe tide turns at noon.\n</entry_1>\n<Wrens_Map>');
        expect(blockOfTwo('Harbor', 'Harbor')).toContain('</Harbor>\n<Harbor_2>\nOil lasts a week.\n</Harbor_2>');
    });

    it('sends no pick the scan does not hold, or no longer leaves to LoreBase, and leaves the latter its keys', () => {
        const loaded = loadedScan();
        const deliveries = new Map([['Harbor Atlas.9', whole('Lost')], ['Harbor Atlas.5', whole('Fog')], ['Voyage Log.0', whole('Log')]]);
        expect(armScan(loaded, { takingPartUidsOf, deliveries })).toEqual({ forced: [], sentCount: 0, blocks: [] });
        expect(loaded.globalLore[3].key).toEqual(['fog']);
        expect(loaded.chatLore[0].key).toEqual(['lighthouse']);
    });

    it('leaves SillyTavern a selected entry an @@activate or @@dont_activate line opens: its keys kept, never sent, never carrying a block', () => {
        const loaded = {
            globalLore: [
                { uid: 0, world: 'Harbor Atlas', key: ['lamp'], content: '@@activate\nThe lamp burns all night.' },
                { uid: 1, world: 'Harbor Atlas', key: ['tide'], content: '@@if wren_is_here\n@@dont_activate\nThe tide turns at noon.' },
                { uid: 2, world: 'Harbor Atlas', key: ['bell'], content: 'The bell rings at dusk.' },
            ],
        };
        const deliveries = new Map([['Harbor Atlas.0', whole('Lamp')], ['Harbor Atlas.1', whole('Tide')], ['Harbor Atlas.2', whole('Bell')]]);
        const { forced, sentCount } = armScan(loaded, { takingPartUidsOf: () => new Set(['0', '1', '2']), deliveries });
        expect(loaded.globalLore.map(entry => entry.key)).toEqual([['lamp'], ['tide'], []]);
        expect(sentCount).toBe(1);
        expect(forced.map(entry => [entry.uid, entry.content])).toEqual([[2, '<VectLorebook>\n<Bell>\nThe bell rings at dusk.\n</Bell>\n</VectLorebook>']]);
    });
});

describe('what the scan did with each pick', () => {
    // The lamp's block carries the tide too; the oil has a block of its own.
    const lamp = { bookName: 'Harbor Atlas', uid: 0 };
    const tide = { bookName: 'Harbor Atlas', uid: 1 };
    const oil = { bookName: 'Keeper Notes', uid: 7 };
    const lampBlock = { world: 'Harbor Atlas', uid: 0 };
    const oilBlock = { world: 'Keeper Notes', uid: 7 };
    const bell = { world: 'Harbor Atlas', uid: 2 };

    /** A scan and its loops' ends, as SillyTavern tells each: what the loop let past the filters, and what it activated. */
    const scanOf = (...loops) => {
        const scan = unreadPicksScan([{ key: 'Harbor Atlas.0', picks: [lamp, tide] }, { key: 'Keeper Notes.7', picks: [oil] }]);
        const entries = new Map();
        for (const { reached, activated = [], isOverBudget = false } of loops) {
            for (const entry of activated) entries.set(scanKey(entry.world, entry.uid), entry);
            readPicksScanLoop(scan, { new: { all: reached }, activated: { entries }, budget: { overflowed: isOverBudget } });
        }
        return { scan, entries };
    };
    const outcomes = ({ scan }, picks = [lamp, tide, oil]) => picks.map(pick => pickOutcomeIn(scan, pick));

    it('puts every pick of an activated block in the prompt', () => {
        expect(outcomes(scanOf({ reached: [bell, lampBlock, oilBlock], activated: [bell, lampBlock, oilBlock] }))).toEqual(['in_prompt', 'in_prompt', 'in_prompt']);
    });

    it('says the World Info budget cut a block it had no room for, also when the scan activated no entry at all', () => {
        expect(outcomes(scanOf({ reached: [oilBlock, lampBlock], activated: [oilBlock], isOverBudget: true }))).toEqual(['cut', 'cut', 'in_prompt']);
        expect(outcomes(scanOf({ reached: [lampBlock, oilBlock], isOverBudget: true }))).toEqual(['cut', 'cut', 'cut']);
    });

    it('says the filters kept out a block no loop reached, over budget or not', () => {
        expect(outcomes(scanOf({ reached: [oilBlock], activated: [oilBlock] }))).toEqual(['filtered', 'filtered', 'in_prompt']);
        expect(outcomes(scanOf({ reached: [bell], isOverBudget: true }, { reached: [], isOverBudget: true }))).toEqual(['filtered', 'filtered', 'filtered']);
    });

    it('follows the scan to its last loop: a block cut in one stays cut, unless a later one activates it', () => {
        const cutThenPassedBy = [{ reached: [lampBlock, oilBlock], isOverBudget: true }, { reached: [], isOverBudget: true }];
        expect(outcomes(scanOf(...cutThenPassedBy))).toEqual(['cut', 'cut', 'cut']);
        expect(outcomes(scanOf(...cutThenPassedBy, { reached: [lampBlock], activated: [lampBlock] }))).toEqual(['in_prompt', 'in_prompt', 'cut']);
    });

    it('says a block was removed when another extension takes it out after the last loop, or the scan never held the pick', () => {
        const read = scanOf({ reached: [lampBlock, oilBlock], activated: [lampBlock, oilBlock] });
        read.entries.delete('Harbor Atlas.0');
        expect(outcomes(read, [lamp, oil, { bookName: 'Harbor Atlas', uid: 9 }])).toEqual(['removed', 'in_prompt', 'removed']);
    });

    it('blames neither the budget nor the filters for a block another extension took out: one that went in over budget, or one gone from a loop with room left', () => {
        const overBudget = scanOf({ reached: [lampBlock, oilBlock], activated: [lampBlock], isOverBudget: true });
        overBudget.entries.delete('Harbor Atlas.0');
        expect(outcomes(overBudget)).toEqual(['removed', 'removed', 'cut']);
        expect(outcomes(scanOf({ reached: [lampBlock, oilBlock], activated: [oilBlock] }))).toEqual(['removed', 'removed', 'in_prompt']);
    });

    it('says nothing of a pick the scan holds before its first loop ended', () => {
        expect(outcomes(scanOf(), [lamp, { bookName: 'Harbor Atlas', uid: 9 }])).toEqual([null, 'removed']);
    });
});
