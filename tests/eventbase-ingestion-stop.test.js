/**
 * How an EventBase ingestion run stops (runEventBaseIngestion; §3.7, D11 and D12 of
 * InternalProject/Vectfox/plans/executed/reply-search-steps-and-cancel.md). In auto-sync before a reply's timed run,
 * each window's extraction call is a step of the run, on the step's signal, and each batch's insert a step that
 * finishes past the run's end: the run's end cancels the call running, starts no later window, insert or resend pass,
 * and no StoryArc link-writing, while an insert on its way finishes with its window record. A failed call ends the run at once. The
 * user's Stop lets an insert on its way finish with its record too, and starts no retry after it.
 *
 * Drives the real runEventBaseIngestion with the real window record and the real timed run, on real timers with short
 * limits; only SillyTavern, the extractor, the rate limiter, the insert and StoryArc's link-writing are stubbed.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

const state = vi.hoisted(() => ({
    extensionSettings: { vectfox: {} },
    extract: async () => [],
    insert: async () => {},
    extractions: [],
    inserts: [],
    queueWaits: [],
    linkNewStoryEvents: null,
}));

vi.mock('../../../../../script.js', () => ({
    setExtensionPrompt: vi.fn(), extension_prompts: {}, getCurrentChatId: () => 'stop-chat', substituteParams: (s) => s,
    saveSettingsDebounced: vi.fn(), getRequestHeaders: () => ({}),
}));
vi.mock('../../../../extensions.js', () => ({ extension_settings: state.extensionSettings, getContext: () => ({ chat: [] }) }));
vi.mock('../src/shared/collection-ids.js', () => ({
    getChatUUID: () => 'stop-uuid', parseRegistryKey: (k) => ({ collectionId: k }),
    COLLECTION_PREFIXES: { VECTFOX_ARCHIVE_EVENT: 'vf_archiveevent_', VECTFOX_EVENTBASE: 'vf_eventbase_' },
    buildRegistryKey: (id) => `qdrant:${id}`, buildEventBaseCollectionId: () => 'vf_eventbase_stop', getRegistryBackend: () => 'qdrant',
}));
vi.mock('../src/features/collections/collection-loader.js', () => ({ getCollectionRegistry: () => [], registerCollection: vi.fn(), getCollectionListing: vi.fn() }));
vi.mock('../src/features/vector-backend/vector-api.js', () => ({
    queryCollection: vi.fn(), insertVectorItems: vi.fn(), deleteVectorItems: vi.fn(), getSavedHashes: async () => [],
}));
vi.mock('../src/shared/constants.js', () => ({ EVENTBASE_PROMPT_TAG: '3_vectfox_eventbase' }));
vi.mock('../src/features/eventbase/eventbase-schema.js', () => ({
    EventBaseFatalError: class extends Error { constructor(message, code = 'fatal') { super(message); this.code = code; } },
    EventBaseExtractionError: class extends Error {}, buildEmbedText: (e) => e.summary,
}));
vi.mock('../src/features/eventbase/eventbase-extractor.js', () => ({
    extractionCallQueue: () => ({ run: (call, { signal, isUrgent } = {}) => { state.queueWaits.push({ signal, isUrgent }); return call(); } }),
    extractEvents: vi.fn(async ({ windowStart, windowEnd, signal }) => {
        state.extractions.push({ windowStart, signal });
        return state.extract({ windowStart, windowEnd, signal });
    }),
    extractionConnectionLabel: () => 'openrouter (made-up/model)',
}));
vi.mock('../src/features/eventbase/eventbase-search.js', () => ({ vectorDatabaseOf: () => 'Qdrant' }));
vi.mock('../src/features/eventbase/eventbase-chat-collections.js', async () => {
    const { setCollectionMeta } = await import('../src/features/collections/collection-metadata.js');
    return {
        collectionInUse: () => ({ collection: null, reason: 'no-collection', collections: [], lockedElsewhere: [] }),
        noCollectionInUseText: () => null, resolveEventBaseRunTarget: () => null,
        sharedCollectionsLockedHere: () => ({ otherChats: [], archives: [] }),
        useChatCollection: vi.fn(registryKey => setCollectionMeta(registryKey, { scope: 'chat' })),
    };
});
vi.mock('../src/features/eventbase/eventbase-store.js', async (importOriginal) => ({
    ...(await importOriginal()),
    insertEvents: vi.fn(async (events, settings, signal) => {
        state.inserts.push({ events, signal });
        return state.insert(events, signal);
    }),
}));
vi.mock('../src/features/eventbase/story-arc-links.js', () => ({ linkNewStoryEvents: (...args) => state.linkNewStoryEvents(...args) }));
vi.mock('../src/features/vector-backend/backend-registry.js', () => ({ getBackend: async () => ({ listChunks: async () => ({ items: [] }) }) }));
vi.mock('../src/features/eventbase/eventbase-retrieval.js', () => ({ retrieveEvents: vi.fn(), searchArchiveEvents: vi.fn() }));
vi.mock('../src/features/eventbase/agentic-retrieval.js', () => ({ retrieveEventsForTurn: vi.fn() }));
vi.mock('../src/features/eventbase/eventbase-injection.js', () => ({ formatEventsForInjectionDetailed: vi.fn(), formatStoryArcForInjection: vi.fn() }));
vi.mock('../src/features/collections/collection-metadata.js', async (importOriginal) => ({
    ...(await importOriginal()),
    isCollectionEnabled: () => true, isCollectionActiveHere: () => true,
    setCollectionLock: vi.fn(), getChatLockedCollections: () => [],
}));
vi.mock('../src/shared/progress-tracker.js', () => ({ progressTracker: new Proxy({}, { get: () => () => {} }) }));
vi.mock('../src/sillytavern/log.js', () => ({ log: { lifecycle: vi.fn(), verbose: vi.fn(), trace: vi.fn(), warn: vi.fn(), error: vi.fn(), domain: vi.fn(), enabled: () => false } }));

vi.mock('../../../../openai.js', () => ({}));
vi.mock('../../../../secrets.js', () => ({ SECRET_KEYS: {} }));
vi.mock('../../../../textgen-settings.js', () => ({}));
vi.mock('../../../../utils.js', () => ({}));

const { runEventBaseIngestion } = await import('../src/features/eventbase/eventbase-workflow.js');
const { isWindowAlreadyExtracted, getVectorizationTip, getUnfinishedWindowFingerprints } = await import('../src/features/eventbase/eventbase-store.js');
const { sourceMessageHashes } = await import('../src/features/eventbase/eventbase-message-hash.js');
const { EventBaseExtractionError } = await import('../src/features/eventbase/eventbase-schema.js');
const { RunEndedError, describeRunEnd, describeRunSteps, startTimedRun } = await import('../src/shared/timed-run.js');

const SETTINGS = { eventbase_window_size: 2, eventbase_window_overlap: 0, eventbase_min_importance_store: 1, eventbase_autosync_window_turns: 1 };

/** A chat of a greeting, then user and character messages by turns, the last turn still open, as auto-sync holds it back. */
const buildChat = count => Array.from({ length: count }, (_, i) => ({ name: i % 2 === 0 ? 'Bot' : 'User', is_user: i % 2 === 1, mes: `message ${i}` }));
const eventOf = (windowStart, windowEnd) => ({ event_id: `event-${windowStart}`, importance: 5, summary: `made-up event ${windowStart}`, source_window_start: windowStart, source_window_end: windowEnd });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
/** Work that answers only its signal, rejecting with its reason once it fires, as a cancelled fetch does. */
const untilAborted = signal => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
/** A promise the test settles. */
function held() {
    let release;
    const promise = new Promise(resolve => { release = resolve; });
    return { promise, release };
}
async function waitUntil(condition, what) {
    const deadline = Date.now() + 2000;
    while (!condition()) {
        if (Date.now() > deadline) throw new Error(`waited 2 s for ${what}`);
        await sleep(5);
    }
}

