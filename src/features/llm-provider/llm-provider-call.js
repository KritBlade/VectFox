/**
 * ============================================================================
 * LLM PROVIDER CALL (shared)
 * ============================================================================
 * The chat-completions plumbing that VectFox's LLM features share
 * (eventbase-extractor.js, agentic-retrieval.js, lorebase-connection.js), on two
 * paths. Manual OpenRouter and vLLM: build the request body → POST through ST's
 * proxy → classify the response (auth / model-config / connection / generic).
 * A SillyTavern connection profile: check the profile → send through ST's
 * ConnectionManagerRequestService (sillytavern/connection-profiles.js) → classify
 * a failure (connection-profile-core.js). Both then extract the reply, read why
 * it stopped (completion-finish.js), and classify a reply with no text the same
 * way. Each call that was sent is reported once it ends, with the feature that
 * made it, and its request, on either path, is sent with a signal that carries
 * VectFox's mark while the PublicAPI page's switch is on (llm-call-report.js), and
 * that the caller's own signal cancels, as a timed run's end does (src/shared/timed-run.js).
 * Plus the LLM-output JSON-array parser both extraction features use.
 *
 * DESIGN — neutral core, feature policy at the edge.
 * This module throws ONE neutral error type (LlmCallError, carrying a `kind`).
 * Each caller keeps its own config resolution + pre-fetch presence checks
 * (whose messages legitimately differ per feature) and maps LlmCallError.kind
 * onto its own feature error class in a tiny catch. That keeps every feature's
 * error TYPES (EventBaseFatalError / …) and fatal-vs-retryable policy, while
 * the HTTP mechanics live here once.
 *
 * The wire path (fetch to /api/backends/chat-completions/generate) is tested in
 * tests/llm-provider-call.test.js.
 * ============================================================================
 */

import { getRequestHeaders } from '../../sillytavern/requests.js';
import {
    connectionProfileApi,
    connectionProfileReplyText,
    connectionProfileSource,
    connectionProfileStoresKey,
    findConnectionProfile,
    isConnectionManagerAvailable,
    isConnectionProfileSupported,
    sendConnectionProfileRequest,
} from '../../sillytavern/connection-profiles.js';
import { CONNECTION_PROFILE_PROVIDER } from '../../shared/constants.js';
import { getModelConfigErrorMessage } from '../../shared/model-http-errors.js';
import { describeUpstreamRejectionCauses, isConnectionError, notifyConnectionError, notifyUpstreamRejection } from '../../shared/model-config-notifier.js';
import { log } from '../../sillytavern/log.js';
import { completionCutReason, completionFinishReason, describeNoTextAnswer } from './completion-finish.js';
import { classifyConnectionProfileFailure, connectionProfileProblem, connectionProfileRequestShape, isProviderServerFailure } from './connection-profile-core.js';
import {
    LLM_CALL_CONNECTIONS, LLM_CALL_FEATURES, LLM_CALL_OUTCOMES, isLlmCallFeature, outcomeOfFailedCall, ownRequestSignal,
    reportLlmCallFinished,
} from './llm-call-report.js';
import { readErrorBody, redactUrl } from '../../shared/server-error-text.js';

/**
 * Neutral error from a shared LLM call. Callers switch on `kind` to map this
 * onto their own error class and fatal-vs-retryable policy.
 *
 * kinds:
 *  - 'auth'          401/403 (only when authBranch=true)
 *  - 'model_config'  getModelConfigErrorMessage matched (bad/retired model, etc.),
 *                    or the model returned reasoning with an empty answer
 *                    (see _budgetSpentWithoutAnswerDetail) — both fail on every call
 *                    until the user changes a setting, so both must be fatal. The
 *                    second carries `isTokenLimitSpent`, for a caller whose calls
 *                    differ in size, where a smaller one can still be answered
 *  - 'connection'    isConnectionError matched (endpoint unreachable)
 *  - 'http'          any other non-2xx
 *  - 'upstream_error' 2xx whose body is really an upstream failure ST downgraded
 *                    (see notifyUpstreamRejection) — NOT an empty completion; a
 *                    profile's request the provider refused is one too. A rejection
 *                    carries `rejectionCauses`; a provider's own server error does not
 *  - 'empty'         2xx but genuinely no assistant content and no error in the body;
 *                    its message says what the reply held (describeNoTextAnswer)
 *  - 'parse'         parseJsonArrayFromLlm could not find a usable array
 */
export class LlmCallError extends Error {
    /**
     * @param {string} message
     * @param {{kind: string, status?: number|null, provider?: string|null, rejectionCauses?: string|null, isTokenLimitSpent?: boolean}} meta -
     *        rejectionCauses: for a request the provider rejected, what commonly causes that and where its full
     *        error is (describeUpstreamRejectionCauses), for a caller that names them once it is done; null otherwise.
     *        isTokenLimitSpent: a 'model_config' failure of this one answer, whose model spent its token limit before
     *        the answer ended, so a call with less to think about can still be answered
     */
    constructor(message, { kind, status = null, provider = null, rejectionCauses = null, isTokenLimitSpent = false } = {}) {
        super(message);
        this.name = 'LlmCallError';
        this.kind = kind;
        this.status = status;
        this.provider = provider;
        this.rejectionCauses = rejectionCauses;
        this.isTokenLimitSpent = isTokenLimitSpent;
    }
}

