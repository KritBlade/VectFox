/**
 * A run on a window record that keeps only what its collection cannot show (InternalProject/Vectfox/plans/
 * eventbase-window-record.md): once trimmed, a run reads no window the events show; it stops before reading when the
 * record was trimmed and the events cannot be read, and goes on with the record alone when it never was; a window whose
 * only event was removed stays read. And a collection with no event in it: a window that found none is read once, while
 * one whose events were deleted outside VectFox is read again, which a yellow toast says when the record held more than
 * a few windows.
 *
 * Drives the real runEventBaseIngestion with the real window record and the windows its events show; only ST, the LLM
 * extractor and the vector backend are stubbed. The stub backend keeps its points in `state.points`.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

const state = vi.hoisted(() => ({
    extensionSettings: { vectfox: {} },
    points: [],
    clock: 1000,
    // The open chat, which story order reads (src/shared/chat-messages.js).
    chat: [],
    isListingRefused: false,
    // The first message of each window the extractor finds no event in.
    windowsWithoutEvent: new Set(),
}));

vi.mock('../../../../../script.js', () => ({
    setExtensionPrompt: vi.fn(), extension_prompts: {}, getCurrentChatId: () => 'record-chat', substituteParams: (s) => s,
    saveSettingsDebounced: vi.fn(), getRequestHeaders: () => ({}),
}));
vi.mock('../../../../extensions.js', () => ({ extension_settings: state.extensionSettings, getContext: () => ({ chat: state.chat, chatMetadata: {} }) }));
vi.mock('../src/shared/collection-ids.js', () => ({
    getChatUUID: () => 'record-chat-uuid',
    parseRegistryKey: (k) => (k.includes(':') ? { backend: k.slice(0, k.indexOf(':')), collectionId: k.slice(k.indexOf(':') + 1) } : { backend: '', collectionId: k }),
    COLLECTION_PREFIXES: { VECTFOX_ARCHIVE_EVENT: 'vf_archiveevent_', VECTFOX_EVENTBASE: 'vf_eventbase_' },
    buildRegistryKey: (id) => `qdrant:${id}`, buildEventBaseCollectionId: () => 'vf_eventbase_record_chat', getRegistryBackend: () => 'qdrant',
    parseCollectionId: () => ({ scope: 'chat' }),
}));
vi.mock('../src/features/collections/collection-loader.js', () => ({
    getCollectionRegistry: () => [], registerCollection: vi.fn(), getCollectionListing: vi.fn(),
    collectionNameOf: registryKey => `💬 Chat: ${registryKey.split('_').pop()}`,
}));
vi.mock('../src/features/vector-backend/vector-api.js', () => ({
    queryCollection: vi.fn(), updateChunkMetadata: vi.fn(),
    insertVectorItems: vi.fn(async (collectionId, items) => {
        state.points.push(...items.map(({ hash, text, metadata }) => ({ hash, text, metadata })));
    }),
    deleteVectorItems: vi.fn(async (collectionId, hashes) => {
        state.points = state.points.filter(point => !hashes.includes(point.hash));
    }),
    getSavedHashes: async () => state.points.map(point => point.hash),
}));
vi.mock('../src/shared/constants.js', () => ({ EVENTBASE_PROMPT_TAG: '3_vectfox_eventbase' }));
vi.mock('../src/features/eventbase/eventbase-schema.js', () => ({
    EventBaseFatalError: class extends Error { constructor(message, code = 'fatal') { super(message); this.code = code; } },
    EventBaseExtractionError: class extends Error {}, buildEmbedText: (e) => e.summary,
}));
vi.mock('../src/features/eventbase/eventbase-extractor.js', async () => {
    const { hashSourceMessage } = await import('../src/features/eventbase/eventbase-message-hash.js');
    return {
        extractionCallQueue: () => ({ run: call => call() }),
        extractEvents: vi.fn(async ({ messages, windowStart, windowEnd }) => {
            state.clock += 1000;
            if (state.windowsWithoutEvent.has(windowStart)) return [];
            return [{
                event_id: `eb_${state.clock}_${windowStart}_0_t`,
                importance: 5,
                summary: messages.map(message => message.mes).join(' | '),
                source_window_start: windowStart,
                source_window_end: windowEnd,
                source_message_hashes: messages.map(hashSourceMessage),
                window_event_order: 0,
                created_at: state.clock,
            }];
        }),
    };
});
vi.mock('../src/features/eventbase/eventbase-chat-collections.js', async () => {
    const { setCollectionMeta } = await import('../src/features/collections/collection-metadata.js');
    return {
        collectionInUse: () => ({ collection: null, reason: 'no-collection', collections: [], lockedElsewhere: [] }),
        noCollectionInUseText: () => null, resolveEventBaseRunTarget: () => null,
        sharedCollectionsLockedHere: () => ({ otherChats: [], archives: [] }),
        useChatCollection: vi.fn(registryKey => setCollectionMeta(registryKey, { scope: 'chat' })),
    };
});
vi.mock('../src/features/vector-backend/backend-registry.js', () => ({
    getBackend: async () => ({ listChunks: async () => {
        if (state.isListingRefused) throw new Error('Qdrant is not answering');
        return { items: state.points.map(point => ({ hash: point.hash, text: point.text, metadata: point.metadata })) };
    } }),
}));
vi.mock('../src/features/eventbase/eventbase-retrieval.js', () => ({ retrieveEvents: vi.fn() }));
vi.mock('../src/features/eventbase/agentic-retrieval.js', () => ({ retrieveEventsForTurn: vi.fn() }));
vi.mock('../src/features/eventbase/eventbase-injection.js', () => ({ formatEventsForInjectionDetailed: vi.fn() }));
vi.mock('../src/features/collections/collection-metadata.js', async (importOriginal) => ({
    ...(await importOriginal()),
    isCollectionEnabled: () => true, isCollectionActiveHere: () => true,
    setCollectionLock: vi.fn(), getChatLockedCollections: () => [],
}));
vi.mock('../src/shared/progress-tracker.js', () => ({
    progressTracker: new Proxy({}, { get: (methods, name) => (methods[name] ??= vi.fn()) }),
}));
vi.mock('../src/sillytavern/log.js', () => ({ log: { lifecycle: vi.fn(), verbose: vi.fn(), trace: vi.fn(), warn: vi.fn(), error: vi.fn(), domain: vi.fn(), enabled: () => false } }));

// SillyTavern modules the feature barrels reach; nothing this test runs uses them. SECRET_KEYS is
// read when embedding/providers.js loads.
vi.mock('../../../../openai.js', () => ({}));
vi.mock('../../../../secrets.js', () => ({ SECRET_KEYS: {} }));
vi.mock('../../../../textgen-settings.js', () => ({}));
vi.mock('../../../../utils.js', () => ({}));

const { runEventBaseIngestion, EVENT_WINDOWS_UNREAD } = await import('../src/features/eventbase/eventbase-workflow.js');
const { clearCachesForDeletedOrImportedCollection, keepWindowsOfRemovedEvents, loadEventWindows, readEventBaseProgress } = await import('../src/features/eventbase/eventbase-store.js');
const { extractEvents } = await import('../src/features/eventbase/eventbase-extractor.js');

const SETTINGS = { eventbase_window_size: 2, eventbase_window_overlap: 0, eventbase_min_importance_store: 1 };

/** Messages `from` to `to` of the story, inclusive. */
const story = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => ({
    name: (from + i) % 2 === 0 ? 'Bot' : 'User', is_user: (from + i) % 2 === 1, mes: `message ${from + i}`,
}));

