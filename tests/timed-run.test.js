/**
 * The timed run (src/shared/timed-run.js), which every read of a reply runs in: its steps, its cancel signal, what a
 * step's failure does, the message of a run that ended, and runWithinTimeLimit, the contract every read of a reply
 * keeps:
 *   1. limited    — a hung provider can never freeze a generation
 *   2. non-fatal  — a failed read gives nothing, and never breaks the turn
 *   3. surfaced   — the user is TOLD, naming the step that was slow or failed, rather than silently losing memory
 *   4. not late   — a read that settles after its run ended finds the run ended, so it publishes nothing
 *   5. cancelled  — the requests of a run that ended are cancelled, and nothing behind a failed step starts
 *
 * Rule 3 is why the run keeps its steps: "timed out" alone names nothing the user can change, and the old fixed guess,
 * the embedding provider, was wrong whenever another step was the slow one (GitHub issue #28, part 3).
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../src/sillytavern/log.js', () => ({
    log: { error: vi.fn(), warn: vi.fn(), verbose: vi.fn(), trace: vi.fn(), lifecycle: vi.fn(), enabled: () => false },
}));
vi.mock('../src/shared/model-config-notifier.js', () => ({
    isInvalidModelConfigError: error => error?.code === 'invalid_model_config',
    notifyRetrievalFailure: vi.fn(),
}));

import { ON_STEP_FAILURE, RunEndedError, STEP_KINDS, describeRunEnd, describeRunSteps, runWithinTimeLimit, settleWithinRun, startTimedRun } from '../src/shared/timed-run.js';
import { notifyRetrievalFailure } from '../src/shared/model-config-notifier.js';
import { log } from '../src/sillytavern/log.js';

const EMBEDDING = { kind: STEP_KINDS.embedding, label: 'embedding the search text', detail: 'openrouter (qwen/qwen3-embedding-8b)' };
const SEARCH = { kind: STEP_KINDS.databaseSearch, label: 'searching the chat\'s events', detail: 'Qdrant' };
const LISTING = { kind: STEP_KINDS.databaseListing, label: 'listing the chat\'s events', detail: 'Qdrant' };
const INSERT = { kind: STEP_KINDS.databaseWrite, label: 'storing the events of messages 41 to 44', detail: 'Qdrant', shouldFinishAfterRunEnd: true };
const PLANNER = {
    kind: STEP_KINDS.modelCall,
    label: 'Agent Mode\'s planner',
    detail: 'openrouter (deepseek/deepseek-v4-flash)',
    advice: { whenSlow: 'Pick a faster planner model, or raise Planner timeout (Advanced view), on the AgentMode page.', whenFailed: 'Test connection on the AgentMode page tests it.' },
};
const OPTIONS = { name: 'EventBase search', contextLabel: 'EventBase', sourceName: 'event memory', timeLimitMs: 15000 };

/** Work that answers only its signal: it rejects with the signal's reason once the signal fires. */
const untilCancelled = signal => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
const never = () => new Promise(() => {});
const after = (ms, value) => new Promise(resolve => setTimeout(() => resolve(value), ms));

beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
});

afterEach(() => {
    vi.useRealTimers();
});

