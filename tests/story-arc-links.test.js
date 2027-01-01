/**
 * Tests for writing StoryArc links (src/features/eventbase/story-arc-links.js).
 *
 * Guards that:
 *   - a pass stores each decision, reports failures, and keeps going past one,
 *   - it stops on an invalid model and on a run of failures, and when asked,
 *   - once it has stopped no decision starts, one waiting its turn on the connection or due to be tried again included,
 *     while one already sent is stored, and one it kept from starting counts neither decided nor failed,
 *   - it can skip events already decided, and shows its cost first,
 *   - a new event is linked only when that spends nothing unasked for,
 *   - after a stretch is read again, every new event is linked and each event whose links went into it is decided
 *     again, the new events among its candidates, each step on the panel with its own count,
 *   - a pass sorts the names no check has sorted yet before it links any event, and a failed sorting holds up no link,
 *     while new events' names are sorted after their links, in a collection that has had a check,
 *   - a links file reads and writes a collection's links with no LLM call,
 *   - deleting a collection's links leaves its events undecided, with no LLM call,
 *   - a link write waits while a text edit of the collection's events holds it, as that edit writes the whole point.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

// What is saved with a collection, by its registry key: here, what its names were sorted as.
const savedMeta = vi.hoisted(() => ({ byKey: {} }));
const fetchPortableChunksMock = vi.fn();
vi.mock('../src/features/collections/index.js', () => ({
    fetchPortableChunks: (...args) => fetchPortableChunksMock(...args),
    getCollectionMeta: key => savedMeta.byKey[key] ?? {},
    setCollectionMeta: (key, fields) => { savedMeta.byKey[key] = { ...savedMeta.byKey[key], ...fields }; },
}));

const queryCollectionMock = vi.fn();
const updateChunkMetadataMock = vi.fn();
vi.mock('../src/features/vector-backend/index.js', () => ({
    queryCollection: (...args) => queryCollectionMock(...args),
    updateChunkMetadata: (...args) => updateChunkMetadataMock(...args),
}));

// The EventBase search reads a collection's backend from its id, and the name check saves under its registry key; the real
// module reaches SillyTavern host modules.
vi.mock('../src/shared/collection-ids.js', () => ({
    buildRegistryKey: id => `qdrant:${id}`,
    resolveBackendForCollection: (id) => ({ backend: id.includes(':') ? id.split(':')[0] : null, collectionId: id }),
}));

// The price from OpenRouter's model list, read through the stubbed fetch; the rest of the barrel reaches SillyTavern.
// The link model's connection is a real queue, with no limit unless a test sets one (fullWindowQueue).
const connection = vi.hoisted(() => ({ queue: null }));
vi.mock('../src/features/llm-provider/index.js', async () => ({
    LLM_CALL_FEATURES: (await vi.importActual('../src/features/llm-provider/llm-call-report.js')).LLM_CALL_FEATURES,
    readOpenRouterModelPrice: (await vi.importActual('../src/features/llm-provider/openrouter-model-price.js')).readOpenRouterModelPrice,
    modelCallQueueOf: () => connection.queue,
}));

const callLlmForJsonMock = vi.fn();
const resolveLinkConfigMock = vi.fn();
vi.mock('../src/features/eventbase/agentic-retrieval.js', () => ({
    callLlmForJson: (...args) => callLlmForJsonMock(...args),
    linkModelAtLowEffort: linkConnection => ({ ...linkConnection, isAtLowEffort: true }),
    resolveStoryLinkLlmConfig: (...args) => resolveLinkConfigMock(...args),
}));

// The one route to the chat's collection in use (collectionInUse), and its words for a chat with none in use.
const collectionInUseMock = vi.fn();
vi.mock('../src/features/eventbase/eventbase-chat-collections.js', () => ({
    collectionInUse: (...args) => collectionInUseMock(...args),
    noCollectionInUseText: (inUse, consequence) => (inUse.reason === 'none-in-use' ? `No collection is in use in this chat, so ${consequence}.` : null),
}));
const NONE_IN_USE = { collection: null, reason: 'none-in-use', collections: [{ registryKey: 'qdrant:other' }], lockedElsewhere: [] };

const listStoryEventsMock = vi.fn();
vi.mock('../src/features/eventbase/story-arc-retrieval.js', () => ({
    listStoryEvents: (...args) => listStoryEventsMock(...args),
}));


const notifyInvalidModelMock = vi.fn();
vi.mock('../src/shared/model-config-notifier.js', () => ({
    isInvalidModelConfigError: (err) => err?.code === 'invalid_model_config',
    notifyInvalidModel: (...args) => notifyInvalidModelMock(...args),
}));

const progressMock = vi.hoisted(() => ({
    show: vi.fn(),
    setCancelHandler: vi.fn(),
    clearCancelHandler: vi.fn(),
    updateProgress: vi.fn(),
    updateEmbeddingProgress: vi.fn(),
    addError: vi.fn(),
    complete: vi.fn(),
}));
vi.mock('../src/shared/progress-tracker.js', () => ({ progressTracker: progressMock }));

const logWarnMock = vi.fn();
vi.mock('../src/sillytavern/log.js', () => ({
    log: { warn: (...args) => logWarnMock(...args), lifecycle: vi.fn(), verbose: vi.fn(), domain: vi.fn(), error: vi.fn() },
}));

const {
    buildCollectionLinksFile,
    deleteStoryLinks,
    describeStoryLinkPass,
    linkEventsReadAgain,
    linkNewStoryEvents,
    planStoryLinksDelete,
    planStoryLinksImport,
    readCollectionLinkCoverage,
    readStoryLinkCoverage,
    runStoryLinkPass,
    writeImportedStoryLinks,
} = await import('../src/features/eventbase/story-arc-links.js');
const { inTextEditTurn } = await import('../src/features/eventbase/eventbase-write-turns.js');
const { CallQueue } = await import('../src/shared/call-queue.js');

/** The connection as Generation rate limit at 1 call a minute leaves it: the first decision starts, the next wait their turn. */
const fullWindowQueue = () => new CallQueue({ limitsOf: () => ({ callsPerWindow: 1, windowSeconds: 60 }) });

const COLLECTION = 'vf_eventbase_chat';
const settings = {
    vector_backend: 'qdrant',
    story_arc_mode_enabled: true,
    story_arc_link_provider: 'openrouter',
    story_arc_link_model: 'openai/gpt-6-luna',
};
const stored = (hash, start, extra = {}) => ({ _hash: hash, event_id: `id${hash}`, source_window_start: start, text: `[other] event ${hash}`, ...extra });
const chunk = (hash, start, extra = {}) => ({
    hash,
    text: `[other] event ${hash}`,
    vector: [1, 0],
    metadata: { eventbase: true, source_window_start: start, event_id: `id${hash}`, ...extra },
});
const writtenLinks = () => Object.fromEntries(updateChunkMetadataMock.mock.calls.map(([, hash, metadata]) => [hash, metadata.story_links]));
const isNameCheck = call => call.contextLabel === 'StoryArc name check';
/** The stand-in model where a name check is asked too: every name is a name but "Master", and no event has a link. */
const answerNamesAndLinks = async call => (isNameCheck(call)
    ? { tags: [...call.userMessage.matchAll(/^(\d+)\. \w+: "(.*?)"\./gm)].map(([, number, tag]) => ({ number, tag, answer: tag === 'Master' ? 'everyday_word' : 'name' })) }
    : { links: [] });
