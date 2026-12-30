/**
 * A chat shorter than what EventBase read, as after messages are deleted or a summarizer replaces some with a summary:
 * auto-sync moves its start marker back to the chat's unread end and reads the turn it held back with the new
 * messages, or to its latest window when that was read, as its reply may be swiped. A run checks each window against
 * the window record instead of recording every window below the stale tip as read. Beside a summarizer that registered a message source, a summary or a restore moves no message, so
 * nothing is read again, and a story that still gets shorter keeps auto-sync reading.
 *
 * Drives the real runEventBaseIngestion with the real window record, tip and marker, and the real story order of the
 * open chat; only ST, the LLM extractor and the vector backend are stubbed. The stub backend keeps its points in
 * `state.points`.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const state = vi.hoisted(() => ({
    extensionSettings: { vectfox: {} },
    points: [],
    clock: 1000,
    // The open chat, which story order reads (src/shared/chat-messages.js).
    chat: [],
}));

vi.mock('../../../../../script.js', () => ({
    setExtensionPrompt: vi.fn(), extension_prompts: {}, getCurrentChatId: () => 'shorter-chat', substituteParams: (s) => s,
    saveSettingsDebounced: vi.fn(), getRequestHeaders: () => ({}),
}));
vi.mock('../../../../extensions.js', () => ({ extension_settings: state.extensionSettings, getContext: () => ({ chat: state.chat, chatMetadata: {} }) }));
vi.mock('../src/shared/collection-ids.js', () => ({
    getChatUUID: () => 'shorter-chat-uuid', parseRegistryKey: (k) => ({ collectionId: k }),
    COLLECTION_PREFIXES: { VECTFOX_ARCHIVE_EVENT: 'vf_archiveevent_', VECTFOX_EVENTBASE: 'vf_eventbase_' },
    buildRegistryKey: (id) => `qdrant:${id}`, buildEventBaseCollectionId: () => 'vf_eventbase_shorter_chat', getRegistryBackend: () => 'qdrant',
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

const { runEventBaseIngestion } = await import('../src/features/eventbase/eventbase-workflow.js');
const { moveAutoSyncMarkerBack, clearWindowCache, getAutoSyncMarker, getVectorizationTip, stampAutoSyncMarker, windowFingerprint, writeEventBaseProgress } = await import('../src/features/eventbase/eventbase-store.js');
const { hashSourceMessage } = await import('../src/features/eventbase/eventbase-message-hash.js');
const { extractEvents } = await import('../src/features/eventbase/eventbase-extractor.js');
const { setMessageSource, storyMessages } = await import('../src/shared/chat-messages.js');
const { inlineSummaryOriginals } = await import('../tools/public-api-sample/message-source.js');

// Vectorize Content reads windows of 2; auto-sync reads windows of 2 too (one turn) and holds back the latest turn.
const SETTINGS = { eventbase_window_size: 2, eventbase_window_overlap: 0, eventbase_min_importance_store: 1, eventbase_autosync_window_turns: 1 };

/** Messages `from` to `to` of the story, inclusive. */
const story = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => ({
    name: (from + i) % 2 === 0 ? 'Bot' : 'User', is_user: (from + i) % 2 === 1, mes: `message ${from + i}`,
}));
/** The summary a summarizer put where messages 0 to 4 were. */
const SUMMARY = { name: 'Summary', is_user: false, mes: 'Summary of messages 0 to 4.' };

let chatNumber = 0;
const newChatUUID = () => `shorter-chat-uuid-${++chatNumber}`;
const collectionIdOf = chatUUID => `vf_eventbase_shorter_${chatUUID}`;
const collectionKeyOf = chatUUID => `qdrant:${collectionIdOf(chatUUID)}`;

const vectorize = (messages, chatUUID) => runEventBaseIngestion({
    messages, chatUUID, settings: SETTINGS, isAutoSync: false, parallelWindows: 8, collectionIdOverride: collectionIdOf(chatUUID),
});
const autoSync = (messages, chatUUID) => runEventBaseIngestion({
    messages, chatUUID, settings: SETTINGS, isAutoSync: true, parallelWindows: 1, collectionIdOverride: collectionIdOf(chatUUID),
    windowSizeOverride: 2, windowOverlapOverride: 0,
});