describe('a timed run', () => {
    it('fires its signal when its time limit passes, and ends then', async () => {
        const run = startTimedRun({ name: 'EventBase search', timeLimitMs: 15000 });

        await vi.advanceTimersByTimeAsync(14999);
        expect(run.isCurrent()).toBe(true);
        await vi.advanceTimersByTimeAsync(1);

        expect(run.signal.aborted).toBe(true);
        expect(run.signal.reason).toBeInstanceOf(RunEndedError);
        expect(run.endReason()).toMatchObject({ kind: 'time-limit', elapsedMs: 15000 });
        expect(run.isCurrent()).toBe(false);
    });

    it('clears its timer however it ends', async () => {
        const ended = startTimedRun({ name: 'EventBase search', timeLimitMs: 15000 });
        ended.end();
        const failed = startTimedRun({ name: 'EventBase search', timeLimitMs: 15000 });
        await failed.step({ ...SEARCH, onFailure: ON_STEP_FAILURE.endRun }, async () => { throw new Error('Qdrant answered 500'); }).catch(() => {});
        const timedOut = startTimedRun({ name: 'EventBase search', timeLimitMs: 15000 });
        await vi.advanceTimersByTimeAsync(15000);

        expect([ended, failed, timedOut].map(run => run.endReason().kind)).toEqual(['ended', 'step-failed', 'time-limit']);
        expect(vi.getTimerCount()).toBe(0);
    });

    it('has no time limit with none given', async () => {
        const run = startTimedRun({ name: 'EventBase search', timeLimitMs: null });

        await vi.advanceTimersByTimeAsync(10 * 60 * 1000);

        expect(run.isCurrent()).toBe(true);
        expect(run.timeLimitMs).toBeNull();
        expect(vi.getTimerCount()).toBe(0);
    });
});