/** What each call was for, in the order the model got them. */
const callsInOrder = () => callLlmForJsonMock.mock.calls.map(([call]) => (isNameCheck(call) ? 'names' : 'links'));
const savedKinds = () => savedMeta.byKey[`qdrant:${COLLECTION}`]?.storyEntityWordKinds;
const saveKinds = (storyEntityWordKinds) => { savedMeta.byKey[`qdrant:${COLLECTION}`] = { storyEntityWordKinds }; };

beforeEach(() => {
    vi.clearAllMocks();
    savedMeta.byKey = {};
    connection.queue = new CallQueue();
    fetchPortableChunksMock.mockReset();
    queryCollectionMock.mockReset();
    updateChunkMetadataMock.mockReset().mockResolvedValue({});
    callLlmForJsonMock.mockReset().mockResolvedValue({ links: [] });
    listStoryEventsMock.mockReset();
    resolveLinkConfigMock.mockReset().mockReturnValue({ ok: true, provider: 'openrouter', model: 'openai/gpt-6-luna', apiKey: 'key' });
    collectionInUseMock.mockReset().mockReturnValue({
        collection: { collectionId: COLLECTION, registryKey: `qdrant:${COLLECTION}`, name: 'Harbor Keeper' }, reason: null, collections: [], lockedElsewhere: [],
    });
    vi.stubGlobal('fetch', vi.fn(async () => ({
        ok: true,
        json: async () => ({ data: [{ id: 'openai/gpt-6-luna', pricing: { prompt: '0.0000001', completion: '0.0000005' } }] }),
    })));
    vi.stubGlobal('toastr', { info: vi.fn() });
});

