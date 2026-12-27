/**
 * LoreBase's delivery through SillyTavern's World Info scan (src/features/lorebase/lorebase-delivery.js, plan §5.7 and
 * §6.8 of InternalProject/Vectfox/plans/executed/lorebook-semantic-overhaul-passage-index.md): the listener is made the last
 * once the app is ready, and again each time the interceptor holds, after any listener added since; a reply's picks go
 * to the next scan in the same chat, and only to it; every scan blanks the keys of the entries LoreBase decides in the
 * books locked here (D11); while LoreBase does not act, with VectFox or its switch off or Vector Storage's World Info
 * search on (§5.9), the scan is left alone; and the tester's dry scan as SillyTavern alone (§5.10) is left alone too,
 * but never while a generation's scan is due, and never counted when an interceptor held during it. What SillyTavern's
 * scan did with each of a reply's picks is read from the ends of that reply's own scan's loops, whatever scans follow,
 * each before another extension's listener can take entries out of it.
 * And the books added to the chat through LoreBase's Add to this chat (L1 of InternalProject/Vectfox/plans/
 * entity-lore.md): added to every scan as chat lore before it is armed, only while LoreBase acts, each once, a book
 * SillyTavern lacks or cannot load skipped and said.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { oneSelectionRecord } from './lorebase-book-record.js';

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
}));

vi.mock('../src/sillytavern/chat.js', () => ({
    getContext: () => host.context,
    getCurrentChatId: () => host.chatId,
}));
vi.mock('../src/sillytavern/events.js', () => ({
    eventSource: {
        on: vi.fn((event, listener) => { (host.addedListeners[event] ??= []).push(listener); }),
        once: vi.fn((event, listener) => { if (event === 'app_ready') host.readyListeners.push(listener); }),
        makeFirst: vi.fn((event, listener) => { (host.addedListeners[event] ??= []).unshift(listener); }),
        makeLast: vi.fn((event, listener) => { host.listeners[event] = listener; }),
        emit: vi.fn(async () => {}),
    },
    event_types: {
        APP_READY: 'app_ready', WORLDINFO_ENTRIES_LOADED: 'worldinfo_entries_loaded', WORLDINFO_FORCE_ACTIVATE: 'worldinfo_force_activate',
        WORLDINFO_SCAN_DONE: 'worldinfo_scan_done',
    },
}));
vi.mock('../src/sillytavern/identifiers.js', () => ({ getCharaFilename: () => 'keeper-orrin' }));
vi.mock('../src/sillytavern/world-info.js', () => ({
    METADATA_KEY: 'world_info', getWorldInfoSettings: () => ({ world_info: { charLore: [] } }), characterLorebooks: () => [], selected_world_info: [],
    world_names: host.worldNames,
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
    holdLoreForNextScan, initializeLoreBaseDelivery, loreBasePicksCarriedBy, pickOutcomeOf, scanLeftToSillyTavern,
} = await import('../src/features/lorebase/lorebase-delivery.js');

// An extension that loaded before VectFox, whose work at a loop's end a test may set.
eventSource.on('worldinfo_scan_done', scanDone => host.atLoopEnd?.(scanDone));
initializeLoreBaseDelivery();

// A reply's lore with one pick, sent whole.
const lighthouseLore = { sentPicks: [{ bookName: 'Harbor Atlas', uid: 0, title: 'Lighthouse of Vell', hasFrame: false }] };
// The pick as the scan forces it: whole, inside LoreBase's block, in a tag named by its title.
const lighthouseBlock = {
    uid: 0, world: 'Harbor Atlas', key: ['lighthouse'], group: '', useProbability: false,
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
const forcedActivations = () => eventSource.emit.mock.calls.filter(([event]) => event === 'worldinfo_force_activate').map(([, forced]) => forced);
const keysOf = loaded => [...loaded.globalLore, ...loaded.characterLore].map(entry => entry.key);

beforeEach(() => {
    vi.clearAllMocks();
    host.chatId = 'chat-harbor';
    host.context = { characters: { 3: { name: 'Keeper Orrin', avatar: 'keeper-orrin.png' } }, characterId: '3' };
    host.isWorldInfoSearchOn = false;
    host.atLoopEnd = null;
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

describe('the scan listener', () => {
    it('is made the last to run once the app is ready, after the listeners extensions added as they loaded', () => {
        expect(host.readyListeners).toHaveLength(1);
        // The hold before each test came before the app was ready, which arms nothing.
        expect(eventSource.makeLast).not.toHaveBeenCalled();
        host.readyListeners[0]();
        expect(eventSource.makeLast).toHaveBeenCalledWith('worldinfo_entries_loaded', expect.any(Function));
    });

    it('is made the last again each time the interceptor holds, after a listener added since, such as a TavernHelper script', () => {
        const listener = host.listeners.worldinfo_entries_loaded;
        eventSource.makeLast.mockClear();
        holdLoreForNextScan(lighthouseLore);
        holdLoreForNextScan(null);
        expect(eventSource.makeLast.mock.calls).toEqual([['worldinfo_entries_loaded', listener], ['worldinfo_entries_loaded', listener]]);
    });
});

describe('a reply and the scan that follows (§5.7)', () => {
    it('blanks the keys of every entry LoreBase decides in the books locked here, and forces the pick whole, in its block', async () => {
        holdLoreForNextScan(lighthouseLore);
        const loaded = await scan();

        expect(keysOf(loaded)).toEqual([[], [], ['bell'], []]);
        expect(forcedActivations()).toEqual([[lighthouseBlock]]);
    });

    it("says which picks the entry carrying the scan's block holds, and none for another entry or after the next scan", async () => {
        holdLoreForNextScan(lighthouseLore);
        await scan();

        expect(loreBasePicksCarriedBy({ world: 'Harbor Atlas', uid: 0 })).toEqual([{ bookName: 'Harbor Atlas', uid: 0, title: 'Lighthouse of Vell', jevChance: null }]);
        expect(loreBasePicksCarriedBy({ world: 'Harbor Atlas', uid: 2 })).toBeNull();
        await scan();
        expect(loreBasePicksCarriedBy({ world: 'Harbor Atlas', uid: 0 })).toBeNull();
    });

    it('gives the picks to that scan alone: the next one blanks the same keys and forces nothing', async () => {
        holdLoreForNextScan(lighthouseLore);
        await scan();
        const next = await scan();

        expect(forcedActivations()).toHaveLength(1);
        expect(keysOf(next)).toEqual([[], [], ['bell'], []]);
    });

    it('holds nothing for a generation with no pick, so its scan sends no selected entry', async () => {
        holdLoreForNextScan(lighthouseLore);
        holdLoreForNextScan(null);
        const loaded = await scan();

        expect(forcedActivations()).toEqual([]);
        expect(keysOf(loaded)).toEqual([[], [], ['bell'], []]);
    });

    it('forces nothing for a reply whose pick named no entry', async () => {
        holdLoreForNextScan({ sentPicks: [] });
        await scan();
        expect(forcedActivations()).toEqual([]);
    });

    it("drops the picks when the chat changed before the scan, as that scan loads another chat's books", async () => {
        holdLoreForNextScan(lighthouseLore);
        host.chatId = 'chat-other';
        const loaded = await scan();

        expect(forcedActivations()).toEqual([]);
        // Not locked to this chat, Harbor Atlas is SillyTavern's here; Keeper Notes is locked to the character.
        expect(keysOf(loaded)).toEqual([['lighthouse'], ['tidewarden'], ['bell'], []]);
    });
});

describe('where LoreBase leaves the scan alone', () => {
    it('leaves every key and forces nothing while VectFox is off, and drops the picks held', async () => {
        holdLoreForNextScan(lighthouseLore);
        host.settings.vectfox.enabled = false;
        const loaded = await scan();
        expect(keysOf(loaded)).toEqual([['lighthouse'], ['tidewarden'], ['bell'], ['lamp']]);

        host.settings.vectfox.enabled = true;
        await scan();
        expect(forcedActivations()).toEqual([]);
    });

    it('leaves every key and forces nothing while LoreBase is off, its selections kept', async () => {
        holdLoreForNextScan(lighthouseLore);
        host.settings.vectfox.lorebase_enabled = false;
        const loaded = await scan();
        expect(keysOf(loaded)).toEqual([['lighthouse'], ['tidewarden'], ['bell'], ['lamp']]);
        expect(forcedActivations()).toEqual([]);
        expect(host.settings.vectfox.lorebase_books['Harbor Atlas'].selections[0].selectedEntries).toEqual(['0-1']);
    });

    it("leaves every key and forces nothing while Vector Storage's World Info search is on, as LoreBase sits out", async () => {
        holdLoreForNextScan(lighthouseLore);
        host.isWorldInfoSearchOn = true;
        const loaded = await scan();
        expect(keysOf(loaded)).toEqual([['lighthouse'], ['tidewarden'], ['bell'], ['lamp']]);
        expect(forcedActivations()).toEqual([]);
    });

    it('leaves the books locked nowhere here to their keys', async () => {
        host.settings.vectfox.lorebase_books['Keeper Notes'].selections[0].lockedToCharacterAvatars = ['someone-else.png'];
        host.settings.vectfox.lorebase_books['Harbor Atlas'].selections[0].lockedToChatIds = [];
        const loaded = await scan();
        expect(keysOf(loaded)).toEqual([['lighthouse'], ['tidewarden'], ['bell'], ['lamp']]);
    });

    it("blanks the keys of a book's selection in use here alone, the chat's lock before the character's, and leaves a book with none in use to its keys", async () => {
        const { 'Harbor Atlas': harbor, 'Keeper Notes': keeper } = host.settings.vectfox.lorebase_books;
        Object.assign(harbor.selections[0], { lockedToChatIds: [], lockedToCharacterAvatars: ['keeper-orrin.png'] });
        harbor.selections.push({ id: 'night', name: 'Night watch', selectedEntries: ['1'], lockedToChatIds: ['chat-harbor'], lockedToCharacterAvatars: [] });
        keeper.selections[0].lockedToCharacterAvatars = [];
        keeper.selections.push({ id: 'elsewhere', name: 'Elsewhere', selectedEntries: ['7'], lockedToChatIds: ['chat-other'], lockedToCharacterAvatars: [] });
        const loaded = await scan();
        expect(keysOf(loaded)).toEqual([['lighthouse'], [], ['bell'], ['lamp']]);
    });
});

describe("what SillyTavern's scan did with a reply's picks (§5.10)", () => {
    const [lighthousePick] = lighthouseLore.sentPicks;
    /** The end of a scan's loop, as SillyTavern tells it, the entries it activated added to the scan's own map. */
    const loopEnds = ({ reached = [], activated = [], isOverBudget = false, entries = new Map() } = {}) => {
        for (const entry of activated) entries.set(`${entry.world}.${entry.uid}`, entry);
        const scanDone = { new: { all: reached }, activated: { entries }, budget: { overflowed: isOverBudget } };
        for (const listener of host.addedListeners.worldinfo_scan_done) listener(scanDone);
        return entries;
    };
    const forcedBlock = () => forcedActivations().at(-1)[0];
    /** The entry as SillyTavern activates it: every macro in its text replaced. */
    const withMacrosReplaced = entry => ({ ...entry, content: entry.content.replaceAll('{{user}}', 'Wren').replaceAll(/\{\{random::[^}]+\}\}/gu, 'gull') });

    it('finds a pick in the prompt whose macros SillyTavern replaced as it activated the block (#40)', async () => {
        const loaded = loadedScan();
        loaded.globalLore[0].content = '{{user}} keeps the lamp with a {{random::gull::tern}}.';
        holdLoreForNextScan(lighthouseLore);
        await scan(loaded);
        const activated = withMacrosReplaced(forcedBlock());
        expect(activated.content).toContain('Wren keeps the lamp with a gull.');
        loopEnds({ reached: [activated], activated: [activated] });
        expect(pickOutcomeOf(lighthouseLore, lighthousePick)).toBe('in_prompt');
    });

    it('says what kept the pick out when the scan activated no entry: the budget, or the filters of its entry', async () => {
        holdLoreForNextScan(lighthouseLore);
        await scan();
        loopEnds({ reached: [forcedBlock()], isOverBudget: true });
        expect(pickOutcomeOf(lighthouseLore, lighthousePick)).toBe('cut');

        holdLoreForNextScan(lighthouseLore);
        await scan();
        loopEnds();
        expect(pickOutcomeOf(lighthouseLore, lighthousePick)).toBe('filtered');
    });

    it('says a pick was removed when another extension disabled its entry as the scan loaded it', async () => {
        const loaded = loadedScan();
        loaded.globalLore[0].disable = true;
        holdLoreForNextScan(lighthouseLore);
        await scan(loaded);
        expect(forcedActivations()).toEqual([]);
        loopEnds();
        expect(pickOutcomeOf(lighthouseLore, lighthousePick)).toBe('removed');
    });

    it("says a pick was removed when another extension's own listener takes its block out of the loop's lists, as MagVarUpdate does", async () => {
        holdLoreForNextScan(lighthouseLore);
        await scan();
        const block = forcedBlock();
        host.atLoopEnd = ({ new: { all }, activated }) => {
            all.splice(0);
            activated.entries.clear();
        };
        loopEnds({ reached: [block], activated: [block] });
        expect(pickOutcomeOf(lighthouseLore, lighthousePick)).toBe('removed');
    });

    it("keeps to the reply's own scan: not one before its picks, nor a quiet or dry one after, nor the tester's as SillyTavern alone", async () => {
        const lore = { sentPicks: [...lighthouseLore.sentPicks] };
        await scan();
        holdLoreForNextScan(lore);
        loopEnds();
        expect(pickOutcomeOf(lore, lighthousePick)).toBeNull();

        await scan();
        const block = forcedBlock();
        await scanLeftToSillyTavern(async () => loopEnds({ reached: [block], isOverBudget: true }));
        expect(pickOutcomeOf(lore, lighthousePick)).toBeNull();
        const entries = loopEnds({ reached: [block], activated: [block] });
        expect(pickOutcomeOf(lore, lighthousePick)).toBe('in_prompt');

        // A quiet generation's scan, which holds no pick, then the end of a loop of it that activates nothing.
        holdLoreForNextScan(null);
        await scan();
        loopEnds({ isOverBudget: true });
        expect(pickOutcomeOf(lore, lighthousePick)).toBe('in_prompt');

        // Another extension's cut after the reply's last loop, on the scan's own map.
        entries.delete('Harbor Atlas.0');
        expect(pickOutcomeOf(lore, lighthousePick)).toBe('removed');
    });

    it('says nothing when no scan took the picks: the chat changed, or LoreBase was turned off, before it', async () => {
        const lore = { sentPicks: [...lighthouseLore.sentPicks] };
        holdLoreForNextScan(lore);
        host.chatId = 'chat-other';
        await scan();
        loopEnds();
        expect(pickOutcomeOf(lore, lighthousePick)).toBeNull();

        host.chatId = 'chat-harbor';
        holdLoreForNextScan(lore);
        host.settings.vectfox.lorebase_enabled = false;
        await scan();
        loopEnds();
        expect(pickOutcomeOf(lore, lighthousePick)).toBeNull();
    });
});

describe("the tester's scan as SillyTavern alone (§5.10)", () => {
    it('leaves that scan unarmed, every key kept and nothing forced, once the scan due since the last hold went', async () => {
        await scan();
        eventSource.emit.mockClear();
        const loaded = await scanLeftToSillyTavern(() => scan());
        expect(keysOf(loaded)).toEqual([['lighthouse'], ['tidewarden'], ['bell'], ['lamp']]);
        expect(forcedActivations()).toEqual([]);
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
        eventSource.emit.mockClear();
        const result = await scanLeftToSillyTavern(async () => {
            holdLoreForNextScan(lighthouseLore);
            return scan();
        });
        expect(result).toBeNull();
        expect(forcedActivations()).toEqual([[lighthouseBlock]]);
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
        expect(keysOf(loaded)).toEqual([[], [], ['bell'], []]);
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
