/**
 * LoreBase's delivery through SillyTavern's World Info scan (src/features/lorebase/lorebase-delivery.js, plan §5.7 and
 * §6.8 of InternalProject/Vectfox/plans/executed/lorebook-semantic-overhaul-passage-index.md): the listeners that arm a scan
 * and that give its picks their turn are made the last once the app is ready, and again each time the interceptor holds,
 * after any listener added since; a reply's picks go to the next scan in the same chat, and only to it; every scan
 * blanks the keys of the entries LoreBase decides in the books locked here (D11); while LoreBase does not act, with
 * VectFox or its switch off or Vector Storage's World Info search on (§5.9), the scan is left alone; and the tester's dry
 * scan as SillyTavern alone (§5.10) is left alone too, but never while a generation's scan is due, and never counted when
 * an interceptor held during it. A reply's picks get their turn in its own scan alone, whatever other scans run beside
 * it, after every other listener at the loop's end, and are settled once, before any other listener at the end of the
 * loop that judged them: what the scan did with each is known from then on, and a scan that ended before it judged them
 * is said in the console. A pick in part, on Accurate and Fast [Jev], sends its parts, or its entry whole, said in the
 * console, when another extension changed the entry since. A reply whose picks SillyTavern's World Info budget cut says so,
 * once per chat and again when that budget changes. And the books added to the chat through LoreBase's Add to this chat (L1
 * of InternalProject/Vectfox/plans/entity-lore.md): added to every scan as chat lore before it is armed, only while
 * LoreBase acts, each once, a book SillyTavern lacks or cannot load skipped and said.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { oneSelectionRecord } from './lorebase-book-record.js';
import { SCAN_STATES, replaceMacros, runScan } from './world-info-scan.js';

const host = vi.hoisted(() => ({
    listeners: {},
    addedListeners: {},
    readyListeners: [],
    chatId: 'chat-harbor',
    context: null,
    settings: { vectfox: {} },
    isWorldInfoSearchOn: false,
    worldNames: [],
    books: {},
    atLoopEnd: null,
    worldInfoBudget: { tokens: 5000, setBy: 'context_percent' },
    listReadLast: 'globalLore',
    loopLimit: Infinity,
    isLoopEndTold: true,
}));

vi.mock('../src/sillytavern/chat.js', () => ({
    getContext: () => host.context,
    getCurrentChatId: () => host.chatId,
    substituteParams: text => replaceMacros(text),
}));
vi.mock('../src/sillytavern/events.js', () => ({
    eventSource: {
        on: vi.fn((event, listener) => { (host.addedListeners[event] ??= []).push(listener); }),
        once: vi.fn((event, listener) => { if (event === 'app_ready') host.readyListeners.push(listener); }),
        makeFirst: vi.fn((event, listener) => { (host.addedListeners[event] ??= []).unshift(listener); }),
        makeLast: vi.fn((event, listener) => { host.listeners[event] = listener; }),
    },
    event_types: {
        APP_READY: 'app_ready', WORLDINFO_ENTRIES_LOADED: 'worldinfo_entries_loaded',
        // SillyTavern before 1.15.0 has no such event.
        get WORLDINFO_SCAN_DONE() { return host.isLoopEndTold ? 'worldinfo_scan_done' : undefined; },
    },
}));
vi.mock('../src/sillytavern/identifiers.js', () => ({ getCharaFilename: () => 'keeper-orrin' }));
vi.mock('../src/sillytavern/world-info.js', () => ({
    METADATA_KEY: 'world_info', getWorldInfoSettings: () => ({ world_info: { charLore: [] } }), characterLorebooks: () => [], selected_world_info: [],
    world_names: host.worldNames,
    loreListReadLast: () => host.listReadLast,
    scanLoopLimit: () => host.loopLimit,
    get scan_state() { return SCAN_STATES; },
    worldInfoBudget: () => host.worldInfoBudget,
    // SillyTavern hands out its cached book; a book set to an Error fails to load.
    loadWorldInfo: vi.fn(async bookName => {
        if (host.books[bookName] instanceof Error) throw host.books[bookName];
        return host.books[bookName] ?? null;
    }),
}));
vi.mock('../src/sillytavern/settings.js', () => ({ extension_settings: host.settings, saveSettingsDebounced: vi.fn() }));
vi.mock('../src/sillytavern/vector-storage.js', () => ({ isVectorStorageWorldInfoOn: () => host.isWorldInfoSearchOn }));
vi.mock('../src/sillytavern/log.js', () => ({
    log: { lifecycle: vi.fn(), verbose: vi.fn(), trace: vi.fn(), warn: vi.fn(), error: vi.fn(), domain: vi.fn(), enabled: () => false },
}));

const { eventSource } = await import('../src/sillytavern/events.js');
const { log } = await import('../src/sillytavern/log.js');
const { loadWorldInfo } = await import('../src/sillytavern/world-info.js');
const {
    holdLoreForNextScan, initializeLoreBaseDelivery, loreBasePickOf, pickOutcomeOf, scanLeftToSillyTavern, scannedPickOf,
} = await import('../src/features/lorebase/lorebase-delivery.js');

// SillyTavern's page global.
globalThis.toastr = { warning: vi.fn() };

// An extension that loaded before VectFox, whose work at a loop's end a test may set.
eventSource.on('worldinfo_scan_done', scanDone => host.atLoopEnd?.(scanDone));
initializeLoreBaseDelivery();

// A reply's lore with one pick, sent whole.
const lighthousePick = { bookName: 'Harbor Atlas', uid: 0, title: 'Lighthouse of Vell', hasFrame: false };
const lighthouseLore = { sentPicks: [lighthousePick], oversizedPicks: [] };
// The pick as the scan sends it: whole, without keys, in LoreBase's block, in a tag named by its title.
const lighthouseSent = {
    uid: 0, world: 'Harbor Atlas', key: [], constant: false, delayUntilRecursion: false, excludeRecursion: false, group: '', useProbability: false,
    order: expect.any(Number),
    content: '<VectLorebook>\n<Lighthouse_of_Vell>\nThe lighthouse stands on the north cliff.\nIts keeper is Orrin.\n</Lighthouse_of_Vell>\n</VectLorebook>',
};
const loadedScan = () => ({
    globalLore: [
        { uid: 0, world: 'Harbor Atlas', key: ['lighthouse'], content: 'The lighthouse stands on the north cliff.\nIts keeper is Orrin.' },
        { uid: 1, world: 'Harbor Atlas', key: ['tidewarden'], content: 'The tidewardens read the harbor bells.' },
        { uid: 2, world: 'Harbor Atlas', key: ['bell'], content: 'Left to its keys.' },
    ],
    characterLore: [{ uid: 7, world: 'Keeper Notes', key: ['lamp'], content: 'The lamp is never left dark.' }],
    chatLore: [],
    personaLore: [],
});
const scan = async (loaded = loadedScan()) => {
    await host.listeners.worldinfo_entries_loaded(loaded);
    return loaded;
};
const entriesOf = loaded => [...loaded.globalLore, ...loaded.characterLore];
/** The picks a loaded scan holds, as it sends them. */
const picksIn = loaded => entriesOf(loaded).filter(entry => entry.content.startsWith('<VectLorebook>'));
const keysOf = loaded => Object.fromEntries(entriesOf(loaded).map(entry => [entry.uid, entry.key]));
const KEYS_KEPT = { 0: ['lighthouse'], 1: ['tidewarden'], 2: ['bell'], 7: ['lamp'] };
const KEYS_BLANKED = { 0: [], 1: [], 2: ['bell'], 7: [] };
/** Tell the end of a scan's loop to every listener, as SillyTavern does, the one made the last after the others. */
const tellLoopEnd = scanDone => [...host.addedListeners.worldinfo_scan_done, host.listeners.worldinfo_scan_done].forEach(listener => listener(scanDone));

