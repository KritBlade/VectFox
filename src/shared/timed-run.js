/**
 * ============================================================================
 * TIMED RUN
 * ============================================================================
 * One job that ends once, every network call of the job tied to that end. A reply's read, such as its EventBase search,
 * its Summarizer read or its Ghosting read, has a time limit and runs each call as a step of the run (InternalProject/
 * Vectfox/plans/executed/reply-search-steps-and-cancel.md). A job with a Stop button, such as a StoryArc link pass, a
 * LoreBase writing run or an Entity-Lore run, has no time limit and no steps: its Stop ends the run, and each of its
 * model calls waits its turn on its connection with the run's signal (src/shared/call-queue.js), so none starts after
 * the end, while a call already sent finishes and its answer is kept.
 *
 * - A run has a time limit, or none, and a cancel signal, which fires once: when the limit passes, when a step's
 *   failure ends the run, or when its caller ends it.
 * - A step hands the signal it gets to every request it sends, so the browser cancels the request when the run ends,
 *   or when the step's own shorter limit passes. A step never starts once its run has ended: it throws RunEndedError,
 *   so the chain behind it stops without a check of its own. One step may finish what it sent past its run's end
 *   (`shouldFinishAfterRunEnd`), as an EventBase insert on its way keeps its window record (D11).
 * - Each step says what its failure does (`onFailure`): end the run, which cancels the steps running and starts no
 *   more; continue, the run going on without the step's result; or a function of the error that picks one of the two.
 * - The run keeps its steps in progress, each with its start time, so the message of a run that ended
 *   (describeRunEnd) names what was still running, and what to change.
 *
 * runWithinTimeLimit runs a job in a run of its own and never throws: a job that is slow or fails sends the reply
 * without what it reads, and says why, and one that settles after its run ended publishes nothing, as its reply went
 * without it. Its wait, settleWithinRun, serves a job that tells its own run's end, as LoreBase's pick does.
 * ============================================================================
 */

import { isInvalidModelConfigError, notifyRetrievalFailure } from './model-config-notifier.js';
import { log } from '../sillytavern/log.js';

/** What a step does, which picks the advice a run's message gives for it. */
export const STEP_KINDS = Object.freeze({
    embedding: 'embedding',
    databaseSearch: 'database-search',
    databaseListing: 'database-listing',
    databaseWrite: 'database-write',
    modelCall: 'model-call',
});

/** What a step's failure does to its run: ends it, or lets it go on without the step's result. */
export const ON_STEP_FAILURE = Object.freeze({
    endRun: 'end-run',
    continueRun: 'continue',
});

/** How a step ended. */
const STEP_OUTCOMES = Object.freeze({
    ok: 'ok',
    failed: 'failed',
    timedOut: 'timed-out',
    cancelled: 'cancelled',
    skipped: 'skipped',
});

/** How a run ended: its time limit passed, a step's failure ended it, or its caller ended it. */
const RUN_END_KINDS = Object.freeze({
    timeLimit: 'time-limit',
    stepFailed: 'step-failed',
    ended: 'ended',
});

/**
 * What to change, for a kind of step that was still running when its run's time limit passed. A model call has none:
 * its model and its timeout are set on its feature's pages, so the step gives its own (StepOptions.advice).
 */
const ADVICE_WHEN_SLOW = Object.freeze({
    [STEP_KINDS.embedding]: 'Pick a faster embedding model, or raise Retrieval timeout (Advanced view) on the Core page.',
    [STEP_KINDS.databaseSearch]: 'Open Checks under Diagnostics on the Action page times the vector database (Backend Responsiveness).',
    [STEP_KINDS.databaseListing]: 'Open Checks under Diagnostics on the Action page times the vector database (Backend Responsiveness).',
    // A write's time is mostly the embedding of what it stores, which the server does.
    [STEP_KINDS.databaseWrite]: 'Pick a faster embedding model, or raise Retrieval timeout (Advanced view) on the Core page.',
});