/** Human label for error messages. */
function _providerLabel(provider) {
    return (provider === 'vllm' || provider === 'custom') ? 'vLLM' : 'OpenRouter';
}

/**
 * Pull the upstream rejection text out of a 2xx response body, or null when the
 * body carries no error at all (a genuinely empty completion).
 *
 * Shapes seen in the wild, all HTTP 200:
 *   ST proxy → { error: { message: 'Bad Request' }, quota_error: false }
 *   OpenRouter → { error: { message: '…', code: … } }
 *   some gateways → { message: 'Bad Request' }
 *
 * @param {any} data - parsed response body
 * @returns {string|null}
 */
function _upstreamRejectionDetail(data) {
    const raw = data?.error?.message ?? data?.error ?? (data?.choices ? null : data?.message);
    if (!raw) return null;
    const text = (typeof raw === 'string' ? raw : JSON.stringify(raw)).replace(/\s+/g, ' ').trim();
    return text ? text.slice(0, 300) : null;
}

/**
 * Detect a reply where the model spent its whole token budget without producing
 * an answer — `content` is empty, but the choice is otherwise well-formed and
 * carries positive evidence that generation happened and ran out of room.
 *
 * MEASURED against deepseek/deepseek-v4-flash-0731 via OpenRouter, because the
 * shape reported in issue #14 ("everything in reasoning_content, content empty")
 * is NOT what this model actually sends. Its message object is exactly
 * {role, content, refusal} — no reasoning field at any setting. The thinking is
 * still generated and still billed; it is simply invisible:
 *
 *   max_tokens 2048, trivial 2-line excerpt → finish_reason "stop",
 *                                             completion 426, reasoning 322
 *   max_tokens 100,  same excerpt           → finish_reason "length",
 *                                             content "", reasoning 113
 *
 * So the reliable signal is finish_reason "length" with empty content, NOT the
 * presence of a reasoning field. Both are accepted here: providers that do expose
 * chain-of-thought (DeepSeek's direct API uses `reasoning_content`, OpenRouter
 * normalises to `reasoning`) hit the second branch.
 *
 * VectFox must NOT substitute thinking for the answer where it is visible.
 * Chain-of-thought is the model's scratch work, not output it committed to:
 * parsing it would mint events, chunks, or summaries the model never asserted.
 * This is a failure to report, never a source to fall back on.
 *
 * @param {any} data - parsed response body
 * @returns {{ finishReason: string|null, reasoningChars: number, reasoningTokens: number|null }|null}
 */
function _budgetSpentWithoutAnswerDetail(data) {
    const choice = data?.choices?.[0];
    if (!choice) return null;

    const finishReason = choice.finish_reason ?? null;
    const reasoning = String(choice.message?.reasoning_content ?? choice.message?.reasoning ?? '').trim();
    // Either the provider told us it hit the cap, or it handed us thinking in
    // place of a reply. Anything else is a genuinely empty completion.
    if (finishReason !== 'length' && !reasoning) return null;

    return {
        finishReason,
        reasoningChars: Array.from(reasoning).length,
        reasoningTokens: data?.usage?.completion_tokens_details?.reasoning_tokens ?? null,
    };
}

/**
 * Resolve the two request-shape switches every chat-completion call needs, from
 * the VectFox settings object the caller already holds.
 *
 * WHY THIS EXISTS — reasoning models (OpenAI's gpt-5 family, o1/o3/o4, and the
 * hosted variants built on them) reject the classic sampling parameters:
 *   - `temperature` other than the default 1 → HTTP 400 "Unsupported value:
 *     'temperature' does not support 0.2 with this model."
 *   - `max_tokens` at all → HTTP 400 "Unsupported parameter: 'max_tokens' is not
 *     supported with this model. Use 'max_completion_tokens' instead."
 * NOTHING ELSE IN THE STACK WILL FIX THIS FOR US — verified against SillyTavern
 * 1.18.0:
 *   - The server's /api/backends/chat-completions/generate handler is a raw
 *     passthrough for both sources VectFox uses: it copies `temperature`,
 *     `max_tokens` and `max_completion_tokens` verbatim out of the request body
 *     (src/endpoints/backends/chat-completions.js, the generic requestBody block).
 *   - ST's OWN client does perform exactly this rewrite —
 *     `generate_data.max_completion_tokens = generate_data.max_tokens; delete
 *     generate_data.max_tokens; … delete generate_data.temperature;` for /gpt-5/
 *     and /^(o1|o3|o4)/ (public/scripts/openai.js) — but only for its `gptSources`
 *     list: OPENAI, AZURE_OPENAI, OPENROUTER. `custom` is NOT in that list, and
 *     VectFox never goes through that client path anyway.
 * So VectFox reaching a reasoning model has to shape the body itself. This helper
 * mirrors what ST's client does for its own requests.
 *
 * These are deliberately USER-SET switches, not model-name sniffing: the model-id
 * list rots every time a vendor ships a name (ST's own regexes already carry
 * special cases for gpt-5-chat-latest and gpt-5.1–5.4), and VectFox sees arbitrary
 * ids from proxies and custom gateways where a name tells you nothing about the
 * API shape.
 *
 * Install-global on purpose. A single ST install talks to one chat endpoint family
 * across all four LLM features, so per-feature copies would be four ways to get the
 * same answer wrong.
 *
 * @param {object} [settings] - VectFox settings object
 * @returns {{sendTemperature: boolean, tokenLimitParameter: string}} spread straight
 *          into the postChatCompletion argument object
 */