let chatNumber = 0;
const newChatUUID = () => `record-chat-uuid-${++chatNumber}`;
const collectionIdOf = chatUUID => `vf_eventbase_record_${chatUUID}`;
const collectionKeyOf = chatUUID => `qdrant:${collectionIdOf(chatUUID)}`;

const vectorize = (messages, chatUUID, { isAutoSync = false } = {}) => runEventBaseIngestion({
    messages, chatUUID, settings: SETTINGS, isAutoSync, parallelWindows: 8, collectionIdOverride: collectionIdOf(chatUUID),
});

/** The first message of each window sent to the extractor, counted from 0. */
const windowsSent = () => extractEvents.mock.calls.map(([{ windowStart }]) => windowStart).sort((a, b) => a - b);

/** As after a page reload: what is in memory of the collection's events is gone, and the next load reads them. */
const reload = chatUUID => clearCachesForDeletedOrImportedCollection(collectionIdOf(chatUUID));

beforeEach(() => {
    globalThis.toastr = { info: vi.fn(), error: vi.fn(), success: vi.fn(), warning: vi.fn() };
    state.points = [];
    state.clock = 1000;
    state.extensionSettings.vectfox = {};
    state.chat = [];
    state.isListingRefused = false;
    state.windowsWithoutEvent = new Set();
    vi.clearAllMocks();
});

