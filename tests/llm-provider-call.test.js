/**
 * Unit tests for src/features/llm-provider/llm-provider-call.js — the shared chat-completions wire
 * path and LLM JSON-array parser that the EventBase extractor, Agent Mode's planner, StoryArc and
 * Auto-Reformat use.
 *
 * Mocks ST globals + the error/connection classifiers + fetch — same
 * convention as reformat-extractor.test.js.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../../../../../script.js', () => ({
    getRequestHeaders: () => ({ 'Content-Type': 'application/json' }),
}));

// Configurable per test.
const mockGetModelConfigError = vi.fn(() => null);
vi.mock('../src/shared/model-http-errors.js', () => ({
    getModelConfigErrorMessage: (...args) => mockGetModelConfigError(...args),
}));

const mockIsConnectionError = vi.fn(() => false);
const mockNotifyConnectionError = vi.fn();
const mockNotifyUpstreamRejection = vi.fn();
vi.mock('../src/shared/model-config-notifier.js', () => ({
    isConnectionError: (...args) => mockIsConnectionError(...args),
    notifyConnectionError: (...args) => mockNotifyConnectionError(...args),
    notifyUpstreamRejection: (...args) => mockNotifyUpstreamRejection(...args),
    describeUpstreamRejectionCauses: (isQuotaError) => (isQuotaError ? 'quota causes' : 'request causes'),
}));

const { logWarn } = vi.hoisted(() => ({ logWarn: vi.fn() }));
vi.mock('../src/sillytavern/log.js', () => ({
    log: new Proxy({}, { get: (_log, level) => (level === 'warn' ? logWarn : () => {}) }),
}));

import { postChatCompletion, parseJsonArrayFromLlm, resolveModelParameterStyle, LlmCallError } from '../src/features/llm-provider/llm-provider-call.js';
import { setLlmCallFinishedListener, setOwnRequestMarker } from '../src/features/llm-provider/llm-call-report.js';
import { markOwnRequest } from '../src/features/public-api/public-api-core.js';
import { StepTimeLimitError } from '../src/shared/timed-run.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function okResponse({ content = '[]', finishReason = 'stop', usage = null } = {}) {
    return {
        ok: true,
        status: 200,
        json: async () => ({
            choices: [{ message: { content }, finish_reason: finishReason }],
            ...(usage ? { usage } : {}),
        }),
    };
}

function errorResponse(status, text = 'boom', bodyJson = null) {
    return {
        ok: false,
        status,
        statusText: text,
        text: async () => text,
        json: async () => bodyJson ?? {},
    };
}

function baseArgs(overrides = {}) {
    return {
        feature: 'eventbase',
        messages: [{ role: 'user', content: 'hello' }],
        model: 'test/model',
        provider: 'openrouter',
        maxTokens: 100,
        temperature: 0.3,
        timeoutMs: 5000,
        contextLabel: 'TestFeature',
        ...overrides,
    };
}

beforeEach(() => {
    vi.restoreAllMocks();
    mockGetModelConfigError.mockReturnValue(null);
    mockIsConnectionError.mockReturnValue(false);
    mockNotifyConnectionError.mockReset();
    mockNotifyUpstreamRejection.mockReset();
});

// ---------------------------------------------------------------------------
// postChatCompletion — request shaping
// ---------------------------------------------------------------------------

describe('postChatCompletion — request body', () => {
    it('routes OpenRouter through the proxy with chat_completion_source=openrouter', async () => {
        const fetchMock = vi.fn(async () => okResponse({ content: 'hi', usage: { total_tokens: 7 } }));
        vi.stubGlobal('fetch', fetchMock);

        const res = await postChatCompletion(baseArgs());
        expect(res.content).toBe('hi');
        expect(res.usage.total_tokens).toBe(7);

        const body = JSON.parse(fetchMock.mock.calls[0][1].body);
        expect(body.chat_completion_source).toBe('openrouter');
        expect(body.custom_url).toBeUndefined();
        expect(body.model).toBe('test/model');
        expect(body.messages).toEqual([{ role: 'user', content: 'hello' }]);
        expect(body.max_tokens).toBe(100);
        expect(body.temperature).toBe(0.3);
    });

    it("returns the prompt's tokens read from the provider's cache where it reports them, and null where it does not", async () => {
        vi.stubGlobal('fetch', vi.fn(async () => okResponse({
            content: 'hi', usage: { prompt_tokens: 15070, completion_tokens: 40, total_tokens: 15110, prompt_tokens_details: { cached_tokens: 10141 } },
        })));
        expect((await postChatCompletion(baseArgs())).usage).toEqual({ prompt_tokens: 15070, completion_tokens: 40, total_tokens: 15110, cached_tokens: 10141 });
        vi.stubGlobal('fetch', vi.fn(async () => okResponse({ content: 'hi', usage: { prompt_tokens: 12 } })));
        expect((await postChatCompletion(baseArgs())).usage).toMatchObject({ prompt_tokens: 12, cached_tokens: null });
    });

    it('routes vLLM through the proxy with chat_completion_source=custom + custom_url', async () => {
        const fetchMock = vi.fn(async () => okResponse({ content: 'hi' }));
        vi.stubGlobal('fetch', fetchMock);

        await postChatCompletion(baseArgs({ provider: 'vllm', vllmUrl: 'http://localhost:8000' }));

        const body = JSON.parse(fetchMock.mock.calls[0][1].body);
        expect(body.chat_completion_source).toBe('custom');
        expect(body.custom_url).toBe('http://localhost:8000');
    });

    it('passes response_format through only when provided', async () => {
        const fetchMock = vi.fn(async () => okResponse({ content: '{}' }));
        vi.stubGlobal('fetch', fetchMock);

        await postChatCompletion(baseArgs({ responseFormat: { type: 'json_object' } }));
        let body = JSON.parse(fetchMock.mock.calls[0][1].body);
        expect(body.response_format).toEqual({ type: 'json_object' });

        fetchMock.mockClear();
        await postChatCompletion(baseArgs());
        body = JSON.parse(fetchMock.mock.calls[0][1].body);
        expect(body.response_format).toBeUndefined();
    });

    // Reasoning models (gpt-5.x, o1/o3/o4) reject `temperature` and `max_tokens`
    // outright — see resolveModelParameterStyle. GitHub issue #13.
    it('omits temperature entirely when sendTemperature is false', async () => {
        const fetchMock = vi.fn(async () => okResponse({ content: 'hi' }));
        vi.stubGlobal('fetch', fetchMock);

        await postChatCompletion(baseArgs({ sendTemperature: false }));

        const body = JSON.parse(fetchMock.mock.calls[0][1].body);
        expect('temperature' in body).toBe(false);
        expect(body.max_tokens).toBe(100);
    });

    it('renames the token cap when tokenLimitParameter is max_completion_tokens', async () => {
        const fetchMock = vi.fn(async () => okResponse({ content: 'hi' }));
        vi.stubGlobal('fetch', fetchMock);

        await postChatCompletion(baseArgs({ tokenLimitParameter: 'max_completion_tokens' }));

        const body = JSON.parse(fetchMock.mock.calls[0][1].body);
        expect(body.max_completion_tokens).toBe(100);
        expect('max_tokens' in body).toBe(false);
    });

    // The top-level OpenAI-standard field. ST's proxy forwards this one and
    // strips OpenRouter's `reasoning` object, so this is the only key that can
    // actually turn thinking off (issue #14 follow-up).
    it('sends reasoning_effort only when one is resolved', async () => {
        const fetchMock = vi.fn(async () => okResponse());
        vi.stubGlobal('fetch', fetchMock);

        await postChatCompletion(baseArgs());
        expect(JSON.parse(fetchMock.mock.calls[0][1].body)).not.toHaveProperty('reasoning_effort');

        await postChatCompletion(baseArgs({ reasoningEffort: 'none' }));
        expect(JSON.parse(fetchMock.mock.calls[1][1].body).reasoning_effort).toBe('none');
    });

    // The path every feature actually uses: spread the resolved style into the
    // call. Asserting the two defaults separately would miss a break between them.
    it('carries reasoning_effort:none to the wire on default settings', async () => {
        const fetchMock = vi.fn(async () => okResponse());
        vi.stubGlobal('fetch', fetchMock);
        await postChatCompletion({ ...baseArgs(), ...resolveModelParameterStyle({}) });
        expect(JSON.parse(fetchMock.mock.calls[0][1].body).reasoning_effort).toBe('none');
    });

    it('carries reasoning_effort:minimal once the user turns thinking back on', async () => {
        const fetchMock = vi.fn(async () => okResponse());
        vi.stubGlobal('fetch', fetchMock);
        await postChatCompletion({ ...baseArgs(), ...resolveModelParameterStyle({ should_disable_thinking: false }) });
        expect(JSON.parse(fetchMock.mock.calls[0][1].body).reasoning_effort).toBe('minimal');
    });

    it('carries reasoning_effort on the vLLM/custom route too', async () => {
        const fetchMock = vi.fn(async () => okResponse());
        vi.stubGlobal('fetch', fetchMock);
        await postChatCompletion(baseArgs({ provider: 'vllm', vllmUrl: 'http://localhost:8000/v1', reasoningEffort: 'none' }));
        const sent = JSON.parse(fetchMock.mock.calls[0][1].body);
        expect(sent.chat_completion_source).toBe('custom');
        expect(sent.reasoning_effort).toBe('none');
        expect(JSON.parse(sent.custom_include_body)).toEqual({ reasoning_effort: 'none' });
    });

    it('sends custom_include_body only on the vLLM/custom route with an effort resolved', async () => {
        const fetchMock = vi.fn(async () => okResponse());
        vi.stubGlobal('fetch', fetchMock);

        await postChatCompletion(baseArgs({ provider: 'openrouter', reasoningEffort: 'none' }));
        expect(JSON.parse(fetchMock.mock.calls[0][1].body)).not.toHaveProperty('custom_include_body');

        await postChatCompletion(baseArgs({ provider: 'vllm', vllmUrl: 'http://localhost:8000/v1' }));
        expect(JSON.parse(fetchMock.mock.calls[1][1].body)).not.toHaveProperty('custom_include_body');
    });

    it('never sends sampling params VectFox does not support', async () => {
        const fetchMock = vi.fn(async () => okResponse({ content: 'hi' }));
        vi.stubGlobal('fetch', fetchMock);

        await postChatCompletion(baseArgs());

        const body = JSON.parse(fetchMock.mock.calls[0][1].body);
        for (const key of ['top_p', 'top_k', 'frequency_penalty', 'presence_penalty', 'repetition_penalty']) {
            expect(key in body).toBe(false);
        }
    });
});

// ---------------------------------------------------------------------------
// resolveModelParameterStyle — settings → request shape
// ---------------------------------------------------------------------------

describe('postChatCompletion — the report of a finished call', () => {
    const reports = [];
    beforeEach(() => {
        reports.length = 0;
        setLlmCallFinishedListener(call => reports.push(call));
    });
    afterEach(() => setLlmCallFinishedListener(null));

    it('names the feature, the manual connection, its provider and model, the time it took and the tokens', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => okResponse({ content: 'ok', usage: { prompt_tokens: 12, completion_tokens: 3, total_tokens: 15 } })));
        await postChatCompletion(baseArgs({ feature: 'storyarc' }));
        expect(reports).toEqual([{
            feature: 'storyarc', connection: 'manual', profileName: null, provider: 'openrouter', model: 'test/model',
            durationMs: expect.any(Number), outcome: 'ok',
            usage: { prompt_tokens: 12, completion_tokens: 3, total_tokens: 15, cached_tokens: null },
        }]);
        expect(reports[0].durationMs).toBeGreaterThanOrEqual(0);
    });

    it('reports a reply that carries no tokens with usage null', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => okResponse({ content: 'ok' })));
        await postChatCompletion(baseArgs({ provider: 'vllm', vllmUrl: 'http://harbor.local/v1', model: 'harbor-chat' }));
        expect(reports).toEqual([expect.objectContaining({ connection: 'manual', provider: 'vllm', model: 'harbor-chat', outcome: 'ok', usage: null })]);
    });

    it('says a refused call failed, a reply with no text failed with the tokens it spent, and a timeout timed out', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => errorResponse(500, 'boom')));
        await expect(postChatCompletion(baseArgs())).rejects.toBeInstanceOf(LlmCallError);
        vi.stubGlobal('fetch', vi.fn(async () => ({
            ok: true,
            status: 200,
            json: async () => ({ choices: [{ message: { content: '' }, finish_reason: 'length' }], usage: { prompt_tokens: 50, completion_tokens: 100, total_tokens: 150 } }),
        })));
        await expect(postChatCompletion(baseArgs())).rejects.toBeInstanceOf(LlmCallError);
        vi.stubGlobal('fetch', vi.fn(async () => { throw new DOMException('The operation timed out.', 'TimeoutError'); }));
        await expect(postChatCompletion(baseArgs())).rejects.toThrow('timed out');
        expect(reports.map(({ outcome, usage }) => ({ outcome, usage }))).toEqual([
            { outcome: 'failed', usage: null },
            { outcome: 'failed', usage: { prompt_tokens: 50, completion_tokens: 100, total_tokens: 150, cached_tokens: null } },
            { outcome: 'timed-out', usage: null },
        ]);
    });

    it('sends nothing and reports nothing for a feature it does not know', async () => {
        const fetchMock = vi.fn(async () => okResponse());
        vi.stubGlobal('fetch', fetchMock);
        await expect(postChatCompletion(baseArgs({ feature: undefined }))).rejects.toThrow(TypeError);
        await expect(postChatCompletion(baseArgs({ feature: 'summaries' }))).rejects.toThrow("feature 'summaries'");
        expect(fetchMock).not.toHaveBeenCalled();
        expect(reports).toEqual([]);
    });

    it('returns the reply when the listener throws', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => okResponse({ content: 'still here' })));
        setLlmCallFinishedListener(() => { throw new Error('a listener broke'); });
        await expect(postChatCompletion(baseArgs())).resolves.toMatchObject({ content: 'still here' });
    });
});

describe('postChatCompletion — the caller\'s signal, a step\'s in a timed run', () => {
    const reports = [];
    beforeEach(() => {
        reports.length = 0;
        setLlmCallFinishedListener(call => reports.push(call));
    });
    afterEach(() => {
        setLlmCallFinishedListener(null);
        setOwnRequestMarker(null);
    });
    /** Answers only when the request's signal aborts, as fetch does. */
    const fetchUntilAborted = () => vi.fn((url, init) => new Promise((resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(init.signal.reason));
    }));

    it('cancels the request when it fires, throwing its reason, raising no toast and reporting the call cancelled', async () => {
        const fetchMock = fetchUntilAborted();
        vi.stubGlobal('fetch', fetchMock);
        const caller = new AbortController();
        const runEnded = Object.assign(new Error('EventBase search has ended (time-limit)'), { name: 'RunEndedError' });
        const pending = postChatCompletion(baseArgs({ feature: 'agent', signal: caller.signal }));
        await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

        caller.abort(runEnded);

        await expect(pending).rejects.toBe(runEnded);
        expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
        expect(reports.map(({ feature, outcome }) => [feature, outcome])).toEqual([['agent', 'cancelled']]);
        expect(mockNotifyConnectionError).not.toHaveBeenCalled();
        expect(mockNotifyUpstreamRejection).not.toHaveBeenCalled();
    });

    it('keeps the call\'s own time limit beside it', async () => {
        vi.stubGlobal('fetch', fetchUntilAborted());
        await expect(postChatCompletion(baseArgs({ timeoutMs: 30, signal: new AbortController().signal }))).rejects.toMatchObject({ name: 'TimeoutError' });
        expect(reports.map(({ outcome }) => outcome)).toEqual(['timed-out']);
    });

    it('alone ends a call with no time limit of its own, and its step\'s limit passing reports the call timed out', async () => {
        const timeLimit = vi.spyOn(AbortSignal, 'timeout');
        const fetchMock = fetchUntilAborted();
        vi.stubGlobal('fetch', fetchMock);
        const step = new AbortController();
        const pending = postChatCompletion(baseArgs({ feature: 'lorebase', timeoutMs: null, signal: step.signal }));
        await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
        expect(timeLimit).not.toHaveBeenCalled();

        const pastLimit = new StepTimeLimitError("the LoreBase model's call", 30000);
        step.abort(pastLimit);

        await expect(pending).rejects.toBe(pastLimit);
        expect(reports.map(({ feature, outcome }) => [feature, outcome])).toEqual([['lorebase', 'timed-out']]);
        expect(mockNotifyConnectionError).not.toHaveBeenCalled();
    });

    it('refuses a call with neither a time limit nor a signal, which nothing would end, before it sends or reports anything', async () => {
        const fetchMock = vi.fn(async () => okResponse());
        vi.stubGlobal('fetch', fetchMock);
        await expect(postChatCompletion(baseArgs({ timeoutMs: null }))).rejects.toBeInstanceOf(TypeError);
        expect(fetchMock).not.toHaveBeenCalled();
        expect(reports).toEqual([]);
    });

    it('sends nothing and reports nothing once it has fired', async () => {
        const fetchMock = vi.fn(async () => okResponse());
        vi.stubGlobal('fetch', fetchMock);
        const caller = new AbortController();
        caller.abort(new Error('the run has ended'));
        await expect(postChatCompletion(baseArgs({ signal: caller.signal }))).rejects.toThrow('the run has ended');
        expect(fetchMock).not.toHaveBeenCalled();
        expect(reports).toEqual([]);
    });

    it('is joined into the request\'s own signal, which alone carries the mark', async () => {
        setOwnRequestMarker(markOwnRequest);
        const fetchMock = vi.fn(async () => okResponse({ content: 'hi' }));
        vi.stubGlobal('fetch', fetchMock);
        const caller = new AbortController();
        await postChatCompletion(baseArgs({ feature: 'agent', signal: caller.signal }));
        const [, init] = fetchMock.mock.calls[0];
        const OWN_REQUEST_MARK = Symbol.for('vectfox.internal-request');

        expect(init.signal).not.toBe(caller.signal);
        expect(init.signal[OWN_REQUEST_MARK]).toEqual({ label: 'VectFox agent' });
        expect(Object.hasOwn(caller.signal, OWN_REQUEST_MARK)).toBe(false);
        caller.abort(new Error('the run has ended'));
        expect(init.signal.aborted).toBe(true);
    });
});

