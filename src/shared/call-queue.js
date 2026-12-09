/**
 * ============================================================================
 * CALL QUEUE
 * ============================================================================
 * Calls that wait their turn, first come first served: a call starts once every call queued before it has started and
 * the queue's limits leave room for it, so no call is passed over however many come after it. An urgent call, one that
 * someone waits on under a time limit, goes ahead of every waiting call that is not urgent.
 *
 * - Calls at once: the most calls running together.
 * - Calls per window: the most calls started within any window of so many seconds. When the window is full, the first
 *   call waiting starts as soon as the window has room, and the calls behind it wait behind it.
 * - Calls kept for urgent ones: the places of each window that calls not urgent leave free, so an urgent call that
 *   comes finds room at once though other work keeps the window busy. Never more than half the window, so the other
 *   calls always keep at least half of it.
 * - A call that runs alone starts once the calls running have ended, and the calls queued after it start once it ends.
 * - A call whose signal aborts while it waits leaves the queue at once, and one whose signal has aborted already never
 *   joins it: either rejects with a StoppedWaitingError, takes no place in the window and never starts. So a job whose
 *   calls all wait their turn with its stop signal starts none once it is stopped, its retries and later calls
 *   included. A call that has started runs on: its own request's signal is its caller's to give it.
 *
 * A call that ends hands back its answer before the call its end lets start begins. A queue that waits a task between
 * calls starts that one a task later, so the caller of the call that ended acts on its answer first, as a hedge race
 * that ended cancels its copy still waiting, which is then never sent (the Standard backend's inserts, GitHub issue
 * #25). The limits are read each time a call may start, so a changed setting applies to the calls still waiting.
 * No host imports: a queue that logs its waits is given onWindowFull.
 * ============================================================================
 */

/**
 * @typedef {object} CallQueueLimits
 * @property {number} [callsAtOnce] - The most calls running together; none: no limit
 * @property {number} [callsPerWindow] - The most calls started within one window; 0 or none: no limit
 * @property {number} [windowSeconds] - The window's length in seconds; 60 when not given
 * @property {number} [callsKeptForUrgent] - The places of each window that calls not urgent leave free, at most half
 *   of callsPerWindow; none: no place kept
 */

const DEFAULT_WINDOW_SECONDS = 60;

/** A whole number of at least 1, else no limit. */
function callCountOf(value, noLimit) {
    return Number.isFinite(value) && value >= 1 ? Math.floor(value) : noLimit;
}

/**
 * What a call rejects with when its signal ended its wait, or had ended before it came: the call never started, so it
 * sent nothing. Named AbortError, as a cancelled request's error is; its cause is the signal's reason.
 */
export class StoppedWaitingError extends Error {
    /** @param {AbortSignal} signal */
    constructor(signal) {
        super('Stopped while it waited its turn', { cause: signal.reason });
        this.name = 'AbortError';
    }
}

export class CallQueue {
    /** @type {() => CallQueueLimits} */
    #limitsOf;
    /** @type {(waitMs: number, waitingCount: number) => void} */
    #onWindowFull;
    #shouldWaitATaskBetweenCalls;
    /** The calls waiting, first come first. */
    #waiting = [];
    #runningCount = 0;
    #isAloneRunning = false;
    /** When each call in the window started (Date.now()), oldest first. */
    #startTimes = [];
    #windowTimer = null;
    #windowTimerDueAt = 0;

    /**
     * @param {object} [options]
     * @param {number} [options.callsAtOnce] - The most calls running together, when the limits never change; by
     *   default no limit
     * @param {() => CallQueueLimits} [options.limitsOf] - The limits, read each time a call may start, for limits a
     *   setting holds; in place of callsAtOnce
     * @param {(waitMs: number, waitingCount: number) => void} [options.onWindowFull] - Told when the window is full and
     *   the first call waiting waits `waitMs` for room
     * @param {boolean} [options.shouldWaitATaskBetweenCalls] - A call that a call's end lets start, starts a task later
     */
    constructor({ callsAtOnce = Infinity, limitsOf = () => ({ callsAtOnce }), onWindowFull = () => {}, shouldWaitATaskBetweenCalls = false } = {}) {
        this.#limitsOf = limitsOf;
        this.#onWindowFull = onWindowFull;
        this.#shouldWaitATaskBetweenCalls = shouldWaitATaskBetweenCalls;
    }

    /** The calls running or waiting their turn. */
    get size() {
        return this.#runningCount + this.#waiting.length;
    }

