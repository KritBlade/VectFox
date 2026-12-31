/**
 * Auto-sync reads whole turns from its start marker on. Whatever window size stamped the marker, as
 * max(source_window_end) + 1 or the chat's length at Keep up from here leave it, a window starts at the turn it falls
 * in, so auto-sync skips no message after it and reads again at most the one before it. The quick-exit and the AutoSync
 * page's status count windows the same way. The stamp counts the chat as a run does, and goes no earlier than the place
 * it is given. A new Auto-sync window size moves the marker on to the first unread message, and a run moves it back over
 * the message before it when that one was read and has changed since. The greeting is a window of its own, read whenever
 * auto-sync was on from the start. A collection read with its windows counted from the greeting goes on with whole
 * turns, nothing of it read again but the message where the two meet.
 *
 * Drives the real runEventBaseIngestion and stampAutoSyncMarker with the real window record, tip and marker; only ST,
 * the LLM extractor and the vector backend are stubbed. The stub backend keeps its points in `state.points`.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

const state = vi.hoisted(() => ({
    extensionSettings: { vectfox: {} },
    points: [],
    chat: [],
    clock: 1000,
}));

vi.mock('../../../../../script.js', () => ({
    setExtensionPrompt: vi.fn(), extension_prompts: {}, getCurrentChatId: () => 'marker-chat', substituteParams: (s) => s,
    saveSettingsDebounced: vi.fn(), getRequestHeaders: () => ({}),
}));
vi.mock('../../../../extensions.js', () => ({ extension_settings: state.extensionSettings, getContext: () => ({ chat: state.chat }) }));
vi.mock('../src/shared/collection-ids.js', () => ({
    getChatUUID: () => 'marker-chat-uuid', parseRegistryKey: (k) => ({ collectionId: k }),
    COLLECTION_PREFIXES: { VECTFOX_ARCHIVE_EVENT: 'vf_archiveevent_', VECTFOX_EVENTBASE: 'vf_eventbase_' },
    buildRegistryKey: (id) => `qdrant:${id}`, buildEventBaseCollectionId: () => 'vf_eventbase_marker_chat', getRegistryBackend: () => 'qdrant',
    parseCollectionId: () => ({ scope: 'chat' }),
}));
vi.mock('../src/features/collections/collection-loader.js', () => ({ getCollectionRegistry: () => [], registerCollection: vi.fn(), getCollectionListing: vi.fn() }));
vi.mock('../src/features/vector-backend/vector-api.js', () => ({
    queryCollection: vi.fn(), insertVectorItems: vi.fn(), updateChunkMetadata: vi.fn(),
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
vi.mock('../src/features/eventbase/eventbase-store.js', async (importOriginal) => {
    const original = await importOriginal();
    return {
        ...original,
        insertEvents: vi.fn(async (events) => {
            state.points.push(...events.map(event => ({ hash: original.eventPointHash(event.event_id), text: event.summary, metadata: { ...event, eventbase: true } })));
        }),
    };
});
vi.mock('../src/features/vector-backend/backend-registry.js', () => ({
    getBackend: async () => ({ listChunks: async () => ({ items: state.points.map(point => ({ hash: point.hash, text: point.text, metadata: point.metadata })) }) }),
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

const { isChatFullyVectorized, runEventBaseIngestion } = await import('../src/features/eventbase/eventbase-workflow.js');
const { autoSyncTurnWindowsStart, getAutoSyncMarker, markWindowExtracted, moveAutoSyncMarkerBack, moveAutoSyncMarkerForward, setVectorizationTip, stampAutoSyncMarker, writeEventBaseProgress } = await import('../src/features/eventbase/eventbase-store.js');
const { extractEvents } = await import('../src/features/eventbase/eventbase-extractor.js');
const { hashSourceMessage } = await import('../src/features/eventbase/eventbase-message-hash.js');

// Vectorize Content reads windows of 2. Auto-sync reads the AutoSync page's turns, two messages each, and holds back
// what the user's next message has not settled.
const settingsAtTurns = turns => ({ eventbase_window_size: 2, eventbase_window_overlap: 0, eventbase_min_importance_store: 1, eventbase_autosync_window_turns: turns });
const SETTINGS = settingsAtTurns(1);

/** Messages `from` to `to` of the story, inclusive. */
const story = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => ({
    name: (from + i) % 2 === 0 ? 'Bot' : 'User', is_user: (from + i) % 2 === 1, mes: `message ${from + i}`,
}));

