/**
 * Every request a reply's read sends carries the signal of its step in the read's timed run (src/shared/timed-run.js),
 * so the browser cancels it when the run ends: each query embedding, each search on Qdrant and on Standard, the
 * re-rank and the similarity search beside it, the archive search, Agent Mode's planner call and planned searches,
 * StoryArc's router call and its recipe's listing and search, and the Summarizer's listing. A read added without the
 * helper, or a request that drops the signal it was handed, fails here.
 *
 * Only `fetch` is mocked: everything from the EventBase search down through the vector API, hybrid-search.js and both
 * backends is the real code. The reads shared across turns, once a page load, are left out by running each search once
 * before the one checked: the plugin probe, each backend's start and a collection's tokenizer record. Ghosting's listing
 * is one of them too (loadEventWindows), so its run's end stops the wait, never the listing.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../../../extensions.js', () => ({
    extension_settings: { vectfox: {} },
    modules: [],
    getContext: vi.fn(() => ({ chat: [], groupId: null, name1: 'Wren', name2: 'Keeper Orrin', characterId: '3' })),
}));
vi.mock('../../../../../script.js', () => ({
    getRequestHeaders: vi.fn(() => ({ 'Content-Type': 'application/json' })),
    getCurrentChatId: vi.fn(() => 'chat-harbor'),
    chat_metadata: { integrity: 'chat-uuid-123' },
    extension_prompt_roles: { SYSTEM: 0, USER: 1, ASSISTANT: 2 }, extension_prompt_types: { IN_PROMPT: 0, IN_CHAT: 1, BEFORE_PROMPT: 2 },
    setExtensionPrompt: vi.fn(),
    eventSource: { on: vi.fn(), removeListener: vi.fn() },
    event_types: {},
    substituteParams: vi.fn(text => text),
    saveSettings: vi.fn(),
    saveSettingsDebounced: vi.fn(),
}));
vi.mock('../../../../secrets.js', () => ({ SECRET_KEYS: {}, secret_state: {}, writeSecret: vi.fn(), readSecretState: vi.fn() }));
vi.mock('../../../../textgen-settings.js', () => ({
    textgen_types: { OLLAMA: 'ollama', LLAMACPP: 'llamacpp', VLLM: 'vllm' },
    textgenerationwebui_settings: { server_urls: {} },
}));
vi.mock('../../../../openai.js', () => ({ oai_settings: {} }));
vi.mock('../../../../utils.js', () => ({}));
vi.mock('../../../../popup.js', () => ({}));
vi.mock('../../../../world-info.js', () => ({ getWorldInfoSettings: vi.fn(() => ({})), getSortedEntries: vi.fn(async () => []) }));
vi.mock('../src/shared/similharity-plugin.js', () => ({ checkPluginAvailable: vi.fn(async () => true) }));
// The Summarizer reads the collection the reply step resolved, and Ghosting's shared listing is not run here.
vi.mock('../src/features/eventbase/eventbase-chat-collections.js', () => ({
    NOT_IN_USE_REASON: { NO_CHAT: 'no-chat' }, collectionInUse: vi.fn(), noCollectionInUseText: vi.fn(() => null),
}));
vi.mock('../src/features/eventbase/eventbase-store.js', () => ({
    loadEventWindows: vi.fn(), messageReadCheckAsItStands: vi.fn(), messageReadCheckOf: vi.fn(),
}));

const { extension_settings } = await import('../../../../extensions.js');
const { retrieveEvents, searchArchiveEvents } = await import('../src/features/eventbase/eventbase-retrieval.js');
const { retrieveEventsForTurn } = await import('../src/features/eventbase/agentic-retrieval.js');
const { buildSummarizerInjection } = await import('../src/features/eventbase/summarizer-injection.js');
const { resetBackendHealth } = await import('../src/features/vector-backend/backend-registry.js');
const { RunEndedError, startTimedRun } = await import('../src/shared/timed-run.js');

const QDRANT_KEY = 'qdrant:vf_eventbase_qdrant_wren_keeper_orrin_aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
const QDRANT_ARCHIVE = { registryKey: 'qdrant:vf_archiveevent_qdrant_harbor', collectionId: 'vf_archiveevent_qdrant_harbor' };
const STANDARD_KEY = 'vectra:vf_eventbase_standard_wren_keeper_orrin_aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';

const event = (hash, score) => ({ hash, text: 'Keeper Orrin keeps the lighthouse of Vell.', score, metadata: { eventbase: true, event_id: `event-${hash}`, importance: 6, source_window_end: hash } });

/** Every request sent: its URL, whether it carried a signal, and its body. */
let requests = [];