beforeEach(() => {
    vi.clearAllMocks();
    host.chatId = 'chat-harbor';
    host.context = { characters: { 3: { name: 'Keeper Orrin', avatar: 'keeper-orrin.png' } }, characterId: '3' };
    host.isWorldInfoSearchOn = false;
    host.atLoopEnd = null;
    host.worldInfoBudget = { tokens: 5000, setBy: 'context_percent' };
    host.listReadLast = 'globalLore';
    host.loopLimit = Infinity;
    host.isLoopEndTold = true;
    host.settings.vectfox = {
        enabled: true,
        lorebase_enabled: true,
        vector_backend: 'qdrant',
        lorebase_books: {
            'Harbor Atlas': oneSelectionRecord({ selectedUids: ['0', '1'], lockedToChatIds: ['chat-harbor'], lockedToCharacterAvatars: [] }),
            'Keeper Notes': oneSelectionRecord({ selectedUids: ['7'], lockedToChatIds: [], lockedToCharacterAvatars: ['keeper-orrin.png'] }),
        },
    };
    holdLoreForNextScan(null);
});

describe('the scan listeners', () => {
    it('are made the last to run once the app is ready, after the listeners extensions added as they loaded', () => {
        expect(host.readyListeners).toHaveLength(1);
        // The hold before each test came before the app was ready, which arms nothing.
        expect(eventSource.makeLast).not.toHaveBeenCalled();
        host.readyListeners[0]();
        expect(eventSource.makeLast.mock.calls).toEqual([['worldinfo_entries_loaded', expect.any(Function)], ['worldinfo_scan_done', expect.any(Function)]]);
    });

    it('are made the last again each time the interceptor holds, after a listener added since, such as a TavernHelper script', () => {
        const { worldinfo_entries_loaded: armsScan, worldinfo_scan_done: startsPicksTurn } = host.listeners;
        eventSource.makeLast.mockClear();
        holdLoreForNextScan(lighthouseLore);
        holdLoreForNextScan(null);
        const madeLast = [['worldinfo_entries_loaded', armsScan], ['worldinfo_scan_done', startsPicksTurn]];
        expect(eventSource.makeLast.mock.calls).toEqual([...madeLast, ...madeLast]);
    });
});