export function resolveModelParameterStyle(settings = {}) {
    return {
        sendTemperature: settings?.should_send_temperature !== false,
        tokenLimitParameter: settings?.should_use_max_completion_tokens
            ? 'max_completion_tokens'
            : 'max_tokens',
        // CHECKED sends 'none' — thinking earns nothing on the schema-filling
        // work every one of these features does, while costing latency, tokens,
        // and (measured) whole runs that return nothing. 'none' is the only
        // value that means OFF: 'minimal' and 'low' still think, just less, so
        // a switch labelled "turn off thinking" may not send them.
        //
        // UNCHECKED sends 'minimal', NOT nothing. Omitting the parameter leaves
        // thinking unbounded, and on Google that eats the output budget before
        // the answer starts: gemini-3.8-flash spent 96 of 97 completion tokens
        // reasoning its way to the word "ok", and at a 32-token cap returned
        // empty content with finish_reason "length". 'minimal' bounds it —
        // measured reasoning_tokens 0 on Gemini, with byte-identical extraction
        // yield to sending nothing across all 8 windows of a real chat.
        //
        // Neither value is universally accepted, which is why the switch exists.
        // google/gemini-3.5-flash-lite, 3.5-flash and 3.8-flash reject 'none'
        // with an upstream "Bad Request" on every single call (newer Gemini
        // cannot have thinking switched off at all), while gemini-3.1-flash-lite,
        // gpt-4o-mini, claude-haiku-4.5 and deepseek-chat all accept it.
        // gpt-6-luna is the reverse: it takes 'none' and rejects 'minimal'.
        reasoningEffort: settings?.should_disable_thinking !== false ? 'none' : 'minimal',
    };
}

/**
 * POST a chat-completion through SillyTavern's proxy and return the assistant
 * content. Handles both providers (OpenRouter and vLLM/custom route through the
 * same `/api/backends/chat-completions/generate` proxy — the real key is read
 * server-side; the client only holds a masked presence indicator).
 *
 * Presence checks for api-key / url / model are the CALLER's job (they own the
 * feature-specific "where to set it" message) and must run before this.
 *
 * @param {object}   opts
 * @param {string}   opts.feature            the feature the call is made for, one of LLM_CALL_FEATURES; the report
 *        of the call, sent once it ends, names it, and so does the mark on its request's signal
 * @param {Array<{role: string, content: string}>} opts.messages
 * @param {string}   opts.model
 * @param {string}   opts.provider           'openrouter' | 'vllm'
 * @param {string}   [opts.vllmUrl]          raw base URL for custom/vLLM (sent as custom_url)
 * @param {number}   opts.maxTokens
 * @param {number}   opts.temperature        omitted from the request when sendTemperature is false
 * @param {number|null} opts.timeoutMs       the call's own time limit; null when `signal` carries it, as the step of
 *        a timed run whose own limit is the call's (LoreBase's pick); null with no signal throws a TypeError
 * @param {object}   [opts.responseFormat]   e.g. { type: 'json_object' }
 * @param {string}   opts.contextLabel       feature label for error text ('EventBase', …)
 * @param {boolean}  [opts.authBranch=true]  give 401/403 a dedicated 'auth' error
 * @param {boolean}  [opts.shouldNotifyProviderFailure=true] let this shared call raise the
 *        de-duped toast for provider failures (unreachable endpoint, upstream rejection).
 *        Pass false when the CALLER owns its own error surfacing, as LoreBase and Test connection do.
 * @param {boolean}  [opts.shouldNotifyUpstreamRejection=true] false turns off only the rejection
 *        toast, for a caller that sends a rejected request again and names what still fails once it
 *        is done, as EventBase extraction does; an unreachable endpoint still raises its toast.
 * @param {boolean}  [opts.sendTemperature=true] false = don't send `temperature` at all
 *        (reasoning models accept only their own default). From resolveModelParameterStyle.
 * @param {string}   [opts.tokenLimitParameter='max_tokens'] body key for the output-token
 *        cap — 'max_completion_tokens' for reasoning models. From resolveModelParameterStyle.
 * @param {string|null} [opts.reasoningEffort=null] sent as `reasoning_effort` when set, and
 *        on the vLLM/custom route inside `custom_include_body` as well; 'none' turns a
 *        reasoning model's thinking off entirely. From resolveModelParameterStyle.
 * @param {string} [opts.connectionProfileId] the profile a CONNECTION_PROFILE_PROVIDER call runs on
 * @param {string} [opts.connectionProfilePage] the page that chooses that profile, named when it cannot be used
 * @param {AbortSignal|null} [opts.signal] cancels the call beside its own time limit: its step's signal in a timed run.
 *        A call it cancelled throws the signal's reason, raises no toast and is reported `cancelled`; one it had
 *        cancelled already sends nothing and is not reported
 * @returns {Promise<{content: string, finishReason: string|null, cutReason: string|null, usage: object|null, data: any}>}
 *          `cutReason` says why the provider cut a reply that has text, null when the model finished it. The caller
 *          decides what a cut reply is worth, since only it knows whether part of its answer is any use.
 * @throws {LlmCallError}
 * @throws {TypeError} When `feature` is not one of LLM_CALL_FEATURES
 */