let chatNumber = 0;
const newChat = () => {
    chatNumber += 1;
    const chatUUID = `stop-uuid-${chatNumber}`;
    return { chatUUID, collectionId: `vf_eventbase_stop_${chatUUID}`, registryKey: `qdrant:vf_eventbase_stop_${chatUUID}` };
};
/** Auto-sync's run over the chat, one window at a time, in the run given or with the user's Stop. */
const autoSyncRun = (messages, chat, { run = null, abortSignal = null, settings = SETTINGS } = {}) => runEventBaseIngestion({
    messages, chatUUID: chat.chatUUID, settings, isAutoSync: true, parallelWindows: 1, run, abortSignal,
    collectionIdOverride: chat.collectionId, windowSizeOverride: 2, windowOverlapOverride: 0,
});
/** Whether the window starting there was read: the greeting's holds 1 message, every other 2. */
const isWindowRead = (messages, start, chat) => isWindowAlreadyExtracted(messages.slice(start, start === 0 ? 1 : start + 2).map(sourceMessageHashes), chat.registryKey);

beforeEach(() => {
    globalThis.toastr = { info: vi.fn(), error: vi.fn(), success: vi.fn(), warning: vi.fn() };
    state.extensionSettings.vectfox = {};
    state.extract = async ({ windowStart, windowEnd }) => [eventOf(windowStart, windowEnd)];
    state.insert = async () => {};
    state.extractions.length = 0;
    state.inserts.length = 0;
    state.queueWaits.length = 0;
    state.linkNewStoryEvents = vi.fn();
});