describe('runStoryLinkPass', () => {
    it('stores what the LLM decides for each event, and asks about earlier events only', async () => {
        fetchPortableChunksMock.mockResolvedValue([chunk(2, 20), chunk(1, 10), { hash: 9, text: 'not an event', vector: [1, 0], metadata: {} }]);
        callLlmForJsonMock.mockResolvedValue({ links: [{ id: 'E1', type: 'continues', thread: 'The blockade' }] });
        const result = await runStoryLinkPass({ collectionId: COLLECTION, settings, shouldRelinkDecided: true });

        // The first event has nothing earlier, so it needs no call.
        expect(callLlmForJsonMock).toHaveBeenCalledTimes(1);
        const [call] = callLlmForJsonMock.mock.calls[0];
        expect(call.feature).toBe('storyarc');
        expect(call.userMessage).toContain('E1: (message 10)');
        expect(call.userMessage).toContain('NEW:\n(message 20)');
        expect(writtenLinks()).toEqual({ 1: [], 2: [{ event_id: 'id1', type: 'continues', thread: 'The blockade' }] });
        expect(updateChunkMetadataMock.mock.calls[0][0]).toBe(COLLECTION);
        expect(result).toEqual({ decidedCount: 2, failedCount: 0, isStopped: false });
        expect(progressMock.complete.mock.calls[0][0]).toBe(true);
    });

    // The panel's speed and remaining count come from one call, which also replaces the status.
    it('tells the panel how far the pass has got, and sets the status last', async () => {
        fetchPortableChunksMock.mockResolvedValue([chunk(1, 10), chunk(2, 20)]);
        callLlmForJsonMock.mockResolvedValue({ links: [{ id: 'E1', type: 'continues', thread: 'The blockade' }] });
        await runStoryLinkPass({ collectionId: COLLECTION, settings, shouldRelinkDecided: true });

        expect(progressMock.updateEmbeddingProgress).toHaveBeenLastCalledWith(2, 2);
        expect(progressMock.updateProgress).toHaveBeenLastCalledWith(2, '1 events linked, 0 failed');
        const lastCountCall = progressMock.updateEmbeddingProgress.mock.invocationCallOrder.at(-1);
        const lastStatusCall = progressMock.updateProgress.mock.invocationCallOrder.at(-1);
        expect(lastStatusCall).toBeGreaterThan(lastCountCall);
    });

    // A link needs thought, so the settings that switch thinking off for other features must not apply.
    it('lets the link model think, with StoryArc\'s Max tokens as room for its reasoning', async () => {
        fetchPortableChunksMock.mockResolvedValue([chunk(1, 10), chunk(2, 20)]);
        await runStoryLinkPass({ collectionId: COLLECTION, settings: { ...settings, story_arc_max_tokens: 20000 }, shouldRelinkDecided: true });
        const [call] = callLlmForJsonMock.mock.calls[0];
        expect(call.llmConnection).toEqual(resolveLinkConfigMock.mock.results[0].value);
        expect(call.maxTokens).toBe(20000);
    });

    it('offers the nearest earlier events by stored vector, and the 3 just before', async () => {
        const far = (hash, start) => ({ ...chunk(hash, start), vector: [0, 1] });
        fetchPortableChunksMock.mockResolvedValue([
            chunk(1, 10),
            ...Array.from({ length: 14 }, (_, i) => far(100 + i, 100 + i)),
            chunk(2, 500),
        ]);
        await runStoryLinkPass({ collectionId: COLLECTION, settings: { ...settings, generation_rate_limit_calls: 0 }, shouldRelinkDecided: false });
        const message = callLlmForJsonMock.mock.calls.map(([call]) => call.userMessage).find(text => text.includes('NEW:\n(message 500)'));
        // The close event at message 10 is offered even though many events came after it.
        expect(message).toContain('(message 10)');
        expect(message).toContain('(message 113)');
        expect(message.match(/^E\d+:/gm).length).toBeLessThanOrEqual(13);
    });

    it('skips decided events unless asked to redo them, and still shows them as candidates', async () => {
        fetchPortableChunksMock.mockResolvedValue([chunk(1, 10, { story_links: [] }), chunk(2, 20)]);
        await runStoryLinkPass({ collectionId: COLLECTION, settings, shouldRelinkDecided: false });
        expect(Object.keys(writtenLinks())).toEqual(['2']);
        expect(callLlmForJsonMock.mock.calls[0][0].userMessage).toContain('E1: (message 10)');
    });

    it('tries a failed event once more, then counts it, reports it and carries on', async () => {
        fetchPortableChunksMock.mockResolvedValue([chunk(1, 10), chunk(2, 20), chunk(3, 30)]);
        callLlmForJsonMock.mockImplementation(async ({ userMessage }) => {
            if (userMessage.includes('NEW:\n(message 20)')) throw new Error('PROHIBITED_CONTENT');
            return { links: [] };
        });
        const result = await runStoryLinkPass({ collectionId: COLLECTION, settings, shouldRelinkDecided: true });
        expect(callLlmForJsonMock).toHaveBeenCalledTimes(3);
        expect(writtenLinks()).toEqual({ 1: [], 3: [] });
        expect(result).toEqual({ decidedCount: 2, failedCount: 1, isStopped: false });
        expect(progressMock.addError.mock.calls[0][0]).toContain('PROHIBITED_CONTENT');
        expect(progressMock.complete.mock.calls[0][0]).toBe(false);
        expect(logWarnMock).toHaveBeenCalled();
    });

    it('counts a malformed reply as failed, never as "no links"', async () => {
        fetchPortableChunksMock.mockResolvedValue([chunk(1, 10), chunk(2, 20)]);
        callLlmForJsonMock.mockResolvedValue({ answer: 'none' });
        const result = await runStoryLinkPass({ collectionId: COLLECTION, settings, shouldRelinkDecided: true });
        expect(result.failedCount).toBe(1);
        expect(writtenLinks()).toEqual({ 1: [] });
    });

    // Each decision is a paid call, and a failed write says nothing against the decision.
    it('tries a failed write again without paying for another decision, then counts it as failed', async () => {
        fetchPortableChunksMock.mockResolvedValue([chunk(1, 10), chunk(2, 20), chunk(3, 30)]);
        updateChunkMetadataMock.mockRejectedValue(new Error('write failed'));
        const result = await runStoryLinkPass({ collectionId: COLLECTION, settings, shouldRelinkDecided: true });
        expect(result.failedCount).toBe(3);
        // The first event has nothing earlier, so two events make one call each.
        expect(callLlmForJsonMock).toHaveBeenCalledTimes(2);
        expect(updateChunkMetadataMock).toHaveBeenCalledTimes(6);
    });

    it('recovers when a second write succeeds', async () => {
        fetchPortableChunksMock.mockResolvedValue([chunk(1, 10), chunk(2, 20)]);
        updateChunkMetadataMock.mockRejectedValueOnce(new Error('write failed'));
        const result = await runStoryLinkPass({ collectionId: COLLECTION, settings, shouldRelinkDecided: true });
        expect(result).toEqual({ decidedCount: 2, failedCount: 0, isStopped: false });
    });

    // Choosing from recent events alone and counting as decided would hide a weak link pass.
    it('counts an event whose vector cannot be read as failed, with no call', async () => {
        fetchPortableChunksMock.mockResolvedValue([chunk(1, 10), { ...chunk(2, 20), vector: null }]);
        const result = await runStoryLinkPass({ collectionId: COLLECTION, settings, shouldRelinkDecided: true });
        expect(result.failedCount).toBe(1);
        expect(callLlmForJsonMock).not.toHaveBeenCalled();
        expect(progressMock.addError.mock.calls[0][0]).toContain('vector');
        expect(writtenLinks()).toEqual({ 1: [] });
    });

    it('stops at once on an invalid model, and tells the player', async () => {
        fetchPortableChunksMock.mockResolvedValue(Array.from({ length: 40 }, (_, i) => chunk(i + 1, i * 10)));
        const invalidModel = Object.assign(new Error('no such model'), { code: 'invalid_model_config' });
        callLlmForJsonMock.mockRejectedValue(invalidModel);
        const result = await runStoryLinkPass({ collectionId: COLLECTION, settings, shouldRelinkDecided: true });
        expect(notifyInvalidModelMock).toHaveBeenCalledWith('no such model');
        expect(result.isStopped).toBe(true);
        expect(callLlmForJsonMock.mock.calls.length).toBeLessThanOrEqual(8);
        expect(progressMock.complete.mock.calls[0][1]).toContain('no such model');
    });

    it('stops after a run of failures rather than failing every event', async () => {
        fetchPortableChunksMock.mockResolvedValue(Array.from({ length: 200 }, (_, i) => chunk(i + 1, i * 10)));
        callLlmForJsonMock.mockRejectedValue(new Error('connection refused'));
        const result = await runStoryLinkPass({ collectionId: COLLECTION, settings, shouldRelinkDecided: true });
        expect(result.isStopped).toBe(true);
        expect(result.failedCount).toBeLessThan(40);
        expect(progressMock.complete.mock.calls[0][1]).toContain('connection refused');
    });

    it('stops when asked, and keeps what it finished', async () => {
        fetchPortableChunksMock.mockResolvedValue(Array.from({ length: 100 }, (_, i) => chunk(i + 1, i * 10)));
        callLlmForJsonMock.mockImplementation(async () => {
            progressMock.setCancelHandler.mock.lastCall[0]();
            return { links: [] };
        });
        const result = await runStoryLinkPass({ collectionId: COLLECTION, settings, shouldRelinkDecided: true });
        expect(result.isStopped).toBe(true);
        expect(updateChunkMetadataMock.mock.calls.length).toBeLessThan(100);
        expect(progressMock.complete.mock.calls[0][1]).toContain('Stopped by you');
    });

    // The live check on 4.1.19: three link calls waiting for the rate window still went out after Stop.
    it('sends no decision that waits its turn on the connection once stopped, and stores the one already sent', async () => {
        connection.queue = fullWindowQueue();
        fetchPortableChunksMock.mockResolvedValue([chunk(1, 10), chunk(2, 20), chunk(3, 30), chunk(4, 40)]);
        let answerFirstCall = null;
        callLlmForJsonMock.mockImplementationOnce(() => new Promise(resolve => { answerFirstCall = resolve; }));
        const pass = runStoryLinkPass({ collectionId: COLLECTION, settings, shouldRelinkDecided: true, parallelCalls: 3 });
        await vi.waitFor(() => expect(answerFirstCall).toBeTypeOf('function'));
        await new Promise(resolve => setTimeout(resolve, 0));

        progressMock.setCancelHandler.mock.lastCall[0]();
        answerFirstCall({ links: [{ id: 'E1', type: 'continues', thread: 'A' }] });
        const result = await pass;

        expect(callLlmForJsonMock).toHaveBeenCalledTimes(1);
        expect(writtenLinks()).toEqual({ 1: [], 2: [{ event_id: 'id1', type: 'continues', thread: 'A' }] });
        expect(result).toEqual({ decidedCount: 2, failedCount: 0, isStopped: true });
        expect(progressMock.addError).not.toHaveBeenCalled();
        expect(logWarnMock).not.toHaveBeenCalled();
        expect(progressMock.complete).toHaveBeenCalledWith(false, expect.stringContaining('Stopped by you: 2 of 4 events decided'));
    });

    it('tries no failed decision again once stopped, and counts the event neither decided nor failed', async () => {
        fetchPortableChunksMock.mockResolvedValue([chunk(1, 10), chunk(2, 20)]);
        callLlmForJsonMock.mockImplementation(async () => {
            progressMock.setCancelHandler.mock.lastCall[0]();
            throw new Error('a blip');
        });
        const result = await runStoryLinkPass({ collectionId: COLLECTION, settings, shouldRelinkDecided: true });

        expect(callLlmForJsonMock).toHaveBeenCalledTimes(1);
        expect(logWarnMock).toHaveBeenCalledWith(expect.stringContaining('failed on attempt 1 of 2'), expect.objectContaining({ message: 'a blip' }));
        expect(result).toEqual({ decidedCount: 1, failedCount: 0, isStopped: true });
        expect(progressMock.addError).not.toHaveBeenCalled();
        expect(writtenLinks()).toEqual({ 1: [] });
    });

    it('ends on an invalid model, so the decisions waiting their turn on the connection never start', async () => {
        connection.queue = fullWindowQueue();
        fetchPortableChunksMock.mockResolvedValue([chunk(1, 10), chunk(2, 20), chunk(3, 30), chunk(4, 40)]);
        callLlmForJsonMock.mockRejectedValue(Object.assign(new Error('no such model'), { code: 'invalid_model_config' }));
        const result = await runStoryLinkPass({ collectionId: COLLECTION, settings, shouldRelinkDecided: true, parallelCalls: 3 });

        expect(callLlmForJsonMock).toHaveBeenCalledTimes(1);
        expect(notifyInvalidModelMock).toHaveBeenCalledTimes(1);
        expect(result).toEqual({ decidedCount: 1, failedCount: 1, isStopped: true });
        expect(progressMock.complete).toHaveBeenCalledWith(false, expect.stringContaining('Stopped: no such model'));
    });

    it('reports a failure to read the events, and clears the Stop button', async () => {
        fetchPortableChunksMock.mockRejectedValue(new Error('read failed'));
        await expect(runStoryLinkPass({ collectionId: COLLECTION, settings, shouldRelinkDecided: true })).rejects.toThrow('read failed');
        expect(progressMock.complete.mock.calls[0][0]).toBe(false);
        expect(progressMock.clearCancelHandler).toHaveBeenCalled();
    });

    it('refuses to start without a usable model', async () => {
        resolveLinkConfigMock.mockReturnValueOnce({ ok: false, reason: 'missing_model' });
        await expect(runStoryLinkPass({ collectionId: COLLECTION, settings, shouldRelinkDecided: true })).rejects.toThrow('missing_model');
        expect(progressMock.show).not.toHaveBeenCalled();
    });
});