/** The planner's reply: one search, which the planned search embeds and runs. */
const PLANNED_SEARCH = 'who tends the lamp of Vell';

function jsonResponse(body) {
    return { ok: true, status: 200, statusText: 'OK', json: async () => body, text: async () => JSON.stringify(body) };
}

beforeEach(() => {
    requests = [];
    global.fetch = vi.fn(async (url, options = {}) => {
        requests.push({ url, hasSignal: options.signal instanceof AbortSignal, body: typeof options.body === 'string' ? options.body : '' });
        if (url === '/api/backends/chat-completions/generate') {
            return jsonResponse({ choices: [{ message: { content: JSON.stringify({ queries: [PLANNED_SEARCH], rationale: 'the keeper' }) }, finish_reason: 'stop' }] });
        }
        if (url === '/api/plugins/similharity/get-embedding') return jsonResponse({ success: true, embedding: [0.1, 0.2, 0.3] });
        if (url === '/api/plugins/similharity/chunks/collection-metadata') return jsonResponse({ payload: { cjk_tokenizer_mode: 'intl' } });
        if (url === '/api/plugins/similharity/chunks/list') return jsonResponse({ items: [event(4, 0)], total: 1 });
        if (url === '/api/vector/list') return jsonResponse([]);
        if (/chunks\/(hybrid-query-rerank|hybrid-query|query)$/.test(url) || url === '/api/vector/query') {
            return jsonResponse({ success: true, results: [event(1, 0.8), event(2, 0.6)], hashes: [], metadata: [] });
        }
        return jsonResponse({ success: true, healthy: true });
    });
    global.toastr = { info: vi.fn(), warning: vi.fn(), error: vi.fn(), success: vi.fn() };
    resetBackendHealth();
});

/**
 * The requests the read sends on a turn after the first, which already read what is shared across turns. The settings
 * are VectFox's own as well, which the collection's tokenizer record is checked against.
 * @param {object} settings - VectFox settings
 * @param {(run: object) => Promise<unknown>} read
 * @returns {Promise<Array<{url: string, hasSignal: boolean}>>}
 */
async function requestsOfLaterTurn(settings, read) {
    extension_settings.vectfox = settings;
    await read(startTimedRun({ name: 'first turn', timeLimitMs: null }));
    requests = [];
    const run = startTimedRun({ name: 'checked turn', timeLimitMs: null });
    await read(run);
    expect(run.isCurrent()).toBe(true);
    return requests;
}

const searchSettings = (overrides) => ({
    embedding_provider: 'transformers',
    keyword_scoring_method: 'hybrid',
    hybrid_native_prefer: true,
    cjk_tokenizer_mode: 'intl',
    qdrant_multitenancy: false,
    qdrant_host: '127.0.0.1',
    qdrant_port: 6333,
    eventbase_retrieval_top_k: 4,
    ...overrides,
});

const agentModeSettings = searchSettings({
    vector_backend: 'qdrant', agentic_retrieval_enabled: true, agent_provider: 'vllm', agent_model: 'harbor-chat', agent_vllm_url: 'http://harbor.local/v1',
});