describe('a reply and the scan that follows (§5.7)', () => {
    it('blanks the keys of every entry LoreBase decides in the books locked here, and sends the pick whole, in its block', async () => {
        holdLoreForNextScan(lighthouseLore);
        const loaded = await scan();

        expect(keysOf(loaded)).toEqual(KEYS_BLANKED);
        expect(picksIn(loaded)).toEqual([lighthouseSent]);
    });

    it("puts the pick in the list SillyTavern's scan reads last, by its Insertion Strategy", async () => {
        host.listReadLast = 'characterLore';
        holdLoreForNextScan(lighthouseLore);
        const loaded = await scan();
        expect([loaded.globalLore, loaded.characterLore].map(list => list.map(entry => entry.uid))).toEqual([[1, 2], [7, 0]]);
    });

    it.each([
        ['with no limit on its loops', { loopLimit: Infinity }, false],
        ['with Max Recursion Steps at 2', { loopLimit: 2 }, false],
        ['with Max Recursion Steps at 1, its first loop its only one', { loopLimit: 1 }, true],
        ["on a SillyTavern before 1.15.0, which tells no loop's end", { isLoopEndTold: false }, true],
    ])('sends the pick to a scan %s', async (_scan, settings, isConstantAtOnce) => {
        Object.assign(host, settings);
        holdLoreForNextScan(lighthouseLore);
        expect(picksIn(await scan())).toEqual([{ ...lighthouseSent, constant: isConstantAtOnce }]);
    });

    it("says which of the last scan's entries is a pick of LoreBase's, and none after the next scan", async () => {
        holdLoreForNextScan(lighthouseLore);
        await scan();

        expect(loreBasePickOf({ world: 'Harbor Atlas', uid: 0 })).toMatchObject({ bookName: 'Harbor Atlas', uid: 0, title: 'Lighthouse of Vell', jevChance: null });
        expect(loreBasePickOf({ world: 'Harbor Atlas', uid: 2 })).toBeNull();
        await scan();
        expect(loreBasePickOf({ world: 'Harbor Atlas', uid: 0 })).toBeNull();
    });

    it('gives the picks to that scan alone: the next one blanks the same keys and sends none', async () => {
        holdLoreForNextScan(lighthouseLore);
        expect(picksIn(await scan())).toHaveLength(1);
        const next = await scan();

        expect(picksIn(next)).toEqual([]);
        expect(keysOf(next)).toEqual(KEYS_BLANKED);
    });

    it('holds nothing for a generation with no pick, so its scan sends no selected entry', async () => {
        holdLoreForNextScan(lighthouseLore);
        holdLoreForNextScan(null);
        const loaded = await scan();

        expect(picksIn(loaded)).toEqual([]);
        expect(keysOf(loaded)).toEqual(KEYS_BLANKED);
    });

    it('sends nothing for a reply whose pick named no entry', async () => {
        holdLoreForNextScan({ sentPicks: [], oversizedPicks: [] });
        expect(picksIn(await scan())).toEqual([]);
    });

    it("drops the picks when the chat changed before the scan, as that scan loads another chat's books", async () => {
        holdLoreForNextScan(lighthouseLore);
        host.chatId = 'chat-other';
        const loaded = await scan();

        expect(picksIn(loaded)).toEqual([]);
        // Not locked to this chat, Harbor Atlas is SillyTavern's here; Keeper Notes is locked to the character.
        expect(keysOf(loaded)).toEqual({ ...KEYS_KEPT, 7: [] });
    });
});