describe('runStoryLinkPass, the names first', () => {
    const named = [chunk(1, 10, { characters: ['Ilse', 'Master'] }), chunk(2, 20, { characters: ['Ilse'] }), chunk(3, 30)];
    const runPass = (options = {}) => runStoryLinkPass({ collectionId: COLLECTION, settings, shouldRelinkDecided: true, parallelCalls: 3, ...options });
    /** So many events, each with a person of its own. */
    const manyNamed = count => Array.from({ length: count }, (_, i) => chunk(i + 1, i * 10, { characters: [`Person ${i}`] }));

    beforeEach(() => {
        fetchPortableChunksMock.mockResolvedValue(named);
        callLlmForJsonMock.mockImplementation(answerNamesAndLinks);
    });

    it('sorts the names before it links any event, tells its caller in between, and sums up both', async () => {
        const onNamesSorted = vi.fn(() => expect(callsInOrder()).toEqual(['names']));
        const result = await runPass({ onNamesSorted });
        expect(callsInOrder()).toEqual(['names', 'links', 'links']);
        expect(onNamesSorted).toHaveBeenCalledTimes(1);
        expect(savedKinds()).toEqual({ ilse: 'name', master: 'everyday_word' });
        expect(Object.keys(writtenLinks())).toEqual(['1', '2', '3']);
        expect(result).toEqual({ decidedCount: 3, failedCount: 0, isStopped: false });
        expect(progressMock.complete.mock.calls).toEqual([[true, '2 of 2 names sorted, 1 of them everyday words. 3 of 3 events decided, 0 with links, 0 failed']]);
    });

    it('shows each step on the panel with its own count, and keeps the Stop button on both', async () => {
        await runPass();
        expect(progressMock.show.mock.calls.map(([title, count, label]) => [title, count, label])).toEqual([
            ['Linking story events', 0, 'Events'], ['Sorting names', 2, 'Names'], ['Linking story events', 3, 'Events'],
        ]);
        const lastShow = progressMock.show.mock.invocationCallOrder.at(-1);
        expect(progressMock.setCancelHandler.mock.invocationCallOrder.at(-1)).toBeGreaterThan(lastShow);
    });

    it('asks about no name that has its answer, and tells its caller nothing', async () => {
        saveKinds({ ilse: 'name', master: 'name' });
        const onNamesSorted = vi.fn();
        await runPass({ onNamesSorted });
        expect(callsInOrder()).toEqual(['links', 'links']);
        expect(onNamesSorted).not.toHaveBeenCalled();
        expect(savedKinds()).toEqual({ ilse: 'name', master: 'name' });
        expect(progressMock.complete.mock.calls[0][1]).toBe('3 of 3 events decided, 0 with links, 0 failed');
    });

    it('sorts names though no event is left to link', async () => {
        fetchPortableChunksMock.mockResolvedValue(named.map(each => ({ ...each, metadata: { ...each.metadata, story_links: [] } })));
        await runPass({ shouldRelinkDecided: false });
        expect(callsInOrder()).toEqual(['names']);
        expect(savedKinds()).toEqual({ ilse: 'name', master: 'everyday_word' });
    });

    it('links every event though the names could not be sorted, and says so', async () => {
        callLlmForJsonMock.mockImplementation(async (call) => {
            if (isNameCheck(call)) throw new Error('a blip');
            return { links: [] };
        });
        const result = await runPass();
        expect(callsInOrder()).toEqual(['names', 'names', 'links', 'links']);
        expect(result).toEqual({ decidedCount: 3, failedCount: 0, isStopped: false });
        expect(savedKinds()).toBeUndefined();
        // Told as it fails, and again on the links' own count, which clears the panel.
        expect(progressMock.addError.mock.calls).toEqual([['2 names not sorted: a blip'], ['2 names not sorted: a blip']]);
        expect(progressMock.addError.mock.invocationCallOrder[1]).toBeGreaterThan(progressMock.show.mock.invocationCallOrder.at(-1));
        expect(progressMock.complete.mock.calls).toEqual([[false, '0 of 2 names sorted, 0 of them everyday words, 2 failed. 3 of 3 events decided, 0 with links, 0 failed. Press the button again to retry those.']]);
    });

    // A model that links well can be too weak for the sorting, and its chat must still get its links.
    it('links every event though every name check failed until the checks gave up', async () => {
        fetchPortableChunksMock.mockResolvedValue(manyNamed(200));
        callLlmForJsonMock.mockImplementation(async (call) => {
            if (isNameCheck(call)) return { answer: 'I cannot sort these.' };
            return { links: [] };
        });
        const result = await runPass({ settings: { ...settings, story_arc_max_tokens: 1000 } });
        const nameCalls = callsInOrder().filter(each => each === 'names').length;
        expect(nameCalls).toBeGreaterThanOrEqual(20);
        expect(nameCalls).toBeLessThan(32);
        expect(result).toEqual({ decidedCount: 200, failedCount: 0, isStopped: false });
        expect(progressMock.complete.mock.calls[0][0]).toBe(false);
        expect(progressMock.complete.mock.calls[0][1]).toContain('200 of 200 events decided');
        expect(progressMock.complete.mock.calls[0][1]).not.toContain('Stopped');
    });

    it('links nothing when the model is invalid, telling it once', async () => {
        callLlmForJsonMock.mockRejectedValue(Object.assign(new Error('no such model'), { code: 'invalid_model_config' }));
        const result = await runPass();
        expect(callsInOrder()).toEqual(['names']);
        expect(notifyInvalidModelMock).toHaveBeenCalledTimes(1);
        expect(updateChunkMetadataMock).not.toHaveBeenCalled();
        expect(result).toEqual({ decidedCount: 0, failedCount: 0, isStopped: true });
        expect(progressMock.complete.mock.calls).toEqual([[false, expect.stringContaining('Stopped: no such model')]]);
    });

    it('links nothing once stopped while the names are sorted, and keeps the answers of the calls sent', async () => {
        callLlmForJsonMock.mockImplementation(async (call) => {
            progressMock.setCancelHandler.mock.lastCall[0]();
            return answerNamesAndLinks(call);
        });
        const result = await runPass();
        expect(callsInOrder()).toEqual(['names']);
        expect(savedKinds()).toEqual({ ilse: 'name', master: 'everyday_word' });
        expect(updateChunkMetadataMock).not.toHaveBeenCalled();
        expect(result).toEqual({ decidedCount: 0, failedCount: 0, isStopped: true });
        expect(progressMock.complete.mock.calls).toEqual([[false, 'Stopped by you: 2 of 2 names sorted, 1 of them everyday words. 0 of 3 events decided, 0 with links, 0 failed. Press the button again to link the rest.']]);
    });

    it('asks nothing once stopped while the events are read', async () => {
        fetchPortableChunksMock.mockImplementation(async () => {
            progressMock.setCancelHandler.mock.lastCall[0]();
            return named;
        });
        const result = await runPass();
        expect(callLlmForJsonMock).not.toHaveBeenCalled();
        expect(result).toEqual({ decidedCount: 0, failedCount: 0, isStopped: true });
    });
});