describe('postChatCompletion — the mark on VectFox\'s own requests', () => {
    const OWN_REQUEST_MARK = Symbol.for('vectfox.internal-request');
    afterEach(() => setOwnRequestMarker(null));

    it('marks a manual request\'s signal with the public API\'s mark for its feature, the init, body and headers as they were', async () => {
        const unmarkedFetch = vi.fn(async () => okResponse({ content: 'hi' }));
        vi.stubGlobal('fetch', unmarkedFetch);
        await postChatCompletion(baseArgs({ feature: 'storyarc' }));
        const [, unmarkedInit] = unmarkedFetch.mock.calls[0];

        setOwnRequestMarker(markOwnRequest);
        const markedFetch = vi.fn(async () => okResponse({ content: 'hi' }));
        vi.stubGlobal('fetch', markedFetch);
        await postChatCompletion(baseArgs({ feature: 'storyarc' }));
        const [url, init] = markedFetch.mock.calls[0];

        expect(url).toBe('/api/backends/chat-completions/generate');
        expect(init.signal).toBeInstanceOf(AbortSignal);
        expect(init.signal[OWN_REQUEST_MARK]).toEqual({ label: 'VectFox storyarc' });
        expect(Object.isFrozen(init.signal[OWN_REQUEST_MARK])).toBe(true);
        expect(Object.getOwnPropertyDescriptor(init.signal, OWN_REQUEST_MARK).enumerable).toBe(false);
        expect(Object.hasOwn(unmarkedInit.signal, OWN_REQUEST_MARK)).toBe(false);
        // The mark is on the signal alone: the init's own keys and symbols, its body and its headers are the unmarked request's.
        expect(Object.getOwnPropertySymbols(init)).toEqual([]);
        expect(Object.keys(init)).toEqual(Object.keys(unmarkedInit));
        expect(init.body).toBe(unmarkedInit.body);
        expect(init.headers).toEqual(unmarkedInit.headers);
    });

    it('labels a vLLM request with its own feature', async () => {
        setOwnRequestMarker(markOwnRequest);
        const fetchMock = vi.fn(async () => okResponse({ content: 'hi' }));
        vi.stubGlobal('fetch', fetchMock);
        await postChatCompletion(baseArgs({ feature: 'agent', provider: 'vllm', vllmUrl: 'http://harbor.local/v1' }));
        expect(fetchMock.mock.calls[0][1].signal[OWN_REQUEST_MARK]).toEqual({ label: 'VectFox agent' });
    });

    it('sends the request unmarked when the marker throws, says so in the console, and returns the reply', async () => {
        const markerError = new Error('a marker broke');
        setOwnRequestMarker(() => { throw markerError; });
        logWarn.mockClear();
        const fetchMock = vi.fn(async () => okResponse({ content: 'still sent' }));
        vi.stubGlobal('fetch', fetchMock);
        await expect(postChatCompletion(baseArgs())).resolves.toMatchObject({ content: 'still sent' });
        expect(fetchMock).toHaveBeenCalledTimes(1);
        const [, init] = fetchMock.mock.calls[0];
        expect(init.signal).toBeInstanceOf(AbortSignal);
        expect(Object.hasOwn(init.signal, OWN_REQUEST_MARK)).toBe(false);
        expect(logWarn).toHaveBeenCalledWith(expect.stringContaining('sent unmarked'), markerError);
    });

    it('ends the request when its time limit passes, the marked signal being the one that times out', async () => {
        setOwnRequestMarker(markOwnRequest);
        // Answers only when the request's signal aborts, as fetch does.
        vi.stubGlobal('fetch', vi.fn((url, init) => new Promise((resolve, reject) => {
            init.signal.addEventListener('abort', () => reject(init.signal.reason));
        })));
        await expect(postChatCompletion(baseArgs({ timeoutMs: 30 }))).rejects.toMatchObject({ name: 'TimeoutError' });
    });
});