let chatNumber = 0;
const newChatUUID = () => `marker-chat-uuid-${++chatNumber}`;
const collectionIdOf = chatUUID => `vf_eventbase_marker_${chatUUID}`;
const collectionKeyOf = chatUUID => `qdrant:${collectionIdOf(chatUUID)}`;

const vectorize = (messages, chatUUID) => runEventBaseIngestion({
    messages, chatUUID, settings: SETTINGS, isAutoSync: false, parallelWindows: 8, collectionIdOverride: collectionIdOf(chatUUID),
});
const autoSync = (messages, chatUUID, turns = 1) => runEventBaseIngestion({
    messages, chatUUID, settings: settingsAtTurns(turns), isAutoSync: true, parallelWindows: 1, collectionIdOverride: collectionIdOf(chatUUID),
    windowSizeOverride: turns * 2, windowOverlapOverride: 0,
});

/** The messages of each window sent to the extractor, in the order sent. */
const windowsRead = () => extractEvents.mock.calls.map(([{ messages }]) => messages.map(message => message.mes));

beforeEach(() => {
    globalThis.toastr = { info: vi.fn(), error: vi.fn(), success: vi.fn(), warning: vi.fn() };
    state.points = [];
    state.chat = [];
    state.clock = 1000;
    state.extensionSettings.vectfox = {};
    vi.clearAllMocks();
});

describe('auto-sync from its marker', () => {
    it('reads from the marker at a new window size, neither reading the messages before it again nor skipping those after it', async () => {
        const chatUUID = newChatUUID();
        const registryKey = collectionKeyOf(chatUUID);
        // The greeting and the first turn read at a window of 2; auto-sync then reads at 2 turns, a window of 4.
        await vectorize(story(0, 2), chatUUID);
        expect(await stampAutoSyncMarker(registryKey, SETTINGS, { floor: 3 })).toBe(3);
        expect(autoSyncTurnWindowsStart(registryKey, 4)).toBe(3);
        extractEvents.mockClear();

        // 11 messages, the latest 4 held back: the window of messages 3 to 6 is read.
        await autoSync(story(0, 10), chatUUID, 2);
        expect(windowsRead()).toEqual([['message 3', 'message 4', 'message 5', 'message 6']]);

        // The user's message 11 settles them all: the next window, of messages 7 to 10.
        extractEvents.mockClear();
        await autoSync(story(0, 11), chatUUID, 2);
        expect(windowsRead()).toEqual([['message 7', 'message 8', 'message 9', 'message 10']]);
    });

    it('reads the first turn after Keep up from here, and leaves the messages before it to Catch up', async () => {
        const chatUUID = newChatUUID();
        const registryKey = collectionKeyOf(chatUUID);
        // Messages 0 to 4 read, then Keep up from here at 13 messages: 5 to 12 are left unread on purpose.
        await vectorize(story(0, 4), chatUUID);
        state.chat = story(0, 12);
        expect(await stampAutoSyncMarker(registryKey, SETTINGS, { floor: 'chatLength' })).toBe(13);
        extractEvents.mockClear();

        // Messages 13 and 14 are the latest turn, held back.
        await autoSync(story(0, 14), chatUUID);
        expect(windowsRead()).toEqual([]);

        // The user's next message settles them: messages 13 and 14 are read.
        await autoSync(story(0, 15), chatUUID);
        expect(windowsRead()).toEqual([['message 13', 'message 14']]);

        // The status counts windows as the run does: up to date, and still once message 15 starts the next window.
        const turnWindowsStart = autoSyncTurnWindowsStart(registryKey, 2);
        expect(isChatFullyVectorized(story(0, 14), SETTINGS, registryKey, 2, 0, turnWindowsStart)).toBe(true);
        expect(isChatFullyVectorized(story(0, 15), SETTINGS, registryKey, 2, 0, turnWindowsStart)).toBe(true);

        // And the next run with nothing new takes the quick-exit, building no window.
        extractEvents.mockClear();
        expect(await autoSync(story(0, 16), chatUUID)).toEqual({ eventsExtracted: 0, windowsProcessed: 0, windowsSkipped: 0 });
        expect(windowsRead()).toEqual([]);

        // Catch up in Vectorize Content reads the messages Keep up from here left unread, marker or not.
        extractEvents.mockClear();
        await vectorize(story(0, 16), chatUUID);
        expect(extractEvents.mock.calls.map(([{ windowStart }]) => windowStart).sort((a, b) => a - b)).toEqual([5, 7, 9, 11, 15]);
    });

    it('reads the whole turn after Keep up from here pressed between the user\'s message and its reply', async () => {
        const chatUUID = newChatUUID();
        const registryKey = collectionKeyOf(chatUUID);
        await vectorize(story(0, 4), chatUUID);
        // 14 messages, the user's message 13 the newest, so the marker falls on its reply, message 14.
        state.chat = story(0, 13);
        expect(await stampAutoSyncMarker(registryKey, SETTINGS, { floor: 'chatLength' })).toBe(14);
        extractEvents.mockClear();

        await autoSync(story(0, 15), chatUUID);
        expect(windowsRead()).toEqual([['message 13', 'message 14']]);
    });
});