describe('describeStoryLinkPass', () => {
    it('gives the cost of the names to sort, by the chat\'s own answers', async () => {
        listStoryEventsMock.mockResolvedValue([stored(1, 10, { characters: ['Ilse', 'Master'] })]);
        expect((await describeStoryLinkPass(settings)).nameCheck).toMatchObject({ isAgain: false, estimate: { nameCount: 2 } });
        saveKinds({ ilse: 'name' });
        expect((await describeStoryLinkPass(settings)).nameCheck).toMatchObject({ isAgain: false, estimate: { nameCount: 1, costUsd: expect.any(Number) } });
        saveKinds({ ilse: 'name', master: 'everyday_word' });
        expect((await describeStoryLinkPass(settings)).nameCheck).toMatchObject({ isAgain: true, estimate: { nameCount: 2 } });
        listStoryEventsMock.mockResolvedValue([stored(1, 10)]);
        expect((await describeStoryLinkPass(settings)).nameCheck).toBeNull();
    });

    it('gives the cost of all events and of the undecided ones', async () => {
        listStoryEventsMock.mockResolvedValue([stored(1, 10, { story_links: [] }), stored(2, 20), stored(3, 30)]);
        const pass = await describeStoryLinkPass(settings);
        expect(pass.coverage).toMatchObject({ totalCount: 3, decidedCount: 1 });
        expect(pass.allEstimate.eventCount).toBe(3);
        expect(pass.undecidedEstimate.eventCount).toBe(2);
        expect(pass.allEstimate.costUsd).toBeGreaterThan(pass.undecidedEstimate.costUsd);
        expect(pass.model).toBe('openai/gpt-6-luna');
        expect(pass.collectionId).toBe(COLLECTION);
        expect(pass.collectionName).toBe('Harbor Keeper');
    });

    it('reads nothing while the chat has collections and none in use, handing back the route\'s answer', async () => {
        collectionInUseMock.mockReturnValue(NONE_IN_USE);
        expect(await describeStoryLinkPass(settings)).toEqual({
            problem: 'No collection is in use in this chat, so StoryArc has no events or links here.',
            noneInUse: NONE_IN_USE,
        });
        expect(listStoryEventsMock).not.toHaveBeenCalled();
    });

    // On GPT-6 Luna, a whole pass cost what this price gives, within 0.1%.
    it('prices input at the cache-write rate when the model has one', async () => {
        listStoryEventsMock.mockResolvedValue([stored(1, 10)]);
        vi.stubGlobal('fetch', vi.fn(async () => ({
            ok: true,
            json: async () => ({ data: [{ id: 'openai/gpt-6-luna', pricing: { prompt: '0.0000001', completion: '0.0000005', input_cache_write: '0.000000125' } }] }),
        })));
        const pass = await describeStoryLinkPass(settings);
        expect(pass.allEstimate.costUsd).toBeCloseTo(1810 * 0.000000125 + 320 * 0.0000005, 9);
    });

    it('shows tokens without a price when the price cannot be read, and warns', async () => {
        listStoryEventsMock.mockResolvedValue([stored(1, 10)]);
        vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
        const pass = await describeStoryLinkPass(settings);
        expect(pass.allEstimate.costUsd).toBeNull();
        expect(logWarnMock).toHaveBeenCalled();
    });

    it('does not read a price for another provider', async () => {
        listStoryEventsMock.mockResolvedValue([stored(1, 10)]);
        const pass = await describeStoryLinkPass({ ...settings, story_arc_link_provider: 'vllm' });
        expect(pass.allEstimate.costUsd).toBeNull();
        expect(globalThis.fetch).not.toHaveBeenCalled();
    });

    it('names what is missing', async () => {
        expect((await describeStoryLinkPass({ ...settings, vector_backend: 'standard' })).problem).toContain('Qdrant');
        collectionInUseMock.mockReturnValueOnce({ collection: null, reason: 'no-collection', collections: [], lockedElsewhere: [] });
        expect((await describeStoryLinkPass(settings)).problem).toContain('no EventBase collection');
        listStoryEventsMock.mockResolvedValueOnce([stored(1, 10)]);
        resolveLinkConfigMock.mockReturnValueOnce({ ok: false, reason: 'missing_openrouter_api_key' });
        expect((await describeStoryLinkPass(settings)).problem).toContain('missing_openrouter_api_key');
        listStoryEventsMock.mockResolvedValueOnce([stored(1, 10)]);
        resolveLinkConfigMock.mockReturnValueOnce({ ok: false, reason: 'connection_profile', problem: 'StoryArc: no connection profile is chosen. Choose one on the StoryArc page.' });
        expect((await describeStoryLinkPass(settings)).problem).toBe('StoryArc: no connection profile is chosen. Choose one on the StoryArc page.');
        listStoryEventsMock.mockResolvedValueOnce(null);
        expect((await describeStoryLinkPass(settings)).problem).toContain('Could not read');
        listStoryEventsMock.mockResolvedValueOnce([]);
        expect((await describeStoryLinkPass(settings)).problem).toContain('no stored events');
    });
});

describe('readStoryLinkCoverage', () => {
    it('reports coverage', async () => {
        listStoryEventsMock.mockResolvedValueOnce([stored(1, 10, { story_links: [] })]);
        expect(await readStoryLinkCoverage(settings)).toMatchObject({ totalCount: 1, decidedCount: 1, collectionName: 'Harbor Keeper' });
    });

    it('has no links while the chat has collections and none in use, and reads nothing', async () => {
        collectionInUseMock.mockReturnValue(NONE_IN_USE);
        expect(await readStoryLinkCoverage(settings)).toEqual({ problem: 'No collection is in use in this chat, so StoryArc has no events or links here.' });
        expect(listStoryEventsMock).not.toHaveBeenCalled();
    });

    // A chat with 1,400 linked events must not read as empty because one listing failed.
    it('tells a failed listing from a chat with nothing stored', async () => {
        expect((await readStoryLinkCoverage({ ...settings, vector_backend: 'standard' })).problem).toContain('Qdrant');
        collectionInUseMock.mockReturnValueOnce({ collection: null, reason: 'no-collection', collections: [], lockedElsewhere: [] });
        expect((await readStoryLinkCoverage(settings)).problem).toContain('no EventBase collection');
        listStoryEventsMock.mockResolvedValueOnce(null);
        expect((await readStoryLinkCoverage(settings)).problem).toContain('Could not read');
        listStoryEventsMock.mockResolvedValueOnce([]);
        expect((await readStoryLinkCoverage(settings)).problem).toContain('no stored events');
    });
});