export async function postChatCompletion({
    feature,
    messages,
    model,
    provider,
    vllmUrl = '',
    maxTokens,
    temperature,
    timeoutMs,
    responseFormat = null,
    contextLabel,
    authBranch = true,
    shouldNotifyProviderFailure = true,
    shouldNotifyUpstreamRejection = true,
    sendTemperature = true,
    tokenLimitParameter = 'max_tokens',
    reasoningEffort = null,
    connectionProfileId = '',
    connectionProfilePage = '',
    signal = null,
}) {
    if (!isLlmCallFeature(feature)) {
        throw new TypeError(`postChatCompletion: feature '${feature}' is not one an LLM call reports (${Object.values(LLM_CALL_FEATURES).join(', ')})`);
    }
    signal?.throwIfAborted();
    // What the route sent, filled in as it sends: the connection the request left on, and the tokens of any reply read.
    const sending = { route: null, sentAt: 0, usage: null };
    try {
        const result = provider === CONNECTION_PROFILE_PROVIDER
            ? await _postOnConnectionProfile({
                feature, messages, maxTokens, temperature, timeoutMs, responseFormat, contextLabel,
                shouldNotifyProviderFailure, shouldNotifyUpstreamRejection, sendTemperature, tokenLimitParameter,
                reasoningEffort, connectionProfileId, connectionProfilePage, signal,
            }, sending)
            : await _postOnManualConnection({
                feature, messages, model, provider, vllmUrl, maxTokens, temperature, timeoutMs, responseFormat,
                contextLabel, authBranch, shouldNotifyProviderFailure, shouldNotifyUpstreamRejection, sendTemperature,
                tokenLimitParameter, reasoningEffort, signal,
            }, sending);
        _reportSentCall(feature, sending, LLM_CALL_OUTCOMES.ok);
        return result;
    } catch (error) {
        _reportSentCall(feature, sending, outcomeOfFailedCall(error, signal));
        throw error;
    }
}

/**
 * Reports a call once it ends, if it was sent.
 * @param {string} feature
 * @param {{route: object|null, sentAt: number, usage: object|null}} sending
 * @param {string} outcome - One of LLM_CALL_OUTCOMES
 */
function _reportSentCall(feature, sending, outcome) {
    if (!sending.route) return;
    reportLlmCallFinished({
        feature,
        ...sending.route,
        durationMs: Math.round(performance.now() - sending.sentAt),
        outcome,
        usage: sending.usage,
    });
}

/**
 * The manual branch of postChatCompletion: OpenRouter, or vLLM and Custom at their URL, through SillyTavern's proxy, on
 * the signal ownRequestSignal makes. A request the caller's signal cancelled rejects with the signal's reason.
 */
async function _postOnManualConnection({
    feature, messages, model, provider, vllmUrl, maxTokens, temperature, timeoutMs, responseFormat, contextLabel,
    authBranch, shouldNotifyProviderFailure, shouldNotifyUpstreamRejection, sendTemperature, tokenLimitParameter,
    reasoningEffort, signal,
}, sending) {
    const label = _providerLabel(provider);

    const body = { model, messages, [tokenLimitParameter]: maxTokens };
    if (sendTemperature) body.temperature = temperature;
    if (responseFormat) body.response_format = responseFormat;
    // Top-level OpenAI-standard field, NOT OpenRouter's `reasoning` object, which
    // SillyTavern's proxy strips. Measured on the real EventBase prompt:
    // deepseek-v4-flash went 153.5s / 1632 reasoning tokens → 6.7s / 0, and
    // gpt-5.6-luna 29.5s / 1034 → 3.0s / 0, both still extracting correctly.
    // Harmless on models that never think (gpt-4o-mini accepted it without error),
    // so it needs no per-model gate.
    if (reasoningEffort) body.reasoning_effort = reasoningEffort;

    // On its custom route ST forwards the top-level field only for the model ids in
    // OPENAI_REASONING_EFFORT_MODELS, and silently drops it for the rest: gateway ids
    // and models newer than the list, such as gpt-6-luna, would keep thinking with the
    // switch on. ST merges `custom_include_body` into the upstream request for any
    // model. The top-level field stays because, for a listed model, ST applies it after
    // that merge and maps it to the value that model accepts.
    const requestBody = (provider === 'vllm' || provider === 'custom')
        ? {
            chat_completion_source: 'custom',
            custom_url: vllmUrl,
            ...body,
            ...(reasoningEffort
                ? { custom_include_body: JSON.stringify({ reasoning_effort: reasoningEffort }) }
                : {}),
        }
        : { chat_completion_source: 'openrouter', ...body };

    const requestSignal = ownRequestSignal(timeoutMs, feature, signal);
    sending.route = { connection: LLM_CALL_CONNECTIONS.manual, profileName: null, provider, model: model || null };
    sending.sentAt = performance.now();
    const response = await fetch('/api/backends/chat-completions/generate', {
        method: 'POST',
        headers: getRequestHeaders(),
        body: JSON.stringify(requestBody),
        signal: requestSignal,
    });

    if (!response.ok) {
        const errText = await readErrorBody(response, response.statusText);

        if (authBranch && (response.status === 401 || response.status === 403)) {
            throw new LlmCallError(
                `${contextLabel}: ${label} authentication failed (${response.status}). Check your API key.`,
                { kind: 'auth', status: response.status, provider },
            );
        }

        const modelConfigError = getModelConfigErrorMessage({
            contextLabel, provider: label, model, status: response.status, responseText: errText,
        });
        if (modelConfigError) {
            throw new LlmCallError(modelConfigError, { kind: 'model_config', status: response.status, provider });
        }

        if (isConnectionError(errText)) {
            const shownUrl = vllmUrl ? redactUrl(vllmUrl) : '';
            if (shouldNotifyProviderFailure) notifyConnectionError(contextLabel, shownUrl || null, errText);
            throw new LlmCallError(
                `${contextLabel}: couldn't reach ${shownUrl || label} — ${errText}`,
                { kind: 'connection', status: response.status, provider },
            );
        }

        throw new LlmCallError(
            `${contextLabel}: ${label} HTTP ${response.status}: ${String(errText).slice(0, 300)}`,
            { kind: 'http', status: response.status, provider },
        );
    }

    const data = await response.json();
    sending.usage = _usageOf(data);
    const content = data?.choices?.[0]?.message?.content?.trim() || null;

    if (!content) {
        _throwForReplyWithoutText({
            data, status: response.status, contextLabel, label, model, provider, maxTokens, temperature,
            sendTemperature, tokenLimitParameter, reasoningEffort, shouldNotifyProviderFailure, shouldNotifyUpstreamRejection,
        });
    }

    return _completionResult(content, data, { contextLabel, label, model });
}