describe('auto-sync before a reply, in its run', () => {
    it("runs each window's extraction call and each batch's insert as steps, named by their messages, the call on its step's signal and urgent", async () => {
        const chat = newChat();
        const run = startTimedRun({ name: 'Auto-sync', timeLimitMs: 10000 });

        await autoSyncRun(buildChat(5), chat, { run });

        const steps = run.finishedSteps().map(step => [step.kind, step.label, step.detail, step.outcome]).sort();
        expect(steps).toEqual([
            ['database-write', 'storing the events of message 1', 'Qdrant', 'ok'],
            ['database-write', 'storing the events of messages 2 to 3', 'Qdrant', 'ok'],
            ['model-call', 'the extraction call for message 1', 'openrouter (made-up/model)', 'ok'],
            ['model-call', 'the extraction call for messages 2 to 3', 'openrouter (made-up/model)', 'ok'],
        ]);
        expect(state.extractions.map(call => call.signal)).toEqual([expect.any(AbortSignal), expect.any(AbortSignal)]);
        // Each call waits its turn on the connection as urgent, as the reply waits on it, and the run's end ends the wait.
        expect(state.queueWaits).toEqual([{ signal: run.signal, isUrgent: true }, { signal: run.signal, isUrgent: true }]);
        // The insert takes no signal (D11).
        expect(state.inserts.map(insert => insert.signal)).toEqual([null, null]);
    });

    it('at its limit cancels the call running, and starts no later window, insert or StoryArc link-writing', async () => {
        const chat = newChat();
        const messages = buildChat(7);
        state.extract = async ({ windowStart, windowEnd, signal }) => (windowStart === 0 ? [eventOf(windowStart, windowEnd)] : untilAborted(signal));
        const run = startTimedRun({ name: 'Auto-sync', timeLimitMs: 200 });

        const result = await autoSyncRun(messages, chat, { run, settings: { ...SETTINGS, story_arc_mode_enabled: true } });

        expect(run.isCurrent()).toBe(false);
        expect(state.extractions.map(call => call.windowStart)).toEqual([0, 1]);
        expect(state.extractions[1].signal.reason).toBeInstanceOf(RunEndedError);
        expect(state.inserts).toHaveLength(1);
        expect(result.insertedEventIds).toEqual(['event-0']);
        expect(isWindowRead(messages, 0, chat)).toBe(true);
        expect(isWindowRead(messages, 1, chat)).toBe(false);
        expect(state.linkNewStoryEvents).not.toHaveBeenCalled();
        expect(describeRunEnd(run)).toBe('Auto-sync stopped at its 0.2 s limit while the extraction call for messages 2 to 3 on openrouter (made-up/model) was still running. '
            + 'Pick a faster EventBase model, or raise Retrieval timeout (Advanced view), on the Core page.');
    });

    it('lets an insert on its way at its end finish with its window record, listed as left to finish', async () => {
        const chat = newChat();
        const messages = buildChat(5);
        const insert = held();
        state.insert = () => insert.promise;
        const run = startTimedRun({ name: 'Auto-sync', timeLimitMs: 100 });

        const ingestion = autoSyncRun(messages, chat, { run });
        await waitUntil(() => state.inserts.length === 1, 'the insert');
        await sleep(150);
        expect(run.isCurrent()).toBe(false);
        // The next window's call ran beside the insert, as the pipeline runs them; what it found waits for no insert.
        expect(describeRunSteps(run)).toMatch(new RegExp('^the extraction call for message 1 on openrouter \\(made-up/model\\): 0\\.\\d s, ok; '
            + 'the extraction call for messages 2 to 3 on openrouter \\(made-up/model\\): 0\\.\\d s, ok; '
            + 'storing the events of message 1 on Qdrant: 0\\.\\d s, left to finish$'));
        expect(isWindowRead(messages, 0, chat)).toBe(false);

        insert.release();
        await ingestion;
        expect(isWindowRead(messages, 0, chat)).toBe(true);
        expect(getVectorizationTip(chat.registryKey)).toBe(1);
        expect(state.inserts).toHaveLength(1);
        expect(isWindowRead(messages, 1, chat)).toBe(false);
    });

    it('ends at once when a call fails, with no resend pass, the window left for the auto-sync after the reply', async () => {
        const chat = newChat();
        const messages = buildChat(5);
        state.extract = async ({ windowStart }) => { throw new EventBaseExtractionError(`EventBase: model reply could not be used for window ${windowStart}`); };
        const run = startTimedRun({ name: 'Auto-sync', timeLimitMs: 10000 });

        const startedAt = Date.now();
        await autoSyncRun(messages, chat, { run });

        expect(Date.now() - startedAt).toBeLessThan(1000);
        expect(state.extractions.map(call => call.windowStart)).toEqual([0]);
        expect(state.inserts).toHaveLength(0);
        expect(run.endReason()).toMatchObject({ kind: 'step-failed' });
        expect(describeRunEnd(run)).toBe('Auto-sync stopped, as the extraction call for message 1 on openrouter (made-up/model) failed: '
            + 'EventBase: model reply could not be used for window 0. Test connection under EventBase model on the Core page tests it.');
        expect(isWindowRead(messages, 0, chat)).toBe(false);
        expect(getUnfinishedWindowFingerprints(chat.registryKey, 2).size).toBe(0);
    });
});