describe('resolveModelParameterStyle', () => {
    it('defaults to the classic OpenAI shape, with thinking off', () => {
        expect(resolveModelParameterStyle({})).toEqual({
            sendTemperature: true,
            tokenLimitParameter: 'max_tokens',
            reasoningEffort: 'none',
        });
    });

    it('treats a missing settings object as the default shape', () => {
        expect(resolveModelParameterStyle()).toEqual({
            sendTemperature: true,
            tokenLimitParameter: 'max_tokens',
            reasoningEffort: 'none',
        });
    });

    it('switches to the reasoning-model shape when both switches are set', () => {
        expect(resolveModelParameterStyle({
            should_send_temperature: false,
            should_use_max_completion_tokens: true,
        })).toEqual({
            sendTemperature: false,
            tokenLimitParameter: 'max_completion_tokens',
            reasoningEffort: 'none',
        });
    });

    it('resolves the switches independently', () => {
        expect(resolveModelParameterStyle({ should_send_temperature: false }))
            .toMatchObject({ sendTemperature: false, tokenLimitParameter: 'max_tokens' });
        expect(resolveModelParameterStyle({ should_use_max_completion_tokens: true }))
            .toMatchObject({ sendTemperature: true, tokenLimitParameter: 'max_completion_tokens' });
    });

    // On by default — thinking earns nothing on schema-filling work. Only an
    // explicit false steps down to 'minimal', which is the same shape as the
    // temperature switch beside it, so there is no third state to reason about.
    it('asks for no thinking unless should_disable_thinking is explicitly false', () => {
        expect(resolveModelParameterStyle({}).reasoningEffort).toBe('none');
        expect(resolveModelParameterStyle({ should_disable_thinking: true }).reasoningEffort).toBe('none');
        expect(resolveModelParameterStyle({ should_disable_thinking: false }).reasoningEffort).toBe('minimal');
    });

    // Unchecking must still BOUND thinking, never leave it unbounded: omitting the
    // parameter is what lets a Gemini model spend its whole output budget reasoning
    // and return empty content (measured 96 of 97 completion tokens on 3.8-flash).
    it('never leaves thinking unbounded by omitting the parameter', () => {
        expect(resolveModelParameterStyle({ should_disable_thinking: false }).reasoningEffort).toBeTruthy();
    });
});

