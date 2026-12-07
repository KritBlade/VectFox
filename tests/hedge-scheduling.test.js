/**
 * Unit tests for callWithHedge — the embedding/insert retry race in
 * src/features/vector-backend/vector-api.js.
 *
 * The hedge targets attempts that HANG (connection-level routing stalls on
 * multi-upstream providers), so it fires duplicates on a fixed clock. A fast
 * FAILURE is different: on the clock alone, an insert that 500'd after 0.7s would
 * leave the batch idle for 14.3s waiting for its t=15s slot, while the log called an
 * attempt that had already died "primary still slow".
 *
 * These tests pin both behaviours at once — the schedule still governs slowness,
 * failures short-circuit it — plus the invariants that keeps: no slot fires twice,
 * and the attempt count stays at maxHedges + 1. They also pin what reaches the
 * caller's retries, which wait between attempts: a rate limit at once, attempts that
 * all failed within the first slot as the last error, and hedge-fatal only from a race
 * that ran past it. And the end of the race aborts the signal every attempt was given, so
 * an attempt that did not win stops instead of writing after the caller moved on.
 *
 * Isolation: vector-api.js reaches ST modules that don't resolve under
 * vitest, so the whole import graph is stubbed. callWithHedge touches none of it.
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
const { warnSpy } = vi.hoisted(() => ({ warnSpy: vi.fn() }));
vi.mock('../src/sillytavern/log.js', () => ({
    log: new Proxy({}, { get: (_target, level) => (level === 'warn' ? warnSpy : () => {}) }),
}));

const { callWithHedge } = await import('../src/features/vector-backend/vector-api.js');

const THRESHOLD = 15000;
const MAX_HEDGES = 3;
const ctx = { debugOn: false, batchIdx: 1, totalBatches: 1, provider: 'openrouter' };

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** Resolve/reject on demand so a test controls exactly when each attempt settles. Keeps the signal each attempt got. */
function deferredQueue() {
    const calls = [];
    const fn = (raceSignal) => {
        let resolveIt, rejectIt;
        const promise = new Promise((res, rej) => { resolveIt = res; rejectIt = rej; });
        calls.push({ resolveIt, rejectIt, raceSignal });
        return promise;
    };
    return { fn, calls };
}

describe('callWithHedge — the slow path it was built for', () => {
    it('does not fire a hedge when the primary answers', async () => {
        const { fn, calls } = deferredQueue();
        const race = callWithHedge(fn, THRESHOLD, MAX_HEDGES, ctx);
        expect(calls).toHaveLength(1);
        calls[0].resolveIt('stored');
        await expect(race).resolves.toBe('stored');

        await vi.advanceTimersByTimeAsync(THRESHOLD * (MAX_HEDGES + 1));
        expect(calls).toHaveLength(1); // timers must be dead after settling
    });

    it('still fires on the clock when an attempt hangs rather than failing', async () => {
        const { fn, calls } = deferredQueue();
        const race = callWithHedge(fn, THRESHOLD, MAX_HEDGES, ctx);

        await vi.advanceTimersByTimeAsync(THRESHOLD - 1);
        expect(calls).toHaveLength(1); // nothing failed, so nothing is brought forward
        await vi.advanceTimersByTimeAsync(1);
        expect(calls).toHaveLength(2); // hedge 1 at its slot

        calls[1].resolveIt('stored by hedge');
        await expect(race).resolves.toBe('stored by hedge');
    });
});