describe('linkNewStoryEvents', () => {
    const decidedOlder = [stored(1, 10, { story_links: [] }), stored(2, 20, { story_links: [] })];
    const run = (newEventIds, extra = {}) => linkNewStoryEvents({ collectionId: COLLECTION, newEventIds, settings: { ...settings, ...extra } });

    it('links a new event from its closest earlier hits, leaving out itself and later events', async () => {
        const newEvent = stored(3, 30);
        const later = stored(4, 40, { story_links: [] });
        listStoryEventsMock.mockResolvedValue([...decidedOlder, newEvent, later]);
        queryCollectionMock.mockResolvedValue({ hashes: [3, 4, 1] });
        callLlmForJsonMock.mockResolvedValue({ links: [{ id: 'E1', type: 'continues', thread: 'A' }] });
        await run(['id3']);
        expect(queryCollectionMock.mock.calls[0].slice(0, 2)).toEqual([COLLECTION, newEvent.text]);
        const { userMessage } = callLlmForJsonMock.mock.calls[0][0];
        expect(userMessage).toContain('(message 10)');
        expect(userMessage).toContain('(message 20)');
        expect(userMessage).not.toContain('(message 40)');
        expect(writtenLinks()).toEqual({ 3: [{ event_id: 'id1', type: 'continues', thread: 'A' }] });
    });

    it('searches for link candidates with no similarity threshold, whatever the ChatHistory page sets', async () => {
        listStoryEventsMock.mockResolvedValue([...decidedOlder, stored(3, 30)]);
        queryCollectionMock.mockResolvedValue({ hashes: [1, 2], metadata: [{ score: 0.1 }, { score: 0.2 }] });
        await run(['id3'], { eventbase_score_threshold: 0.6, score_threshold: 0.25 });
        expect(queryCollectionMock.mock.calls[0][3].score_threshold).toBe(0);
    });

    it('decides a new event with nothing earlier with no call and no search', async () => {
        listStoryEventsMock.mockResolvedValue([...decidedOlder, stored(3, 5)]);
        await run(['id3']);
        expect(queryCollectionMock).not.toHaveBeenCalled();
        expect(callLlmForJsonMock).not.toHaveBeenCalled();
        expect(writtenLinks()).toEqual({ 3: [] });
    });

    // A chat's first read, New collection and Start over: a whole chat's links are paid for only from Regenerate
    // links, which shows the cost first.
    it('waits for the button in a collection with no older event, however few its new events', async () => {
        const firstRead = Array.from({ length: 12 }, (_, i) => stored(i + 1, (i + 1) * 10));
        listStoryEventsMock.mockResolvedValue(firstRead);
        await run(firstRead.map(item => item.event_id));
        expect(queryCollectionMock).not.toHaveBeenCalled();
        expect(callLlmForJsonMock).not.toHaveBeenCalled();
        expect(updateChunkMetadataMock).not.toHaveBeenCalled();
        expect(globalThis.toastr.info).not.toHaveBeenCalled();
    });

    // A chat that never had a link pass would otherwise pay on every reply for links nothing can walk yet.
    it('waits for the button when older events were never linked', async () => {
        listStoryEventsMock.mockResolvedValue([stored(1, 10), stored(2, 20), stored(3, 30)]);
        await run(['id3']);
        expect(callLlmForJsonMock).not.toHaveBeenCalled();
        expect(updateChunkMetadataMock).not.toHaveBeenCalled();
    });

    // A large import must show its cost first.
    it('leaves a large batch for the button, and says so', async () => {
        await run(Array.from({ length: 51 }, (_, i) => `id${i}`));
        expect(listStoryEventsMock).not.toHaveBeenCalled();
        expect(globalThis.toastr.info.mock.calls[0][0]).toContain('51 new events');
    });

    it('does nothing when StoryArc mode is not active', async () => {
        await run(['id1'], { story_arc_mode_enabled: false });
        await run(['id1'], { vector_backend: 'standard' });
        await run([]);
        expect(listStoryEventsMock).not.toHaveBeenCalled();
    });

    it('never throws, leaves a failed event undecided and warns', async () => {
        listStoryEventsMock.mockResolvedValue([...decidedOlder, stored(3, 30)]);
        queryCollectionMock.mockResolvedValue({ hashes: [1] });
        callLlmForJsonMock.mockRejectedValue(new Error('model down'));
        await expect(run(['id3'])).resolves.toBeUndefined();
        expect(updateChunkMetadataMock).not.toHaveBeenCalled();
        expect(logWarnMock).toHaveBeenCalled();
    });

    // Nobody can stop this step by hand, so a dead endpoint must not fail every event.
    it('stops after a run of failures, says so, and leaves the rest undecided', async () => {
        const newEvents = Array.from({ length: 50 }, (_, i) => stored(100 + i, 100 + i));
        listStoryEventsMock.mockResolvedValue([...decidedOlder, ...newEvents]);
        queryCollectionMock.mockResolvedValue({ hashes: [1] });
        callLlmForJsonMock.mockRejectedValue(new Error('endpoint down'));
        await run(newEvents.map(item => item.event_id));
        expect(callLlmForJsonMock.mock.calls.length).toBeLessThan(40);
        expect(updateChunkMetadataMock).not.toHaveBeenCalled();
        expect(logWarnMock.mock.lastCall[0]).toContain('linking stopped');
    });

    it('counts a failed search as a failed event', async () => {
        listStoryEventsMock.mockResolvedValue([...decidedOlder, stored(3, 30)]);
        queryCollectionMock.mockRejectedValue(new Error('search failed'));
        await run(['id3']);
        expect(callLlmForJsonMock).not.toHaveBeenCalled();
        expect(logWarnMock.mock.lastCall[0]).toContain('1 of 1 new events');
    });

    it('tells the player about an invalid model', async () => {
        listStoryEventsMock.mockResolvedValue([...decidedOlder, stored(3, 30)]);
        queryCollectionMock.mockResolvedValue({ hashes: [1] });
        callLlmForJsonMock.mockRejectedValue(Object.assign(new Error('no such model'), { code: 'invalid_model_config' }));
        await run(['id3']);
        expect(notifyInvalidModelMock).toHaveBeenCalledWith('no such model');
    });

    it('sorts the new events\' new names after their links, in a collection that has had a check', async () => {
        saveKinds({ ilse: 'name' });
        listStoryEventsMock.mockResolvedValue([...decidedOlder, stored(3, 30, { characters: ['Ilse', 'Odile', 'Master'] })]);
        queryCollectionMock.mockResolvedValue({ hashes: [1] });
        callLlmForJsonMock.mockImplementation(answerNamesAndLinks);
        await run(['id3']);
        expect(callsInOrder()).toEqual(['links', 'names']);
        expect(savedKinds()).toEqual({ ilse: 'name', odile: 'name', master: 'everyday_word' });
        expect(progressMock.show).not.toHaveBeenCalled();
    });

    it('sorts them where no link pass has run too, as Sort names only leaves a collection', async () => {
        saveKinds({ ilse: 'name' });
        listStoryEventsMock.mockResolvedValue([stored(1, 10), stored(2, 20), stored(3, 30, { characters: ['Odile'] })]);
        callLlmForJsonMock.mockImplementation(answerNamesAndLinks);
        await run(['id3']);
        expect(callsInOrder()).toEqual(['names']);
        expect(savedKinds()).toEqual({ ilse: 'name', odile: 'name' });
        expect(updateChunkMetadataMock).not.toHaveBeenCalled();
    });

    it('sorts no name in a collection that never had a check', async () => {
        listStoryEventsMock.mockResolvedValue([...decidedOlder, stored(3, 30, { characters: ['Odile'] })]);
        queryCollectionMock.mockResolvedValue({ hashes: [1] });
        callLlmForJsonMock.mockImplementation(answerNamesAndLinks);
        await run(['id3']);
        expect(callsInOrder()).toEqual(['links']);
    });

    it('sorts no name once an invalid model ended the links', async () => {
        saveKinds({ ilse: 'name' });
        listStoryEventsMock.mockResolvedValue([...decidedOlder, stored(3, 30, { characters: ['Odile'] })]);
        queryCollectionMock.mockResolvedValue({ hashes: [1] });
        callLlmForJsonMock.mockRejectedValue(Object.assign(new Error('no such model'), { code: 'invalid_model_config' }));
        await run(['id3']);
        expect(callsInOrder()).toEqual(['links']);
        expect(notifyInvalidModelMock).toHaveBeenCalledTimes(1);
    });

    it('warns when the link model is not set, and when listing throws', async () => {
        resolveLinkConfigMock.mockReturnValueOnce({ ok: false, reason: 'missing_model' });
        await run(['id1']);
        expect(logWarnMock.mock.calls[0][0]).toContain('missing_model');
        listStoryEventsMock.mockRejectedValueOnce(new Error('boom'));
        await expect(run(['id1'])).resolves.toBeUndefined();
        expect(logWarnMock.mock.calls[1][1].message).toBe('boom');
    });
});