/**
 * Whether a chat consumer can run on its connection profile, with the profile when it can (connection plan §4): one
 * check, which the consumers run before a call and the profile branch runs again in case the profile changed since.
 *
 * @param {string} profileId
 * @param {{feature: string, page: string}} where - The feature, for messages, and the page that chooses its profile
 * @returns {{ok: true, profile: object, api: string, source: string|null, storesKey: boolean} | {ok: false, reason: string}}
 */
export function checkConnectionProfile(profileId, { feature, page }) {
    const isManagerAvailable = isConnectionManagerAvailable();
    const profile = isManagerAvailable ? findConnectionProfile(profileId) : null;
    const isSupported = Boolean(profile) && isConnectionProfileSupported(profile);
    const api = isSupported ? connectionProfileApi(profile) : null;
    const reason = connectionProfileProblem({ feature, page, profileId, isManagerAvailable, profile, isSupported, api });
    return reason
        ? { ok: false, reason }
        : { ok: true, profile, api, source: connectionProfileSource(profile), storesKey: connectionProfileStoresKey(profile) };
}

/**
 * What a chat consumer's profile readout shows: why the profile cannot be used, or its name, SillyTavern API and model
 * and whether it stores a key. The same check as a call, so the readout and the run say the same.
 *
 * @param {string} profileId
 * @param {{feature: string, page: string}} where
 * @returns {{problem: string}|{problem: '', name: string, api: string, model: string, storesKey: boolean}}
 */
export function describeChatConnectionProfile(profileId, { feature, page }) {
    const check = checkConnectionProfile(profileId, { feature, page });
    if (!check.ok) return { problem: check.reason };
    const { profile, storesKey } = check;
    return { problem: '', name: profile.name || '(unnamed)', api: String(profile.api ?? ''), model: String(profile.model ?? '').trim(), storesKey };
}

/**
 * A connection as a timed run names the model call that goes over it (src/shared/timed-run.js): the provider and model
 * on a manual connection, the profile's name and model on a SillyTavern connection profile.
 *
 * @param {{provider: string, model?: string, connectionProfileId?: string}} connection - From resolveLlmConnection
 * @returns {string}
 */
export function llmConnectionLabel(connection) {
    const model = String(connection.model ?? '').trim();
    if (connection.provider === CONNECTION_PROFILE_PROVIDER) {
        const profile = isConnectionManagerAvailable() ? findConnectionProfile(connection.connectionProfileId) : null;
        const name = `profile "${profile?.name || '(unnamed)'}"`;
        return model ? `${name} (${model})` : name;
    }
    return model ? `${connection.provider} (${model})` : connection.provider;
}

/**
 * The profile branch of postChatCompletion: SillyTavern sends the request on the profile, with its URL and key, and
 * VectFox sends only its messages, the closed set of override keys and the signal ownRequestSignal makes, which
 * SillyTavern hands to its fetch as is. A failure is classified by the rules of connection plan §4; a reply with no
 * text goes through the manual path's own handling. A request the caller's signal cancelled rejects with the signal's
 * reason, unclassified: SillyTavern wraps the cancel as a failed request, which is no failure of the profile.
 */