describe('callWithHedge — a failure short-circuits the clock', () => {
    it('brings the next hedge forward instead of waiting for its slot', async () => {
        const { fn, calls } = deferredQueue();
        const race = callWithHedge(fn, THRESHOLD, MAX_HEDGES, ctx);

        // Primary dies almost immediately, as the observed 500 did.
        calls[0].rejectIt(new Error('500 Internal Server Error'));
        await vi.advanceTimersByTimeAsync(0);

        expect(calls).toHaveLength(2); // hedge 1 already in flight, 15s early

        calls[1].resolveIt('stored');
        await expect(race).resolves.toBe('stored');
    });

    it('does not let the clock re-fire a slot that failure already used', async () => {
        const { fn, calls } = deferredQueue();
        const race = callWithHedge(fn, THRESHOLD, MAX_HEDGES, ctx);

        calls[0].rejectIt(new Error('boom'));
        await vi.advanceTimersByTimeAsync(0);
        expect(calls).toHaveLength(2);

        // t=15s arrives — hedge 1's original slot. It must be a no-op.
        await vi.advanceTimersByTimeAsync(THRESHOLD);
        expect(calls).toHaveLength(2);

        calls[1].resolveIt('stored');
        await expect(race).resolves.toBe('stored');
    });

    it('never exceeds maxHedges + 1 attempts even when every one fails instantly', async () => {
        const { fn, calls } = deferredQueue();
        const race = callWithHedge(fn, THRESHOLD, MAX_HEDGES, ctx);
        race.catch(() => {}); // handled below

        for (let i = 0; i < MAX_HEDGES + 1; i++) {
            calls[i].rejectIt(new Error(`fail ${i}`));
            await vi.advanceTimersByTimeAsync(0);
        }
        expect(calls).toHaveLength(MAX_HEDGES + 1);

        await vi.advanceTimersByTimeAsync(THRESHOLD * (MAX_HEDGES + 2));
        expect(calls).toHaveLength(MAX_HEDGES + 1);
    });

    // With nothing left in flight, the cutoff at 60s could only add dead time.
    it('reports hedge-fatal as soon as the last attempt fails past the first slot, not at the cutoff', async () => {
        const { fn, calls } = deferredQueue();
        const race = callWithHedge(fn, THRESHOLD, MAX_HEDGES, ctx);
        const outcome = race.then(() => 'resolved', (e) => e);

        // The primary hangs until hedge 1 fires on the clock; then every attempt fails.
        await vi.advanceTimersByTimeAsync(THRESHOLD);
        for (let i = 0; i < MAX_HEDGES + 1; i++) {
            calls[i].rejectIt(new Error(`fail ${i}`));
            await vi.advanceTimersByTimeAsync(0);
        }

        // No timer advance to the cutoff — the rejection must already be there.
        const err = await outcome;
        expect(err).toBeInstanceOf(Error);
        expect(err.name).toBe('HedgeFatalError');
        expect(err.isHedgeFatal).toBe(true);
        expect(err.message).toMatch(/fail 3/); // carries the last error
    });

    it('says how long the attempts took, not the longest they could have', async () => {
        const { fn, calls } = deferredQueue();
        const race = callWithHedge(fn, THRESHOLD, MAX_HEDGES, ctx);
        const outcome = race.then(() => 'resolved', (e) => e);

        await vi.advanceTimersByTimeAsync(THRESHOLD);
        for (let i = 0; i < MAX_HEDGES + 1; i++) {
            await vi.advanceTimersByTimeAsync(500);
            calls[i].rejectIt(new Error(`fail ${i}`));
            await vi.advanceTimersByTimeAsync(0);
        }

        expect((await outcome).message).toBe('Hedge fatal: 4 attempts via openrouter failed in 17.0s — last error: Error: fail 3');
    });

    it('ends with the last error, not hedge-fatal, when every attempt fails within the first slot', async () => {
        const { fn, calls } = deferredQueue();
        const race = callWithHedge(fn, THRESHOLD, MAX_HEDGES, ctx);
        const outcome = race.then(() => 'resolved', (e) => e);

        for (let i = 0; i < MAX_HEDGES + 1; i++) {
            await vi.advanceTimersByTimeAsync(500);
            calls[i].rejectIt(new Error(`500 Internal Server Error - Unexpected end of JSON input (${i})`));
            await vi.advanceTimersByTimeAsync(0);
        }

        const err = await outcome;
        expect(err.message).toBe('500 Internal Server Error - Unexpected end of JSON input (3)');
        expect(err.isHedgeFatal).toBeUndefined();
    });

    // A late failure must not cancel a hedge that is still running and may yet win.
    it('keeps waiting when attempts are still in flight after a failure', async () => {
        const { fn, calls } = deferredQueue();
        const race = callWithHedge(fn, THRESHOLD, MAX_HEDGES, ctx);

        calls[0].rejectIt(new Error('primary died'));
        await vi.advanceTimersByTimeAsync(0);
        expect(calls).toHaveLength(2);

        // Hedge 1 is still running; hedge 2 arrives on its own slot and wins.
        await vi.advanceTimersByTimeAsync(THRESHOLD * 2);
        expect(calls.length).toBeGreaterThanOrEqual(3);
        calls[2].resolveIt('late win');
        await expect(race).resolves.toBe('late win');
    });
});