/** The first message of each window sent to the extractor, counted from 0. */
const windowsSent = () => extractEvents.mock.calls.map(([{ windowStart }]) => windowStart).sort((a, b) => a - b);

beforeEach(() => {
    globalThis.toastr = { info: vi.fn(), error: vi.fn(), success: vi.fn(), warning: vi.fn() };
    state.points = [];
    state.clock = 1000;
    state.extensionSettings.vectfox = {};
    state.chat = [];
    vi.clearAllMocks();
});

describe('auto-sync on a chat shorter than its start marker', () => {
    it('moves the marker back to the chat\'s unread end and reads the messages that come after it', async () => {
        const chatUUID = newChatUUID();
        await vectorize(story(0, 10), chatUUID);
        expect(await stampAutoSyncMarker(collectionKeyOf(chatUUID), SETTINGS, { floor: 11 })).toBe(11);
        extractEvents.mockClear();

        // A summary replaces messages 0 to 4, and message 11 is sent: 8 messages, fewer than the marker's 11. The
        // summary, now the chat's first message, is before the marker, so auto-sync leaves it.
        await autoSync([SUMMARY, ...story(5, 11)], chatUUID);
        expect(getAutoSyncMarker(collectionKeyOf(chatUUID))).toBe(7);
        expect(windowsSent()).toEqual([]);

        // Once message 13 settles messages 11 and 12, at 7 and 8, auto-sync reads them.
        await autoSync([SUMMARY, ...story(5, 13)], chatUUID);
        expect(windowsSent()).toEqual([7]);
        expect(extractEvents.mock.calls[0][0].messages.map(message => message.mes)).toEqual(['message 11', 'message 12']);
    });

    it('reads the turn auto-sync held back before the chat got shorter', async () => {
        const chatUUID = newChatUUID();
        // Windows up to [9-10] read; with 13 messages, auto-sync holds back the latest turn, messages 11 and 12.
        await vectorize(story(0, 10), chatUUID);
        expect(await stampAutoSyncMarker(collectionKeyOf(chatUUID), SETTINGS, { floor: 11 })).toBe(11);
        extractEvents.mockClear();

        // A summary replaces messages 0 to 6: 7 messages, fewer than the marker's 11, ending with the turn held back.
        const summaryOfSeven = { name: 'Summary', is_user: false, mes: 'Summary of messages 0 to 6.' };
        await autoSync([summaryOfSeven, ...story(7, 12)], chatUUID);
        expect(getAutoSyncMarker(collectionKeyOf(chatUUID))).toBe(5);
        expect(windowsSent()).toEqual([]);

        // Once the user's next message settles it, the turn held back is read, at 5 and 6.
        await autoSync([summaryOfSeven, ...story(7, 13)], chatUUID);
        expect(windowsSent()).toEqual([5]);
        expect(extractEvents.mock.calls[0][0].messages.map(message => message.mes)).toEqual(['message 11', 'message 12']);
    });

    it('moves the marker back to the chat\'s unread end, and leaves one inside the chat as it is', () => {
        const registryKey = collectionKeyOf(newChatUUID());
        const autoSyncWindow = { windowSize: 2, step: 2, hashFn: hashSourceMessage };
        // Windows [0-1] to [8-9] read.
        writeEventBaseProgress(registryKey, { extractedWindows: [0, 2, 4, 6, 8].map(start => windowFingerprint(story(start, start + 1).map(hashSourceMessage))) });
        const shorterChat = [SUMMARY, ...story(5, 10)];
        expect(moveAutoSyncMarkerBack(registryKey, shorterChat, autoSyncWindow)).toBeUndefined();
        writeEventBaseProgress(registryKey, { autoSyncStartMarker: 4 });
        expect(moveAutoSyncMarkerBack(registryKey, shorterChat, autoSyncWindow)).toBe(4);
        writeEventBaseProgress(registryKey, { autoSyncStartMarker: 7 });
        expect(moveAutoSyncMarkerBack(registryKey, shorterChat, autoSyncWindow)).toBe(7);
        // Past the end: to 6, where message 10 sits, the one after the last message read.
        writeEventBaseProgress(registryKey, { autoSyncStartMarker: 12 });
        expect(moveAutoSyncMarkerBack(registryKey, shorterChat, autoSyncWindow)).toBe(6);
        expect(getAutoSyncMarker(registryKey)).toBe(6);
        // Its latest messages deleted, every message left was read: to the chat's latest window, which auto-sync skips
        // until its reply is swiped.
        writeEventBaseProgress(registryKey, { autoSyncStartMarker: 12 });
        expect(moveAutoSyncMarkerBack(registryKey, story(0, 6), autoSyncWindow)).toBe(5);
        // It ends on the user's message: to the chat's end, where the marker takes that message in by itself.
        writeEventBaseProgress(registryKey, { autoSyncStartMarker: 12 });
        expect(moveAutoSyncMarkerBack(registryKey, story(0, 5), autoSyncWindow)).toBe(6);
        // Its latest window would reach the chat's first message, which auto-sync leaves: to the chat's end.
        writeEventBaseProgress(registryKey, { autoSyncStartMarker: 12 });
        expect(moveAutoSyncMarkerBack(registryKey, story(0, 4), { ...autoSyncWindow, windowSize: 6, step: 6 })).toBe(5);
        // The first turn alone is left: at its reply, so auto-sync leaves the greeting.
        writeEventBaseProgress(registryKey, { autoSyncStartMarker: 12 });
        expect(moveAutoSyncMarkerBack(registryKey, story(0, 2), autoSyncWindow)).toBe(2);
        // A read reply after a message never read: to the chat's end, as the window would be read again with it.
        writeEventBaseProgress(registryKey, { autoSyncStartMarker: 12 });
        expect(moveAutoSyncMarkerBack(registryKey, [...story(0, 4), SUMMARY, ...story(6, 6)], autoSyncWindow)).toBe(7);
        // An end never read, as Keep up from here leaves it: back no further than auto-sync leaves unread while it
        // keeps up, the turn it holds back and a window not yet full.
        writeEventBaseProgress(registryKey, { autoSyncStartMarker: 30 });
        expect(moveAutoSyncMarkerBack(registryKey, story(0, 20), autoSyncWindow)).toBe(18);
    });

    it('takes a chat cut back to its marker for shorter only when messages past its end were read, and leaves its end when never read', () => {
        const registryKey = collectionKeyOf(newChatUUID());
        const autoSyncWindow = { windowSize: 2, step: 2, hashFn: hashSourceMessage };
        writeEventBaseProgress(registryKey, {
            extractedWindows: [0, 2, 4, 6, 8].map(start => windowFingerprint(story(start, start + 1).map(hashSourceMessage))), autoSyncStartMarker: 9, vectorizationTip: 10,
        });
        // Message 9, read after the marker, was deleted: the latest window left, messages 7 and 8, may be swiped.
        expect(moveAutoSyncMarkerBack(registryKey, story(0, 8), autoSyncWindow)).toBe(7);
        // Keep up from here skipped the end it stands at.
        writeEventBaseProgress(registryKey, { autoSyncStartMarker: 9 });
        expect(moveAutoSyncMarkerBack(registryKey, [...story(0, 7), SUMMARY], autoSyncWindow)).toBe(9);
    });
});

