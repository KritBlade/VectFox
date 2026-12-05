/**
 * A reply's EventBase search in its timed run (runWithinTimeLimit, src/shared/timed-run.js; GitHub issue #28, part 3).
 * One that settles after its run ended publishes nothing: the reply went without it, so it sets no EventBase block,
 * which would wait for whatever SillyTavern sends next, and shows no toast of what it found after the run's own toast.
 * A setup that cannot run is still said. The run's toast names the step still running at the time limit, or the step
 * whose failure ended the run, and cancels the requests still running. One inside its time limit injects and says so;
 * a preview injects nothing, answers at a reply search's time limit whatever it still waits on, and answers with why
 * its run ended; and after a failed search the result toast does not say "no events matched".
 *
 * Drives the real runWithinTimeLimit and runEventBaseRetrieval on a fake clock, with the archive search and
 * retrieveEventsForTurn held until the test lets them settle, or running steps of the run themselves, and the real
 * notifier against a stubbed toastr.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const state = vi.hoisted(() => ({
    extensionSettings: { vectfox: {} },
    prompts: {},
    // What retrieveEventsForTurn gives, or a function of its params that runs steps of their run.
    turn: null,
    archive: null,
    // The open chat, which story order reads (src/shared/chat-messages.js).
    chat: [],
}));

/** A promise and the function that settles it, so the test decides when a search answers. */
function held() {
    let settle;
    const promise = new Promise(resolve => { settle = resolve; });
    return { promise, settle };
}

vi.mock('../../../../../script.js', () => ({
    setExtensionPrompt: vi.fn((key, value) => { state.prompts[key] = value; }),
    extension_prompts: {}, getCurrentChatId: () => 'late-memory-chat', substituteParams: (s) => s,
    saveSettingsDebounced: vi.fn(), getRequestHeaders: () => ({}),
}));
vi.mock('../../../../extensions.js', () => ({ extension_settings: state.extensionSettings, getContext: () => ({ chat: state.chat, chatMetadata: {} }) }));
vi.mock('../src/shared/collection-ids.js', () => ({
    getChatUUID: () => 'late-memory-uuid', parseRegistryKey: (k) => ({ collectionId: k }),
    COLLECTION_PREFIXES: { VECTFOX_ARCHIVE_EVENT: 'vf_archiveevent_', VECTFOX_EVENTBASE: 'vf_eventbase_' },
    buildRegistryKey: (id) => `qdrant:${id}`, buildEventBaseCollectionId: () => 'vf_eventbase_late', getRegistryBackend: () => 'qdrant',
}));
vi.mock('../src/features/collections/collection-loader.js', () => ({ getCollectionRegistry: () => ['vf_eventbase_late'], registerCollection: vi.fn(), getCollectionListing: vi.fn() }));
// The chat's collection in use, from the one route (collectionInUse), with an archive locked in beside it.
vi.mock('../src/features/eventbase/eventbase-chat-collections.js', () => {
    const collection = { registryKey: 'qdrant:vf_eventbase_late', collectionId: 'vf_eventbase_late', isPaused: false };
    const archive = { registryKey: 'qdrant:vf_archiveevent_harbor', collectionId: 'vf_archiveevent_harbor', isPaused: false };
    return {
        collectionInUse: () => ({ collection, reason: null, collections: [collection], lockedElsewhere: [] }),
        noCollectionInUseText: () => null,
        resolveEventBaseRunTarget: () => collection,
        sharedCollectionsLockedHere: () => ({ otherChats: [], archives: [archive] }),
        useChatCollection: vi.fn(),
    };
});
vi.mock('../src/features/collections/collection-metadata.js', () => ({
    isCollectionEnabled: () => true, isCollectionActiveHere: () => true,
    setCollectionLock: vi.fn(), setCollectionMeta: vi.fn(), getChatLockedCollections: () => [],
}));
vi.mock('../src/features/vector-backend/vector-api.js', () => ({
    queryCollection: vi.fn(), insertVectorItems: vi.fn(), deleteVectorItems: vi.fn(), getSavedHashes: vi.fn(),
}));
vi.mock('../src/features/vector-backend/backend-registry.js', () => ({ getBackend: vi.fn() }));
vi.mock('../src/shared/constants.js', async () => ({ ...(await vi.importActual('../src/shared/constants.js')), EVENTBASE_PROMPT_TAG: '3_vectfox_eventbase' }));
vi.mock('../src/features/eventbase/eventbase-schema.js', () => ({
    EventBaseFatalError: class extends Error {}, EventBaseExtractionError: class extends Error {}, buildEmbedText: (e) => e.summary,
}));
vi.mock('../src/features/eventbase/eventbase-extractor.js', () => ({ extractEvents: vi.fn() }));
vi.mock('../src/features/eventbase/generation-rate-limiter.js', () => ({ generationRateLimiter: { execute: (run) => run() }, generationRateLimitSettings: () => ({}) }));
vi.mock('../src/features/eventbase/eventbase-retrieval.js', () => ({ retrieveEvents: vi.fn(), searchArchiveEvents: vi.fn(() => state.archive) }));
vi.mock('../src/features/eventbase/agentic-retrieval.js', () => ({
    retrieveEventsForTurn: vi.fn(params => (typeof state.turn === 'function' ? state.turn(params) : state.turn)),
}));
vi.mock('../src/features/eventbase/eventbase-injection.js', () => ({
    formatEventsForInjectionDetailed: vi.fn(() => ({ text: '- the duel at the mill', includedCount: 1 })),
    formatStoryArcForInjection: vi.fn(() => ({ text: '- #120: the duel at the mill', includedCount: 1 })),
}));
vi.mock('../src/shared/progress-tracker.js', () => ({ progressTracker: new Proxy({}, { get: () => () => {} }) }));
vi.mock('../src/sillytavern/log.js', () => ({ log: { lifecycle: vi.fn(), verbose: vi.fn(), trace: vi.fn(), warn: vi.fn(), error: vi.fn(), enabled: () => false, domainEnabled: () => false, domain: vi.fn() } }));