describe('callWithHedge — the WON warning says why a hedge was needed', () => {
    beforeEach(() => warnSpy.mockClear());

    it('names the failed attempt and its error, so a bare HTTP 500 is not the only clue', async () => {
        const { fn, calls } = deferredQueue();
        const race = callWithHedge(fn, THRESHOLD, MAX_HEDGES, ctx);

        calls[0].rejectIt(new Error('[Qdrant] Failed to insert 14 vectors: 500 Internal Server Error - {"error":"API request failed"}'));
        await vi.advanceTimersByTimeAsync(0);
        calls[1].resolveIt('stored');
        await race;

        expect(warnSpy).toHaveBeenCalledTimes(1); // debugOn is off: the WON line is the only warning
        expect(warnSpy.mock.calls[0][0]).toMatch(
            /hedge 1\/3 WON .*\(primary FAILED after [\d.]+s — Error: \[Qdrant\] Failed to insert 14 vectors: 500 Internal Server Error/,
        );
    });

    it('says the previous attempt was still running when the hedge fired on the clock', async () => {
        const { fn, calls } = deferredQueue();
        const race = callWithHedge(fn, THRESHOLD, MAX_HEDGES, ctx);

        await vi.advanceTimersByTimeAsync(THRESHOLD);
        calls[1].resolveIt('stored by hedge');
        await race;

        expect(warnSpy.mock.calls[0][0]).toMatch(/hedge 1\/3 WON .*\(previous attempt still running at t=15s\)/);
    });
});

describe('callWithHedge — a configuration error', () => {
    // A collection made with another CJK tokenizer refused the same insert four times in 2.4s.
    it('ends the race at once with that error, as a fresh connection cannot change it', async () => {
        const { fn, calls } = deferredQueue();
        const race = callWithHedge(fn, THRESHOLD, MAX_HEDGES, ctx);
        const outcome = race.then(() => 'resolved', (e) => e);

        const configError = Object.assign(new Error('Keyword search: this collection was made with another CJK tokenizer'), { code: 'invalid_model_config' });
        calls[0].rejectIt(configError);
        await vi.advanceTimersByTimeAsync(0);

        expect(await outcome).toBe(configError);
        await vi.advanceTimersByTimeAsync(THRESHOLD * (MAX_HEDGES + 1));
        expect(calls).toHaveLength(1);
    });
});

describe('callWithHedge — a rate limit', () => {
    // Similharity carries the embedding provider's 429 inside a 500.
    it('ends the race at once with that error, as an attempt fired now meets the same limit', async () => {
        const { fn, calls } = deferredQueue();
        const race = callWithHedge(fn, THRESHOLD, MAX_HEDGES, ctx);
        const outcome = race.then(() => 'resolved', (e) => e);

        const rateLimit = new Error('[Qdrant] Failed to insert 2 vectors into c: 500 Internal Server Error - {"error":"Custom embedding: 429 Too Many Requests (the server is busy or hit a rate limit)"}');
        calls[0].rejectIt(rateLimit);
        await vi.advanceTimersByTimeAsync(0);

        expect(await outcome).toBe(rateLimit);
        await vi.advanceTimersByTimeAsync(THRESHOLD * (MAX_HEDGES + 1));
        expect(calls).toHaveLength(1);
    });
});

// An attempt that did not win must not write after the caller has moved on, or it can bring back a point the caller
// deleted meanwhile (GitHub issue #25). Each attempt's signal tells it the race is over.
describe('callWithHedge — the end of the race aborts every attempt\'s signal', () => {
    it('aborts the signal of the attempt still running once another wins, before the caller hears, and not sooner', async () => {
        const { fn, calls } = deferredQueue();
        const race = callWithHedge(fn, THRESHOLD, MAX_HEDGES, ctx);
        const signalSeenByCaller = race.then(() => calls[0].raceSignal.aborted);

        await vi.advanceTimersByTimeAsync(THRESHOLD);
        expect(calls).toHaveLength(2);
        expect(calls.map(call => call.raceSignal.aborted)).toEqual([false, false]);

        calls[1].resolveIt('stored by hedge');
        expect(await signalSeenByCaller).toBe(true);
        expect(calls[1].raceSignal.aborted).toBe(true);
    });

    it('aborts it when the race fails as well', async () => {
        const { fn, calls } = deferredQueue();
        const outcome = callWithHedge(fn, THRESHOLD, MAX_HEDGES, ctx).then(() => 'resolved', (e) => e);

        calls[0].rejectIt(new Error('500 Internal Server Error - 429 Too Many Requests'));
        await vi.advanceTimersByTimeAsync(0);

        expect(await outcome).toBeInstanceOf(Error);
        expect(calls[0].raceSignal.aborted).toBe(true);
    });

    // Standard sends a collection's inserts one at a time, so a hedge copy waits behind the primary it copies.
    it('leaves unsent the hedge copy waiting behind the primary that won, on Standard', async () => {
        const { StandardBackend } = await import('../src/features/vector-backend/standard.js');
        const backend = new StandardBackend();
        backend.pluginAvailable = true;
        const answers = [];
        const fetchMock = vi.fn(() => new Promise(resolve => answers.push(() => resolve({ ok: true, json: async () => ({}) }))));
        vi.stubGlobal('fetch', fetchMock);
        const item = { hash: 4021, text: 'The harbor gate stood open.', index: 0 };
        const insertCall = raceSignal => backend.insertVectorItems('harbor-collection', [item], { embedding_provider: 'openrouter' }, raceSignal);

        try {
            const race = callWithHedge(insertCall, THRESHOLD, MAX_HEDGES, ctx);
            await vi.advanceTimersByTimeAsync(THRESHOLD);
            expect(fetchMock).toHaveBeenCalledTimes(1); // hedge 1 fired, and waits behind the primary

            answers[0]();
            await race;
            await vi.advanceTimersByTimeAsync(THRESHOLD * (MAX_HEDGES + 1));
            expect(fetchMock).toHaveBeenCalledTimes(1);
        } finally {
            vi.unstubAllGlobals();
        }
    });
});

describe('callWithHedge — user abort', () => {
    it('settles immediately and fires no further attempts', async () => {
        const { fn, calls } = deferredQueue();
        const race = callWithHedge(fn, THRESHOLD, MAX_HEDGES, ctx);
        const outcome = race.then(() => 'resolved', (e) => e);

        const abort = new Error('aborted');
        abort.name = 'AbortError';
        calls[0].rejectIt(abort);
        await vi.advanceTimersByTimeAsync(0);

        expect(await outcome).toBe(abort);
        await vi.advanceTimersByTimeAsync(THRESHOLD * (MAX_HEDGES + 1));
        expect(calls).toHaveLength(1); // no early hedge, no scheduled hedge
    });
});