describe('a run on a chat shorter than its tip', () => {
    it('reads the windows the record does not hold instead of recording every window below the tip as read', async () => {
        const chatUUID = newChatUUID();
        await vectorize(story(0, 10), chatUUID);
        expect(getVectorizationTip(collectionKeyOf(chatUUID))).toBe(11);
        extractEvents.mockClear();

        // A summary replaces messages 0 to 4, and messages 11 and 12 follow: 9 messages, and a first window never read.
        await vectorize([SUMMARY, ...story(5, 12)], chatUUID);

        // The summary's window and the new messages' are read; the windows of messages read before are not.
        expect(windowsSent()).toEqual([0, 7]);
    });

    it('reads them too once the chat has grown back past the tip, as the record still holds windows', async () => {
        const chatUUID = newChatUUID();
        await vectorize(story(0, 10), chatUUID);
        extractEvents.mockClear();

        // A summary replaces messages 0 to 4, and messages 11 to 16 follow: 13 messages, past the tip of 11.
        await vectorize([SUMMARY, ...story(5, 16)], chatUUID);

        expect(windowsSent()).toEqual([0, 7, 9, 11]);
    });

    it('trusts no tip past the chat\'s end when the record was lost, reading every window its events do not show', async () => {
        const chatUUID = newChatUUID();
        await vectorize(story(0, 10), chatUUID);
        // The record is lost, as an import without its pointer leaves it, and the tip stays at 11.
        clearWindowCache(collectionKeyOf(chatUUID));
        extractEvents.mockClear();

        await vectorize([SUMMARY, ...story(5, 12)], chatUUID);

        // The stored events show messages 5 to 10 read; the summary's window and the new messages 11 and 12 are read.
        expect(windowsSent()).toEqual([0, 7]);
    });
});