// SillyTavern modules the feature barrels reach; nothing this test runs uses them. SECRET_KEYS is
// read when embedding/providers.js loads.
vi.mock('../../../../openai.js', () => ({}));
vi.mock('../../../../secrets.js', () => ({ SECRET_KEYS: {} }));
vi.mock('../../../../textgen-settings.js', () => ({}));
vi.mock('../../../../utils.js', () => ({}));

const { previewEventBaseRetrieval, runEventBaseRetrieval } = await import('../src/features/eventbase/eventbase-workflow.js');
const { runWithinTimeLimit } = await import('../src/shared/timed-run.js');
const { resetRetrievalFailureNotifications } = await import('../src/shared/model-config-notifier.js');
const { retrieveEventsForTurn } = await import('../src/features/eventbase/agentic-retrieval.js');
const { log } = await import('../src/sillytavern/log.js');

const TIME_LIMIT_MS = 15000;
const EVENTBASE_BLOCK = '3_vectfox_eventbase';
const SETTINGS = { retrieval_popup_on_start: false, retrieval_popup_on_result: true, position: 1, depth: 2 };
const FOUND = { events: [{ summary: 'the duel at the mill' }], debug: { failedSearchCount: 0, rawCount: 1 } };
const CHAT = [{ is_user: true, mes: 'who won the duel' }];
const EMBEDDING = { kind: 'embedding', label: 'embedding the search text', detail: 'openrouter (qwen/qwen3-embedding-8b)' };
const EMBEDDING_FAILURE = "Query embedding via 'openrouter' failed: 500";
const DELETED_PROFILE = 'Embedding: its connection profile was deleted in SillyTavern. Choose another on the Core page.';
/**
 * A setup failure's message naming its own profile: the sticky popup says each message once a session
 * (notifyInvalidModel), so each test that shows it fails on a profile of its own.
 */