describe('a step of a run', () => {
    it('is listed with its start time while it runs, and leaves the list when it ends', async () => {
        const run = startTimedRun({ name: 'EventBase search', timeLimitMs: 15000 });
        const startedAt = Date.now();
        const embedding = run.step({ ...EMBEDDING, onFailure: ON_STEP_FAILURE.endRun }, () => after(2000, [0.1, 0.2]));
        const search = run.step({ ...SEARCH, onFailure: ON_STEP_FAILURE.endRun }, () => after(3000, ['hit']));

        await vi.advanceTimersByTimeAsync(1000);
        expect(run.runningSteps()).toEqual([
            { ...EMBEDDING, advice: null, timeLimitMs: null, shouldFinishAfterRunEnd: false, startedAt, elapsedMs: 1000 },
            { ...SEARCH, advice: null, timeLimitMs: null, shouldFinishAfterRunEnd: false, startedAt, elapsedMs: 1000 },
        ]);
        await vi.advanceTimersByTimeAsync(1000);
        expect(await embedding).toEqual([0.1, 0.2]);
        expect(run.runningSteps().map(step => step.label)).toEqual([SEARCH.label]);
        await vi.advanceTimersByTimeAsync(1000);

        expect(await search).toEqual(['hit']);
        expect(run.runningSteps()).toEqual([]);
        expect(run.finishedSteps().map(step => [step.label, step.elapsedMs, step.outcome])).toEqual([
            [EMBEDDING.label, 2000, 'ok'],
            [SEARCH.label, 3000, 'ok'],
        ]);
    });

    it('hands its work a signal the run\'s end fires', async () => {
        const run = startTimedRun({ name: 'EventBase search', timeLimitMs: 15000 });
        let stepSignal;
        const step = run.step({ ...EMBEDDING, onFailure: ON_STEP_FAILURE.endRun }, signal => { stepSignal = signal; return untilCancelled(signal); });

        run.end();

        await expect(step).rejects.toBeInstanceOf(RunEndedError);
        expect(stepSignal.aborted).toBe(true);
        expect(run.finishedSteps().map(entry => entry.outcome)).toEqual(['cancelled']);
    });

    it('never starts once its run has ended: it is skipped, and its work is not called', async () => {
        const run = startTimedRun({ name: 'EventBase search', timeLimitMs: 15000 });
        run.end();
        const work = vi.fn();

        await expect(run.step({ ...SEARCH, onFailure: ON_STEP_FAILURE.continueRun }, work)).rejects.toBeInstanceOf(RunEndedError);

        expect(work).not.toHaveBeenCalled();
        expect(run.finishedSteps()).toEqual([expect.objectContaining({ label: SEARCH.label, outcome: 'skipped', elapsedMs: 0 })]);
    });

    it('gives nothing when it answers after its run ended, so the chain behind it stops', async () => {
        const run = startTimedRun({ name: 'EventBase search', timeLimitMs: 1000 });
        const step = run.step({ ...SEARCH, onFailure: ON_STEP_FAILURE.continueRun }, () => after(5000, ['a late hit']));
        const rejected = expect(step).rejects.toBeInstanceOf(RunEndedError);

        await vi.advanceTimersByTimeAsync(5000);

        await rejected;
        expect(run.finishedSteps().map(entry => entry.outcome)).toEqual(['cancelled']);
    });

    it('may finish what it sent past its run\'s end: the run ends, the step still gives nothing, and the console lists it left to finish', async () => {
        const run = startTimedRun({ name: 'Auto-sync', timeLimitMs: 15000 });
        let isStored = false;
        const insert = run.step({ ...INSERT, onFailure: ON_STEP_FAILURE.endRun }, () => after(18000, 'stored').then(value => { isStored = true; return value; }))
            .catch(error => error);
        const extraction = run.step({ ...PLANNER, label: 'the extraction call for messages 45 to 48', onFailure: ON_STEP_FAILURE.endRun }, untilCancelled)
            .catch(error => error);

        await vi.advanceTimersByTimeAsync(15000);
        expect(run.isCurrent()).toBe(false);
        expect(await extraction).toBeInstanceOf(RunEndedError);
        expect(describeRunSteps(run)).toBe('storing the events of messages 41 to 44 on Qdrant: 15.0 s, left to finish; '
            + 'the extraction call for messages 45 to 48 on openrouter (deepseek/deepseek-v4-flash): 15.0 s, cancelled');

        await vi.advanceTimersByTimeAsync(3000);
        expect(isStored).toBe(true);
        expect(await insert).toBeInstanceOf(RunEndedError);
        expect(describeRunSteps(run)).toBe('storing the events of messages 41 to 44 on Qdrant: 15.0 s, left to finish; '
            + 'the extraction call for messages 45 to 48 on openrouter (deepseek/deepseek-v4-flash): 15.0 s, cancelled');
    });

    it('needs onFailure and one of the step kinds', async () => {
        const run = startTimedRun({ name: 'EventBase search', timeLimitMs: null });

        await expect(run.step({ ...SEARCH }, async () => [])).rejects.toThrow(TypeError);
        await expect(run.step({ ...SEARCH, onFailure: 'retry' }, async () => [])).rejects.toThrow(/needs onFailure/);
        await expect(run.step({ ...SEARCH, kind: 'reranking', onFailure: ON_STEP_FAILURE.endRun }, async () => [])).rejects.toThrow(/kind is one of/);
        expect(run.isCurrent()).toBe(true);
    });

    it('needs its own advice when it is a model call, whose model and timeout its feature\'s pages set', async () => {
        const run = startTimedRun({ name: 'EventBase search', timeLimitMs: null });
        const work = vi.fn(async () => ({ queries: [] }));

        await expect(run.step({ ...PLANNER, advice: undefined, onFailure: ON_STEP_FAILURE.continueRun }, work)).rejects.toThrow(/needs advice/);
        await expect(run.step({ ...PLANNER, advice: { whenSlow: PLANNER.advice.whenSlow }, onFailure: ON_STEP_FAILURE.continueRun }, work)).rejects.toThrow(/needs advice/);
        expect(work).not.toHaveBeenCalled();
        await expect(run.step({ ...PLANNER, onFailure: ON_STEP_FAILURE.continueRun }, work)).resolves.toEqual({ queries: [] });
    });
});

