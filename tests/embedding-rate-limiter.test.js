/**
 * The embedding API rate limiter (DynamicRateLimiter in src/features/vector-backend/vector-api.js): a call past the
 * limit waits for the oldest call to leave the window, and a stop ends that wait at once with an AbortError, so
 * Stop is not held up for an interval, and a stopped call runs nothing and takes no place in the window.
 *
 * Isolation: as in insert-request-batching.test.js, the ST import graph is stubbed; the limiter itself is real, on
 * fake timers.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../../../../../script.js', () => ({ getRequestHeaders: () => ({}) }));
vi.mock('../../../../extensions.js', () => ({ extension_settings: { vectfox: {} }, modules: [] }));
vi.mock('../../../../secrets.js', () => ({ secret_state: {}, SECRET_KEYS: {}, findSecret: vi.fn(), writeSecret: vi.fn() }));
vi.mock('../../../../textgen-settings.js', () => ({ textgen_types: {}, textgenerationwebui_settings: {} }));
vi.mock('../../../../openai.js', () => ({ oai_settings: {} }));
vi.mock('../src/features/vector-backend/backend-registry.js', () => ({
    getBackend: vi.fn(), getBackendForCollection: vi.fn(), invalidateBackendHealth: vi.fn(),
    recordQuery: vi.fn(), recordInsert: vi.fn(), recordDelete: vi.fn(), recordError: vi.fn(),
}));
vi.mock('../src/sillytavern/log.js', () => ({
    log: new Proxy({}, { get: () => () => {} }),
}));

const { DynamicRateLimiter } = await import('../src/features/vector-backend/vector-api.js');

/** 1 call a minute, so the second call waits. */
const ONE_A_MINUTE = { rate_limit_calls: 1, rate_limit_interval: 60 };

let limiter;

beforeEach(async () => {
    vi.useFakeTimers();
    limiter = new DynamicRateLimiter();
    await limiter.execute(async () => 'first', ONE_A_MINUTE);
});

afterEach(() => vi.useRealTimers());

describe('DynamicRateLimiter — a call past the limit', () => {
    it('waits for the first call to leave the window, then runs', async () => {
        const second = vi.fn(async () => 'second');
        const result = limiter.execute(second, ONE_A_MINUTE, 'embedding', new AbortController().signal);

        await vi.advanceTimersByTimeAsync(59000);
        expect(second).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1100);
        await expect(result).resolves.toBe('second');
    });

    it('ends its wait at once when the run is stopped, with an AbortError, and runs nothing', async () => {
        const stop = new AbortController();
        const second = vi.fn(async () => 'second');
        const outcome = expect(limiter.execute(second, ONE_A_MINUTE, 'embedding', stop.signal)).rejects.toMatchObject({ name: 'AbortError' });

        await vi.advanceTimersByTimeAsync(1000);
        stop.abort('user-stop');
        await outcome;
        expect(second).not.toHaveBeenCalled();
    });

    it('takes no place in the window for a stopped call, so the next one waits only for the first', async () => {
        const stop = new AbortController();
        const stopped = expect(limiter.execute(async () => 'stopped', ONE_A_MINUTE, 'embedding', stop.signal)).rejects.toMatchObject({ name: 'AbortError' });
        stop.abort('user-stop');
        await stopped;

        const third = vi.fn(async () => 'third');
        const result = limiter.execute(third, ONE_A_MINUTE);
        await vi.advanceTimersByTimeAsync(60100);
        await expect(result).resolves.toBe('third');
    });
});