const deletedProfileNamed = profileName => `Embedding: its connection profile "${profileName}" was deleted in SillyTavern. Choose another on the Core page.`;

/**
 * A reply's EventBase search as the reply step runs it: in its timed run, the search started with the run.
 * @returns {{reply: Promise<void>, retrieval: () => Promise<void>}} The reply step's wait, and the search itself,
 *   which keeps running past the time limit
 */
function startReplyRetrieval() {
    let retrieval;
    const reply = runWithinTimeLimit(
        run => (retrieval = runEventBaseRetrieval({ chat: CHAT, searchText: 'who won the duel', settings: SETTINGS, run })),
        { name: 'EventBase search', contextLabel: 'EventBase', sourceName: 'event memory', timeLimitMs: TIME_LIMIT_MS },
    );
    return { reply, retrieval: () => retrieval };
}

/** A turn whose search embeds as a step of its run, the embedding failing with `error`. */
const turnWhoseEmbeddingFails = error => ({ run }) => run.step({ ...EMBEDDING, onFailure: 'end-run' }, async () => { throw error; });

/** Each toast's text, by kind. */
function toastsShown() {
    return Object.fromEntries(['error', 'warning', 'info', 'success'].map(kind => [kind, globalThis.toastr[kind].mock.calls.map(call => call[0])]));
}

beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    resetRetrievalFailureNotifications();
    state.prompts = {};
    state.archive = Promise.resolve([]);
    state.turn = Promise.resolve(FOUND);
    globalThis.toastr = { error: vi.fn(), warning: vi.fn(), info: vi.fn(), success: vi.fn() };
});

afterEach(() => {
    vi.useRealTimers();
});

describe('an EventBase search that settles after its time limit', () => {
    it('sets no block and shows no toast of what it found, after the run\'s own toast', async () => {
        const search = held();
        state.turn = search.promise;
        const { reply, retrieval } = startReplyRetrieval();

        await vi.advanceTimersByTimeAsync(TIME_LIMIT_MS);
        await reply;
        expect(toastsShown().error).toHaveLength(1);
        expect(toastsShown().error[0]).toContain('EventBase search stopped at its 15.0 s limit');

        search.settle(FOUND);
        await retrieval();

        expect(state.prompts).toEqual({});
        expect(toastsShown()).toMatchObject({ error: [expect.stringContaining('15.0 s limit')], warning: [], info: [], success: [] });
    });

    it('says nothing of a search that failed in it, as the run\'s toast already said the reply went without memory', async () => {
        const search = held();
        state.turn = search.promise;
        const { reply, retrieval } = startReplyRetrieval();

        await vi.advanceTimersByTimeAsync(TIME_LIMIT_MS);
        await reply;
        search.settle({ events: [], debug: { failedSearchCount: 2, searchFailureMessage: EMBEDDING_FAILURE } });
        await retrieval();

        expect(state.prompts).toEqual({});
        expect(toastsShown()).toMatchObject({ warning: [], info: [], success: [] });
    });

    it('still says a setup that cannot run, which fails every turn until it is fixed', async () => {
        const search = held();
        state.turn = search.promise;
        const { reply, retrieval } = startReplyRetrieval();

        await vi.advanceTimersByTimeAsync(TIME_LIMIT_MS);
        await reply;
        search.settle({ events: [], debug: { failedSearchCount: 1, searchFailureMessage: 'failed', setupFailureMessage: DELETED_PROFILE } });
        await retrieval();

        expect(globalThis.toastr.error).toHaveBeenCalledWith(DELETED_PROFILE, 'VectFox — configuration invalid', { timeOut: 0, extendedTimeOut: 0 });
        expect(state.prompts).toEqual({});
    });

    it('sends no request of the turn\'s path when its time limit passed during the archive search', async () => {
        const archiveSearch = held();
        state.archive = archiveSearch.promise;
        const embeddingWork = vi.fn(async () => [0.1, 0.2, 0.3]);
        state.turn = ({ run }) => run.step({ ...EMBEDDING, onFailure: 'end-run' }, embeddingWork);
        const { reply, retrieval } = startReplyRetrieval();

        await vi.advanceTimersByTimeAsync(TIME_LIMIT_MS);
        await reply;
        archiveSearch.settle([]);
        await retrieval();

        expect(retrieveEventsForTurn).toHaveBeenCalledTimes(1);
        expect(embeddingWork).not.toHaveBeenCalled();
        expect(state.prompts).toEqual({});
    });

    it('names the step still running at the limit and what to change for it, and cancels its request', async () => {
        let embeddingSignal;
        state.turn = ({ run }) => run.step({ ...EMBEDDING, onFailure: 'end-run' }, signal => {
            embeddingSignal = signal;
            return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
        });
        const { reply, retrieval } = startReplyRetrieval();

        await vi.advanceTimersByTimeAsync(TIME_LIMIT_MS);
        await reply;
        await retrieval();

        expect(embeddingSignal.aborted).toBe(true);
        expect(toastsShown().error).toEqual([expect.stringContaining(
            'EventBase search stopped at its 15.0 s limit while embedding the search text on openrouter (qwen/qwen3-embedding-8b) was still running. '
            + 'Pick a faster embedding model, or raise Retrieval timeout (Advanced view) on the Core page.',
        )]);
        expect(state.prompts).toEqual({});
    });
});