describe('what a failed step does', () => {
    it('ends the run on end-run: its siblings are cancelled, not failed, and no later step starts', async () => {
        const run = startTimedRun({ name: 'EventBase search', timeLimitMs: 15000 });
        let siblingSignal;
        const sibling = run.step({ ...EMBEDDING, onFailure: ON_STEP_FAILURE.endRun }, signal => { siblingSignal = signal; return untilCancelled(signal); });
        const failure = new Error('Qdrant answered 500');

        await expect(run.step({ ...SEARCH, onFailure: ON_STEP_FAILURE.endRun }, async () => { throw failure; })).rejects.toBe(failure);
        await expect(sibling).rejects.toBeInstanceOf(RunEndedError);
        const later = vi.fn();
        await expect(run.step({ ...LISTING, onFailure: ON_STEP_FAILURE.endRun }, later)).rejects.toBeInstanceOf(RunEndedError);

        expect(siblingSignal.aborted).toBe(true);
        expect(later).not.toHaveBeenCalled();
        expect(run.endReason()).toMatchObject({ kind: 'step-failed', failedStep: { label: SEARCH.label }, error: failure, runningSteps: [expect.objectContaining({ label: EMBEDDING.label })] });
        expect(run.finishedSteps().map(step => [step.label, step.outcome])).toEqual([
            [SEARCH.label, 'failed'], [EMBEDDING.label, 'cancelled'], [LISTING.label, 'skipped'],
        ]);
    });

    it('lets the run go on without the step\'s result on continue, giving its fallback', async () => {
        const run = startTimedRun({ name: 'EventBase search', timeLimitMs: 15000 });

        const result = await run.step({ ...SEARCH, onFailure: ON_STEP_FAILURE.continueRun, fallback: [] }, async () => { throw new Error('Qdrant answered 500'); });

        expect(result).toEqual([]);
        expect(run.isCurrent()).toBe(true);
        expect(run.finishedSteps()).toEqual([expect.objectContaining({ outcome: 'failed', error: new Error('Qdrant answered 500') })]);
        expect(await run.step({ ...LISTING, onFailure: ON_STEP_FAILURE.endRun }, async () => 'listed')).toBe('listed');
    });

    it('asks a function of the error and the step which of the two it is', async () => {
        const run = startTimedRun({ name: 'EventBase search', timeLimitMs: 15000 });
        const onFailure = vi.fn(error => (error.message.includes('another chat') ? ON_STEP_FAILURE.continueRun : ON_STEP_FAILURE.endRun));

        const kept = await run.step({ ...SEARCH, onFailure, fallback: 'nothing' }, async () => { throw new Error('another chat\'s collection is gone'); });
        expect(kept).toBe('nothing');
        expect(run.isCurrent()).toBe(true);
        await expect(run.step({ ...SEARCH, onFailure }, async () => { throw new Error('the chat\'s own collection is gone'); })).rejects.toThrow('own collection');

        expect(onFailure.mock.calls[0][1]).toMatchObject({ kind: SEARCH.kind, label: SEARCH.label, detail: SEARCH.detail });
        expect(run.endReason().kind).toBe('step-failed');
    });

    it('ends the run, and says so in the console, when the function picks no choice', async () => {
        const run = startTimedRun({ name: 'EventBase search', timeLimitMs: 15000 });

        await expect(run.step({ ...SEARCH, onFailure: () => 'retry' }, async () => { throw new Error('boom'); })).rejects.toThrow('boom');

        expect(run.endReason().kind).toBe('step-failed');
        expect(log.error).toHaveBeenCalledWith(expect.stringContaining('chose "retry" for its failure'));
    });

    it('times out alone when its own limit passes, cancelling its request, and does what onFailure says', async () => {
        const run = startTimedRun({ name: 'EventBase search', timeLimitMs: 15000 });
        let stepSignal;
        const step = run.step({ ...SEARCH, timeLimitMs: 4000, onFailure: ON_STEP_FAILURE.continueRun, fallback: [] }, signal => {
            stepSignal = signal;
            return untilCancelled(signal);
        });

        await vi.advanceTimersByTimeAsync(4000);

        expect(await step).toEqual([]);
        expect(stepSignal.aborted).toBe(true);
        expect(run.isCurrent()).toBe(true);
        expect(run.finishedSteps()).toEqual([expect.objectContaining({ outcome: 'timed-out', elapsedMs: 4000, error: expect.objectContaining({ message: 'searching the chat\'s events on Qdrant took longer than its 4.0 s limit' }) })]);
    });
});

