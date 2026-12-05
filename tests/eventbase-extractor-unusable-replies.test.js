/**
 * A reply that cannot give a window its events is a failed window, never an empty one:
 * the workflow marks an empty window extracted and does not send it again.
 *
 * Drives the real extractEvents and schema; only the provider call and ST are stubbed.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

const provider = vi.hoisted(() => ({ reply: { content: '[]', finishReason: 'stop' }, error: null }));

vi.mock('../src/features/llm-provider/index.js', async () => {
    const parser = await vi.importActual('../src/features/llm-provider/llm-provider-call.js');
    return {
        LLM_CALL_FEATURES: (await vi.importActual('../src/features/llm-provider/llm-call-report.js')).LLM_CALL_FEATURES,
        parseJsonArrayFromLlm: parser.parseJsonArrayFromLlm,
        LlmCallError: parser.LlmCallError,
        llmConnectionLabel: parser.llmConnectionLabel,
        // As resolveLlmConnection answers a manual connection: filled in with a model, or not.
        resolveLlmConnection: vi.fn(({ provider: providerName, model }) => (model ? { ok: true, provider: providerName, model } : { ok: false, reason: 'missing_model' })),
        resolveModelParameterStyle: () => ({}),
        postChatCompletion: vi.fn(async () => {
            if (provider.error) throw provider.error;
            return provider.reply;
        }),
    };
});
vi.mock('../../../../../script.js', () => ({ getRequestHeaders: () => ({}) }));
vi.mock('../src/shared/api-keys.js', () => ({ getOpenRouterApiKey: () => 'key', getCustomApiKey: () => 'key' }));
vi.mock('../src/shared/model-http-errors.js', () => ({ getModelConfigErrorMessage: () => null }));
vi.mock('../src/shared/model-config-notifier.js', () => ({
    isConnectionError: () => false, notifyConnectionError: vi.fn(), notifyUpstreamRejection: vi.fn(),
}));
vi.mock('../src/features/text-cleaning/index.js', () => ({ cleanText: text => text, stripGameSystemBlocks: text => text, stripReasoningBlocks: text => text }));
vi.mock('../src/features/eventbase/eventbase-message-hash.js', () => ({ hashSourceMessage: (message) => message.mes.length }));
vi.mock('../src/sillytavern/log.js', () => ({
    log: { lifecycle: vi.fn(), verbose: vi.fn(), trace: vi.fn(), warn: vi.fn(), error: vi.fn(), domain: vi.fn(), enabled: () => false },
}));

const { extractEvents, extractionConnectionLabel } = await import('../src/features/eventbase/eventbase-extractor.js');
const { EventBaseExtractionError } = await import('../src/features/eventbase/eventbase-schema.js');
const { postChatCompletion, LlmCallError } = await import('../src/features/llm-provider/index.js');

const WINDOW = {
    messages: [{ name: 'User', mes: 'hello' }, { name: 'Bot', mes: 'hi there' }],
    windowStart: 4,
    windowEnd: 5,
    windowIndex: 2,
};

const extract = (provider_name) => extractEvents({
    ...WINDOW,
    settings: { chat_provider: provider_name, chat_model: 'some-model', chat_vllm_url: 'http://localhost/v1', eventbase_max_tokens: 2048 },
});

const usableEvent = JSON.stringify({ event_type: 'combat', importance: 5, summary: 'A fight breaks out.' });

describe.each(['openrouter', 'vllm'])('extractEvents through %s', (providerName) => {
    beforeEach(() => {
        provider.reply = { content: '[]', finishReason: 'stop' };
        provider.error = null;
    });

    // The run sends a rejected window again and names what still fails at its end (eventbase-window-resend.test.js).
    it('asks for no rejection toast, and keeps a rejection\'s causes on the failed window', async () => {
        provider.error = new LlmCallError('EventBase: profile "Harbor" rejected the request — Bad Request', { kind: 'upstream_error', rejectionCauses: 'Common causes: a parameter.' });

        await expect(extract(providerName)).rejects.toMatchObject({
            name: 'EventBaseExtractionError',
            message: 'EventBase: profile "Harbor" rejected the request — Bad Request',
            rejectionCauses: 'Common causes: a parameter.',
        });
        expect(postChatCompletion).toHaveBeenLastCalledWith(expect.objectContaining({ shouldNotifyUpstreamRejection: false }));
    });

    // Auto-sync before a reply cancels a call still running when its run ends (§3.7 of reply-search-steps-and-cancel.md).
    it('hands the call its signal, and a call that signal cancelled throws its reason, unmapped', async () => {
        const controller = new AbortController();
        const reason = Object.assign(new Error('Auto-sync has ended (time-limit)'), { name: 'RunEndedError' });
        provider.error = reason;

        await expect(extractEvents({
            ...WINDOW,
            settings: { chat_provider: providerName, chat_model: 'some-model', chat_vllm_url: 'http://localhost/v1' },
            signal: controller.signal,
        })).rejects.toBe(reason);
        expect(postChatCompletion).toHaveBeenLastCalledWith(expect.objectContaining({ signal: controller.signal }));
    });

    it('fails the window when the provider cut the reply, even if the parser could read part of it', async () => {
        provider.reply = { content: `[${usableEvent},{"event_type":"combat","summ`, finishReason: 'length', cutReason: 'length' };

        await expect(extract(providerName)).rejects.toBeInstanceOf(EventBaseExtractionError);
        await expect(extract(providerName)).rejects.toThrow('cut at the 2048-token limit');
    });

    it('fails the window when the provider\'s filter cut the reply, naming the reason', async () => {
        provider.reply = { content: `[${usableEvent},{"event_type":"combat","summ`, finishReason: 'content_filter', cutReason: 'content_filter (native: SAFETY)' };

        await expect(extract(providerName)).rejects.toBeInstanceOf(EventBaseExtractionError);
        await expect(extract(providerName)).rejects.toThrow('the provider cut the reply for window 2 short, with finish reason content_filter (native: SAFETY), so its last events are missing');
    });

    it('fails the window when no event in the reply is valid', async () => {
        provider.reply = { content: '[{"event_type":"combat","importance":5,"summary":""}]', finishReason: 'stop' };

        await expect(extract(providerName)).rejects.toBeInstanceOf(EventBaseExtractionError);
    });

    it('accepts an empty array as a window with no events', async () => {
        await expect(extract(providerName)).resolves.toEqual([]);
    });

    it('keeps the valid events when only some are invalid', async () => {
        provider.reply = { content: `[${usableEvent},{"event_type":"combat","importance":5,"summary":""}]`, finishReason: 'stop' };

        const events = await extract(providerName);

        expect(events).toHaveLength(1);
        expect(events[0].summary).toBe('A fight breaks out.');
    });
});

describe("the EventBase model as an extraction call's step names it", () => {
    it('names its provider and model, and its provider alone when the connection is not filled in', () => {
        expect(extractionConnectionLabel({ chat_provider: 'OpenRouter', chat_model: 'deepseek/deepseek-v4-flash' })).toBe('openrouter (deepseek/deepseek-v4-flash)');
        expect(extractionConnectionLabel({ chat_model: 'deepseek/deepseek-v4-flash' })).toBe('openrouter (deepseek/deepseek-v4-flash)');
        expect(extractionConnectionLabel({ chat_provider: 'vllm' })).toBe('vllm');
    });
});