describe('the turn a message of the user settles', () => {
    it('is read whole as soon as that message is in, and not while its reply is the newest', async () => {
        const chatUUID = newChatUUID();
        await vectorize(story(0, 2), chatUUID);
        await stampAutoSyncMarker(collectionKeyOf(chatUUID), SETTINGS, { floor: 3 });
        extractEvents.mockClear();

        // The reply, message 4, is the newest: it can still be swiped.
        await autoSync(story(0, 4), chatUUID);
        expect(windowsRead()).toEqual([]);

        await autoSync(story(0, 5), chatUUID);
        expect(windowsRead()).toEqual([['message 3', 'message 4']]);
    });
});

describe('the greeting', () => {
    it('is read by Vectorize Content when it is the only message, and not again with the first turn', async () => {
        const chatUUID = newChatUUID();
        await vectorize(story(0, 0), chatUUID);
        expect(windowsRead()).toEqual([['message 0']]);

        extractEvents.mockClear();
        await vectorize(story(0, 2), chatUUID);
        expect(windowsRead()).toEqual([['message 1', 'message 2']]);
    });

    it.each([0, 1])('is read by auto-sync turned on with only the greeting there, its marker at %i, once the user answers it', async (marker) => {
        const chatUUID = newChatUUID();
        state.chat = story(0, 0);
        expect(await stampAutoSyncMarker(collectionKeyOf(chatUUID), SETTINGS, { floor: marker })).toBe(marker);

        // Alone it can still be swiped for another greeting.
        await autoSync(story(0, 0), chatUUID);
        expect(windowsRead()).toEqual([]);

        await autoSync(story(0, 1), chatUUID);
        expect(windowsRead()).toEqual([['message 0']]);

        extractEvents.mockClear();
        await autoSync(story(0, 3), chatUUID);
        expect(windowsRead()).toEqual([['message 1', 'message 2']]);
    });

    it('is read at every window size of auto-sync, before the first window of turns is full', async () => {
        const chatUUID = newChatUUID();
        await autoSync(story(0, 3), chatUUID, 3);
        expect(windowsRead()).toEqual([['message 0']]);
    });
});