describe('an EventBase search whose step failed', () => {
    it('ends at once, sends the reply without memory and names the step that failed, never "no events matched"', async () => {
        state.turn = turnWhoseEmbeddingFails(new Error(EMBEDDING_FAILURE));
        const { reply, retrieval } = startReplyRetrieval();

        await reply;
        await retrieval();

        expect(state.prompts).toEqual({});
        expect(toastsShown()).toMatchObject({
            error: [expect.stringContaining(`EventBase search stopped, as embedding the search text on openrouter (qwen/qwen3-embedding-8b) failed: ${EMBEDDING_FAILURE}. `
                + 'Test connection under Embedding on the Core page tests it.')],
            warning: [],
            info: [],
        });
    });

    it('gets the sticky configuration popup when the step failed on its setup, such as a deleted embedding profile', async () => {
        const problem = deletedProfileNamed('Ollama LAN');
        state.turn = turnWhoseEmbeddingFails(Object.assign(new Error(problem), { code: 'invalid_model_config' }));
        const { reply } = startReplyRetrieval();

        await reply;

        expect(globalThis.toastr.error).toHaveBeenCalledTimes(1);
        expect(globalThis.toastr.error).toHaveBeenCalledWith(problem, 'VectFox — configuration invalid', { timeOut: 0, extendedTimeOut: 0 });
    });
});

describe('an EventBase search inside its time limit', () => {
    it('sets its block and says what it injected', async () => {
        const { reply, retrieval } = startReplyRetrieval();

        await reply;
        await retrieval();

        expect(state.prompts[EVENTBASE_BLOCK]).toBe('- the duel at the mill');
        expect(toastsShown()).toMatchObject({ error: [], success: ['EventBase: 1 event(s) injected'] });
    });

    it('says no events matched when every search worked and none matched', async () => {
        state.turn = Promise.resolve({ events: [], debug: { failedSearchCount: 0, rawCount: 0 } });
        const { reply } = startReplyRetrieval();

        await reply;

        expect(toastsShown()).toMatchObject({ warning: [], info: ['EventBase: no events matched'] });
    });

    it('says only that a search failed when one it went on without did, not that no events matched', async () => {
        state.turn = Promise.resolve({ events: [], debug: { failedSearchCount: 2, searchFailureMessage: EMBEDDING_FAILURE } });
        const { reply } = startReplyRetrieval();

        await reply;

        expect(toastsShown().warning).toEqual([expect.stringContaining('A memory search failed, so no memory was injected this turn')]);
        expect(toastsShown().info).toEqual([]);
    });
});