describe('the message of a run that ended', () => {
    it('is empty while the run goes on', () => {
        expect(describeRunEnd(startTimedRun({ name: 'EventBase search', timeLimitMs: 15000 }))).toBe('');
    });

    it('names the step still running at the time limit, and what to change for it', async () => {
        const run = startTimedRun({ name: 'EventBase search', timeLimitMs: 15000 });
        run.step({ ...EMBEDDING, onFailure: ON_STEP_FAILURE.endRun }, untilCancelled).catch(() => {});

        await vi.advanceTimersByTimeAsync(15000);

        expect(describeRunEnd(run)).toBe('EventBase search stopped at its 15.0 s limit while embedding the search text on openrouter (qwen/qwen3-embedding-8b) was still running. '
            + 'Pick a faster embedding model, or raise Retrieval timeout (Advanced view) on the Core page.');
    });

    it('names each step running once, and gives the advice of each kind once', async () => {
        const run = startTimedRun({ name: 'EventBase search', timeLimitMs: 15000 });
        for (const step of [EMBEDDING, EMBEDDING, SEARCH, SEARCH]) run.step({ ...step, onFailure: ON_STEP_FAILURE.endRun }, untilCancelled).catch(() => {});

        await vi.advanceTimersByTimeAsync(15000);

        expect(describeRunEnd(run)).toBe('EventBase search stopped at its 15.0 s limit while embedding the search text on openrouter (qwen/qwen3-embedding-8b) '
            + 'and searching the chat\'s events on Qdrant were still running. Pick a faster embedding model, or raise Retrieval timeout (Advanced view) on the Core page. '
            + 'Open Checks under Diagnostics on the Action page times the vector database (Backend Responsiveness).');
    });

    it('says when none of its requests was running, naming the last that finished', async () => {
        const run = startTimedRun({ name: 'EventBase search', timeLimitMs: 15000 });
        await run.step({ ...SEARCH, onFailure: ON_STEP_FAILURE.endRun }, async () => []);
        const firstRun = startTimedRun({ name: 'Summarizer read', timeLimitMs: 15000 });

        await vi.advanceTimersByTimeAsync(15000);

        expect(describeRunEnd(run)).toBe('EventBase search stopped at its 15.0 s limit while none of its requests was running, after searching the chat\'s events on Qdrant finished.');
        expect(describeRunEnd(firstRun)).toBe('Summarizer read stopped at its 15.0 s limit while none of its requests was running, before its first request.');
    });

    it('names the step that failed, its error, and what to check for it', async () => {
        const run = startTimedRun({ name: 'EventBase search', timeLimitMs: 15000 });
        await run.step({ ...EMBEDDING, onFailure: ON_STEP_FAILURE.endRun }, async () => { throw new Error("Query embedding via 'openrouter' failed: 500"); }).catch(() => {});

        expect(describeRunEnd(run)).toBe("EventBase search stopped, as embedding the search text on openrouter (qwen/qwen3-embedding-8b) failed: Query embedding via 'openrouter' failed: 500. "
            + 'Test connection under Embedding on the Core page tests it.');
    });

    it('names the step that ran past its own limit, with the advice for a slow step', async () => {
        const run = startTimedRun({ name: 'EventBase search', timeLimitMs: 15000 });
        run.step({ ...LISTING, timeLimitMs: 4000, onFailure: ON_STEP_FAILURE.endRun }, untilCancelled).catch(() => {});

        await vi.advanceTimersByTimeAsync(4000);

        expect(describeRunEnd(run)).toBe('EventBase search stopped, as listing the chat\'s events on Qdrant took longer than its 4.0 s limit. '
            + 'Open Checks under Diagnostics on the Action page times the vector database (Backend Responsiveness).');
    });

    it('gives a database write the embedding advice when slow, and both tests when it failed', async () => {
        const run = startTimedRun({ name: 'Auto-sync', timeLimitMs: 15000 });
        run.step({ ...INSERT, onFailure: ON_STEP_FAILURE.endRun }, never).catch(() => {});
        await vi.advanceTimersByTimeAsync(15000);
        expect(describeRunEnd(run)).toBe('Auto-sync stopped at its 15.0 s limit while storing the events of messages 41 to 44 on Qdrant was still running. '
            + 'Pick a faster embedding model, or raise Retrieval timeout (Advanced view) on the Core page.');

        const failedRun = startTimedRun({ name: 'Auto-sync', timeLimitMs: 15000 });
        await failedRun.step({ ...INSERT, onFailure: ON_STEP_FAILURE.endRun }, async () => { throw new Error('insert failed after 3 retries'); }).catch(() => {});
        expect(describeRunEnd(failedRun)).toBe('Auto-sync stopped, as storing the events of messages 41 to 44 on Qdrant failed: insert failed after 3 retries. '
            + 'Test connection under Embedding on the Core page tests the embedding, and Open Checks under Diagnostics on the Action page the vector database.');
    });

    it('gives a model call\'s own advice, beside the advice of the other kinds running', async () => {
        const run = startTimedRun({ name: 'EventBase search', timeLimitMs: 15000 });
        for (const step of [PLANNER, EMBEDDING]) run.step({ ...step, onFailure: ON_STEP_FAILURE.continueRun }, untilCancelled).catch(() => {});

        await vi.advanceTimersByTimeAsync(15000);

        expect(describeRunEnd(run)).toBe('EventBase search stopped at its 15.0 s limit while Agent Mode\'s planner on openrouter (deepseek/deepseek-v4-flash) '
            + 'and embedding the search text on openrouter (qwen/qwen3-embedding-8b) were still running. '
            + 'Pick a faster planner model, or raise Planner timeout (Advanced view), on the AgentMode page. Pick a faster embedding model, or raise Retrieval timeout (Advanced view) on the Core page.');

        const failedRun = startTimedRun({ name: 'EventBase search', timeLimitMs: 15000 });
        await failedRun.step({ ...PLANNER, onFailure: ON_STEP_FAILURE.endRun }, async () => { throw new Error('Agent Mode: OpenRouter HTTP 502: Bad Gateway'); }).catch(() => {});
        expect(describeRunEnd(failedRun)).toBe('EventBase search stopped, as Agent Mode\'s planner on openrouter (deepseek/deepseek-v4-flash) failed: '
            + 'Agent Mode: OpenRouter HTTP 502: Bad Gateway. Test connection on the AgentMode page tests it.');
    });
});

