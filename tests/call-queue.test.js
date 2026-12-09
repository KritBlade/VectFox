/**
 * The queue every queue of calls in VectFox is (src/shared/call-queue.js): first come first served, so no call is
 * passed over however many come after it; calls at once; calls per window, the first call waiting starting as soon as
 * the window has room; urgent calls, which go ahead of the others and find the places of the window the others leave
 * free, never more than half of it; a call that runs alone; a stop that ends a call's wait, leaving it no place in the
 * window, and refuses a call that comes after it, a StoppedWaitingError telling either from the call's own failure; the
 * limits read each time a call may start; and a task between calls for the queue that asks for it.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CallQueue, StoppedWaitingError } from '../src/shared/call-queue.js';

/** A call that ends when the test says so, and says when it started. */
function heldCall(name, started) {
    const held = {};
    held.ended = new Promise((resolve, reject) => { held.end = resolve; held.fail = reject; });
    held.run = () => {
        started.push(name);
        return held.ended;
    };
    return held;
}

/** Let every call that can start do so. */
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

describe('calls at once', () => {
    it('runs no more than its limit together, and starts the rest in the order they came as calls end', async () => {
        const started = [];
        const queue = new CallQueue({ callsAtOnce: 2 });
        const calls = ['a', 'b', 'c', 'd'].map(name => heldCall(name, started));
        const answers = calls.map(call => queue.run(call.run));
        await settle();
        expect(started).toEqual(['a', 'b']);
        expect(queue.size).toBe(4);

        calls[1].end('b done');
        await settle();
        expect(started).toEqual(['a', 'b', 'c']);
        calls[0].end('a done');
        await settle();
        expect(started).toEqual(['a', 'b', 'c', 'd']);
        calls[2].end('c done');
        calls[3].end('d done');
        expect(await Promise.all(answers)).toEqual(['a done', 'b done', 'c done', 'd done']);
        expect(queue.size).toBe(0);
    });

    it('gives a failed call its failure alone, and frees its place', async () => {
        const started = [];
        const queue = new CallQueue({ callsAtOnce: 1 });
        const failing = heldCall('failing', started);
        const next = heldCall('next', started);
        const failed = queue.run(failing.run);
        const answered = queue.run(next.run);
        failing.fail(new Error('the provider is down'));
        await expect(failed).rejects.toThrow('the provider is down');
        await settle();
        expect(started).toEqual(['failing', 'next']);
        next.end('ok');
        expect(await answered).toBe('ok');
    });

    it('reads its limit each time a call may start, so a raised limit lets more start as calls end', async () => {
        const started = [];
        const limits = { callsAtOnce: 1 };
        const queue = new CallQueue({ limitsOf: () => limits });
        const calls = ['a', 'b', 'c'].map(name => heldCall(name, started));
        calls.forEach(call => void queue.run(call.run));
        await settle();
        expect(started).toEqual(['a']);

        limits.callsAtOnce = 3;
        calls[0].end();
        await settle();
        expect(started).toEqual(['a', 'b', 'c']);
        calls.forEach(call => call.end());
    });
});

describe('calls per window', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('makes a call past the limit wait for the oldest call to leave the window, then starts it at once', async () => {
        const onWindowFull = vi.fn();
        const queue = new CallQueue({ limitsOf: () => ({ callsPerWindow: 1, windowSeconds: 60 }), onWindowFull });
        await queue.run(async () => 'first');
        const second = vi.fn(async () => 'second');
        const answer = queue.run(second);

        expect(onWindowFull).toHaveBeenCalledWith(60000, 1);
        await vi.advanceTimersByTimeAsync(59999);
        expect(second).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        await expect(answer).resolves.toBe('second');
    });

    it('never passes over a call that waits, however many calls come after it as the window frees', async () => {
        const started = [];
        const queue = new CallQueue({ limitsOf: () => ({ callsPerWindow: 2, windowSeconds: 60 }) });
        await Promise.all(['a', 'b'].map(name => queue.run(async () => started.push(name))));
        // A reply's call waits behind a full window; background calls keep coming, one a second.
        const reply = queue.run(async () => started.push('reply'));
        for (let second = 1; second <= 70; second++) {
            void queue.run(async () => started.push(`background ${second}`));
            await vi.advanceTimersByTimeAsync(1000);
        }
        await reply;
        expect(started.slice(0, 4)).toEqual(['a', 'b', 'reply', 'background 1']);
    });

    it('lets no call start past a limit lowered below the calls in the window until enough of them leave it', async () => {
        const limits = { callsPerWindow: 3, windowSeconds: 60 };
        const queue = new CallQueue({ limitsOf: () => limits });
        await queue.run(async () => 'a');
        await vi.advanceTimersByTimeAsync(10000);
        await queue.run(async () => 'b');
        await vi.advanceTimersByTimeAsync(10000);
        await queue.run(async () => 'c');
        limits.callsPerWindow = 1;
        const next = vi.fn(async () => 'next');
        const answer = queue.run(next);

        // a leaves the window at 60 s, b at 70 s and c at 80 s: only then does it hold fewer than 1 call.
        await vi.advanceTimersByTimeAsync(49999);
        expect(next).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(next).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(10000);
        await expect(answer).resolves.toBe('next');
    });
});

