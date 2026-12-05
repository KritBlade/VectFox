// browser-cancel.js — what stops a search route's own requests when the browser cancels its request. VectFox cancels a
// search's requests still running when its time limit passes, or when a step it cannot do without fails, and the
// browser then closes the request's connection. Each route a search reads through (index.js) makes this signal when
// its request arrives and hands it to every request it sends on: Qdrant's reads, the embedding requests the plugin
// sends itself, and Jev's. SillyTavern's own embedding functions take no signal, so a request one of them has sent runs
// to its end, and the route sends nothing after it.

import { errorWithoutServerReply } from './server-failure-text.js';

/** Why the signal fired: the browser cancelled the route's request, or its connection closed. */
export class BrowserCancelError extends Error {
    /**
     * @param {number} afterMs - How long after the request arrived the browser cancelled it
     */
    constructor(afterMs) {
        super('The browser cancelled its request.');
        this.name = 'BrowserCancelError';
        this.afterMs = afterMs;
        this.cancelledAt = Date.now();
    }
}

const seconds = ms => (ms / 1000).toFixed(1);

/**
 * A signal that fires when the connection of a route's request closes before the route has answered. Call it as the
 * route starts.
 *
 * @param {import('node:http').ServerResponse} res - The route's response
 * @returns {AbortSignal} Fires with a BrowserCancelError; already fired when the connection closed before the route
 *   started
 */
export function browserCancelSignal(res) {
    const arrivedAt = Date.now();
    const controller = new AbortController();
    const cancelIfUnanswered = () => {
        if (!res.writableFinished) controller.abort(new BrowserCancelError(Date.now() - arrivedAt));
    };
    if (res.destroyed) cancelIfUnanswered();
    else res.once('close', cancelIfUnanswered);
    return controller.signal;
}

/**
 * Log a route the browser's cancel stopped, in place of its error: the route sends no answer, as nobody reads it.
 *
 * @param {string} route - The route's path, such as "chunks/hybrid-query"
 * @param {AbortSignal} signal - From browserCancelSignal, fired
 */
export function logBrowserCancel(route, signal) {
    console.warn(`[similharity] ${route}: the browser cancelled its request ${seconds(signal.reason?.afterMs ?? 0)} s after it arrived, so the route stopped without answering.`);
}

/**
 * Send a request through one of SillyTavern's own embedding functions, which take no signal. Once the signal has fired,
 * none is sent. One already sent runs to its end, then gives way to the signal's reason, so nothing after it starts;
 * the log says how it ended, a failure freed of the server's reply.
 *
 * @template T
 * @param {AbortSignal|null} signal - From browserCancelSignal, or null for a request nobody cancels
 * @param {string} what - Names the request in the log, such as "openrouter embedding"
 * @param {() => Promise<T>} send - Calls SillyTavern's function
 * @returns {Promise<T>} Its answer
 * @throws The signal's reason once it has fired, in place of the answer or the failure
 */
export async function sendThroughSillyTavern(signal, what, send) {
    signal?.throwIfAborted();
    let answer;
    let failure = null;
    try {
        answer = await send();
    } catch (error) {
        if (!signal?.aborted) throw error;
        failure = error;
    }
    if (signal?.aborted) {
        const ending = failure ? `failed (${errorWithoutServerReply(failure).message})` : 'answered';
        const afterCancelMs = Date.now() - (signal.reason?.cancelledAt ?? Date.now());
        console.warn(`[similharity] SillyTavern's ${what} request ${ending} ${seconds(afterCancelMs)} s after the browser cancelled, as SillyTavern's embedding functions take no signal; nothing was sent after it.`);
        throw signal.reason;
    }
    return answer;
}