/** What to check, for a kind of step that failed. A model call gives its own (StepOptions.advice). */
const ADVICE_WHEN_FAILED = Object.freeze({
    [STEP_KINDS.embedding]: 'Test connection under Embedding on the Core page tests it.',
    [STEP_KINDS.databaseSearch]: 'Open Checks under Diagnostics on the Action page tests the vector database.',
    [STEP_KINDS.databaseListing]: 'Open Checks under Diagnostics on the Action page tests the vector database.',
    [STEP_KINDS.databaseWrite]: 'Test connection under Embedding on the Core page tests the embedding, and Open Checks under Diagnostics on the Action page the vector database.',
});

/** @param {StepRecord} step @returns {string} What to change, as the step's run ended while it was slow */
function adviceWhenSlowOf(step) {
    return step.advice?.whenSlow ?? ADVICE_WHEN_SLOW[step.kind];
}

/** @param {StepRecord} step @returns {string} What to check, as the step failed */
function adviceWhenFailedOf(step) {
    return step.advice?.whenFailed ?? ADVICE_WHEN_FAILED[step.kind];
}

/**
 * @typedef {object} StepRecord
 * @property {string} kind - One of STEP_KINDS
 * @property {string} label - What the step does, in the user's words: 'embedding the search text'
 * @property {string} detail - Where it runs: the embedding provider and model, the vector database, or the model call's
 *   connection; '' for none
 * @property {StepAdvice|null} advice - The step's own advice, null for its kind's
 * @property {number|null} timeLimitMs - The step's own limit, null for none
 * @property {boolean} shouldFinishAfterRunEnd - Its work finishes what it sent past the run's end
 * @property {number} startedAt - Date.now() when it started
 */

/**
 * @typedef {object} StepAdvice
 * @property {string} whenSlow - What to change when the step was still running as its run's time limit passed
 * @property {string} whenFailed - What to check when the step failed
 */

/**
 * @typedef {StepRecord & {elapsedMs: number}} TimedStep
 */

/**
 * @typedef {TimedStep & {outcome: string, error?: unknown}} FinishedStep
 * outcome: one of STEP_OUTCOMES
 */

/**
 * @typedef {object} RunEndReason
 * @property {string} kind - One of RUN_END_KINDS
 * @property {number} elapsedMs - From the run's start to its end
 * @property {TimedStep[]} runningSteps - The steps in progress when it ended, the one that ended it excepted
 * @property {TimedStep|null} failedStep - The step whose failure ended it
 * @property {unknown} error - That step's error, null for any other end
 * @property {FinishedStep|null} lastFinishedStep - The step that finished last before the end
 */

/**
 * @typedef {object} TimedRun
 * @property {string} name - The job, in the user's words
 * @property {number|null} timeLimitMs
 * @property {AbortSignal} signal - Fires once, when the run ends, with a RunEndedError as its reason
 * @property {() => boolean} isCurrent - False once the run has ended: a job checks it before it publishes anything
 * @property {() => RunEndReason|null} endReason - Null while the run goes on
 * @property {() => TimedStep[]} runningSteps - The steps in progress, each with its time so far
 * @property {() => FinishedStep[]} finishedSteps - The steps that ended, in the order they ended
 * @property {<T>(options: StepOptions<T>, work: (signal: AbortSignal) => Promise<T>) => Promise<T>} step
 * @property {() => void} end - Ends the run, which cancels the steps still running
 */

/**
 * @template T
 * @typedef {object} StepOptions
 * @property {string} kind - One of STEP_KINDS
 * @property {string} label - What the step does, in the user's words
 * @property {string} [detail] - Where it runs: the embedding provider and model, the vector database, or the model
 *   call's connection
 * @property {StepAdvice} [advice] - The step's own advice in place of its kind's. Required for a model call, whose model
 *   and timeout are set on its feature's pages
 * @property {number|null} [timeLimitMs] - The step's own limit, shorter than its run's
 * @property {boolean} [shouldFinishAfterRunEnd] - The work finishes what it has sent when the run ends, taking no
 *   signal, as an EventBase insert on its way does so that its window record is written (D11): the run still ends, and
 *   the step still throws RunEndedError once its work settles, so nothing behind it starts; the console lists it
 *   "left to finish"
 * @property {string|((error: unknown, step: StepRecord) => string)} onFailure - One of ON_STEP_FAILURE, or a function
 *   of the error that returns one. Required, so each call site states what a failure does
 * @property {T} [fallback] - What the step gives when it fails and its run continues
 */