// ---------------------------------------------------------------------------
// postChatCompletion — error classification
// ---------------------------------------------------------------------------

describe('postChatCompletion — error classification', () => {
    it('401/403 → kind:auth when authBranch is on (default)', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => errorResponse(401)));
        await expect(postChatCompletion(baseArgs())).rejects.toMatchObject({
            name: 'LlmCallError', kind: 'auth', status: 401,
        });
    });

    it('401 folds into http when authBranch is off and no model-config match', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => errorResponse(401)));
        await expect(postChatCompletion(baseArgs({ authBranch: false })))
            .rejects.toMatchObject({ kind: 'http', status: 401 });
    });

    it('maps a model-config match → kind:model_config', async () => {
        mockGetModelConfigError.mockReturnValue('model retired');
        vi.stubGlobal('fetch', vi.fn(async () => errorResponse(400)));
        await expect(postChatCompletion(baseArgs()))
            .rejects.toMatchObject({ kind: 'model_config', message: 'model retired' });
    });

    it('detects a connection error → kind:connection and notifies by default', async () => {
        mockIsConnectionError.mockReturnValue(true);
        vi.stubGlobal('fetch', vi.fn(async () => errorResponse(502, 'ECONNREFUSED')));
        await expect(postChatCompletion(baseArgs({ provider: 'vllm', vllmUrl: 'http://x' })))
            .rejects.toMatchObject({ kind: 'connection' });
        expect(mockNotifyConnectionError).toHaveBeenCalledWith('TestFeature', 'http://x', 'ECONNREFUSED');
    });

    it('names a vLLM URL without its user, password or query values, in the error and in the toast', async () => {
        mockIsConnectionError.mockReturnValue(true);
        vi.stubGlobal('fetch', vi.fn(async () => errorResponse(502, 'ECONNREFUSED')));
        const shownUrl = 'https://[key removed]@vllm.example.test:8000/v1?key=[removed]';
        const failure = await postChatCompletion(baseArgs({ provider: 'vllm', vllmUrl: 'https://wren:made-up-pass@vllm.example.test:8000/v1?key=made-up-key' }))
            .catch(error => error);
        expect(failure).toMatchObject({ kind: 'connection', message: `TestFeature: couldn't reach ${shownUrl} — ECONNREFUSED` });
        expect(mockNotifyConnectionError).toHaveBeenCalledWith('TestFeature', shownUrl, 'ECONNREFUSED');
    });

    it('suppresses the connection toast when shouldNotifyProviderFailure=false', async () => {
        mockIsConnectionError.mockReturnValue(true);
        vi.stubGlobal('fetch', vi.fn(async () => errorResponse(502, 'ECONNREFUSED')));
        await expect(postChatCompletion(baseArgs({ shouldNotifyProviderFailure: false })))
            .rejects.toMatchObject({ kind: 'connection' });
        expect(mockNotifyConnectionError).not.toHaveBeenCalled();
    });

    it('other non-2xx → kind:http', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => errorResponse(503, 'temporarily down')));
        await expect(postChatCompletion(baseArgs()))
            .rejects.toMatchObject({ kind: 'http', status: 503 });
    });

    it('empty 200 with no model-config match → kind:empty', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => okResponse({ content: '' })));
        await expect(postChatCompletion(baseArgs())).rejects.toMatchObject({ kind: 'empty' });
    });

    it('empty 200 that is really a model error in the body → kind:model_config', async () => {
        mockGetModelConfigError.mockReturnValue('retired model in body');
        vi.stubGlobal('fetch', vi.fn(async () => ({
            ok: true, status: 200, json: async () => ({ error: { message: 'Not Found' } }),
        })));
        await expect(postChatCompletion(baseArgs()))
            .rejects.toMatchObject({ kind: 'model_config', message: 'retired model in body' });
    });

    // ST's proxy downgrades an upstream non-2xx to HTTP 200 carrying only the
    // status text. Reproduced live against OpenAI + gpt-5.6-luna: the exact body
    // below is what the browser received while the real 400 stayed server-side.
    it('200 carrying {error:{message}} → kind:upstream_error, not empty', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => ({
            ok: true,
            status: 200,
            json: async () => ({ error: { message: 'Bad Request' }, quota_error: false }),
        })));

        await expect(postChatCompletion(baseArgs())).rejects.toMatchObject({
            kind: 'upstream_error',
            status: 200,
        });
    });

    it('names the model and the upstream detail in the upstream_error message', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => ({
            ok: true, status: 200, json: async () => ({ error: { message: 'Bad Request' } }),
        })));

        await expect(postChatCompletion(baseArgs())).rejects.toThrow(/test\/model/);
        await expect(postChatCompletion(baseArgs())).rejects.toThrow(/Bad Request/);
    });

    it('raises the de-duped upstream toast, and honors shouldNotifyProviderFailure=false', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => ({
            ok: true, status: 200, json: async () => ({ error: { message: 'Bad Request' }, quota_error: true }),
        })));

        await expect(postChatCompletion(baseArgs())).rejects.toMatchObject({ kind: 'upstream_error' });
        expect(mockNotifyUpstreamRejection).toHaveBeenCalledWith('TestFeature', 'test/model', 'Bad Request', true);

        mockNotifyUpstreamRejection.mockReset();
        await expect(postChatCompletion(baseArgs({ shouldNotifyProviderFailure: false })))
            .rejects.toMatchObject({ kind: 'upstream_error' });
        expect(mockNotifyUpstreamRejection).not.toHaveBeenCalled();
    });

    // EventBase extraction sends a rejected window again: a provider can reject a request and take the same one a moment later.
    it('turns off only the rejection toast for a caller that sends the request again', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => ({
            ok: true, status: 200, json: async () => ({ error: { message: 'Bad Request' } }),
        })));
        await expect(postChatCompletion(baseArgs({ shouldNotifyUpstreamRejection: false })))
            .rejects.toMatchObject({ kind: 'upstream_error' });
        expect(mockNotifyUpstreamRejection).not.toHaveBeenCalled();

        mockIsConnectionError.mockReturnValue(true);
        vi.stubGlobal('fetch', vi.fn(async () => errorResponse(502, 'ECONNREFUSED')));
        await expect(postChatCompletion(baseArgs({ provider: 'vllm', vllmUrl: 'http://x', shouldNotifyUpstreamRejection: false })))
            .rejects.toMatchObject({ kind: 'connection' });
        expect(mockNotifyConnectionError).toHaveBeenCalledWith('TestFeature', 'http://x', 'ECONNREFUSED');
    });

    it('names a rejection\'s causes on its error, for a caller that reports it later', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => ({
            ok: true, status: 200, json: async () => ({ error: { message: 'Bad Request' }, quota_error: false }),
        })));
        await expect(postChatCompletion(baseArgs())).rejects.toMatchObject({ kind: 'upstream_error', rejectionCauses: 'request causes' });

        vi.stubGlobal('fetch', vi.fn(async () => ({
            ok: true, status: 200, json: async () => ({ error: { message: 'Too Many Requests' }, quota_error: true }),
        })));
        await expect(postChatCompletion(baseArgs())).rejects.toMatchObject({ kind: 'upstream_error', rejectionCauses: 'quota causes' });
    });

    // A provider's own failure asks nothing of the user: the caller sends the window again.
    it('keeps a provider server error to the console', async () => {
        for (const message of ['Internal Server Error', 'Bad Gateway', 'Service Unavailable', 'Gateway Timeout', 'Too Many Requests']) {
            vi.stubGlobal('fetch', vi.fn(async () => ({
                ok: true, status: 200, json: async () => ({ error: { message } }),
            })));

            await expect(postChatCompletion(baseArgs()), message).rejects.toMatchObject({
                kind: 'upstream_error',
                message: expect.stringContaining(`had a server error on model "test/model" — ${message}`),
                rejectionCauses: null,
            });
        }
        expect(mockNotifyUpstreamRejection).not.toHaveBeenCalled();
    });

    it('still tells the user about a quota error, which only they can fix', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => ({
            ok: true, status: 200, json: async () => ({ error: { message: 'Too Many Requests' }, quota_error: true }),
        })));

        await expect(postChatCompletion(baseArgs())).rejects.toMatchObject({ kind: 'upstream_error' });
        expect(mockNotifyUpstreamRejection).toHaveBeenCalledWith('TestFeature', 'test/model', 'Too Many Requests', true);
    });

    it('still reports a genuinely empty completion as kind:empty', async () => {
        // choices present, no error anywhere → the model really did answer nothing.
        vi.stubGlobal('fetch', vi.fn(async () => okResponse({ content: '   ' })));
        await expect(postChatCompletion(baseArgs())).rejects.toMatchObject({ kind: 'empty' });
        expect(mockNotifyUpstreamRejection).not.toHaveBeenCalled();
    });

    it('treats a bare top-level {message} body as an upstream rejection too', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => ({
            ok: true, status: 200, json: async () => ({ message: 'Bad Request' }),
        })));
        await expect(postChatCompletion(baseArgs())).rejects.toMatchObject({ kind: 'upstream_error' });
    });
});