describe('a pick in part, on Accurate and Fast [Jev]', () => {
    const cliff = '[Cliff]\nThe lighthouse stands on the north cliff.';
    const keeper = '[Keeper]\nIts keeper is Orrin.';
    const keeperPart = { indexes: [1], count: 2, tokens: 8 };
    const inPartPick = { ...lighthousePick, jevChance: 0.64, sentParts: keeperPart };
    const inPartLore = () => ({ sentPicks: [inPartPick], oversizedPicks: [] });
    const scanWith = async content => {
        const loaded = loadedScan();
        loaded.globalLore[0].content = content;
        return scan(loaded);
    };
    const block = text => `<VectLorebook>\n<Lighthouse_of_Vell>\n${text}\n</Lighthouse_of_Vell>\n</VectLorebook>`;
    const changedLines = () => log.verbose.mock.calls.map(([line]) => line).filter(line => line.includes('changed after'));

    it('sends its parts, known with their chance to the reply lore list and the tester', async () => {
        const lore = inPartLore();
        holdLoreForNextScan(lore);
        expect(scannedPickOf(lore, inPartPick)).toBeNull();
        expect(picksIn(await scanWith(`${cliff}\n${keeper}`)).map(entry => entry.content)).toEqual([block(keeper)]);
        expect(loreBasePickOf({ world: 'Harbor Atlas', uid: 0 })).toMatchObject({ title: 'Lighthouse of Vell', jevChance: 0.64, sentParts: keeperPart });
        expect(scannedPickOf(lore, inPartPick).sentParts).toEqual(keeperPart);
        expect(changedLines()).toEqual([]);

        // The next reply's scan, which sends the same entry whole, changes nothing of what this one's sent.
        holdLoreForNextScan(lighthouseLore);
        await scan();
        expect([scannedPickOf(lore, inPartPick).sentParts, scannedPickOf(lighthouseLore, lighthousePick).sentParts]).toEqual([keeperPart, null]);
    });

    it('sends the whole entry when another extension changed it so that it cuts into another number of parts, said in the console', async () => {
        const lore = inPartLore();
        holdLoreForNextScan(lore);
        const changed = `${cliff}\n${keeper}\n[Fog]\nThe lamp turns red in fog.`;
        expect(picksIn(await scanWith(changed)).map(entry => entry.content)).toEqual([block(changed)]);
        expect(loreBasePickOf({ world: 'Harbor Atlas', uid: 0 }).sentParts).toBeNull();
        expect(scannedPickOf(lore, inPartPick).sentParts).toBeNull();
        expect(changedLines()).toEqual(['LoreBase: 1 entry changed after Jev read the parts, so the scan sends the whole entry: "Lighthouse of Vell"']);
    });

    it('says nothing of a pick that went whole from the start, and gives none the scan did not hold', async () => {
        const lore = { sentPicks: [lighthousePick, { ...inPartPick, uid: 40 }], oversizedPicks: [] };
        holdLoreForNextScan(lore);
        await scan();
        expect(changedLines()).toEqual([]);
        expect([scannedPickOf(lore, lighthousePick).sentParts, scannedPickOf(lore, { ...inPartPick, uid: 40 })]).toEqual([null, null]);
    });
});

describe('where LoreBase leaves the scan alone', () => {
    it('leaves every key and sends nothing while VectFox is off, and drops the picks held', async () => {
        holdLoreForNextScan(lighthouseLore);
        host.settings.vectfox.enabled = false;
        expect(keysOf(await scan())).toEqual(KEYS_KEPT);

        host.settings.vectfox.enabled = true;
        expect(picksIn(await scan())).toEqual([]);
    });

    it('leaves every key and sends nothing while LoreBase is off, its selections kept', async () => {
        holdLoreForNextScan(lighthouseLore);
        host.settings.vectfox.lorebase_enabled = false;
        const loaded = await scan();
        expect(keysOf(loaded)).toEqual(KEYS_KEPT);
        expect(picksIn(loaded)).toEqual([]);
        expect(host.settings.vectfox.lorebase_books['Harbor Atlas'].selections[0].selectedEntries).toEqual(['0-1']);
    });

    it("leaves every key and sends nothing while Vector Storage's World Info search is on, as LoreBase sits out", async () => {
        holdLoreForNextScan(lighthouseLore);
        host.isWorldInfoSearchOn = true;
        const loaded = await scan();
        expect(keysOf(loaded)).toEqual(KEYS_KEPT);
        expect(picksIn(loaded)).toEqual([]);
    });

    it('leaves the books locked nowhere here to their keys', async () => {
        host.settings.vectfox.lorebase_books['Keeper Notes'].selections[0].lockedToCharacterAvatars = ['someone-else.png'];
        host.settings.vectfox.lorebase_books['Harbor Atlas'].selections[0].lockedToChatIds = [];
        expect(keysOf(await scan())).toEqual(KEYS_KEPT);
    });

    it("blanks the keys of a book's selection in use here alone, the chat's lock before the character's, and leaves a book with none in use to its keys", async () => {
        const { 'Harbor Atlas': harbor, 'Keeper Notes': keeper } = host.settings.vectfox.lorebase_books;
        Object.assign(harbor.selections[0], { lockedToChatIds: [], lockedToCharacterAvatars: ['keeper-orrin.png'] });
        harbor.selections.push({ id: 'night', name: 'Night watch', selectedEntries: ['1'], lockedToChatIds: ['chat-harbor'], lockedToCharacterAvatars: [] });
        keeper.selections[0].lockedToCharacterAvatars = [];
        keeper.selections.push({ id: 'elsewhere', name: 'Elsewhere', selectedEntries: ['7'], lockedToChatIds: ['chat-other'], lockedToCharacterAvatars: [] });
        expect(keysOf(await scan())).toEqual({ ...KEYS_KEPT, 1: [] });
    });
});