async function _postOnConnectionProfile({
    feature, messages, maxTokens, temperature, timeoutMs, responseFormat, contextLabel, shouldNotifyProviderFailure,
    shouldNotifyUpstreamRejection, sendTemperature, tokenLimitParameter, reasoningEffort, connectionProfileId,
    connectionProfilePage, signal,
}, sending) {
    const check = checkConnectionProfile(connectionProfileId, { feature: contextLabel, page: connectionProfilePage || 'VectFox' });
    if (!check.ok) throw new LlmCallError(check.reason, { kind: 'model_config', provider: CONNECTION_PROFILE_PROVIDER });

    const { profile, api, source, storesKey } = check;
    const label = `profile "${profile.name}"`;
    const model = profile.model || '(the server\'s)';
    const request = connectionProfileRequestShape({ api, source, maxTokens, temperature, sendTemperature, tokenLimitParameter, reasoningEffort, responseFormat });
    // Made before the request's try, so a call with no end, which throws, is not read as a failure of the profile.
    const requestSignal = ownRequestSignal(timeoutMs, feature, signal);

    sending.route = { connection: LLM_CALL_CONNECTIONS.profile, profileName: profile.name || null, provider: source || api || null, model: profile.model || null };
    sending.sentAt = performance.now();
    let data;
    try {
        data = await sendConnectionProfileRequest(profile, messages, request.maxTokens, {
            signal: requestSignal, overridePayload: request.overridePayload,
        });
    } catch (error) {
        if (signal?.aborted) throw signal.reason;
        const failure = classifyConnectionProfileFailure(error, { feature: contextLabel, profileName: profile.name, model, storesKey });
        if (failure.kind === 'rethrow') throw failure.cause;
        log.warn(`[${contextLabel}] ${failure.message}`);
        if (shouldNotifyProviderFailure && failure.kind === 'connection') notifyConnectionError(contextLabel, label, failure.detail);
        const isRejection = failure.kind === 'upstream_error' && !failure.isServerFailure;
        if (shouldNotifyProviderFailure && shouldNotifyUpstreamRejection && isRejection) notifyUpstreamRejection(contextLabel, model, failure.detail);
        throw new LlmCallError(failure.message, {
            kind: failure.kind, provider: CONNECTION_PROFILE_PROVIDER, rejectionCauses: isRejection ? describeUpstreamRejectionCauses() : null,
        });
    }

    sending.usage = _usageOf(data);
    const content = connectionProfileReplyText(profile, data).trim() || null;
    if (!content) {
        _throwForReplyWithoutText({
            data, status: null, contextLabel, label, model, provider: CONNECTION_PROFILE_PROVIDER,
            maxTokens, temperature, sendTemperature, tokenLimitParameter, reasoningEffort, shouldNotifyProviderFailure,
            shouldNotifyUpstreamRejection,
        });
    }
    return _completionResult(content, data, { contextLabel, label, model });
}

/**
 * What a reply with text returns: the text, its finish reason, why the provider cut it if it did, its token counts
 * and the raw body. A cut is logged here, on both paths.
 */
function _completionResult(content, data, { contextLabel, label, model }) {
    const cutReason = completionCutReason(data) || null;
    if (cutReason) {
        log.warn(`[${contextLabel}] ${label} cut the reply from model "${model}" short, with finish reason ${cutReason}, after ${Array.from(content).length} characters.`);
    }

    return {
        content,
        finishReason: completionFinishReason(data) || null,
        cutReason,
        usage: _usageOf(data),
        data,
    };
}

/**
 * The tokens a reply reports, null when it reports none. cached_tokens: of the prompt's tokens, those the provider
 * read from its cache, where it reports them.
 * @param {any} data - The parsed reply
 * @returns {{prompt_tokens: number|null, completion_tokens: number|null, total_tokens: number|null,
 *   cached_tokens: number|null}|null}
 */
function _usageOf(data) {
    return data?.usage ? {
        prompt_tokens: data.usage.prompt_tokens ?? null,
        completion_tokens: data.usage.completion_tokens ?? null,
        total_tokens: data.usage.total_tokens ?? null,
        cached_tokens: data.usage.prompt_tokens_details?.cached_tokens ?? null,
    } : null;
}

/**
 * Throw for a reply that carries no text, on either path: a token budget spent before the answer, a model error or an
 * upstream rejection in the body, or a reply with no text, whose message names its finish reason, a refusal and its
 * token counts. Each with the kind its callers act on.
 *
 * @param {object} reply
 * @param {any} reply.data - The parsed reply
 * @param {number|null} reply.status - The HTTP status from ST, null on a profile (sendRequest keeps none)
 * @param {string} reply.label - The provider's or profile's name, for messages
 * @throws {LlmCallError}
 */
