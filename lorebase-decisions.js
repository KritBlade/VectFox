// lorebase-decisions.js — LoreBase's Fast and cheap choice (VectFox's lorebook plan, D16): one request to a decisions
// model, on the SillyTavern connection profile the user chose for it: a state, and yes-or-no questions, each answered
// with its chance of yes. It speaks one of two formats. Typesafe's System One, Jev's, goes to <the profile's base
// URL>/systemone, on OpenRouter or Typesafe. Google's Decisions API, Gemini Decision's, goes to
// https://generativelanguage.googleapis.com/v1beta/decisions, for a Custom profile whose URL is on that host.
//
// The request names the profile's source, its URL for a Custom source, its model and its key as an ID, `secret_id`.
// The key is read here, on SillyTavern's server, and goes only where SillyTavern sends that key: an OpenRouter key to
// OpenRouter's API, a Custom key to the Custom profile's own host. A request with no ID sends no key, as SillyTavern's
// lookups read the active key when given no ID.
//
// A refusal passes on its status and a fixed hint, never the server's reply, which can quote the key it refused. A
// request Google's input filter blocked names the filter's reason, a word from Google's documented list. The request
// stops at its time limit, or sooner when the browser cancels the route's request (browser-cancel.js).

import { assertSendableHeaders, fetchOnSameHost } from './request-safety.js';
import { errorFreeOfServerReply, serverFailureText } from './server-failure-text.js';

const NO_KEY_SECRET_ID = 'similharity-no-key';
const OPENROUTER_API_URL = 'https://openrouter.ai/api/v1';
const SYSTEM_ONE_ROUTE = '/systemone';
const GOOGLE_API_HOST = 'generativelanguage.googleapis.com';
const GOOGLE_DECISIONS_URL = `https://${GOOGLE_API_HOST}/v1beta/decisions`;
// The reasons Google's input filter gives for a blocked request, in a 400 reply's error.code or a reply's
// prompt_feedback.block_reason.
const GOOGLE_BLOCK_REASONS = new Set(['safety', 'prohibited_content', 'blocklist', 'image_safety', 'content_blocked', 'other']);
// LoreBase's calls fail when they have not answered by then (its plan, §5.8).
const TIMEOUT_MS = 30000;
// Limits on what one request may hold: a chat's last messages, and a question per selected entry.
const LONGEST_STATE = 400000;
const MOST_QUESTIONS = 5000;
const LONGEST_INSTRUCTIONS = 4000;
const LONGEST_MODEL = 200;

const SOURCES = Object.freeze({
    openrouter: { name: 'OpenRouter', secretKey: host => host.SECRET_KEYS.OPENROUTER, baseUrl: () => OPENROUTER_API_URL },
    custom: { name: 'Custom', secretKey: host => host.SECRET_KEYS.CUSTOM, baseUrl: apiUrl => apiUrl },
});

/** The filter's reason when Google's input filter blocked a request, from the reply's own field; null otherwise. */
function googleBlockReason(reply) {
    const reason = reply?.error?.code ?? reply?.prompt_feedback?.block_reason;
    return GOOGLE_BLOCK_REASONS.has(reason) ? reason : null;
}