describe("what SillyTavern's scan did with a reply's picks (§5.10)", () => {
    const tidewardenPick = { bookName: 'Harbor Atlas', uid: 1, title: 'Tidewardens', hasFrame: false };
    const bothLore = () => ({ sentPicks: [lighthousePick, tidewardenPick], oversizedPicks: [] });
    const outcomesOf = lore => lore.sentPicks.map(pick => pickOutcomeOf(lore, pick));

    it('finds a pick in the prompt whose macros SillyTavern replaced as it activated it (#40)', async () => {
        const loaded = loadedScan();
        loaded.globalLore[0].content = '{{user}} keeps the lamp.';
        holdLoreForNextScan(lighthouseLore);
        const { prompt } = runScan(await scan(loaded), tellLoopEnd);
        expect(prompt.join('\n')).toContain('Wren keeps the lamp.');
        expect(pickOutcomeOf(lighthouseLore, lighthousePick)).toBe('in_prompt');
    });

    it('says what kept a pick out: the budget, its filters, or both picks theirs', async () => {
        const cutLore = bothLore();
        holdLoreForNextScan(cutLore);
        runScan(await scan(), tellLoopEnd, { budget: 5 });
        expect(outcomesOf(cutLore)).toEqual(['in_prompt', 'cut']);

        const filteredLore = bothLore();
        holdLoreForNextScan(filteredLore);
        runScan(await scan(), tellLoopEnd, { passesFilters: entry => entry.uid !== 0 });
        expect(outcomesOf(filteredLore)).toEqual(['filtered', 'in_prompt']);

        const allFilteredLore = bothLore();
        holdLoreForNextScan(allFilteredLore);
        runScan(await scan(), tellLoopEnd, { passesFilters: () => false });
        expect(outcomesOf(allFilteredLore)).toEqual(['filtered', 'filtered']);
    });

    it('says a pick was removed when another extension disabled its entry as the scan loaded it, the other pick told as ever', async () => {
        const loaded = loadedScan();
        loaded.globalLore[0].disable = true;
        const lore = bothLore();
        holdLoreForNextScan(lore);
        await scan(loaded);
        expect(picksIn(loaded).map(entry => entry.uid)).toEqual([1]);
        runScan(loaded, tellLoopEnd);
        expect(outcomesOf(lore)).toEqual(['removed', 'in_prompt']);
    });

    it("lets another extension's listener find SillyTavern's own entries in the scan's list at every loop's end, as MagVarUpdate looks for its marker there", async () => {
        holdLoreForNextScan(bothLore());
        const listsFound = [];
        host.atLoopEnd = ({ sortedEntries }) => listsFound.push(sortedEntries.map(entry => entry.uid).sort());
        const { loops } = runScan(await scan(), tellLoopEnd, { chatText: 'the bell' });
        // The picks' own loop looks at the 2 picks alone.
        expect(loops.map(keys => keys.length)).toEqual([4, 4, 2, 4]);
        expect(listsFound).toEqual(Array(4).fill([0, 1, 2, 7]));
    });

    it("charges the picks for all the scan activated, whatever text another extension's listener leaves SillyTavern to count, as MagVarUpdate does", async () => {
        host.atLoopEnd = ({ activated }) => { activated.text = ''; };
        const outcomesAt = async (budget) => {
            const loaded = loadedScan();
            loaded.globalLore[2].constant = true;
            const lore = bothLore();
            holdLoreForNextScan(lore);
            runScan(await scan(loaded), tellLoopEnd, { budget });
            return outcomesOf(lore);
        };
        // 4 words of SillyTavern's own entry, then 15 and 10 of the picks.
        expect(await outcomesAt(30)).toEqual(['in_prompt', 'in_prompt']);
        expect(await outcomesAt(29)).toEqual(['in_prompt', 'cut']);
    });

    it("says a pick was removed when another extension's own listener takes it out of the loop's lists, as MagVarUpdate does, and never puts it back", async () => {
        const lore = bothLore();
        holdLoreForNextScan(lore);
        const loaded = await scan();
        host.atLoopEnd = ({ new: { all }, activated }) => {
            all.splice(0);
            activated.entries.clear();
        };
        let loopEnd;
        runScan(loaded, (scanDone) => {
            loopEnd = scanDone;
            tellLoopEnd(scanDone);
        }, { budget: 5 });
        expect(outcomesOf(lore)).toEqual(['removed', 'cut']);
        host.atLoopEnd = null;
        // The scan's next loop reaches both picks again, over budget as before.
        tellLoopEnd({ ...loopEnd, new: { all: loopEnd.sortedEntries.filter(entry => [0, 1].includes(entry.uid)), successful: [] } });
        expect(loopEnd.activated.entries.size).toBe(0);
        expect(outcomesOf(lore)).toEqual(['removed', 'cut']);
    });

    it("keeps to the reply's own scan: not one before its picks, nor a quiet or dry one, nor the tester's as SillyTavern alone, whichever ends a loop first", async () => {
        const lore = { sentPicks: [lighthousePick], oversizedPicks: [] };
        const before = await scan();
        holdLoreForNextScan(lore);
        runScan(before, tellLoopEnd);
        expect(pickOutcomeOf(lore, lighthousePick)).toBeNull();

        // The reply's scan is loaded; before each of its loops ends, the tester's and a dry one, which holds no pick, end theirs.
        const loaded = await scan();
        let alone;
        await scanLeftToSillyTavern(async () => {
            alone = await scan();
            alone.globalLore[0].constant = true;
        });
        const dry = await scan();
        const { entries, loops } = runScan(loaded, (scanDone) => {
            runScan(structuredClone(alone), tellLoopEnd, { budget: 1 });
            runScan(structuredClone(dry), tellLoopEnd);
            expect(pickOutcomeOf(lore, lighthousePick)).toBeNull();
            tellLoopEnd(scanDone);
        }, { budget: 5 });
        expect(loops).toHaveLength(2);
        expect(pickOutcomeOf(lore, lighthousePick)).toBe('in_prompt');
        expect(entries.get('Harbor Atlas.0')).toMatchObject({ order: 100, constant: false });

        // Another extension's cut after the reply's last loop, on the scan's own map.
        entries.delete('Harbor Atlas.0');
        expect(pickOutcomeOf(lore, lighthousePick)).toBe('removed');
    });

    it('says nothing when no scan took the picks: the chat changed, or LoreBase was turned off, before it', async () => {
        const lore = { sentPicks: [lighthousePick], oversizedPicks: [] };
        holdLoreForNextScan(lore);
        host.chatId = 'chat-other';
        runScan(await scan(), tellLoopEnd);
        expect(pickOutcomeOf(lore, lighthousePick)).toBeNull();

        host.chatId = 'chat-harbor';
        holdLoreForNextScan(lore);
        host.settings.vectfox.lorebase_enabled = false;
        runScan(await scan(), tellLoopEnd);
        expect(pickOutcomeOf(lore, lighthousePick)).toBeNull();
    });

    it("says in the console, at the next reply's scan, that a scan ended without the loop its picks asked for, and says nothing after one that judged them", async () => {
        const lore = bothLore();
        holdLoreForNextScan(lore);
        const { entries } = runScan(await scan(), (scanDone) => {
            tellLoopEnd(scanDone);
            scanDone.state.next = SCAN_STATES.NONE;
        });
        expect(entries.size).toBe(0);
        expect(outcomesOf(lore)).toEqual([null, null]);
        expect(log.warn).not.toHaveBeenCalled();
        holdLoreForNextScan(bothLore());
        const loaded = await scan();
        expect(log.warn.mock.calls).toEqual([[expect.stringContaining("World Info scan ended before it judged the last reply's picks")]]);
        runScan(loaded, tellLoopEnd);
        holdLoreForNextScan(bothLore());
        await scan();
        expect(log.warn).toHaveBeenCalledTimes(1);
    });

    it('says nothing of a scan that broke off before its picks had their turn, as no reply came of it', async () => {
        holdLoreForNextScan(bothLore());
        const loaded = await scan();
        expect(() => runScan(loaded, (scanDone) => {
            tellLoopEnd(scanDone);
            throw new Error('The scan broke off.');
        }, { chatText: 'the bell' })).toThrow('The scan broke off.');
        holdLoreForNextScan(bothLore());
        await scan();
        expect(log.warn).not.toHaveBeenCalled();
    });

    it("says nothing, reply after reply, on a SillyTavern before 1.15.0, which tells no loop's end, so what it did with the picks is not known", async () => {
        host.isLoopEndTold = false;
        for (const lore of [bothLore(), bothLore()]) {
            holdLoreForNextScan(lore);
            expect(runScan(await scan(), () => {}).entries.size).toBe(3);
            expect(outcomesOf(lore)).toEqual([null, null]);
        }
        expect(log.warn).not.toHaveBeenCalled();
    });
});