/** Thrown by a step of a run that has ended; the reason the run's signal fires with. */
export class RunEndedError extends Error {
    /**
     * @param {string} runName
     * @param {RunEndReason} endReason
     */
    constructor(runName, endReason) {
        super(`${runName} has ended (${endReason.kind})`);
        this.name = 'RunEndedError';
        this.endReason = endReason;
    }
}

/** The reason a step's signal fires with when the step's own time limit passes, and the error its onFailure reads. */
export class StepTimeLimitError extends Error {
    /**
     * @param {string} stepName
     * @param {number} timeLimitMs
     */
    constructor(stepName, timeLimitMs) {
        super(`${stepName} took longer than its ${formatSeconds(timeLimitMs)} limit`);
        this.name = 'StepTimeLimitError';
    }
}

/** @param {number} ms @returns {string} */
function formatSeconds(ms) {
    return `${(ms / 1000).toFixed(1)} s`;
}

/** @param {number|null|undefined} ms @returns {boolean} */
function isTimeLimit(ms) {
    return Number.isFinite(ms) && ms > 0;
}

/** A step as its run's message names it: what it does, and where. @param {StepRecord} step @returns {string} */
function stepNameOf(step) {
    return step.detail ? `${step.label} on ${step.detail}` : step.label;
}

/** @param {unknown} error @returns {string} */
function errorMessageOf(error) {
    return String(error?.message || error || 'unknown error').replace(/\s+/g, ' ').trim();
}

/** @param {string[]} items @returns {string} */
function listOf(items) {
    return new Intl.ListFormat('en', { type: 'conjunction' }).format(items);
}

/**
 * Starts a run. Its timer is cleared when it ends, however it ends.
 * @param {object} options
 * @param {string} options.name - The job, in the user's words: 'EventBase search', 'Summarizer read'
 * @param {number|null} options.timeLimitMs - null: no limit
 * @returns {TimedRun}
 */