describe('linkEventsReadAgain', () => {
    const STEP_TITLES = { newEvents: 'Reading again, step 2 of 3: linking new events', movedLinks: 'Reading again, step 3 of 3: deciding moved links again' };
    const readAgainLinks = (options = {}) => linkEventsReadAgain({
        collectionId: COLLECTION, newEventIds: ['id2', 'id3'], eventIdsWithMovedLinks: ['id4'], settings,
        signal: new AbortController().signal, stepTitles: STEP_TITLES, ...options,
    });

    beforeEach(() => {
        // Event 1 before the stretch, 2 and 3 its new events, 4 after it with a link moved off a replaced event, and 5
        // after it with links that never went into it.
        fetchPortableChunksMock.mockResolvedValue([
            chunk(5, 50, { story_links: [{ event_id: 'id1', type: 'continues', thread: '' }] }),
            chunk(4, 40, { story_links: [{ event_id: 'id2', type: 'continues', thread: '' }] }),
            chunk(3, 30),
            chunk(2, 20),
            chunk(1, 10, { story_links: [] }),
        ]);
    });

    it('links every new event, then decides again the event whose links moved, the new events among its candidates, each step on the panel with its own count', async () => {
        const tallies = await readAgainLinks();

        const askedAbout = callLlmForJsonMock.mock.calls.map(([call]) => `${call.userMessage.split('NEW:\n')[1].split(')')[0]})`);
        expect(askedAbout).toEqual(['(message 20)', '(message 30)', '(message 40)']);
        const movedCall = callLlmForJsonMock.mock.calls[2][0].userMessage;
        expect(movedCall).toContain('(message 20)');
        expect(movedCall).toContain('(message 30)');
        expect(Object.keys(writtenLinks()).sort()).toEqual(['2', '3', '4']);
        expect(progressMock.show.mock.calls).toEqual([
            [STEP_TITLES.newEvents, 2, 'Events', { unitLabel: 'Events' }],
            [STEP_TITLES.movedLinks, 1, 'Events', { unitLabel: 'Events' }],
        ]);
        expect(progressMock.updateEmbeddingProgress).toHaveBeenLastCalledWith(1, 1);
        expect(progressMock.complete).not.toHaveBeenCalled();
        expect(tallies).toMatchObject({
            newEvents: { total: 2, finishedCount: 2, failedCount: 0, stopReason: '' },
            movedLinks: { total: 1, finishedCount: 1, failedCount: 0, stopReason: '' },
        });
    });

    it('decides nothing once stopped, leaving every event for the StoryArc tab', async () => {
        const tallies = await readAgainLinks({ signal: AbortSignal.abort() });

        expect(callLlmForJsonMock).not.toHaveBeenCalled();
        expect(updateChunkMetadataMock).not.toHaveBeenCalled();
        expect(tallies).toMatchObject({ newEvents: { total: 2, finishedCount: 0 }, movedLinks: { total: 1, finishedCount: 0 } });
    });

    it('ends with the reading\'s Stop: a decision waiting its turn never starts, the one sent is stored, and the moved links are left', async () => {
        connection.queue = fullWindowQueue();
        const reading = new AbortController();
        callLlmForJsonMock.mockImplementationOnce(async () => {
            reading.abort();
            return { links: [] };
        });

        const tallies = await readAgainLinks({ signal: reading.signal });

        expect(callLlmForJsonMock).toHaveBeenCalledTimes(1);
        expect(Object.keys(writtenLinks())).toEqual(['2']);
        expect(tallies).toMatchObject({ newEvents: { total: 2, finishedCount: 1, failedCount: 0 }, movedLinks: { total: 1, finishedCount: 0 } });
        expect(progressMock.addError).not.toHaveBeenCalled();
    });

    it('leaves the moved links undone once an invalid model stops the new events, and says so', async () => {
        callLlmForJsonMock.mockRejectedValue(Object.assign(new Error('No such model'), { code: 'invalid_model_config' }));

        const tallies = await readAgainLinks();

        expect(notifyInvalidModelMock).toHaveBeenCalledWith('No such model');
        expect(tallies.newEvents.stopReason).toBe('No such model');
        expect(tallies.movedLinks).toMatchObject({ total: 1, finishedCount: 0 });
        expect(progressMock.show).toHaveBeenCalledTimes(1);
    });

    it('sorts the new events\' new names last, and not those of the events whose links moved', async () => {
        saveKinds({ ilse: 'name' });
        fetchPortableChunksMock.mockResolvedValue([
            chunk(1, 10, { story_links: [], characters: ['Bram'] }), chunk(2, 20, { characters: ['Ilse', 'Odile'] }), chunk(3, 30), chunk(4, 40, { characters: ['Corin'] }),
        ]);
        callLlmForJsonMock.mockImplementation(answerNamesAndLinks);
        await readAgainLinks();
        expect(callsInOrder()).toEqual(['links', 'links', 'links', 'names']);
        expect(savedKinds()).toEqual({ ilse: 'name', odile: 'name' });
    });

    it('sorts no name once the reading is stopped', async () => {
        saveKinds({ ilse: 'name' });
        fetchPortableChunksMock.mockResolvedValue([chunk(1, 10, { story_links: [] }), chunk(2, 20, { characters: ['Odile'] })]);
        const reading = new AbortController();
        callLlmForJsonMock.mockImplementation(async () => {
            reading.abort();
            return { links: [] };
        });
        await readAgainLinks({ signal: reading.signal });
        expect(callsInOrder()).toEqual(['links']);
    });

    it('throws before reading anything when the link model is not ready', async () => {
        resolveLinkConfigMock.mockReturnValue({ ok: false, reason: 'no model', problem: 'Choose the StoryArc link model first.' });

        await expect(readAgainLinks()).rejects.toThrow('Choose the StoryArc link model first.');
        expect(fetchPortableChunksMock).not.toHaveBeenCalled();
    });
});