describe("a reply whose picks SillyTavern's World Info budget had no room for (#42)", () => {
    const picks = [
        lighthousePick,
        { bookName: 'Harbor Atlas', uid: 1, title: 'Tidewardens', hasFrame: false },
        { bookName: 'Keeper Notes', uid: 7, title: 'Lamp Oil', hasFrame: false },
    ];
    const titled = (uid, title) => ({ bookName: 'Harbor Atlas', uid, title });
    const enter = (chatId) => {
        host.chatId = chatId;
        host.settings.vectfox.lorebase_books['Harbor Atlas'].selections[0].lockedToChatIds = [chatId];
    };
    /** A reply in the open chat, from the picks held to its scan's end. */
    const reply = async ({ sentPicks = picks, oversizedPicks = [], budget } = {}) => {
        holdLoreForNextScan({ sentPicks, oversizedPicks });
        return runScan(await scan(), tellLoopEnd, { budget });
    };
    const toasts = () => globalThis.toastr.warning.mock.calls.map(([message]) => message);
    const cutLines = () => log.verbose.mock.calls.map(([line]) => line).filter(line => line.includes('had no room'));

    it('says so in a toast that names the budget and what to raise, once per chat, and in the console on every reply with the titles', async () => {
        enter('chat-budget-once');
        const { entries } = await reply({ budget: 8 });
        expect([...entries.keys()]).toEqual(['Harbor Atlas.0']);
        const message = "SillyTavern's World Info budget (8 tokens) had no room for 2 of LoreBase's 3 picks for this reply. Raise Context % in SillyTavern's World Info settings to fit them all.";
        expect(globalThis.toastr.warning.mock.calls).toEqual([[message, 'VectFox — LoreBase left lore out', { timeOut: 30000, extendedTimeOut: 10000 }]]);
        await reply({ budget: 8 });
        await reply({ sentPicks: picks.slice(0, 2), budget: 8 });
        expect(toasts()).toEqual([message]);
        expect(cutLines()).toEqual([
            `LoreBase: ${message} Left out: "Tidewardens", "Lamp Oil"`,
            `LoreBase: ${message} Left out: "Tidewardens", "Lamp Oil"`,
            `LoreBase: ${message.replace('2 of LoreBase\'s 3', '1 of LoreBase\'s 2')} Left out: "Tidewardens"`,
        ]);
    });

    it('says it again in another chat, and when the budget the settings give changes, naming the setting that gives it; not when a scan alone trims its own', async () => {
        enter('chat-budget-first');
        await reply({ budget: 8 });
        await reply({ budget: 7 });
        expect(toasts()).toHaveLength(1);
        enter('chat-budget-second');
        await reply({ budget: 8 });
        expect(toasts()).toHaveLength(2);
        enter('chat-budget-first');
        await reply({ budget: 8 });
        expect(toasts()).toHaveLength(2);
        host.worldInfoBudget = { tokens: 9, setBy: 'budget_cap' };
        await reply({ budget: 9 });
        expect(toasts()).toHaveLength(3);
        expect(toasts()[2]).toContain("(9 tokens) had no room for 2 of LoreBase's 3 picks for this reply. Raise Budget Cap in");
    });

    it('says nothing when every pick fits, nor when the only pick went in past a full budget', async () => {
        enter('chat-budget-fits');
        // The 3 picks, and SillyTavern's own entry that a pick's text wakes by its key.
        expect([...(await reply()).entries.keys()].sort()).toEqual(['Harbor Atlas.0', 'Harbor Atlas.1', 'Harbor Atlas.2', 'Keeper Notes.7']);
        expect((await reply({ sentPicks: [lighthousePick], budget: 2 })).entries.size).toBe(1);
        expect(toasts()).toEqual([]);
        expect(cutLines()).toEqual([]);
    });

    it('counts the picks too big for the whole budget with those its scan cut, and tells of them at once when no other pick goes to a scan', async () => {
        enter('chat-budget-oversized');
        await reply({ oversizedPicks: [titled(2, 'Harbor Chronicle')] });
        expect(toasts()).toEqual([expect.stringContaining("had no room for 1 of LoreBase's 4 picks for this reply.")]);
        expect(cutLines().at(-1)).toMatch(/Left out: "Harbor Chronicle"$/u);

        enter('chat-budget-all-oversized');
        holdLoreForNextScan({ sentPicks: [], oversizedPicks: [titled(2, 'Harbor Chronicle')] });
        expect(toasts()).toHaveLength(2);
        expect(toasts()[1]).toBe("SillyTavern's World Info budget (5,000 tokens) had no room for LoreBase's only pick for this reply. Raise Context % in SillyTavern's World Info settings to fit it.");
        expect(picksIn(await scan())).toEqual([]);
        expect(toasts()).toHaveLength(2);
    });

    it("tells of the picks too big for the whole budget when another extension took every other pick out of the scan's list, too", async () => {
        enter('chat-budget-taken-out');
        host.atLoopEnd = ({ sortedEntries }) => { sortedEntries.splice(0); };
        const { loops } = await reply({ oversizedPicks: [titled(2, 'Harbor Chronicle')] });
        expect(loops).toHaveLength(1);
        expect(toasts()).toEqual([expect.stringContaining("had no room for 1 of LoreBase's 4 picks for this reply.")]);
    });
});

