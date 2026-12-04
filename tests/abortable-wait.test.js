/**
 * waitUnlessAborted (src/shared/abortable-wait.js): it waits its delay, ends at once when the stop comes, or when it
 * came already, and takes its listener back off the signal once the delay has passed.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { waitUnlessAborted } from '../src/shared/abortable-wait.js';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** @returns {{ promise: Promise<void>, isDone: () => boolean }} the wait, and whether it has ended */
function watched(promise) {
    let isDone = false;
    promise.then(() => { isDone = true; });
    return { promise, isDone: () => isDone };
}

describe('waitUnlessAborted', () => {
    it('waits its delay with no stop', async () => {
        const wait = watched(waitUnlessAborted(5000));
        await vi.advanceTimersByTimeAsync(4999);
        expect(wait.isDone()).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        expect(wait.isDone()).toBe(true);
    });

    it('ends at once when the stop comes during the wait', async () => {
        const stop = new AbortController();
        const wait = watched(waitUnlessAborted(60000, stop.signal));
        await vi.advanceTimersByTimeAsync(1000);
        stop.abort('user-stop');
        await vi.advanceTimersByTimeAsync(0);
        expect(wait.isDone()).toBe(true);
        expect(vi.getTimerCount()).toBe(0);
    });

    it('ends at once when the stop came before it, and starts no timer', async () => {
        const stop = new AbortController();
        stop.abort('user-stop');
        const wait = watched(waitUnlessAborted(60000, stop.signal));
        await vi.advanceTimersByTimeAsync(0);
        expect(wait.isDone()).toBe(true);
        expect(vi.getTimerCount()).toBe(0);
    });

    it('takes its listener off the signal once the delay has passed', async () => {
        const stop = new AbortController();
        const removeListener = vi.spyOn(stop.signal, 'removeEventListener');
        await Promise.all([waitUnlessAborted(100, stop.signal), vi.advanceTimersByTimeAsync(100)]);
        expect(removeListener).toHaveBeenCalledWith('abort', expect.any(Function));
    });
});
