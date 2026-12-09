/**
 * Each model connection's queue of calls (src/shared/call-queue.js): the Rate limit of Core → EventBase model
 * (generation_rate_limit_calls per generation_rate_limit_interval seconds, 0: no limit) holds on each connection apart,
 * so calls on one connection wait their turn together and never wait for calls on another. A connection is a
 * SillyTavern connection profile, OpenRouter, whose one key VectFox's manual OpenRouter calls all send, or a vLLM or
 * Custom server at its URL. A timed run's calls, which a reply or a search waits on, are urgent: they go ahead of the
 * other calls waiting, which leave CALLS_KEPT_FOR_REPLIES places of each window free for them.
 */

import { CallQueue } from '../../shared/call-queue.js';
import { CONNECTION_PROFILE_PROVIDER } from '../../shared/constants.js';
import { redactUrl } from '../../shared/server-error-text.js';
import { log } from '../../sillytavern/log.js';
import { extension_settings } from '../../sillytavern/settings.js';

/**
 * The places of each window that calls no one waits on leave free: the most model calls one reply makes on one
 * connection, auto-sync's extraction of a new window, then StoryArc's router, thread pick and block cut. Agent Mode's
 * planner runs only on turns StoryArc leaves, so its turn makes 2. A reply short of a place waits until the calls
 * filling the window leave it, half a minute or more at a 20-call limit, past its memory search's time limit.
 */
const CALLS_KEPT_FOR_REPLIES = 4;

/** @type {Map<string, CallQueue>} */
const queueByConnection = new Map();

/**
 * The connection a call goes over, as its queue is known by.
 * @param {{provider: string, vllmUrl?: string, connectionProfileId?: string}} connection
 * @returns {string}
 */
function connectionKeyOf({ provider, vllmUrl = '', connectionProfileId = '' }) {
    const name = String(provider ?? '').toLowerCase();
    if (name === CONNECTION_PROFILE_PROVIDER) return `profile ${connectionProfileId}`;
    if (name === 'vllm') return `vllm ${String(vllmUrl ?? '').trim()}`;
    return name;
}

/**
 * The queue a connection's model calls wait their turn in. A call waits there before its step of a timed run starts, so
 * its own time limit starts with the call, and the run's signal ends the wait; a timed run's call is run as urgent.
 * @param {{provider: string, vllmUrl?: string, connectionProfileId?: string}} connection - A connection, as
 *   resolveLlmConnection gives it, or the settings fields it is resolved from
 * @returns {CallQueue}
 */
export function modelCallQueueOf(connection) {
    const key = connectionKeyOf(connection);
    let queue = queueByConnection.get(key);
    if (!queue) {
        queue = new CallQueue({
            limitsOf: () => ({
                callsPerWindow: extension_settings.vectfox?.generation_rate_limit_calls || 0,
                windowSeconds: extension_settings.vectfox?.generation_rate_limit_interval || 60,
                callsKeptForUrgent: CALLS_KEPT_FOR_REPLIES,
            }),
            onWindowFull: (waitMs, waitingCount) => log.verbose(`VectFox: the model call rate limit is reached on ${redactUrl(key)}: `
                + `${waitingCount} call(s) wait, the first for ${Math.ceil(waitMs / 1000)} s`),
        });
        queueByConnection.set(key, queue);
    }
    return queue;
}