export function startTimedRun({ name, timeLimitMs }) {
    const controller = new AbortController();
    const startedAt = Date.now();
    /** @type {Set<StepRecord>} */
    const stepsInProgress = new Set();
    /** @type {FinishedStep[]} */
    const finishedSteps = [];
    /** @type {RunEndReason|null} */
    let endReason = null;
    const timer = isTimeLimit(timeLimitMs) ? setTimeout(() => endWith(RUN_END_KINDS.timeLimit), timeLimitMs) : null;

    /** @param {number} now @returns {TimedStep[]} */
    const stepsInProgressAt = now => [...stepsInProgress].map(step => ({ ...step, elapsedMs: now - step.startedAt }));

    /**
     * @param {string} kind - One of RUN_END_KINDS
     * @param {{failedStep?: StepRecord|null, error?: unknown}} [cause]
     */
    function endWith(kind, { failedStep = null, error = null } = {}) {
        if (endReason) return;
        clearTimeout(timer);
        const now = Date.now();
        endReason = Object.freeze({
            kind,
            elapsedMs: now - startedAt,
            runningSteps: stepsInProgressAt(now),
            failedStep: failedStep ? { ...failedStep, elapsedMs: now - failedStep.startedAt } : null,
            error,
            lastFinishedStep: finishedSteps.at(-1) ?? null,
        });
        controller.abort(new RunEndedError(name, endReason));
    }

    /**
     * Takes a step off the list of those in progress and records how it ended. A step is finished once.
     * @param {StepRecord} step
     * @param {string} outcome - One of STEP_OUTCOMES
     * @param {unknown} [error]
     */
    function finish(step, outcome, error = undefined) {
        if (!stepsInProgress.delete(step)) return;
        finishedSteps.push({ ...step, elapsedMs: Date.now() - step.startedAt, outcome, ...(error === undefined ? {} : { error }) });
    }

    /**
     * What a step that threw does: one its run's end cancelled throws RunEndedError; one that failed, or ran past its
     * own limit, does what its onFailure says, giving its fallback when the run continues.
     * @param {StepRecord} step
     * @param {unknown} error
     * @param {AbortSignal} stepSignal
     * @param {StepOptions<unknown>} options
     */
    function settleFailedStep(step, error, stepSignal, { onFailure, fallback }) {
        if (endReason) {
            finish(step, STEP_OUTCOMES.cancelled);
            throw error instanceof RunEndedError ? error : new RunEndedError(name, endReason);
        }
        const hasTimedOut = stepSignal.reason instanceof StepTimeLimitError;
        const failure = hasTimedOut ? stepSignal.reason : error;
        finish(step, hasTimedOut ? STEP_OUTCOMES.timedOut : STEP_OUTCOMES.failed, failure);
        const choice = typeof onFailure === 'function' ? onFailure(failure, step) : onFailure;
        if (choice === ON_STEP_FAILURE.continueRun) return fallback;
        if (choice !== ON_STEP_FAILURE.endRun) {
            log.error(`VectFox ${name}: the step "${step.label}" chose "${choice}" for its failure, which is no choice, so its run ends`);
        }
        endWith(RUN_END_KINDS.stepFailed, { failedStep: step, error: failure });
        throw failure;
    }

    /**
     * @template T
     * @param {StepOptions<T>} options
     * @param {(signal: AbortSignal) => Promise<T>} work - Hands the signal to every request it sends
     * @returns {Promise<T>}
     */
    async function step(options, work) {
        const { kind, label, detail = '', advice = null, timeLimitMs: stepTimeLimitMs = null, shouldFinishAfterRunEnd = false, onFailure } = options;
        if (!Object.values(STEP_KINDS).includes(kind)) throw new TypeError(`A step's kind is one of ${Object.values(STEP_KINDS).join(', ')}, not "${kind}"`);
        if (typeof onFailure !== 'function' && !Object.values(ON_STEP_FAILURE).includes(onFailure)) {
            throw new TypeError(`The step "${label}" needs onFailure: ${Object.values(ON_STEP_FAILURE).join(' or ')}, or a function of the error that returns one`);
        }
        if (kind === STEP_KINDS.modelCall && !(advice?.whenSlow && advice?.whenFailed)) {
            throw new TypeError(`The model call "${label}" needs advice: whenSlow and whenFailed, as its model and timeout are set on its feature's pages`);
        }
        /** @type {StepRecord} */
        const record = {
            kind, label, detail, advice, timeLimitMs: isTimeLimit(stepTimeLimitMs) ? stepTimeLimitMs : null,
            shouldFinishAfterRunEnd: shouldFinishAfterRunEnd === true, startedAt: Date.now(),
        };
        if (endReason) {
            finishedSteps.push({ ...record, elapsedMs: 0, outcome: STEP_OUTCOMES.skipped });
            throw new RunEndedError(name, endReason);
        }
        stepsInProgress.add(record);
        const stepController = new AbortController();
        const cancelWithRun = () => stepController.abort(controller.signal.reason);
        controller.signal.addEventListener('abort', cancelWithRun, { once: true });
        const stepTimer = record.timeLimitMs
            ? setTimeout(() => stepController.abort(new StepTimeLimitError(stepNameOf(record), record.timeLimitMs)), record.timeLimitMs)
            : null;
        let value;
        try {
            value = await work(stepController.signal);
        } catch (error) {
            return settleFailedStep(record, error, stepController.signal, options);
        } finally {
            clearTimeout(stepTimer);
            controller.signal.removeEventListener('abort', cancelWithRun);
        }
        // A step that answers after its run ended gives nothing: the chain behind it stops, as its reply went without it.
        if (endReason) {
            finish(record, STEP_OUTCOMES.cancelled);
            throw new RunEndedError(name, endReason);
        }
        finish(record, STEP_OUTCOMES.ok);
        return value;
    }

    return Object.freeze({
        name,
        timeLimitMs: isTimeLimit(timeLimitMs) ? timeLimitMs : null,
        signal: controller.signal,
        isCurrent: () => endReason === null,
        endReason: () => endReason,
        runningSteps: () => stepsInProgressAt(Date.now()),
        finishedSteps: () => [...finishedSteps],
        step,
        end: () => endWith(RUN_END_KINDS.ended),
    });
}