describe('runWithinTimeLimit', () => {
    it('gives what the job gave, telling nobody, and ends the run once the job settled', async () => {
        let jobRun;
        const result = await runWithinTimeLimit(async run => { jobRun = run; return ['hit']; }, OPTIONS);

        expect(result).toEqual(['hit']);
        expect(notifyRetrievalFailure).not.toHaveBeenCalled();
        expect(log.error).not.toHaveBeenCalled();
        expect(jobRun.endReason().kind).toBe('ended');
        expect(vi.getTimerCount()).toBe(0);
    });

    it('cancels a step the job left running once the job settled', async () => {
        let leftSignal;
        await runWithinTimeLimit(async run => {
            run.step({ ...SEARCH, onFailure: ON_STEP_FAILURE.continueRun }, signal => { leftSignal = signal; return untilCancelled(signal); }).catch(() => {});
            return 'done';
        }, OPTIONS);

        expect(leftSignal.aborted).toBe(true);
    });

    it('gives nothing at the time limit, and logs and toasts the step still running', async () => {
        const reply = runWithinTimeLimit(run => run.step({ ...EMBEDDING, onFailure: ON_STEP_FAILURE.endRun }, untilCancelled), OPTIONS);

        await vi.advanceTimersByTimeAsync(15000);

        expect(await reply).toBeUndefined();
        expect(notifyRetrievalFailure).toHaveBeenCalledTimes(1);
        const [contextLabel, sourceName, detail] = notifyRetrievalFailure.mock.calls[0];
        expect([contextLabel, sourceName]).toEqual(['EventBase', 'event memory']);
        expect(detail).toContain('EventBase search stopped at its 15.0 s limit while embedding the search text on openrouter (qwen/qwen3-embedding-8b) was still running.');
        expect(log.error).toHaveBeenCalledTimes(1);
        expect(log.error.mock.calls[0][0]).toContain('Steps: embedding the search text on openrouter (qwen/qwen3-embedding-8b): 15.0 s, cancelled.');
    });

    it('stops waiting at the time limit for a job that answers no signal, and drops what it gives later', async () => {
        let settle;
        let jobRun;
        const reply = runWithinTimeLimit(run => {
            jobRun = run;
            return new Promise(resolve => { settle = resolve; });
        }, OPTIONS);

        await vi.advanceTimersByTimeAsync(15000);
        expect(await reply).toBeUndefined();
        settle(['a late hit']);
        await vi.advanceTimersByTimeAsync(0);

        expect(jobRun.isCurrent()).toBe(false);
        expect(notifyRetrievalFailure).toHaveBeenCalledTimes(1);
        expect(log.warn).not.toHaveBeenCalled();
    });

    it('logs a job that fails after its run ended, other than by the run\'s end', async () => {
        let fail;
        const reply = runWithinTimeLimit(() => new Promise((_, reject) => { fail = reject; }), OPTIONS);

        await vi.advanceTimersByTimeAsync(15000);
        await reply;
        fail(new TypeError('events is not iterable'));
        await vi.advanceTimersByTimeAsync(0);

        expect(log.warn).toHaveBeenCalledWith('VectFox EventBase: EventBase search failed after its run ended:', new TypeError('events is not iterable'));
    });

    it('ends at once when a step\'s failure ends the run, naming that step', async () => {
        const reply = runWithinTimeLimit(async run => {
            run.step({ ...EMBEDDING, onFailure: ON_STEP_FAILURE.endRun }, untilCancelled).catch(() => {});
            return run.step({ ...SEARCH, onFailure: ON_STEP_FAILURE.endRun }, async () => { throw new Error('Qdrant answered 500'); });
        }, OPTIONS);

        expect(await reply).toBeUndefined();
        expect(notifyRetrievalFailure.mock.calls[0][2]).toBe('EventBase search stopped, as searching the chat\'s events on Qdrant failed: Qdrant answered 500. '
            + 'Open Checks under Diagnostics on the Action page tests the vector database.');
        expect(log.warn).not.toHaveBeenCalled();
    });

    it('hands the notifier the error of a step that failed on its setup, for the sticky configuration popup', async () => {
        const problem = Object.assign(new Error('Embedding: its connection profile was deleted in SillyTavern.'), { code: 'invalid_model_config' });

        await runWithinTimeLimit(run => run.step({ ...EMBEDDING, onFailure: ON_STEP_FAILURE.endRun }, async () => { throw problem; }), OPTIONS);

        expect(notifyRetrievalFailure).toHaveBeenCalledWith('EventBase', 'event memory', problem);
    });

    it('surfaces a job that throws, as it starts or later, without breaking the turn', async () => {
        await expect(runWithinTimeLimit(() => { throw new Error('ECONNREFUSED'); }, OPTIONS)).resolves.toBeUndefined();
        await expect(runWithinTimeLimit(() => Promise.reject(new Error('ECONNREFUSED')), OPTIONS)).resolves.toBeUndefined();

        expect(notifyRetrievalFailure.mock.calls.map(call => call[2])).toEqual(['EventBase search failed: ECONNREFUSED', 'EventBase search failed: ECONNREFUSED']);
        expect(log.error).toHaveBeenCalledTimes(2);
    });

    it('waits as long as its own time limit, which the caller gives', async () => {
        const reply = runWithinTimeLimit(() => after(20000, 'the planner answered'), { ...OPTIONS, timeLimitMs: 25000 });

        await vi.advanceTimersByTimeAsync(20000);

        expect(await reply).toBe('the planner answered');
        expect(notifyRetrievalFailure).not.toHaveBeenCalled();
    });

    it('gives each job a run of its own, reported under its own label so the notifier says each once', async () => {
        const runs = [];
        const eventBase = runWithinTimeLimit(run => { runs.push(run); return never(); }, OPTIONS);
        const summarizer = runWithinTimeLimit(run => { runs.push(run); return never(); }, { name: 'Summarizer read', contextLabel: 'Summarizer', sourceName: 'recent event summaries', timeLimitMs: 12000 });

        await vi.advanceTimersByTimeAsync(15000);
        await Promise.all([eventBase, summarizer]);

        expect(runs[0]).not.toBe(runs[1]);
        expect(notifyRetrievalFailure.mock.calls.map(call => call[0])).toEqual(['Summarizer', 'EventBase']);
    });
});