describe('a preview, as the Query Tester runs it', () => {
    it('returns what it found, its events among it, and neither injects it nor says it was injected', async () => {
        const preview = await previewEventBaseRetrieval({ chat: CHAT, searchText: 'who won the duel', settings: SETTINGS, testMessage: 'who won the duel' });

        expect(preview).toMatchObject({ injectionText: '- the duel at the mill', eventCount: 1, events: FOUND.events, failureMessage: '', lockedCollectionsCount: 1, archiveCollectionsCount: 1 });
        expect(state.prompts).toEqual({});
        expect(toastsShown().success).toEqual([]);
    });

    it('shows a reply\'s popups, and says a search it went on without failed, as a reply does', async () => {
        const settings = { ...SETTINGS, retrieval_popup_on_start: true };
        state.turn = Promise.resolve({ events: [], debug: { failedSearchCount: 1, searchFailureMessage: EMBEDDING_FAILURE } });

        const preview = await previewEventBaseRetrieval({ chat: CHAT, searchText: 'who won the duel', settings, testMessage: 'who won the duel' });

        expect(preview).toMatchObject({ injectionText: null, events: [], failureMessage: EMBEDDING_FAILURE });
        expect(toastsShown().info).toEqual(['Retrieving context from EventBase...']);
        expect(toastsShown().warning).toEqual([expect.stringContaining('A memory search failed')]);
    });

    it('answers with why its run ended when a step failed, counting what it searched', async () => {
        state.turn = turnWhoseEmbeddingFails(new Error(EMBEDDING_FAILURE));

        const preview = await previewEventBaseRetrieval({ chat: CHAT, searchText: 'who won the duel', settings: SETTINGS, testMessage: 'who won the duel' });

        expect(preview).toMatchObject({
            injectionText: null,
            events: [],
            failureMessage: `EventBase search stopped, as embedding the search text on openrouter (qwen/qwen3-embedding-8b) failed: ${EMBEDDING_FAILURE}. Test connection under Embedding on the Core page tests it.`,
            lockedCollectionsCount: 1,
            archiveCollectionsCount: 1,
        });
        expect(toastsShown().error).toEqual([]);
    });
});

describe('a quiet preview, as a search outside a reply runs it (searchEventBaseAsReply)', () => {
    const settings = { ...SETTINGS, retrieval_popup_on_start: true };

    it('returns what it found and shows none of a reply\'s popups', async () => {
        const preview = await previewEventBaseRetrieval({ chat: CHAT, searchText: 'who won the duel', settings, testMessage: 'who won the duel', isQuiet: true });

        expect(preview).toMatchObject({ injectionText: '- the duel at the mill', events: FOUND.events, failureMessage: '' });
        state.turn = Promise.resolve({ events: [], debug: { failedSearchCount: 0, rawCount: 0 } });
        expect((await previewEventBaseRetrieval({ chat: CHAT, searchText: 'who won the duel', settings, isQuiet: true })).injectionText).toBeNull();
        expect(toastsShown()).toEqual({ error: [], warning: [], info: [], success: [] });
    });

    it('leaves a failed search it went on without to its answer, saying nothing', async () => {
        state.turn = Promise.resolve({ events: FOUND.events, debug: { failedSearchCount: 1, searchFailureMessage: 'Qdrant is down' } });

        const preview = await previewEventBaseRetrieval({ chat: CHAT, searchText: 'who won the duel', settings, isQuiet: true });

        expect(preview).toMatchObject({ injectionText: '- the duel at the mill', failureMessage: 'Qdrant is down' });
        expect(toastsShown()).toEqual({ error: [], warning: [], info: [], success: [] });
    });

    it('still gets the sticky configuration popup for a step that failed on its setup', async () => {
        const problem = deletedProfileNamed('NanoGPT');
        state.turn = turnWhoseEmbeddingFails(Object.assign(new Error(problem), { code: 'invalid_model_config' }));

        const preview = await previewEventBaseRetrieval({ chat: CHAT, searchText: 'who won the duel', settings, isQuiet: true });

        expect(preview.failureMessage).toContain(problem);
        expect(globalThis.toastr.error).toHaveBeenCalledWith(problem, 'VectFox — configuration invalid', { timeOut: 0, extendedTimeOut: 0 });
    });
});