/**
 * The user's message for a run that ended: the steps still running when its time limit passed, or the step whose
 * failure ended it, and what to change for each kind of step. It carries no times, so a persistently slow provider
 * says the same each turn, and the toast says it once a session (notifyRetrievalFailure); describeRunSteps gives the
 * times, for the console.
 * @param {TimedRun} run
 * @returns {string} '' while the run goes on
 */
export function describeRunEnd(run) {
    const end = run.endReason();
    if (!end) return '';
    if (end.kind === RUN_END_KINDS.stepFailed) {
        const failedStep = end.failedStep;
        if (end.error instanceof StepTimeLimitError) return `${run.name} stopped, as ${errorMessageOf(end.error)}. ${adviceWhenSlowOf(failedStep)}`;
        return `${run.name} stopped, as ${stepNameOf(failedStep)} failed: ${errorMessageOf(end.error)}. ${adviceWhenFailedOf(failedStep)}`;
    }
    if (end.kind === RUN_END_KINDS.timeLimit) {
        const limit = formatSeconds(run.timeLimitMs);
        const runningNames = [...new Set(end.runningSteps.map(stepNameOf))];
        if (runningNames.length === 0) {
            const after = end.lastFinishedStep ? `, after ${stepNameOf(end.lastFinishedStep)} finished` : ', before its first request';
            return `${run.name} stopped at its ${limit} limit while none of its requests was running${after}.`;
        }
        const advice = [...new Set(end.runningSteps.map(adviceWhenSlowOf))].join(' ');
        return `${run.name} stopped at its ${limit} limit while ${listOf(runningNames)} ${runningNames.length > 1 ? 'were' : 'was'} still running. ${advice}`;
    }
    return `${run.name} was ended before it finished.`;
}

/**
 * Each step of a run with its time and how it ended, for the console: the steps that finished, then those still
 * running when the run ended, or are running now.
 * @param {TimedRun} run
 * @returns {string}
 */
export function describeRunSteps(run) {
    const end = run.endReason();
    // A step cancelled by the end is listed as it ran then, from the end's own list.
    const finished = run.finishedSteps()
        .filter(step => !(end && step.outcome === STEP_OUTCOMES.cancelled))
        .map(step => `${stepNameOf(step)}: ${formatSeconds(step.elapsedMs)}, ${step.outcome}`);
    const outcomeAtEnd = step => (step.shouldFinishAfterRunEnd ? 'left to finish' : 'cancelled');
    const running = (end ? end.runningSteps : run.runningSteps())
        .map(step => `${stepNameOf(step)}: ${formatSeconds(step.elapsedMs)}, ${end ? outcomeAtEnd(step) : 'running'}`);
    const steps = [...finished, ...running];
    return steps.length ? steps.join('; ') : 'no requests';
}

/**
 * Logs a run that ended before its job settled, or a job that threw, and toasts it once a session per message
 * (notifyRetrievalFailure). A step that failed on a wrong setup, such as a deleted embedding profile, gets the sticky
 * configuration popup instead, as it fails the same way each turn until it is fixed.
 * @param {TimedRun} run
 * @param {unknown} error - What the wait for the job threw
 * @param {{contextLabel: string, sourceName: string}} labels
 */