describe('urgent calls', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    /** Calls that are not urgent, sent until the queue lets no more start: how many started. */
    async function fillWithOtherCalls(queue, count) {
        const started = [];
        for (let call = 0; call < count; call++) void queue.run(async () => started.push(call));
        await vi.advanceTimersByTimeAsync(0);
        return started.length;
    }

    it('go ahead of the calls waiting that are not urgent, in the order they came', async () => {
        vi.useRealTimers();
        const started = [];
        const queue = new CallQueue({ callsAtOnce: 1 });
        const running = heldCall('running', started);
        const calls = { background: heldCall('background', started), first: heldCall('first urgent', started), second: heldCall('second urgent', started) };
        void queue.run(running.run);
        void queue.run(calls.background.run);
        void queue.run(calls.first.run, { isUrgent: true });
        void queue.run(calls.second.run, { isUrgent: true });

        for (const held of [running, calls.first, calls.second]) {
            held.end();
            await settle();
        }
        expect(started).toEqual(['running', 'first urgent', 'second urgent', 'background']);
        calls.background.end();
    });

    it('find the places of the window the other calls leave free, while those calls wait', async () => {
        const queue = new CallQueue({ limitsOf: () => ({ callsPerWindow: 20, windowSeconds: 60, callsKeptForUrgent: 4 }) });
        expect(await fillWithOtherCalls(queue, 30)).toBe(16);

        const urgent = [];
        for (let call = 0; call < 4; call++) void queue.run(async () => urgent.push(call), { isUrgent: true });
        await vi.advanceTimersByTimeAsync(0);
        expect(urgent).toEqual([0, 1, 2, 3]);
        expect(queue.size).toBe(14);
    });

    it('take the first place a full window frees, before the other calls waiting', async () => {
        const queue = new CallQueue({ limitsOf: () => ({ callsPerWindow: 4, windowSeconds: 60, callsKeptForUrgent: 2 }) });
        expect(await fillWithOtherCalls(queue, 6)).toBe(2);
        await Promise.all([queue.run(async () => 'a', { isUrgent: true }), queue.run(async () => 'b', { isUrgent: true })]);
        const late = vi.fn(async () => 'late');
        const answer = queue.run(late, { isUrgent: true });

        await vi.advanceTimersByTimeAsync(59999);
        expect(late).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        await expect(answer).resolves.toBe('late');
    });

    it('never keep more than half the window from the other calls', async () => {
        const queue = new CallQueue({ limitsOf: () => ({ callsPerWindow: 5, windowSeconds: 60, callsKeptForUrgent: 4 }) });
        expect(await fillWithOtherCalls(queue, 10)).toBe(3);
    });

    it('wake the queue sooner when one comes while the other calls wait for the window', async () => {
        const queue = new CallQueue({ limitsOf: () => ({ callsPerWindow: 4, windowSeconds: 60, callsKeptForUrgent: 2 }) });
        await fillWithOtherCalls(queue, 2);
        await vi.advanceTimersByTimeAsync(30000);
        await queue.run(async () => 'urgent at 30 s', { isUrgent: true });
        await queue.run(async () => 'urgent at 30 s', { isUrgent: true });
        // Two calls of the window leave it at 60 s and two at 90 s: an urgent call may take a place at 60 s, the others
        // only once the window is under 2 calls, at 90 s.
        const other = vi.fn(async () => 'other');
        const otherAnswer = queue.run(other);
        await vi.advanceTimersByTimeAsync(10000);
        const urgent = vi.fn(async () => 'urgent');
        const urgentAnswer = queue.run(urgent, { isUrgent: true });

        await vi.advanceTimersByTimeAsync(20000);
        await expect(urgentAnswer).resolves.toBe('urgent');
        expect(other).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(30000);
        await expect(otherAnswer).resolves.toBe('other');
    });
});