describe('a collection an earlier version read, its windows counted from the greeting', () => {
    /** As VectFox up to 4.1.34 read these messages at a window of 2: messages 0 and 1, 2 and 3... with an event each. */
    const readByEarlierVersion = (messages, chatUUID) => {
        for (let start = 0; start + 2 <= messages.length; start += 2) {
            const hashes = messages.slice(start, start + 2).map(hashSourceMessage);
            markWindowExtracted(hashes, collectionKeyOf(chatUUID));
            state.points.push({ hash: 9000 + start, text: `event of window ${start}`, metadata: {
                event_id: `eb_1_${start}_0_earlier`, eventbase: true, source_window_start: start, source_window_end: start + 1, source_message_hashes: hashes, created_at: 1,
            } });
        }
        setVectorizationTip(collectionKeyOf(chatUUID), messages.length - (messages.length % 2));
    };

    it('goes on with whole turns under auto-sync, reading one message twice and no other', async () => {
        const chatUUID = newChatUUID();
        const registryKey = collectionKeyOf(chatUUID);
        readByEarlierVersion(story(0, 9), chatUUID);
        expect(await stampAutoSyncMarker(registryKey, SETTINGS, { floor: 10 })).toBe(10);
        extractEvents.mockClear();

        await autoSync(story(0, 11), chatUUID);
        expect(windowsRead()).toEqual([['message 9', 'message 10']]);

        extractEvents.mockClear();
        await autoSync(story(0, 13), chatUUID);
        expect(windowsRead()).toEqual([['message 11', 'message 12']]);
        // Every event of the earlier version stays.
        expect(state.points.filter(point => point.hash >= 9000 && point.hash < 9010)).toHaveLength(5);
    });

    it('is caught up by Vectorize Content the same way', async () => {
        const chatUUID = newChatUUID();
        readByEarlierVersion(story(0, 9), chatUUID);

        await vectorize(story(0, 14), chatUUID);
        expect(windowsRead().sort()).toEqual([['message 11', 'message 12'], ['message 13', 'message 14'], ['message 9', 'message 10']]);
    });

    it('is read whole when it holds every message, so no window is sent', async () => {
        const chatUUID = newChatUUID();
        readByEarlierVersion(story(0, 9), chatUUID);

        await vectorize(story(0, 9), chatUUID);
        expect(windowsRead()).toEqual([]);
        expect(isChatFullyVectorized(story(0, 9), SETTINGS, collectionKeyOf(chatUUID), 2, 0)).toBe(true);
    });
});

describe('the auto-sync start marker\'s stamp', () => {
    it('counts the chat as a run does, leaving out messages with no text', async () => {
        const chatUUID = newChatUUID();
        const registryKey = collectionKeyOf(chatUUID);
        // 8 messages, one of them with no text: a run reads 7, at positions 0 to 6.
        state.chat = [...story(0, 4), { name: 'Bot', is_user: false, mes: '' }, ...story(5, 6)];

        expect(await stampAutoSyncMarker(registryKey, SETTINGS, { floor: 'chatLength' })).toBe(7);
        expect(getAutoSyncMarker(registryKey)).toBe(7);
    });

    it('goes to the place given when it is past the last event, and stays after that event when it is not', async () => {
        const chatUUID = newChatUUID();
        const registryKey = collectionKeyOf(chatUUID);
        // The last event covers messages 3 and 4, and the chat goes on to message 20.
        await vectorize(story(0, 4), chatUUID);
        state.chat = story(0, 20);

        expect(await stampAutoSyncMarker(registryKey, SETTINGS, { floor: 11 })).toBe(11);
        expect(getAutoSyncMarker(registryKey)).toBe(11);
        expect(await stampAutoSyncMarker(registryKey, SETTINGS, { floor: 3 })).toBe(5);
    });

    it('goes to the place given with no event stored', async () => {
        const registryKey = collectionKeyOf(newChatUUID());
        state.chat = story(0, 20);

        expect(await stampAutoSyncMarker(registryKey, SETTINGS, { floor: 11 })).toBe(11);
        expect(await stampAutoSyncMarker(registryKey, SETTINGS, { floor: 0 })).toBe(0);
    });
});