describe('links files and deleting links', () => {
    const link = { event_id: 'id1', type: 'continues', thread: 'A' };
    const linked = [stored(1, 10, { story_links: [] }), stored(2, 20, { story_links: [link] })];
    const collection = { id: 'vf_eventbase_other', name: 'Other chat' };
    const writesFor = (count) => Array.from({ length: count }, (_, i) => ({ event: stored(i + 1, (i + 1) * 10), links: [link] }));

    it('reads a collection\'s coverage, or nothing when its events cannot be read', async () => {
        listStoryEventsMock.mockResolvedValueOnce(linked);
        expect(await readCollectionLinkCoverage(collection.id, settings)).toMatchObject({ totalCount: 2, decidedCount: 2, linkedCount: 1 });
        expect(listStoryEventsMock).toHaveBeenCalledWith(collection.id, settings);
        listStoryEventsMock.mockResolvedValueOnce(null);
        expect(await readCollectionLinkCoverage(collection.id, settings)).toBeNull();
    });

    it('makes a file from the collection it is given, with no LLM call', async () => {
        listStoryEventsMock.mockResolvedValue(linked);
        const file = await buildCollectionLinksFile(collection, settings);
        expect(listStoryEventsMock).toHaveBeenCalledWith(collection.id, settings);
        expect(file.collection).toEqual(collection);
        expect(file.events).toEqual([{ event_id: 'id1', story_links: [] }, { event_id: 'id2', story_links: [link] }]);
        expect(callLlmForJsonMock).not.toHaveBeenCalled();
    });

    it('fails loudly when the events cannot be read', async () => {
        listStoryEventsMock.mockResolvedValue(null);
        await expect(buildCollectionLinksFile(collection, settings)).rejects.toThrow('Could not read');
        const file = { type: 'vectfox-story-links', events: [] };
        await expect(planStoryLinksImport(file, collection.id, settings)).rejects.toThrow('Could not read');
    });

    it('plans an import without writing anything', async () => {
        listStoryEventsMock.mockResolvedValue(linked);
        const file = await buildCollectionLinksFile(collection, settings);
        const plan = await planStoryLinksImport(file, collection.id, settings);
        expect(plan.writes.map(write => write.event._hash)).toEqual([1, 2]);
        expect(updateChunkMetadataMock).not.toHaveBeenCalled();
    });

    it('refuses the wrong kind of file before reading the collection', async () => {
        await expect(planStoryLinksImport({ chunks: [] }, collection.id, settings)).rejects.toThrow('not a StoryArc links file');
        expect(listStoryEventsMock).not.toHaveBeenCalled();
    });

    it('stores only the links, on each event\'s own point', async () => {
        const result = await writeImportedStoryLinks(writesFor(3), collection.id, settings);
        expect(result).toEqual({ writtenCount: 3, failedCount: 0, isStopped: false });
        expect(updateChunkMetadataMock.mock.calls).toEqual([1, 2, 3].map(hash => [collection.id, hash, { story_links: [link] }, settings]));
        expect(callLlmForJsonMock).not.toHaveBeenCalled();
        expect(progressMock.complete).toHaveBeenCalledWith(true, expect.stringContaining('3 of 3 events written'));
        expect(progressMock.clearCancelHandler).toHaveBeenCalled();
    });

    it('waits to store links while a text edit of the collection\'s events holds it', async () => {
        let endEdit;
        const edit = inTextEditTurn(collection.id, () => new Promise(resolve => { endEdit = resolve; }));
        const settle = () => new Promise(resolve => setTimeout(resolve, 0));
        // The edit holds the collection once it has started.
        await settle();
        expect(endEdit).toBeTypeOf('function');
        const written = writeImportedStoryLinks(writesFor(1), collection.id, settings);
        await settle();
        const callsWhileHeld = updateChunkMetadataMock.mock.calls.length;
        endEdit();
        expect(callsWhileHeld).toBe(0);
        await edit;
        expect(await written).toEqual({ writtenCount: 1, failedCount: 0, isStopped: false });
        expect(updateChunkMetadataMock.mock.calls).toEqual([[collection.id, 1, { story_links: [link] }, settings]]);
    });

    it('tries a failed write again', async () => {
        updateChunkMetadataMock.mockRejectedValueOnce(new Error('a blip'));
        const result = await writeImportedStoryLinks(writesFor(1), collection.id, settings);
        expect(result).toEqual({ writtenCount: 1, failedCount: 0, isStopped: false });
        expect(updateChunkMetadataMock).toHaveBeenCalledTimes(2);
    });

    it('keeps going past an event that fails, and says so', async () => {
        updateChunkMetadataMock.mockImplementation(async (_, hash) => {
            if (hash === 1) throw new Error('refused');
        });
        const result = await writeImportedStoryLinks(writesFor(3), collection.id, settings);
        expect(result).toEqual({ writtenCount: 2, failedCount: 1, isStopped: false });
        expect(progressMock.addError).toHaveBeenCalledWith('Message 10: refused');
        expect(progressMock.complete).toHaveBeenCalledWith(false, expect.stringContaining('Import the file again'));
    });

    it('stops when asked, keeping what it wrote', async () => {
        updateChunkMetadataMock.mockImplementation(async () => {
            progressMock.setCancelHandler.mock.lastCall[0]();
        });
        const result = await writeImportedStoryLinks(writesFor(20), collection.id, settings);
        expect(result).toEqual({ writtenCount: 1, failedCount: 0, isStopped: true });
        expect(progressMock.complete).toHaveBeenCalledWith(false, expect.stringContaining('Stopped by you'));
    });

    it('stops after a run of failures', async () => {
        updateChunkMetadataMock.mockRejectedValue(new Error('the server is down'));
        const result = await writeImportedStoryLinks(writesFor(60), collection.id, settings);
        expect(result.isStopped).toBe(true);
        expect(result.writtenCount).toBe(0);
        expect(result.failedCount).toBeLessThan(60);
        expect(progressMock.complete).toHaveBeenCalledWith(false, expect.stringContaining('failed in a row'));
    });

    it('plans a delete of the decided events only, without writing anything', async () => {
        listStoryEventsMock.mockResolvedValue([...linked, stored(3, 30)]);
        const writes = await planStoryLinksDelete(collection.id, settings);
        expect(listStoryEventsMock).toHaveBeenCalledWith(collection.id, settings);
        expect(writes.map(write => write.event._hash)).toEqual([1, 2]);
        expect(updateChunkMetadataMock).not.toHaveBeenCalled();
        listStoryEventsMock.mockResolvedValue(null);
        await expect(planStoryLinksDelete(collection.id, settings)).rejects.toThrow('Could not read');
    });

    it('deletes only the links, on each event\'s own point, with no LLM call', async () => {
        listStoryEventsMock.mockResolvedValue(linked);
        const result = await deleteStoryLinks(await planStoryLinksDelete(collection.id, settings), collection.id, settings);
        expect(result).toEqual({ writtenCount: 2, failedCount: 0, isStopped: false });
        expect(updateChunkMetadataMock.mock.calls).toEqual([1, 2].map(hash => [collection.id, hash, { story_links: null }, settings]));
        expect(callLlmForJsonMock).not.toHaveBeenCalled();
        expect(progressMock.show).toHaveBeenCalledWith('Deleting StoryArc links', 2, 'Events', { unitLabel: 'Events' });
        expect(progressMock.complete).toHaveBeenCalledWith(true, expect.stringContaining('2 of 2 events cleared'));
    });

    it('says how to finish a delete that did not clear every event', async () => {
        updateChunkMetadataMock.mockImplementation(async (_, hash) => {
            if (hash === 1) throw new Error('refused');
        });
        const writes = writesFor(3).map(write => ({ ...write, links: null }));
        const result = await deleteStoryLinks(writes, collection.id, settings);
        expect(result).toEqual({ writtenCount: 2, failedCount: 1, isStopped: false });
        expect(progressMock.complete).toHaveBeenCalledWith(false, expect.stringContaining('Press Delete links again to retry those'));
    });
});