// H4 of InternalProject/Vectfox/plans/executed/vectfox-public-api.md: with a summarizer's message source registered, every run
// reads the open chat in story order (storyMessages), each summary as the messages it stands for.
describe('beside a summarizer that registered a message source', () => {
    /** The sample's message source for InlineSummary, as the public API answers with it. */
    const askInlineSummary = (message, asked) => {
        const originals = inlineSummaryOriginals(message, asked);
        return originals ? { owner: 'InlineSummary message source', originals } : null;
    };
    /** InlineSummary's summary of these messages, holding them since 1.2.0. */
    const inlineSummaryOf = originals => ({ name: 'Summary', is_user: false, mes: `Summary of ${originals.length} messages.`, ILS_Data: { OriginalMessages: originals } });

    beforeEach(() => {
        setMessageSource(askInlineSummary);
    });

    afterEach(() => {
        setMessageSource(null);
    });

    it('reads nothing again after a summary or a restore, and reads the next messages at their story numbers', async () => {
        const chatUUID = newChatUUID();
        state.chat = story(0, 10);
        await vectorize(storyMessages(), chatUUID);
        expect(await stampAutoSyncMarker(collectionKeyOf(chatUUID), SETTINGS, { floor: 11 })).toBe(11);
        extractEvents.mockClear();

        // InlineSummary replaces messages 0 to 4 with one summary holding them: 7 messages in the chat, 11 in the story.
        state.chat = [inlineSummaryOf(story(0, 4)), ...story(5, 10)];
        expect(await stampAutoSyncMarker(collectionKeyOf(chatUUID), SETTINGS, { floor: 'chatLength' })).toBe(11);
        await autoSync(storyMessages(), chatUUID);
        await vectorize(storyMessages(), chatUUID);
        expect(getAutoSyncMarker(collectionKeyOf(chatUUID))).toBe(11);
        expect(getVectorizationTip(collectionKeyOf(chatUUID))).toBe(11);
        expect(windowsSent()).toEqual([]);

        // Messages 11 to 13 follow: auto-sync reads the settled window, messages 11 and 12, by their story numbers.
        state.chat = [inlineSummaryOf(story(0, 4)), ...story(5, 13)];
        await autoSync(storyMessages(), chatUUID);
        expect(windowsSent()).toEqual([11]);
        expect(extractEvents.mock.calls[0][0].messages.map(message => message.mes)).toEqual(['message 11', 'message 12']);
        extractEvents.mockClear();

        // A restore puts the messages back where the summary was: nothing is read again.
        state.chat = story(0, 13);
        await autoSync(storyMessages(), chatUUID);
        expect(windowsSent()).toEqual([]);
    });

    it('keeps auto-sync reading when the story gets shorter, as a summary whose originals are gone reads as itself', async () => {
        const chatUUID = newChatUUID();
        state.chat = story(0, 10);
        await vectorize(storyMessages(), chatUUID);
        expect(await stampAutoSyncMarker(collectionKeyOf(chatUUID), SETTINGS, { floor: 11 })).toBe(11);
        extractEvents.mockClear();

        // A fork's Flatten deleted the summary's originals, and message 11 is sent: 8 messages, fewer than the marker's 11.
        const flattened = { name: 'Summary', is_user: false, mes: 'Summary of messages 0 to 4.', extra: { ILS_Data: { Ref: 'ils-ref-flattened' } } };
        state.chat = [flattened, ...story(5, 11)];
        await autoSync(storyMessages(), chatUUID);
        expect(getAutoSyncMarker(collectionKeyOf(chatUUID))).toBe(7);

        state.chat = [flattened, ...story(5, 13)];
        await autoSync(storyMessages(), chatUUID);
        expect(windowsSent()).toEqual([7]);
        expect(extractEvents.mock.calls[0][0].messages.map(message => message.mes)).toEqual(['message 11', 'message 12']);
    });
});