function _throwForReplyWithoutText({
    data, status, contextLabel, label, model, provider, maxTokens, temperature,
    sendTemperature, tokenLimitParameter, reasoningEffort, shouldNotifyProviderFailure, shouldNotifyUpstreamRejection,
}) {
    const fromSillyTavern = status == null ? 'from SillyTavern' : `HTTP ${status} from ST`;

    // Checked FIRST, ahead of the text classifiers below: this is a precise
    // structural test on the choice itself, whereas those match substrings
    // over a body that — when a model does expose its thinking — carries the
    // model's own prose and could trip them by coincidence.
    //
    // Classified as 'model_config' rather than 'empty' so every caller treats
    // it the way it already treats a bad model: abort the run and show the
    // invalid-model popup. A token cap too small for the model's thinking
    // fails identically on every window, so the per-window skip that 'empty'
    // buys just burns the whole chat in silence and then reports success
    // (issue #14).
    const noAnswer = _budgetSpentWithoutAnswerDetail(data);
    if (noAnswer) {
        // Spell out where the budget went, since with a model that hides its
        // thinking the token counts are the ONLY evidence the user can see.
        const spent = noAnswer.reasoningTokens != null
            ? `${noAnswer.reasoningTokens} of them on reasoning the provider did not return`
            : (noAnswer.reasoningChars
                ? `${noAnswer.reasoningChars} characters of it on chain-of-thought`
                : 'all of them before the answer began');
        log.warn(
            `[${contextLabel}] ${label} model "${model}" produced no answer: finish_reason `
            + `"${noAnswer.finishReason}", empty content, ${tokenLimitParameter}=${maxTokens}, `
            + `reasoning_tokens=${noAnswer.reasoningTokens ?? 'n/a'}, reasoning_chars=${noAnswer.reasoningChars}.`,
        );
        throw new LlmCallError(
            `${contextLabel}: model "${model}" used its entire ${maxTokens}-token limit without answering `
            + `(finish_reason "${noAnswer.finishReason}") — spending ${spent}. Raise the ${contextLabel} token `
            + `limit, or pick a model that does not think before replying. VectFox cannot use chain-of-thought `
            + `as output — it is the model's scratch work, not an answer it stands behind.`,
            { kind: 'model_config', status, provider, isTokenLimitSpent: true },
        );
    }

    // OpenRouter (and ST's proxy) sometimes return HTTP 200 with the error in
    // the BODY (e.g. a retired model → {"error":{...}} with no choices). Re-run
    // the model-config classifier on the body so that surfaces as model_config
    // rather than a bland "empty" skip.
    const bodyText = data?.error ? JSON.stringify(data.error) : JSON.stringify(data || {});
    const modelConfigError = getModelConfigErrorMessage({
        contextLabel, provider: label, model, status, responseText: bodyText, enforceStatusGate: false,
    });
    if (modelConfigError) {
        throw new LlmCallError(modelConfigError, { kind: 'model_config', status, provider });
    }

    // A 200 carrying `error.message` is NOT an empty reply — it is an upstream
    // rejection that ST's proxy downgraded to 200 while keeping only the status
    // text (see notifyUpstreamRejection for the exact upstream code path). The
    // classifier above can't catch it because "Bad Request" names no cause.
    // Treating it as 'empty' is what made a wrong key, an unsupported parameter,
    // and a refused prompt all look like "the model said nothing".
    const upstreamDetail = _upstreamRejectionDetail(data);
    if (upstreamDetail && !data?.quota_error && isProviderServerFailure(upstreamDetail)) {
        log.warn(
            `[${contextLabel}] ${label} had a server error on model "${model}" (${fromSillyTavern}, `
            + `upstream status text "${upstreamDetail}"). The request was not at fault. Raw body: ${bodyText.slice(0, 500)}`,
        );
        throw new LlmCallError(
            `${contextLabel}: ${label} had a server error on model "${model}" — ${upstreamDetail}`,
            { kind: 'upstream_error', status, provider },
        );
    }
    if (upstreamDetail) {
        const isQuotaError = Boolean(data?.quota_error);
        if (shouldNotifyProviderFailure && shouldNotifyUpstreamRejection) {
            notifyUpstreamRejection(contextLabel, model, upstreamDetail, isQuotaError);
        }
        // ST forwards only the upstream STATUS TEXT ("Bad Request"), which names
        // no cause, so print the request-shape switches alongside it — they are
        // the parameters a model rejects while accepting the same prompt, and
        // the user can act on every one of them from the Core page.
        const shapeSent = [
            `reasoning_effort=${reasoningEffort ?? '(not sent)'}`,
            `${tokenLimitParameter}=${maxTokens}`,
            `temperature=${sendTemperature ? temperature : '(not sent)'}`,
        ].join(', ');
        log.warn(
            `[${contextLabel}] ${label} rejected the request for model "${model}" (${fromSillyTavern}, `
            + `upstream status text "${upstreamDetail}"). Request shape sent: ${shapeSent}. ST forwards only the status `
            + `text, so the provider's full error is in the SillyTavern server console. A model can reject any of these `
            + `values: try the switches "Use max_completion_tokens", "Send temperature" and "Turn off model thinking" `
            + `in Core → EventBase model. Raw body: ${bodyText.slice(0, 500)}`,
        );
        throw new LlmCallError(
            `${contextLabel}: ${label} rejected the request for model "${model}" — ${upstreamDetail}`,
            { kind: 'upstream_error', status, provider, rejectionCauses: describeUpstreamRejectionCauses(isQuotaError) },
        );
    }

    const held = describeNoTextAnswer(data);
    log.warn(`[${contextLabel}] ${label} returned no text for model "${model}" (${fromSillyTavern}): ${held}. Raw body: ${bodyText.slice(0, 500)}`);
    throw new LlmCallError(
        `${contextLabel}: ${label} returned no text for model "${model}" — ${held}`,
        { kind: 'empty', status, provider },
    );
}

// ---------------------------------------------------------------------------
// LLM JSON-array parsing
// ---------------------------------------------------------------------------