const agentModeTurn = run => retrieveEventsForTurn({
    searchText: 'Who keeps the lighthouse of Vell?',
    keywordQuery: 'the lighthouse',
    chatLength: 40,
    settings: agentModeSettings,
    liveCollectionIds: [QDRANT_KEY],
    ownCollectionKey: QDRANT_KEY,
    additionalCandidates: [],
    skipLiveQuery: false,
    run,
});

const storyArcSettings = searchSettings({
    vector_backend: 'qdrant', story_arc_mode_enabled: true, story_arc_link_provider: 'vllm', story_arc_link_model: 'harbor-chat',
    chat_provider: 'vllm', chat_vllm_url: 'http://harbor.local/v1',
});

const storyArcTurn = run => retrieveEventsForTurn({
    searchText: 'Who keeps the lighthouse of Vell?',
    keywordQuery: 'How did the keeper come to the lighthouse?',
    chatLength: 40,
    settings: storyArcSettings,
    liveCollectionIds: [QDRANT_KEY],
    ownCollectionKey: QDRANT_KEY,
    storyArcCollectionKey: QDRANT_KEY,
    additionalCandidates: [],
    skipLiveQuery: false,
    run,
});

const searchTurn = (settings, liveCollectionIds) => run => retrieveEvents({
    searchText: 'Who keeps the lighthouse of Vell?',
    keywordQuery: 'the lighthouse',
    chatLength: 40,
    settings,
    liveCollectionIds,
    ownCollectionKey: liveCollectionIds[0],
    additionalCandidates: [],
    skipLiveQuery: false,
    run,
});