// ---------------------------------------------------------------------------
// Reasoning models that burn the token budget without answering (issue #14)
// ---------------------------------------------------------------------------

/**
 * 200 whose choice produced no answer. Defaults reproduce the shape MEASURED
 * from deepseek/deepseek-v4-flash-0731 via OpenRouter: message is exactly
 * {role, content, refusal} — no reasoning field at all — with the thinking
 * visible only as usage.completion_tokens_details.reasoning_tokens.
 */
function noAnswerResponse({ content = '', finishReason = 'length', reasoningField = null, reasoning = '', reasoningTokens = 113 } = {}) {
    return {
        ok: true,
        status: 200,
        json: async () => ({
            choices: [{
                message: { role: 'assistant', content, refusal: null, ...(reasoningField ? { [reasoningField]: reasoning } : {}) },
                finish_reason: finishReason,
            }],
            ...(reasoningTokens == null ? {} : {
                usage: { completion_tokens: 100, completion_tokens_details: { reasoning_tokens: reasoningTokens } },
            }),
        }),
    };
}

describe('postChatCompletion — budget spent without an answer', () => {
    // The shape that actually reaches VectFox: no reasoning field to detect, so
    // finish_reason is the only signal. This is the case the first cut missed.
    it('classifies finish_reason "length" + empty content as model_config, not empty', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => noAnswerResponse()));
        await expect(postChatCompletion(baseArgs())).rejects.toMatchObject({ kind: 'model_config' });
    });

    // The popup of every feature asks the shared check, which knew a refused model only by the mark model-http-errors.js sets.
    it('is a wrong setup to the shared check, as a refused model is, and alone says its token limit was spent', async () => {
        const { isInvalidModelConfigError } = await vi.importActual('../src/shared/model-config-notifier.js');
        const failureOf = () => postChatCompletion(baseArgs()).catch(error => error);

        vi.stubGlobal('fetch', vi.fn(async () => noAnswerResponse()));
        const spent = await failureOf();
        mockGetModelConfigError.mockReturnValue('model retired');
        vi.stubGlobal('fetch', vi.fn(async () => errorResponse(404, 'gone')));
        const refused = await failureOf();
        mockGetModelConfigError.mockReturnValue(null);
        vi.stubGlobal('fetch', vi.fn(async () => errorResponse(500, 'boom')));
        const serverError = await failureOf();

        expect([spent, refused, serverError].map(isInvalidModelConfigError)).toEqual([true, true, false]);
        expect([spent, refused, serverError].map(error => error.isTokenLimitSpent)).toEqual([true, false, false]);
    });

    it('reports where the budget went using reasoning_tokens, the only visible evidence', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => noAnswerResponse({ reasoningTokens: 113 })));
        await expect(postChatCompletion(baseArgs())).rejects.toThrow(
            /test\/model.*100-token limit.*113 of them on reasoning the provider did not return/s,
        );
    });

    // Providers that DO expose chain-of-thought: DeepSeek's direct API field…
    it('also catches empty content + reasoning_content, even on finish_reason "stop"', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => noAnswerResponse({
            finishReason: 'stop', reasoningField: 'reasoning_content', reasoning: 'x'.repeat(1234), reasoningTokens: null,
        })));
        await expect(postChatCompletion(baseArgs())).rejects.toThrow(/1234 characters of it on chain-of-thought/);
    });

    // …and OpenRouter's normalised one.
    it('also catches empty content + reasoning', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => noAnswerResponse({
            finishReason: 'stop', reasoningField: 'reasoning', reasoning: 'thinking…', reasoningTokens: null,
        })));
        await expect(postChatCompletion(baseArgs())).rejects.toMatchObject({ kind: 'model_config' });
    });

    // Must not fire on the normal case — reasoning models answer fine most of the
    // time, and a truncated-but-present answer is the parser's problem, not this.
    it('leaves a reply that has content alone, even at finish_reason "length"', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => noAnswerResponse({ content: '[{"a":1}]' })));
        const { content } = await postChatCompletion(baseArgs());
        expect(content).toBe('[{"a":1}]');
    });

    // Checked ahead of the body-text classifiers, because a visible thinking block
    // puts the model's own prose in the body where they match substrings.
    it('wins over an upstream-rejection read of prose inside the thinking', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => noAnswerResponse({
            finishReason: 'stop', reasoningField: 'reasoning', reasoningTokens: null,
            reasoning: 'The user asks about an invalid model — model not found, deprecated.',
        })));
        await expect(postChatCompletion(baseArgs())).rejects.toThrow(/cannot use chain-of-thought as output/);
        expect(mockNotifyUpstreamRejection).not.toHaveBeenCalled();
    });

    // finish_reason "stop" + empty content + no reasoning anywhere is a model that
    // genuinely said nothing — still kind:empty, still a per-window skip.
    it('still reports a genuinely silent completion as kind:empty', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => noAnswerResponse({ finishReason: 'stop', reasoningTokens: null })));
        await expect(postChatCompletion(baseArgs())).rejects.toMatchObject({ kind: 'empty' });
    });
});