describe("the tester's scan as SillyTavern alone (§5.10)", () => {
    it('leaves that scan unarmed, every key kept and no pick sent, once the scan due since the last hold went', async () => {
        await scan();
        const loaded = await scanLeftToSillyTavern(() => scan());
        expect(keysOf(loaded)).toEqual(KEYS_KEPT);
        expect(picksIn(loaded)).toEqual([]);
    });

    it("runs nothing while a generation's scan is due, from the interceptor's hold to that scan", async () => {
        const run = vi.fn(() => scan());
        expect(await scanLeftToSillyTavern(run)).toBeNull();
        expect(run).not.toHaveBeenCalled();
        holdLoreForNextScan(lighthouseLore);
        expect(await scanLeftToSillyTavern(run)).toBeNull();
        expect(run).not.toHaveBeenCalled();
    });

    it('counts for nothing when an interceptor holds during it, and arms every scan after that hold', async () => {
        await scan();
        let loaded;
        const result = await scanLeftToSillyTavern(async () => {
            holdLoreForNextScan(lighthouseLore);
            loaded = await scan();
            return loaded;
        });
        expect(result).toBeNull();
        expect(picksIn(loaded)).toEqual([lighthouseSent]);
    });

    it('runs one at a time', async () => {
        await scan();
        const inner = vi.fn();
        let innerResult;
        await scanLeftToSillyTavern(async () => { innerResult = await scanLeftToSillyTavern(inner); });
        expect(innerResult).toBeNull();
        expect(inner).not.toHaveBeenCalled();
    });
});