describe('a stop', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('ends a call\'s wait at once with a StoppedWaitingError, runs nothing, and leaves it no place in the window', async () => {
        const queue = new CallQueue({ limitsOf: () => ({ callsPerWindow: 1, windowSeconds: 60 }) });
        await queue.run(async () => 'first');
        const stop = new AbortController();
        const stopped = vi.fn(async () => 'stopped');
        const waiting = queue.run(stopped, { signal: stop.signal });
        const outcome = expect(waiting).rejects.toMatchObject({ name: 'AbortError', cause: 'user-stop' });
        await vi.advanceTimersByTimeAsync(1000);
        stop.abort('user-stop');
        await outcome;
        await expect(waiting).rejects.toBeInstanceOf(StoppedWaitingError);
        expect(stopped).not.toHaveBeenCalled();
        expect(queue.size).toBe(0);

        const third = vi.fn(async () => 'third');
        const answer = queue.run(third);
        await vi.advanceTimersByTimeAsync(59000);
        await expect(answer).resolves.toBe('third');
    });

    // A job's retry or next call after its Stop: refused where it would wait, so no job checks its stop itself.
    it('sends nothing for a call whose signal aborted before it came, refusing it with a StoppedWaitingError', async () => {
        const queue = new CallQueue();
        const call = vi.fn();
        const refused = queue.run(call, { signal: AbortSignal.abort('user-stop') });
        await expect(refused).rejects.toBeInstanceOf(StoppedWaitingError);
        await expect(refused).rejects.toMatchObject({ name: 'AbortError', cause: 'user-stop' });
        expect(call).not.toHaveBeenCalled();
    });

    it("hands back a started call's own failure as it is, never as a StoppedWaitingError, its signal aborted or not", async () => {
        vi.useRealTimers();
        const queue = new CallQueue();
        const stop = new AbortController();
        const failure = new Error('upstream timeout');
        const answer = queue.run(async () => {
            stop.abort();
            throw failure;
        }, { signal: stop.signal });
        await expect(answer).rejects.toBe(failure);
    });

    it('leaves a call that started running', async () => {
        vi.useRealTimers();
        const started = [];
        const queue = new CallQueue();
        const stop = new AbortController();
        const call = heldCall('running', started);
        const answer = queue.run(call.run, { signal: stop.signal });
        stop.abort();
        call.end('finished');
        expect(await answer).toBe('finished');
    });

    it('lets the call behind a stopped one start, when only the stopped one held it back', async () => {
        vi.useRealTimers();
        const started = [];
        const queue = new CallQueue();
        const field = heldCall('field', started);
        const edit = heldCall('edit', started);
        const later = heldCall('later field', started);
        void queue.run(field.run);
        const stop = new AbortController();
        const editAnswer = queue.run(edit.run, { signal: stop.signal, isAlone: true });
        void queue.run(later.run);
        await settle();
        expect(started).toEqual(['field']);

        stop.abort();
        await expect(editAnswer).rejects.toMatchObject({ name: 'AbortError' });
        await settle();
        expect(started).toEqual(['field', 'later field']);
        field.end();
        later.end();
    });
});

describe('a call that runs alone', () => {
    it('waits for the calls running, and the calls after it wait for it', async () => {
        const started = [];
        const queue = new CallQueue();
        const first = heldCall('first', started);
        const alone = heldCall('alone', started);
        const after = heldCall('after', started);
        void queue.run(first.run);
        const aloneAnswer = queue.run(alone.run, { isAlone: true });
        void queue.run(after.run);
        await settle();
        expect(started).toEqual(['first']);

        first.end();
        await settle();
        expect(started).toEqual(['first', 'alone']);
        alone.end('alone done');
        expect(await aloneAnswer).toBe('alone done');
        await settle();
        expect(started).toEqual(['first', 'alone', 'after']);
        after.end();
    });
});

describe('the start of the call a call\'s end lets start', () => {
    it('comes before the next task, after the ended call\'s caller hears', async () => {
        const order = [];
        const queue = new CallQueue({ callsAtOnce: 1 });
        const first = queue.run(async () => 'first').then(() => order.push('first heard'));
        void queue.run(async () => order.push('second started'));
        await first;
        await settle();
        expect(order).toEqual(['first heard', 'second started']);
    });

    it('waits a task, on a queue that asks for one, so the ended call\'s caller acts on its answer first', async () => {
        const order = [];
        const queue = new CallQueue({ callsAtOnce: 1, shouldWaitATaskBetweenCalls: true });
        const race = new AbortController();
        const first = heldCall('first', []);
        void queue.run(first.run);
        const copy = vi.fn(async () => 'copy sent');
        const copyAnswer = queue.run(copy, { signal: race.signal });
        // The caller of the first call ends its race a few microtasks after the answer, as callWithHedge does.
        first.ended.then(() => Promise.resolve()).then(() => Promise.resolve()).then(() => {
            order.push('race ended');
            race.abort();
        });
        first.end();
        await expect(copyAnswer).rejects.toMatchObject({ name: 'AbortError' });
        await settle();
        expect(order).toEqual(['race ended']);
        expect(copy).not.toHaveBeenCalled();
    });
});