// ---------------------------------------------------------------------------
// A reply the provider cut or refused
// ---------------------------------------------------------------------------

const replyBody = (body) => ({ ok: true, status: 200, json: async () => body });

describe('postChatCompletion — a reply the provider cut or refused', () => {
    it('returns a cut reply\'s text with why the provider cut it', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => replyBody({
            choices: [{ message: { content: '[{"name":"A"}' }, finish_reason: 'content_filter', native_finish_reason: 'SAFETY' }],
        })));
        await expect(postChatCompletion(baseArgs())).resolves.toMatchObject({
            content: '[{"name":"A"}', finishReason: 'content_filter', cutReason: 'content_filter (native: SAFETY)',
        });
    });

    it('gives no cut reason for a reply the model finished', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => okResponse({ content: '[]' })));
        await expect(postChatCompletion(baseArgs())).resolves.toMatchObject({ finishReason: 'stop', cutReason: null });
    });

    it('names the refusal, the finish reason and the tokens in a reply with no text', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => replyBody({
            choices: [{ message: { content: null, refusal: 'I can\'t help with that.' }, finish_reason: 'stop' }],
            usage: { completion_tokens: 9 },
        })));
        await expect(postChatCompletion(baseArgs())).rejects.toMatchObject({
            kind: 'empty',
            message: 'TestFeature: OpenRouter returned no text for model "test/model" — finish_reason "stop" · refusal "I can\'t help with that." · 9 output tokens',
        });
    });

    it('names a filter\'s cut in a reply with no text, and stays a per-window skip', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => replyBody({
            choices: [{ message: { content: '' }, finish_reason: 'content_filter' }], usage: { completion_tokens: 0 },
        })));
        await expect(postChatCompletion(baseArgs())).rejects.toMatchObject({
            kind: 'empty', message: expect.stringContaining('finish_reason "content_filter" · 0 output tokens'),
        });
        expect(mockNotifyUpstreamRejection).not.toHaveBeenCalled();
    });
});