describe("the user's Stop", () => {
    it('lets an insert on its way finish with its window record, the insert taking no signal, its calls not urgent', async () => {
        const chat = newChat();
        const messages = buildChat(5);
        const insert = held();
        state.insert = () => insert.promise;
        const stop = new AbortController();

        const ingestion = autoSyncRun(messages, chat, { abortSignal: stop.signal });
        await waitUntil(() => state.inserts.length === 1, 'the insert');
        stop.abort();
        await sleep(20);
        insert.release();
        await ingestion;

        expect(state.inserts.map(sent => sent.signal)).toEqual([null]);
        expect(state.queueWaits.length).toBeGreaterThan(0);
        expect(state.queueWaits.every(wait => wait.signal === stop.signal && wait.isUrgent === false)).toBe(true);
        expect(isWindowRead(messages, 0, chat)).toBe(true);
        expect(isWindowRead(messages, 1, chat)).toBe(false);
        expect(state.inserts).toHaveLength(1);
    });

    it("starts no insert retry after it, the wait before one ending at once", async () => {
        const chat = newChat();
        const messages = buildChat(3);
        state.insert = async () => { throw new Error('Unexpected end of JSON input'); };
        const stop = new AbortController();

        const startedAt = Date.now();
        const ingestion = autoSyncRun(messages, chat, { abortSignal: stop.signal });
        await waitUntil(() => state.inserts.length === 1, 'the first insert attempt');
        stop.abort();
        await ingestion;

        expect(Date.now() - startedAt).toBeLessThan(2000);
        expect(state.inserts).toHaveLength(1);
        expect(isWindowRead(messages, 0, chat)).toBe(false);
    });
});