describe("settleWithinRun, the wait for a job that tells its own run's end (LoreBase's pick)", () => {
    const PICK = { name: 'LoreBase\'s pick', timeLimitMs: 45000 };

    it('gives what the work gives, and leaves the run to its caller', async () => {
        const run = startTimedRun(PICK);
        expect(await settleWithinRun(run, Promise.resolve('picked'), 'LoreBase')).toBe('picked');
        expect(run.isCurrent()).toBe(true);
        expect(notifyRetrievalFailure).not.toHaveBeenCalled();
    });

    it("throws the run's end when it comes first, though the work answers no signal, and logs a later failure of the work", async () => {
        const run = startTimedRun(PICK);
        let fail;
        const settled = settleWithinRun(run, new Promise((_, reject) => { fail = reject; }), 'LoreBase').then(() => 'resolved', error => error);
        await vi.advanceTimersByTimeAsync(45000);
        expect(await settled).toBeInstanceOf(RunEndedError);

        fail(new Error('the lorebook could not be loaded'));
        await vi.advanceTimersByTimeAsync(0);
        expect(log.warn).toHaveBeenCalledWith("VectFox LoreBase: LoreBase's pick failed after its run ended:", expect.objectContaining({ message: 'the lorebook could not be loaded' }));
        // Telling the run's end is the caller's.
        expect(notifyRetrievalFailure).not.toHaveBeenCalled();
    });

    it("logs nothing of a step the run's end cancelled", async () => {
        const run = startTimedRun(PICK);
        const settled = settleWithinRun(run, run.step({ ...EMBEDDING, onFailure: ON_STEP_FAILURE.endRun }, signal => new Promise((_, reject) => {
            signal.addEventListener('abort', () => setTimeout(() => reject(signal.reason), 10));
        })), 'LoreBase').then(() => 'resolved', error => error);
        await vi.advanceTimersByTimeAsync(45020);
        expect(await settled).toBeInstanceOf(RunEndedError);
        expect(log.warn).not.toHaveBeenCalled();
    });

    it('throws what the work threw while the run goes on, and at once for a run that has ended', async () => {
        const run = startTimedRun(PICK);
        const problem = new Error('ECONNREFUSED');
        await expect(settleWithinRun(run, Promise.reject(problem), 'LoreBase')).rejects.toBe(problem);
        expect(run.isCurrent()).toBe(true);

        run.end();
        await expect(settleWithinRun(run, never(), 'LoreBase')).rejects.toBeInstanceOf(RunEndedError);
    });
});