/**
 * Parse a JSON array of records out of raw LLM output, tolerating the usual
 * mess: code fences, NDJSON object-per-line, prose around the array, and
 * top-level object streams. Prefers the first candidate array whose first item
 * carries one of `identKeys` (so property arrays like "items":[] aren't mistaken
 * for the top-level record array); falls back to an empty array for a legit
 * "nothing found" response.
 *
 * EventBase and LoreBase both read their records with it, each naming the
 * keys that mark a real record. Throws LlmCallError{kind:'parse'} on unrecoverable
 * output; the caller maps it to its own extraction error.
 *
 * @param {string} raw
 * @param {object} [opts]
 * @param {string}   [opts.label='LLM']     label for trace logs / error text
 * @param {number}   [opts.index=-1]        batch/window index for logs
 * @param {string}   [opts.range='']        extra locator (e.g. message range)
 * @param {string[]} [opts.identKeys=['name']] keys that identify a real record
 * @returns {unknown[]}
 * @throws {LlmCallError}
 */
export function parseJsonArrayFromLlm(raw, { label = 'LLM', index = -1, range = '', identKeys = ['name'] } = {}) {
    let text = (raw || '').trim();
    const rangeStr = range ? ` ${range}` : '';

    log.domain('raw_llm', 'trace', `[${label}] Parser window=${index}${rangeStr}: raw length=${text.length}, preview:`, text.slice(0, 150));

    if (text.startsWith('```')) {
        text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    }

    if (!text) {
        throw new LlmCallError('Empty LLM response', { kind: 'parse' });
    }

    /** @type {unknown[][]} */
    const candidates = [];

    // 1) Direct parse.
    try {
        const direct = JSON.parse(text);
        if (Array.isArray(direct)) candidates.push(direct);
        if (direct && typeof direct === 'object' && !Array.isArray(direct)) {
            if (Object.keys(direct).length === 0) candidates.push([]);
            const wrappedArr = Object.values(direct).find(v => Array.isArray(v));
            if (Array.isArray(wrappedArr)) candidates.push(wrappedArr);
        }
    } catch {
        // Continue with extraction-based parsing.
    }

    // 2) NDJSON / object-per-line.
    if (text.includes('\n')) {
        const lines = text.split('\n').map(l => l.trim())
            .filter(l => l.length > 0 && l.startsWith('{') && l.endsWith('}'));
        if (lines.length > 0) {
            try {
                candidates.push(lines.map(line => JSON.parse(line)));
            } catch {
                // Ignore and continue.
            }
        }
    }

    // 3) Every balanced [ ... ] slice.
    for (let i = 0; i < text.length; i++) {
        if (text[i] !== '[') continue;
        let depth = 0;
        let end = -1;
        for (let j = i; j < text.length; j++) {
            if (text[j] === '[') depth++;
            else if (text[j] === ']') {
                depth--;
                if (depth === 0) { end = j; break; }
            }
        }
        if (end === -1) continue;
        try {
            const parsed = JSON.parse(text.slice(i, end + 1));
            if (Array.isArray(parsed)) candidates.push(parsed);
        } catch {
            // Keep scanning.
        }
    }

    // 4) Top-level object stream (first '{' … last '}').
    const firstBrace = text.indexOf('{');
    const lastBrace = text.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
        const objectRegion = text.slice(firstBrace, lastBrace + 1);
        const stream = [];
        let depth = 0;
        let start = -1;
        for (let i = 0; i < objectRegion.length; i++) {
            if (objectRegion[i] === '{') {
                if (depth === 0) start = i;
                depth++;
            } else if (objectRegion[i] === '}') {
                depth--;
                if (depth === 0 && start !== -1) {
                    try {
                        const obj = JSON.parse(objectRegion.slice(start, i + 1));
                        if (obj && typeof obj === 'object' && !Array.isArray(obj)) stream.push(obj);
                    } catch {
                        // Skip malformed object parts.
                    }
                    start = -1;
                }
            }
        }
        if (stream.length > 0) candidates.push(stream);
    }

    const isRecordArray = arr => {
        if (!Array.isArray(arr) || arr.length === 0) return false;
        const first = arr[0];
        if (!first || typeof first !== 'object' || Array.isArray(first)) return false;
        return identKeys.some(k => Object.prototype.hasOwnProperty.call(first, k));
    };
    const chosen = candidates.find(isRecordArray)
        ?? candidates.find(arr => Array.isArray(arr) && arr.length === 0);

    if (!chosen) {
        const sample = candidates[0];
        const sampleType = Array.isArray(sample) && sample.length > 0 ? typeof sample[0] : 'none';
        throw new LlmCallError(
            `Unable to find record array in ${label} response. candidateCount=${candidates.length}, `
            + `firstCandidateItemType=${sampleType}, rawPreview=${text.slice(0, 200)}`,
            { kind: 'parse' },
        );
    }

    if (chosen.length > 0 && (typeof chosen[0] !== 'object' || Array.isArray(chosen[0]))) {
        throw new LlmCallError(
            `Parsed array contains non-object items (first type: ${typeof chosen[0]}). `
            + `Raw: ${JSON.stringify(chosen).slice(0, 120)}`,
            { kind: 'parse' },
        );
    }

    return chosen;
}