// ---------------------------------------------------------------------------
// parseJsonArrayFromLlm
// ---------------------------------------------------------------------------

describe('parseJsonArrayFromLlm', () => {
    const ident = { identKeys: ['name'] };

    it('parses a clean JSON array', () => {
        expect(parseJsonArrayFromLlm('[{"name":"A"},{"name":"B"}]', ident)).toHaveLength(2);
    });

    it('strips ```json code fences', () => {
        expect(parseJsonArrayFromLlm('```json\n[{"name":"A"}]\n```', ident)).toEqual([{ name: 'A' }]);
    });

    it('extracts an array embedded in prose', () => {
        const raw = 'Sure! Here are the records:\n[{"name":"A"}]\nHope that helps.';
        expect(parseJsonArrayFromLlm(raw, ident)).toEqual([{ name: 'A' }]);
    });

    it('parses NDJSON (one object per line)', () => {
        expect(parseJsonArrayFromLlm('{"name":"A"}\n{"name":"B"}', ident)).toHaveLength(2);
    });

    it('treats an empty object {} as an empty result', () => {
        expect(parseJsonArrayFromLlm('{}', ident)).toEqual([]);
    });

    it('prefers the record array over a property array', () => {
        // A wrapping object whose "items" is a bare-string array must not be
        // mistaken for the record array; the real records carry an identKey.
        const raw = '[{"name":"Hero","items":["sword"]}]';
        const out = parseJsonArrayFromLlm(raw, ident);
        expect(out).toEqual([{ name: 'Hero', items: ['sword'] }]);
    });

    it('honors custom identKeys', () => {
        const raw = '[{"entry_type":"character","name":"X","body":"..."}]';
        expect(parseJsonArrayFromLlm(raw, { identKeys: ['entry_type', 'name', 'body'] })).toHaveLength(1);
    });

    it('throws LlmCallError{kind:parse} on empty input', () => {
        expect(() => parseJsonArrayFromLlm('   ', ident)).toThrow(LlmCallError);
        try { parseJsonArrayFromLlm('', ident); } catch (e) { expect(e.kind).toBe('parse'); }
    });

    it('throws LlmCallError{kind:parse} when no usable array is found', () => {
        try {
            parseJsonArrayFromLlm('the model refused to answer', ident);
            throw new Error('should have thrown');
        } catch (e) {
            expect(e).toBeInstanceOf(LlmCallError);
            expect(e.kind).toBe('parse');
        }
    });
});