describe('a run on a collection with no event in it', () => {
    /** The windows a run sends to the extractor, by their first message. */
    const readBy = async (messages, chatUUID, options) => {
        extractEvents.mockClear();
        await vectorize(messages, chatUUID, options);
        return windowsSent();
    };

    it('reads a greeting that holds no event once, whatever number of auto-sync runs follow, after a reload too', async () => {
        const chatUUID = newChatUUID();
        state.windowsWithoutEvent.add(0);
        expect(await readBy(story(0, 1), chatUUID, { isAutoSync: true })).toEqual([0]);
        expect(await readBy(story(0, 1), chatUUID, { isAutoSync: true })).toEqual([]);
        expect(await readBy(story(0, 2), chatUUID, { isAutoSync: true })).toEqual([]);
        reload(chatUUID);
        expect(await readBy(story(0, 2), chatUUID, { isAutoSync: true })).toEqual([]);
        // The user's next message settles the first turn, the only window read then.
        expect(await readBy(story(0, 3), chatUUID, { isAutoSync: true })).toEqual([1]);
        expect(state.points).toHaveLength(1);
    });

    it('reads every window that found no event once, before the first event is stored', async () => {
        const chatUUID = newChatUUID();
        state.windowsWithoutEvent = new Set([0, 1, 3]);
        expect(await readBy(story(0, 4), chatUUID)).toEqual([0, 1, 3]);
        expect(await readBy(story(0, 6), chatUUID)).toEqual([5]);
    });

    it('reads the whole chat again once its events were deleted outside VectFox, the windows that found none too', async () => {
        const chatUUID = newChatUUID();
        state.windowsWithoutEvent.add(0);
        expect(await readBy(story(0, 4), chatUUID)).toEqual([0, 1, 3]);
        expect(readEventBaseProgress(collectionKeyOf(chatUUID)).isKnownEmpty).toBeUndefined();
        state.points = [];
        reload(chatUUID);
        expect(await readBy(story(0, 4), chatUUID)).toEqual([0, 1, 3]);
        expect(state.points).toHaveLength(2);
    });

    it('says once in a toast that the collection lost its events, unless its record held only a few windows', async () => {
        const [longChat, shortChat] = [newChatUUID(), newChatUUID()];
        await vectorize(story(0, 10), longChat);
        state.points = [];
        reload(longChat);
        await vectorize(story(0, 10), longChat);
        expect(globalThis.toastr.warning).toHaveBeenCalledTimes(1);
        expect(globalThis.toastr.warning.mock.calls[0][0]).toContain('holds no events any more');
        await vectorize(story(0, 10), longChat);
        state.points = [];
        await vectorize(story(0, 4), shortChat);
        state.points = [];
        reload(shortChat);
        await vectorize(story(0, 4), shortChat);
        expect(globalThis.toastr.warning).toHaveBeenCalledTimes(1);
    });

    it('reads the chat again after an insert that failed, as it can still have stored some of its events', async () => {
        const chatUUID = newChatUUID();
        const { insertVectorItems } = await import('../src/features/vector-backend/vector-api.js');
        state.windowsWithoutEvent.add(0);
        await readBy(story(0, 0), chatUUID);
        expect(readEventBaseProgress(collectionKeyOf(chatUUID)).isKnownEmpty).toBe(true);
        const store = insertVectorItems.getMockImplementation();
        insertVectorItems.mockRejectedValue(new Error('Qdrant is not answering'));
        vi.useFakeTimers();
        try {
            const failing = expect(vectorize(story(0, 2), chatUUID)).rejects.toThrow('Qdrant is not answering');
            await vi.runAllTimersAsync();
            await failing;
        } finally {
            vi.useRealTimers();
            insertVectorItems.mockImplementation(store);
        }
        expect(await readBy(story(0, 2), chatUUID)).toEqual([0, 1]);
        expect(state.points).toHaveLength(1);
    });
});

