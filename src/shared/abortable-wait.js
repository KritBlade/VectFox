// abortable-wait.js — a timed wait that a stop ends early.

/**
 * Waits `delayMs`, ending at once when `abortSignal` aborts or has aborted already. It never
 * rejects: a caller that must stop checks `abortSignal.aborted` after it.
 *
 * @param {number} delayMs - how long to wait, in ms
 * @param {AbortSignal|null} [abortSignal] - the stop that ends the wait early
 * @returns {Promise<void>}
 */
export function waitUnlessAborted(delayMs, abortSignal = null) {
    return new Promise((resolve) => {
        if (abortSignal?.aborted) {
            resolve();
            return;
        }
        let timer = null;
        const endEarly = () => {
            clearTimeout(timer);
            resolve();
        };
        // The listener goes on first, so a stop that comes while the timer is being set still ends the wait.
        abortSignal?.addEventListener('abort', endEarly, { once: true });
        timer = setTimeout(() => {
            abortSignal?.removeEventListener('abort', endEarly);
            resolve();
        }, delayMs);
    });
}