describe('every request of a reply\'s read carries its step\'s signal', () => {
    it('on Qdrant, with the re-rank and the similarity search beside it', async () => {
        const settings = searchSettings({ vector_backend: 'qdrant', eventbase_native_rerank: true, eventbase_score_threshold: 0.2 });

        const sent = await requestsOfLaterTurn(settings, searchTurn(settings, [QDRANT_KEY]));

        expect(sent.map(request => request.url)).toEqual(expect.arrayContaining([
            '/api/plugins/similharity/get-embedding', '/api/plugins/similharity/chunks/hybrid-query-rerank', '/api/plugins/similharity/chunks/query',
        ]));
        expect(sent.filter(request => !request.hasSignal)).toEqual([]);
    });

    it('on Qdrant\'s hybrid search, with its cosine lookup', async () => {
        const settings = searchSettings({ vector_backend: 'qdrant', eventbase_native_rerank: false });

        const sent = await requestsOfLaterTurn(settings, searchTurn(settings, [QDRANT_KEY]));

        expect(sent.map(request => request.url)).toEqual(expect.arrayContaining([
            '/api/plugins/similharity/get-embedding', '/api/plugins/similharity/chunks/hybrid-query', '/api/plugins/similharity/chunks/query',
        ]));
        expect(sent.filter(request => !request.hasSignal)).toEqual([]);
    });

    it('on Standard, through the plugin', async () => {
        const settings = searchSettings({ vector_backend: 'standard', keyword_scoring_method: 'bm25' });

        const sent = await requestsOfLaterTurn(settings, searchTurn(settings, [STANDARD_KEY]));

        expect(sent.map(request => request.url)).toEqual(expect.arrayContaining(['/api/plugins/similharity/get-embedding', '/api/plugins/similharity/chunks/query']));
        expect(sent.filter(request => !request.hasSignal)).toEqual([]);
    });

    it('in Agent Mode: the planner\'s call, and each planned search\'s embedding and search', async () => {
        const sent = await requestsOfLaterTurn(agentModeSettings, agentModeTurn);

        expect(sent.filter(request => request.url === '/api/backends/chat-completions/generate')).toHaveLength(1);
        expect(sent.filter(request => request.url === '/api/plugins/similharity/get-embedding' && request.body.includes(PLANNED_SEARCH))).toHaveLength(1);
        expect(sent.filter(request => request.url === '/api/plugins/similharity/chunks/hybrid-query').length).toBeGreaterThanOrEqual(3);
        expect(sent.filter(request => !request.hasSignal)).toEqual([]);
    });

    // The planner's request always has a signal, its own time limit's, so only the run's end shows it holds the run's too.
    it('in Agent Mode\'s planner call, whose request the run\'s end cancels beside its own time limit', async () => {
        extension_settings.vectfox = agentModeSettings;
        const plannerSignals = [];
        const answer = global.fetch.getMockImplementation();
        global.fetch.mockImplementation((url, options = {}) => {
            if (url !== '/api/backends/chat-completions/generate') return answer(url, options);
            plannerSignals.push(options.signal);
            return new Promise((_, reject) => options.signal.addEventListener('abort', () => reject(options.signal.reason)));
        });
        const run = startTimedRun({ name: 'checked turn', timeLimitMs: null });
        const turn = agentModeTurn(run);
        await vi.waitFor(() => expect(plannerSignals).toHaveLength(1));

        run.end();

        expect(plannerSignals[0].aborted).toBe(true);
        await expect(turn).rejects.toBeInstanceOf(RunEndedError);
    });

    it('in StoryArc mode: the router\'s call, and the recipe\'s listing and its search\'s embedding and search', async () => {
        const sent = await requestsOfLaterTurn(storyArcSettings, storyArcTurn);

        expect(sent.filter(request => request.url === '/api/backends/chat-completions/generate')).toHaveLength(1);
        expect(sent.filter(request => request.url === '/api/plugins/similharity/chunks/list')).toHaveLength(1);
        expect(sent.filter(request => request.url === '/api/plugins/similharity/get-embedding' && request.body.includes('How did the keeper come'))).toHaveLength(2);
        expect(sent.filter(request => request.url === '/api/plugins/similharity/chunks/hybrid-query').length).toBeGreaterThanOrEqual(3);
        expect(sent.filter(request => !request.hasSignal)).toEqual([]);
    });

    // The router's request always has a signal, its own time limit's, so only the run's end shows it holds the run's too.
    it('in StoryArc\'s router call, whose request the run\'s end cancels beside its own time limit', async () => {
        extension_settings.vectfox = storyArcSettings;
        const routerSignals = [];
        const answer = global.fetch.getMockImplementation();
        global.fetch.mockImplementation((url, options = {}) => {
            if (url !== '/api/backends/chat-completions/generate') return answer(url, options);
            routerSignals.push(options.signal);
            return new Promise((_, reject) => options.signal.addEventListener('abort', () => reject(options.signal.reason)));
        });
        const run = startTimedRun({ name: 'checked turn', timeLimitMs: null });
        const turn = storyArcTurn(run);
        await vi.waitFor(() => expect(routerSignals).toHaveLength(1));

        run.end();

        expect(routerSignals[0].aborted).toBe(true);
        await expect(turn).rejects.toBeInstanceOf(RunEndedError);
    });

    it('in the archive search', async () => {
        const settings = searchSettings({ vector_backend: 'qdrant' });

        const sent = await requestsOfLaterTurn(settings, run => searchArchiveEvents([QDRANT_ARCHIVE], 'Who keeps the lighthouse of Vell?', 8, settings, run));

        expect(sent.map(request => request.url)).toEqual(expect.arrayContaining(['/api/plugins/similharity/get-embedding', '/api/plugins/similharity/chunks/hybrid-query']));
        expect(sent.filter(request => !request.hasSignal)).toEqual([]);
    });

    it('in the Summarizer\'s listing', async () => {
        const settings = searchSettings({ vector_backend: 'qdrant', summarizer_injection_enabled: true });
        const inUse = { collection: { registryKey: QDRANT_KEY, collectionId: QDRANT_KEY.slice(7), isPaused: false }, reason: null };

        const sent = await requestsOfLaterTurn(settings, run => buildSummarizerInjection(settings, inUse, run));

        expect(sent.map(request => request.url)).toEqual(['/api/plugins/similharity/chunks/list']);
        expect(sent.filter(request => !request.hasSignal)).toEqual([]);
    });
});