function reportRunFailure(run, error, { contextLabel, sourceName }) {
    const end = run.endReason();
    const message = end ? describeRunEnd(run) : `${run.name} failed: ${errorMessageOf(error)}`;
    log.error(`VectFox ${contextLabel}: ${message} The message still sends, without this memory. Steps: ${describeRunSteps(run)}.`, ...(end ? [] : [error]));
    const failure = end?.kind === RUN_END_KINDS.stepFailed ? end.error : error;
    notifyRetrievalFailure(contextLabel, sourceName, isInvalidModelConfigError(failure) ? failure : message);
}

/**
 * Waits for a job's work within its run: what the work gives, or the run's end, whichever comes first, so a step that
 * answers no signal (Ghosting's shared listing), or anything else the work awaits, cannot hold the caller past it.
 * The caller tells what the throw means: the run's RunEndedError when the run ended first, as its time limit passed or
 * a step's failure ended it, else what the work threw. A failure of the work after that is logged, unless it is the
 * run's own end. The caller ends the run.
 *
 * @template T
 * @param {TimedRun} run
 * @param {Promise<T>} working - The work, started with the run
 * @param {string} contextLabel - Whose work it is, for the log of a late failure: 'EventBase', 'LoreBase'
 * @returns {Promise<T>}
 */
export async function settleWithinRun(run, working, contextLabel) {
    let hasWorkSettled = false;
    const watched = working.finally(() => { hasWorkSettled = true; });
    let stopWaiting = null;
    const runEnd = new Promise((_, reject) => {
        stopWaiting = () => reject(run.signal.reason);
        if (run.signal.aborted) stopWaiting();
        else run.signal.addEventListener('abort', stopWaiting, { once: true });
    });
    try {
        return await Promise.race([watched, runEnd]);
    } catch (error) {
        if (!hasWorkSettled) {
            watched.catch(lateError => {
                // EXPECTED: the steps a run's end cancelled throw RunEndedError, and the step whose failure ended the
                // run throws the failure its caller tells.
                if (lateError instanceof RunEndedError || lateError === run.endReason()?.error) return;
                log.warn(`VectFox ${contextLabel}: ${run.name} failed after its run ended:`, lateError);
            });
        }
        throw error;
    } finally {
        run.signal.removeEventListener('abort', stopWaiting);
    }
}

/**
 * Runs a job in a run of its own, under a time limit, and never throws: callers are mid-generation, and a read that
 * fails must not break the message. The job gets the run, sends its requests as steps of it (run.step), and checks
 * run.isCurrent() before it publishes anything.
 *
 * When the run ends before the job settles, as its time limit passed or a step's failure ended it, or the job throws,
 * the reply goes on without it: reportRunFailure logs and toasts why, and the job's own result, whenever it comes, is
 * dropped (settleWithinRun). Its requests are cancelled, and the run ends once the job settles, so a step it left
 * running is too.
 *
 * @template T
 * @param {(run: TimedRun) => Promise<T>} work
 * @param {object} options
 * @param {string} options.name - The run's name, in the user's words: 'EventBase search'
 * @param {string} options.contextLabel - What reads, for the toast's title: 'EventBase', 'Summarizer', 'Ghosting'
 * @param {string} options.sourceName - What it reads, in the user's words: 'event memory'
 * @param {number|null} options.timeLimitMs
 * @returns {Promise<T|undefined>} What the job gave, undefined when it did not settle in its run
 */
export async function runWithinTimeLimit(work, { name, contextLabel, sourceName, timeLimitMs }) {
    const run = startTimedRun({ name, timeLimitMs });
    try {
        const value = await settleWithinRun(run, (async () => work(run))(), contextLabel);
        if (log.enabled('verbose')) log.verbose(`[VectFox ${contextLabel}] ${run.name}: ${describeRunSteps(run)}`);
        return value;
    } catch (error) {
        reportRunFailure(run, error, { contextLabel, sourceName });
        return undefined;
    } finally {
        run.end();
    }
}