// How each format sends the key and the request, reads the reply's input tokens and cost, and finds a block by an
// input filter in a reply, failed or not.
const FORMATS = Object.freeze({
    systemOne: {
        keyHeaders: key => ({ Authorization: `Bearer ${key}` }),
        body: (model, state, questions) => ({ model, state, questions }),
        inputTokens: usage => usage.input_tokens,
        usd: usage => usage.cost,
        blockReason: () => null,
    },
    googleDecisions: {
        keyHeaders: key => ({ 'x-goog-api-key': key }),
        // Google's model list names a model `models/<ID>`; its Decisions API is documented with the bare ID.
        body: (model, state, questions) => ({ model: model.replace(/^models\//, ''), input: state, questions }),
        inputTokens: usage => usage.total_input_tokens,
        // Google's reply states no cost.
        usd: () => null,
        blockReason: googleBlockReason,
    },
});

/**
 * Where a decisions request goes and in which format: OpenRouter's API for an OpenRouter profile, whatever it names;
 * Google's Decisions API for a Custom profile whose URL is on Google's API host, whatever its path; otherwise the Custom
 * profile's own URL with the System One route, where a URL that already ends in it is the route itself.
 *
 * @param {string} source - openrouter or custom
 * @param {string} [apiUrl] - A Custom profile's URL
 * @returns {{url: string, format: object, label: string}} format: a FORMATS entry; label: how an error names the
 *   server, such as "Jev on Custom"
 * @throws {RangeError} For another source, a Custom profile with no URL, or a URL that is not http or https
 */
export function decisionsEndpoint(source, apiUrl) {
    const kind = SOURCES[source];
    if (!kind) throw new RangeError(`Jev runs on an OpenRouter or Custom profile, not "${source}".`);
    const base = String(kind.baseUrl(String(apiUrl ?? '').trim()) ?? '').replace(/\/+$/, '');
    if (!base) throw new RangeError(`${kind.name} profile for Jev names no URL.`);
    let parsed;
    try {
        parsed = new URL(base);
    } catch (error) {
        throw new RangeError(`"${base}" is not a URL.`, { cause: error });
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new RangeError(`"${base}" is not an http or https URL.`);
    if (parsed.hostname === GOOGLE_API_HOST) return { url: GOOGLE_DECISIONS_URL, format: FORMATS.googleDecisions, label: 'Jev on Google' };
    const url = base.endsWith(SYSTEM_ONE_ROUTE) ? base : `${base}${SYSTEM_ONE_ROUTE}`;
    return { url, format: FORMATS.systemOne, label: `Jev on ${kind.name}` };
}

/** A failed reply's text as JSON, or null when it is not JSON. */
function parsedFailedReply(text) {
    try {
        return JSON.parse(text);
    } catch {
        // EXPECTED: a failed reply can be an error page or plain text, which names no filter reason, and its status
        // and hints are passed on instead.
        return null;
    }
}

/** The questions of a request, checked: each a yes-or-no question with its instructions. */
function checkedQuestions(questions) {
    const entries = questions && typeof questions === 'object' && !Array.isArray(questions) ? Object.entries(questions) : [];
    if (!entries.length || entries.length > MOST_QUESTIONS) throw new RangeError(`questions must hold 1 to ${MOST_QUESTIONS} questions.`);
    for (const [name, question] of entries) {
        if (question?.type !== 'noul' || typeof question.instructions !== 'string' || !question.instructions.trim()
            || question.instructions.length > LONGEST_INSTRUCTIONS) {
            throw new RangeError(`Question "${name}" must be a yes-or-no question (type noul) with instructions of up to ${LONGEST_INSTRUCTIONS} characters.`);
        }
    }
    return Object.fromEntries(entries.map(([name, { instructions }]) => [name, { type: 'noul', instructions }]));
}

/**
 * The signal a decisions request goes on: its time limit's, joined with the caller's when given, firing with the reason
 * of whichever fires first.
 *
 * @param {AbortSignal|null} signal - The caller's
 * @returns {AbortSignal}
 */
function requestSignal(signal) {
    const timeLimit = AbortSignal.timeout(TIMEOUT_MS);
    if (!signal) return timeLimit;
    const joined = new AbortController();
    for (const source of [signal, timeLimit]) {
        if (source.aborted) {
            joined.abort(source.reason);
            break;
        }
        source.addEventListener('abort', () => joined.abort(source.reason), { once: true });
    }
    return joined.signal;
}

function keyHeaders(kind, endpoint, secretId, directories, host) {
    let key;
    try {
        key = host.readSecret(directories, kind.secretKey(host), secretId || NO_KEY_SECRET_ID);
    } catch (error) {
        // A secrets.json that does not parse throws a message quoting the text around the fault, which can be part of
        // a key, so only the error's kind goes on.
        throw errorFreeOfServerReply(`${endpoint.label}: SillyTavern's saved keys could not be read (${error?.name ?? 'Error'}), so nothing was sent.`);
    }
    return key ? endpoint.format.keyHeaders(key) : {};
}

function blockedError(label, reason) {
    return errorFreeOfServerReply(`${label}: Google's input filter blocked the request (${reason}), so no question was answered.`);
}

/**
 * Ask a decisions model one request's questions about one state.
 *
 * @param {{source: string, apiUrl?: string, model: string, secretId?: string, state: string,
 *   questions: Record<string, {type: string, instructions: string}>, directories: object, signal?: AbortSignal|null}}
 *   request - What the client sent, the user's SillyTavern directories, where the key lists are, and the signal that
 *   stops the request before its time limit
 * @param {object} host - From loadSillyTavernRequestHost (sillytavern-request-host.js)
 * @returns {Promise<{yes: Record<string, number>, inputTokens: number|null, usd: number|null}>} Each question's chance of
 *   yes, and the request's input tokens and cost when the server says them
 * @throws {RangeError} When the request is malformed, before any is sent; {Error} with the status and a fixed hint
 *   when the server refuses it, never the server's reply; one naming the filter's reason when Google's input filter
 *   blocks it; the signal's reason once it has fired
 */
export async function askDecisions({ source, apiUrl, model, secretId, state, questions, directories, signal = null }, host) {
    const endpoint = decisionsEndpoint(source, apiUrl);
    const { format, label } = endpoint;
    const kind = SOURCES[source];
    if (typeof model !== 'string' || !model.trim() || model.length > LONGEST_MODEL) throw new RangeError('The profile for Jev names no model.');
    if (typeof state !== 'string' || !state.trim() || state.length > LONGEST_STATE) {
        throw new RangeError(`state must be text of 1 to ${LONGEST_STATE} characters.`);
    }
    const checked = checkedQuestions(questions);
    const headers = { 'Content-Type': 'application/json', ...keyHeaders(kind, endpoint, secretId, directories, host) };
    assertSendableHeaders(headers, label);
    // The key header would follow a redirect to another host, so only a redirect on this host is followed.
    const response = await fetchOnSameHost(host.fetch, endpoint.url, {
        method: 'POST',
        headers,
        body: JSON.stringify(format.body(model.trim(), state, checked)),
        signal: requestSignal(signal),
    });
    if (!response.ok) {
        const reply = await response.text();
        const blocked = format.blockReason(parsedFailedReply(reply));
        if (blocked) throw blockedError(label, blocked);
        const failure = serverFailureText({ status: response.status, statusText: response.statusText, reply });
        throw errorFreeOfServerReply(`${label}: ${failure}`);
    }
    const payload = await response.json();
    const blocked = format.blockReason(payload);
    if (blocked) throw blockedError(label, blocked);
    const yes = {};
    for (const name of Object.keys(checked)) {
        const chance = payload?.answers?.[name]?.noul;
        if (typeof chance !== 'number' || !Number.isFinite(chance)) {
            throw errorFreeOfServerReply(`${label}: its reply held no chance of yes for question "${name}".`);
        }
        yes[name] = chance;
    }
    const usage = payload?.usage ?? {};
    const inputTokens = format.inputTokens(usage);
    const usd = format.usd(usage);
    return {
        yes,
        inputTokens: Number.isFinite(inputTokens) ? inputTokens : null,
        usd: Number.isFinite(usd) ? usd : null,
    };
}