describe("the books added to the chat through LoreBase's Add to this chat (L1 of entity-lore.md)", () => {
    const CORAL_INDEX = {
        entries: {
            4: { uid: 4, key: ['reef'], content: 'The reef breaks at low tide.' },
            9: { uid: 9, key: ['coral'], content: 'Coral grows slowly.' },
        },
    };
    const addedTo = (...bookNames) => { host.context.chatMetadata = { vectfox_chat_lorebooks: bookNames }; };
    // As SillyTavern runs the listeners: those added as the extensions loaded, the added books' first, then the arming,
    // which is made the last.
    const loadAdded = async (loaded) => {
        for (const listener of host.addedListeners.worldinfo_entries_loaded) await listener(loaded);
        return loaded;
    };
    const fullScan = async (loaded = loadedScan()) => scan(await loadAdded(loaded));

    beforeEach(() => {
        host.worldNames.splice(0, host.worldNames.length, 'Harbor Atlas', 'Keeper Notes', 'Coral Index', 'Tide Tables');
        host.books = { 'Coral Index': CORAL_INDEX, 'Tide Tables': { entries: { 1: { uid: 1, key: ['tide'], content: 'High tide at noon.' } } } };
        host.settings.vectfox.lorebase_books['Coral Index'] = oneSelectionRecord({
            selectedUids: ['4'], lockedToChatIds: ['chat-harbor'], lockedToCharacterAvatars: [],
        });
    });

    it('is added as the extensions load, before the scan is armed, which is made the last once the app is ready', () => {
        expect(host.addedListeners.worldinfo_entries_loaded).toHaveLength(1);
        expect(host.addedListeners.worldinfo_entries_loaded[0]).not.toBe(host.listeners.worldinfo_entries_loaded);
    });

    it("adds each book to the scan's chat lore, as SillyTavern adds its Chat Lorebook, and LoreBase then decides their selected entries", async () => {
        addedTo('Coral Index', 'Tide Tables');
        const loaded = await fullScan();
        expect(loaded.chatLore.map(entry => [entry.world, entry.uid, entry.key])).toEqual([
            // Selected and locked here, so LoreBase decides it: its keys go.
            ['Coral Index', 4, []],
            ['Coral Index', 9, ['coral']],
            ['Tide Tables', 1, ['tide']],
        ]);
        expect(CORAL_INDEX.entries[4].key).toEqual(['reef']);
        expect(keysOf(loaded)).toEqual(KEYS_BLANKED);
    });

    it("adds nothing while LoreBase does not act: VectFox off, LoreBase's switch off, or Vector Storage's World Info search on (D12)", async () => {
        addedTo('Coral Index');
        host.settings.vectfox.enabled = false;
        expect((await loadAdded(loadedScan())).chatLore).toEqual([]);
        host.settings.vectfox.enabled = true;
        host.settings.vectfox.lorebase_enabled = false;
        expect((await loadAdded(loadedScan())).chatLore).toEqual([]);
        host.settings.vectfox.lorebase_enabled = true;
        host.isWorldInfoSearchOn = true;
        expect((await loadAdded(loadedScan())).chatLore).toEqual([]);
        expect(loadWorldInfo).not.toHaveBeenCalled();
    });

    it("adds no book a list of SillyTavern's loaded already, so it is scanned once, as SillyTavern's", async () => {
        addedTo('Harbor Atlas', 'Keeper Notes');
        const loaded = await loadAdded(loadedScan());
        expect(loaded.chatLore).toEqual([]);
        expect(loaded.globalLore).toHaveLength(3);
        expect(loadWorldInfo).not.toHaveBeenCalled();
    });

    it('adds nothing for a chat with no added books, nor for one whose field holds no book names', async () => {
        expect((await loadAdded(loadedScan())).chatLore).toEqual([]);
        host.context.chatMetadata = { vectfox_chat_lorebooks: 'Coral Index' };
        expect((await loadAdded(loadedScan())).chatLore).toEqual([]);
        host.context.chatMetadata = { vectfox_chat_lorebooks: [null, 7, ''] };
        expect((await loadAdded(loadedScan())).chatLore).toEqual([]);
        expect(loadWorldInfo).not.toHaveBeenCalled();
    });

    it('skips a book SillyTavern no longer has, saying so once, and a book that fails to load, saying why, and adds the rest', async () => {
        const failure = new Error('The server is down.');
        host.books['Tide Tables'] = failure;
        addedTo('Lost Charts', 'Tide Tables', 'Coral Index');
        const loaded = await loadAdded(loadedScan());
        expect(loaded.chatLore.map(entry => [entry.world, entry.uid])).toEqual([['Coral Index', 4], ['Coral Index', 9]]);
        expect(log.warn.mock.calls).toEqual([
            ['LoreBase: lorebook "Lost Charts" was added to this chat, but SillyTavern no longer has it, so it sends nothing. Unlink it on the WorldInfo page.'],
            ['LoreBase: lorebook "Tide Tables", added to this chat, could not be loaded, so this scan sends none of it:', failure],
        ]);
        await loadAdded(loadedScan());
        expect(log.warn.mock.calls.filter(([message]) => message.includes('Lost Charts'))).toHaveLength(1);
    });
});