describe('a preview past a reply search\'s time limit (D7 of reply-search-steps-and-cancel.md)', () => {
    const QUIET_SEARCH = { chat: CHAT, searchText: 'who won the duel', settings: SETTINGS, isQuiet: true };
    const EMBEDDING_STILL_RUNNING = 'EventBase search stopped at its 15.0 s limit while embedding the search text on openrouter (qwen/qwen3-embedding-8b) was still running. '
        + 'Pick a faster embedding model, or raise Retrieval timeout (Advanced view) on the Core page.';

    /** A turn whose search embeds as a step of its run, the embedding answering only its signal. */
    const turnWhoseEmbeddingStalls = ({ run }) => run.step({ ...EMBEDDING, onFailure: 'end-run' },
        signal => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))));

    /** The preview started, with whether it has answered yet. */
    function startPreview(params) {
        const started = { hasAnswered: false };
        started.answer = previewEventBaseRetrieval(params).finally(() => { started.hasAnswered = true; });
        return started;
    }

    it('answers at the limit with nothing found and the step still running named, cancelling its request, with no toast', async () => {
        let embeddingSignal;
        state.turn = ({ run }) => run.step({ ...EMBEDDING, onFailure: 'end-run' }, signal => {
            embeddingSignal = signal;
            return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
        });
        const preview = startPreview(QUIET_SEARCH);

        await vi.advanceTimersByTimeAsync(TIME_LIMIT_MS - 1);
        expect(preview.hasAnswered).toBe(false);
        await vi.advanceTimersByTimeAsync(1);

        expect(await preview.answer).toEqual({
            injectionText: null, eventCount: 0, events: [], failureMessage: EMBEDDING_STILL_RUNNING,
            lockedCollectionsCount: 1, archiveCollectionsCount: 1,
        });
        expect(embeddingSignal.aborted).toBe(true);
        expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('Steps: embedding the search text on openrouter (qwen/qwen3-embedding-8b): 15.0 s, cancelled.'));
        expect(toastsShown()).toEqual({ error: [], warning: [], info: [], success: [] });
    });

    it('answers at the limit even while the search waits on a request that takes no signal', async () => {
        state.turn = ({ run }) => run.step({ ...EMBEDDING, onFailure: 'end-run' }, () => new Promise(() => {}));
        const preview = startPreview(QUIET_SEARCH);

        await vi.advanceTimersByTimeAsync(TIME_LIMIT_MS);

        expect((await preview.answer).failureMessage).toBe(EMBEDDING_STILL_RUNNING);
    });

    it('gets a reply search\'s limit, which adds Agent Mode\'s timeouts on Qdrant', async () => {
        const settings = { ...SETTINGS, vector_backend: 'qdrant', agentic_retrieval_enabled: true, agentic_retrieval_timeout_ms: 4000, agentic_retrieval_query_timeout_ms: 2000 };
        state.turn = turnWhoseEmbeddingStalls;
        const preview = startPreview({ ...QUIET_SEARCH, settings });

        await vi.advanceTimersByTimeAsync(TIME_LIMIT_MS);
        expect(preview.hasAnswered).toBe(false);
        await vi.advanceTimersByTimeAsync(6000);

        expect((await preview.answer).failureMessage).toContain('EventBase search stopped at its 21.0 s limit while embedding the search text');
    });
});