    /**
     * Runs `call` in its turn.
     * @template T
     * @param {() => (T|Promise<T>)} call
     * @param {object} [options]
     * @param {AbortSignal|null} [options.signal] - Ends the call's wait for its turn, and refuses a call it has ended
     *   already; a call that started is not cancelled
     * @param {boolean} [options.isAlone] - The call runs with no other call of the queue running beside it
     * @param {boolean} [options.isUrgent] - Someone waits on the call under a time limit: it goes ahead of the calls
     *   waiting that are not urgent, and may take the places of the window they leave free
     * @returns {Promise<T>} What the call answers, or its failure; a StoppedWaitingError when its signal ended its wait
     *   or had ended before it came
     */
    run(call, { signal = null, isAlone = false, isUrgent = false } = {}) {
        return new Promise((resolve, reject) => {
            if (signal?.aborted) {
                reject(new StoppedWaitingError(signal));
                return;
            }
            const waiter = { isAlone, isUrgent, start: null };
            const leave = () => {
                const place = this.#waiting.indexOf(waiter);
                if (place < 0) return;
                this.#waiting.splice(place, 1);
                reject(new StoppedWaitingError(signal));
                // The call behind it may start now, beside the calls running, as one that runs alone had to wait.
                if (place === 0) this.#startWaiting();
            };
            waiter.start = () => {
                signal?.removeEventListener('abort', leave);
                this.#runningCount += 1;
                if (isAlone) this.#isAloneRunning = true;
                let answer;
                try {
                    answer = Promise.resolve(call());
                } catch (error) {
                    answer = Promise.reject(error);
                }
                // Its place is freed and its caller hears, and then the calls waiting may start: after the microtasks
                // queued so far, or in a task of their own, set before the caller hears so that it comes first.
                const end = (settle) => {
                    this.#runningCount -= 1;
                    if (isAlone) this.#isAloneRunning = false;
                    if (this.#shouldWaitATaskBetweenCalls && this.#waiting.length) setTimeout(() => this.#startWaiting(), 0);
                    settle();
                    if (!this.#shouldWaitATaskBetweenCalls) queueMicrotask(() => this.#startWaiting());
                };
                answer.then(value => end(() => resolve(value)), error => end(() => reject(error)));
            };
            signal?.addEventListener('abort', leave, { once: true });
            const firstNotUrgent = isUrgent ? this.#waiting.findIndex(waiting => !waiting.isUrgent) : -1;
            if (firstNotUrgent < 0) this.#waiting.push(waiter);
            else this.#waiting.splice(firstNotUrgent, 0, waiter);
            this.#startWaiting();
        });
    }

    /** Starts the calls waiting, first come first, while the limits leave room for the first of them. */
    #startWaiting() {
        while (this.#waiting.length && !this.#isAloneRunning) {
            const first = this.#waiting[0];
            const limits = this.#limitsOf() ?? {};
            const isRoomAtOnce = first.isAlone
                ? this.#runningCount === 0
                : this.#runningCount < callCountOf(limits.callsAtOnce, Infinity);
            if (!isRoomAtOnce || !this.#takeWindowPlace(limits, first.isUrgent)) return;
            this.#waiting.shift();
            first.start();
        }
    }

    /**
     * Counts a call starting now in the window, when the window has room for it; else sets the wake for when it has.
     * @param {CallQueueLimits} limits
     * @param {boolean} isUrgent - An urgent call may take the places kept for urgent ones
     * @returns {boolean} Whether the call may start now
     */
    #takeWindowPlace(limits, isUrgent) {
        const callsPerWindow = callCountOf(limits.callsPerWindow, 0);
        if (!callsPerWindow) return true;
        const callsKept = Math.min(callCountOf(limits.callsKeptForUrgent, 0), Math.floor(callsPerWindow / 2));
        const callsAllowed = isUrgent ? callsPerWindow : callsPerWindow - callsKept;
        const windowMs = (limits.windowSeconds > 0 ? limits.windowSeconds : DEFAULT_WINDOW_SECONDS) * 1000;
        const now = Date.now();
        while (this.#startTimes.length && now - this.#startTimes[0] >= windowMs) this.#startTimes.shift();
        if (this.#startTimes.length < callsAllowed) {
            this.#startTimes.push(now);
            return true;
        }
        // The window has room once enough of its oldest calls leave it to bring it under what the call may use.
        this.#wakeAt(this.#startTimes[this.#startTimes.length - callsAllowed] + windowMs);
        return false;
    }

    /** Tries the first call waiting again at `dueAt`, unless a wake comes sooner. */
    #wakeAt(dueAt) {
        if (this.#windowTimer && this.#windowTimerDueAt <= dueAt) return;
        clearTimeout(this.#windowTimer);
        const waitMs = Math.max(0, dueAt - Date.now());
        this.#windowTimerDueAt = dueAt;
        this.#windowTimer = setTimeout(() => {
            this.#windowTimer = null;
            this.#startWaiting();
        }, waitMs);
        this.#onWindowFull(waitMs, this.#waiting.length);
    }
}