describe('a run on a record trimmed to what its events cannot show', () => {
    it('reads nothing again: the events show the windows the record dropped', async () => {
        const chatUUID = newChatUUID();
        await vectorize(story(0, 4), chatUUID);
        expect(readEventBaseProgress(collectionKeyOf(chatUUID)).extractedWindows).toHaveLength(3);

        reload(chatUUID);
        await loadEventWindows(collectionKeyOf(chatUUID), SETTINGS);
        expect(readEventBaseProgress(collectionKeyOf(chatUUID))).toMatchObject({ isTrimmed: true });
        expect(readEventBaseProgress(collectionKeyOf(chatUUID)).extractedWindows).toBeUndefined();
        extractEvents.mockClear();

        reload(chatUUID);
        await vectorize(story(0, 6), chatUUID);
        expect(windowsSent()).toEqual([5]);
    });

    it('stops before reading when the events cannot be read, and sends no window', async () => {
        const chatUUID = newChatUUID();
        await vectorize(story(0, 4), chatUUID);
        reload(chatUUID);
        await loadEventWindows(collectionKeyOf(chatUUID), SETTINGS);
        extractEvents.mockClear();

        reload(chatUUID);
        state.isListingRefused = true;
        const stop = await vectorize(story(0, 6), chatUUID).catch(error => error);
        expect(stop).toMatchObject({ code: EVENT_WINDOWS_UNREAD });
        expect(extractEvents).not.toHaveBeenCalled();
        // The user reads the collection by its name; the database's own words are kept for the console.
        expect(stop.message).toContain(`"💬 Chat: ${chatUUID.split('_').pop()}"`);
        expect(stop.message).not.toContain(collectionIdOf(chatUUID));
        expect(stop.message).not.toContain('Qdrant is not answering');
        expect(stop.problem).toContain('Qdrant is not answering');
    });

    it('goes on with the record alone when it was never trimmed, as the record holds every window read', async () => {
        const chatUUID = newChatUUID();
        await vectorize(story(0, 2), chatUUID);
        extractEvents.mockClear();

        reload(chatUUID);
        state.isListingRefused = true;
        await vectorize(story(0, 4), chatUUID);
        expect(windowsSent()).toEqual([3]);
    });

    it('keeps a window read after its only event is removed, so the next run does not write it again', async () => {
        const chatUUID = newChatUUID();
        await vectorize(story(0, 4), chatUUID);
        reload(chatUUID);
        await loadEventWindows(collectionKeyOf(chatUUID), SETTINGS);
        const removed = state.points.filter(point => point.metadata.source_window_start === 0);
        state.points = state.points.filter(point => !removed.includes(point));
        keepWindowsOfRemovedEvents(collectionIdOf(chatUUID), removed.map(point => point.metadata), SETTINGS);
        extractEvents.mockClear();

        reload(chatUUID);
        await vectorize(story(0, 4), chatUUID);
        expect(windowsSent()).toEqual([]);
    });
});