describe('the marker at a new Auto-sync window size', () => {
    /** The marker once the window got a new size, from this one, in a chat of this many messages. */
    const markerAfterNewSize = async (registryKey, marker, messageCount) => {
        writeEventBaseProgress(registryKey, { autoSyncStartMarker: marker });
        state.chat = story(0, messageCount - 1);
        await moveAutoSyncMarkerForward(registryKey, SETTINGS);
        return getAutoSyncMarker(registryKey);
    };

    it('goes on to the first unread message from it on, never back, and stays with none', async () => {
        const chatUUID = newChatUUID();
        const registryKey = collectionKeyOf(chatUUID);
        await vectorize(story(0, 14), chatUUID);
        expect(await markerAfterNewSize(registryKey, 5, 21)).toBe(15);
        expect(await markerAfterNewSize(registryKey, 1, 21)).toBe(15);
        // Past the messages read, as Keep up from here leaves it, or past the chat's end.
        expect(await markerAfterNewSize(registryKey, 17, 21)).toBe(17);
        expect(await markerAfterNewSize(registryKey, 25, 21)).toBe(25);
        // Every message from it on was read.
        expect(await markerAfterNewSize(registryKey, 5, 15)).toBe(5);
        // With no marker, auto-sync reads from the greeting on.
        expect(await markerAfterNewSize(registryKey, undefined, 21)).toBe(15);
    });

    it('stays before a message never read, as one whose window failed, with windows read after it', async () => {
        const registryKey = collectionKeyOf(newChatUUID());
        for (const start of [3, 5, 9]) markWindowExtracted(story(start, start + 1).map(hashSourceMessage), registryKey);
        expect(await markerAfterNewSize(registryKey, 3, 13)).toBe(7);
    });

    it('is even when the reply alone is unread, so the turn is read whole', async () => {
        const chatUUID = newChatUUID();
        const registryKey = collectionKeyOf(chatUUID);
        await vectorize(story(0, 4), chatUUID);
        // Message 5 has the words of one read before, and its reply is new.
        markWindowExtracted([hashSourceMessage(story(5, 5)[0])], registryKey);
        expect(await markerAfterNewSize(registryKey, 3, 9)).toBe(6);
        expect(autoSyncTurnWindowsStart(registryKey, 2)).toBe(1);
        expect(autoSyncTurnWindowsStart(registryKey, 4)).toBe(1);
    });
});

describe('the last message read before the marker', () => {
    const autoSyncWindow = { windowSize: 2, step: 2, hashFn: hashSourceMessage };
    /** Messages 0 to 4 read, message 4 swiped since, and the chat gone on to message 8. */
    const withSwipedReply = [...story(0, 3), { name: 'Bot', is_user: false, mes: 'message 4, told another way' }, ...story(5, 8)];

    it('is taken in once it changed since it was read, and not again', async () => {
        const chatUUID = newChatUUID();
        const registryKey = collectionKeyOf(chatUUID);
        await vectorize(story(0, 4), chatUUID);
        await stampAutoSyncMarker(registryKey, SETTINGS, { floor: 5 });
        expect(moveAutoSyncMarkerBack(registryKey, story(0, 8), autoSyncWindow)).toBe(5);
        expect(moveAutoSyncMarkerBack(registryKey, withSwipedReply, autoSyncWindow)).toBe(4);
        expect(moveAutoSyncMarkerBack(registryKey, withSwipedReply, autoSyncWindow)).toBe(4);
        expect(getAutoSyncMarker(registryKey)).toBe(4);
    });

    it('is left alone when the marker stands past the messages read, or before the last of them', async () => {
        const chatUUID = newChatUUID();
        const registryKey = collectionKeyOf(chatUUID);
        await vectorize(story(0, 4), chatUUID);
        for (const marker of [3, 7]) {
            await stampAutoSyncMarker(registryKey, SETTINGS, { floor: 'chatLength' });
            writeEventBaseProgress(registryKey, { autoSyncStartMarker: marker });
            expect(moveAutoSyncMarkerBack(registryKey, withSwipedReply, autoSyncWindow)).toBe(marker);
        }
    });

    it('is none for a marker at the chat\'s start', () => {
        const registryKey = collectionKeyOf(newChatUUID());
        writeEventBaseProgress(registryKey, { autoSyncStartMarker: 0 });
        expect(moveAutoSyncMarkerBack(registryKey, story(0, 4), autoSyncWindow)).toBe(0);
        expect(moveAutoSyncMarkerBack(registryKey, [], autoSyncWindow)).toBe(0);
    });
});
