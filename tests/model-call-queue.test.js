/**
 * Each model connection's queue (src/features/llm-provider/model-call-queue.js): the saved Rate limit holds on each
 * connection apart, a profile, OpenRouter, or a vLLM or Custom server at its URL, so calls on one never wait for
 * another's; calls no one waits on leave 4 places of the window for the urgent calls of a reply; and the limit is read
 * from the saved settings each time a call may start.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const savedSettings = vi.hoisted(() => ({ vectfox: {} }));
vi.mock('../src/sillytavern/settings.js', () => ({ extension_settings: savedSettings }));
vi.mock('../src/sillytavern/log.js', () => ({ log: new Proxy({}, { get: () => () => {} }) }));

const { modelCallQueueOf } = await import('../src/features/llm-provider/model-call-queue.js');

/** Sends calls no one waits on until the queue lets no more start: how many started. */
async function startedOf(queue, count) {
    let started = 0;
    for (let call = 0; call < count; call++) void queue.run(async () => { started++; });
    await vi.advanceTimersByTimeAsync(0);
    return started;
}

beforeEach(() => {
    vi.useFakeTimers();
    savedSettings.vectfox = { generation_rate_limit_calls: 20, generation_rate_limit_interval: 60 };
});

afterEach(() => vi.useRealTimers());

describe('the queue of a connection', () => {
    it('is one for every call on the same connection, whichever feature sends it', () => {
        expect(modelCallQueueOf({ provider: 'openrouter', model: 'a/model' })).toBe(modelCallQueueOf({ provider: 'OpenRouter', model: 'b/model' }));
        expect(modelCallQueueOf({ provider: 'connection_profile', connectionProfileId: 'p-luna' })).toBe(modelCallQueueOf({ provider: 'connection_profile', connectionProfileId: 'p-luna', model: 'gpt-6-luna' }));
        expect(modelCallQueueOf({ provider: 'vllm', vllmUrl: 'http://127.0.0.1:8000 ' })).toBe(modelCallQueueOf({ provider: 'vllm', vllmUrl: 'http://127.0.0.1:8000' }));
    });

    it('is its own for each profile and each server, so a full window on one holds back no call on another', async () => {
        const busy = modelCallQueueOf({ provider: 'connection_profile', connectionProfileId: 'p-busy' });
        expect(await startedOf(busy, 30)).toBe(16);

        for (const other of [
            modelCallQueueOf({ provider: 'connection_profile', connectionProfileId: 'p-quiet' }),
            modelCallQueueOf({ provider: 'vllm', vllmUrl: 'http://192.168.1.20:8000' }),
        ]) {
            expect(await startedOf(other, 1)).toBe(1);
        }
    });

    it('leaves 4 places of the window to the urgent calls of a reply, which start at once', async () => {
        const queue = modelCallQueueOf({ provider: 'connection_profile', connectionProfileId: 'p-links-pass' });
        expect(await startedOf(queue, 30)).toBe(16);

        const urgent = await Promise.all(['extraction', 'router', 'thread pick', 'block cut'].map(name => queue.run(async () => name, { isUrgent: true })));
        expect(urgent).toEqual(['extraction', 'router', 'thread pick', 'block cut']);
    });

    it('reads the saved limit each time a call may start, and limits nothing at 0', async () => {
        savedSettings.vectfox = { generation_rate_limit_calls: 0, generation_rate_limit_interval: 60 };
        expect(await startedOf(modelCallQueueOf({ provider: 'connection_profile', connectionProfileId: 'p-no-limit' }), 50)).toBe(50);
    });
});
