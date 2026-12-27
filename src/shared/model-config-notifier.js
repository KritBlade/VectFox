/**
 * ============================================================================
 * MODEL-CONFIG ERROR NOTIFIER
 * ============================================================================
 * Shared UX for configuration failures: a model that is no longer valid, a
 * collection whose vector size differs from what the embedding model makes, or a
 * collection made with another CJK tokenizer than VectFox is set to. They carry
 * `code === 'invalid_model_config'`, set by src/shared/model-http-errors.js and by
 * the Qdrant backend, or, from an LLM call, `kind === 'model_config'` (LlmCallError in
 * src/features/llm-provider/llm-provider-call.js).
 *
 * Every model path can hit this (EventBase extraction, summarizer, agent mode,
 * embedding), so the user-facing toast lives here once instead of being
 * re-implemented at each catch site. Turning EventBase auto-sync off after such a
 * failure is eventbase-store.js's pauseCollectionAutoSync, on the collection in use.
 * ============================================================================
 */

// A bad model fails on EVERY attempt (every auto-sync tick, every generation), so
// without de-dup the user would get a wall of identical sticky toasts. Keyed by the
// message (which embeds the model id + upstream reason) — a different model warns again.
const _notified = new Set();

/**
 * @param {unknown} err
 * @returns {boolean} true if this is a configuration failure.
 */
export function isInvalidModelConfigError(err) {
    return err?.code === 'invalid_model_config' || err?.kind === 'model_config';
}

/**
 * Show a sticky (non-auto-dismissing) error toast, once per distinct message.
 * timeOut:0 + extendedTimeOut:0 means the user must dismiss it — a background
 * auto-sync failure can't scroll past unnoticed like a 3-second toast would.
 * @param {string} message
 */
export function notifyInvalidModel(message) {
    if (!message || _notified.has(message)) return;
    _notified.add(message);
    try {
        toastr.error(message, 'VectFox — configuration invalid', {
            timeOut: 0,
            extendedTimeOut: 0,
        });
    } catch (_) { /* toastr unavailable (e.g. unit tests) */ }
}

// ---------------------------------------------------------------------------
// Connection / URL error surfacing — sibling concern to model-config.
// ---------------------------------------------------------------------------
// When a configured endpoint URL is wrong (or the server behind it is down /
// unreachable), the call fails at the connection level. The summarizer, EventBase
// extractor, and agent-mode planner all route through ST's chat-completions proxy,
// so the failure comes back as a non-2xx body carrying the upstream socket error
// (ECONNREFUSED, getaddrinfo ENOTFOUND, "fetch failed", …) rather than a client
// fetch throw. We cannot distinguish "wrong URL" from "server is down" — both look
// identical — so the toast guides the user to check both.
const _connNotified = new Set();

/**
 * Heuristic: does this text/error look like a connection/URL failure (vs an HTTP
 * 4xx, auth, or model-config error, which are classified elsewhere)?
 * @param {unknown} detail - response body text, err.message, or an Error
 * @returns {boolean}
 */
export function isConnectionError(detail) {
    const s = (typeof detail === 'string' ? detail : (detail?.message || detail?.name || '')).toLowerCase();
    if (!s) return false;
    return /econnrefused|enotfound|eai_again|econnreset|etimedout|ehostunreach|enetunreach|epipe|getaddrinfo|fetch failed|failed to fetch|socket hang up|connection refused|refused to connect|could not connect|err_invalid_url|invalid url|err_connection|net::err|network ?error|connection error|dns lookup/i.test(s);
}

/**
 * Red, sticky, de-duped toast for a connection/URL failure. De-dup key is
 * context+url, so a different endpoint warns afresh but a persistently-failing
 * one doesn't spam on every retry / auto-sync tick.
 * @param {string} contextLabel - The feature that could not connect, such as 'EventBase', 'Agent Mode' or 'Embedding'
 * @param {string} [url] - Where it failed, as the toast shows it: the endpoint the user stored, passed through
 *   redactUrl (shared/server-error-text.js), or a profile's label; omitted for fixed providers like OpenRouter
 * @param {string} [detail] - short upstream error snippet for diagnosis
 */
export function notifyConnectionError(contextLabel, url, detail) {
    const key = `${contextLabel}|${url || ''}`;
    if (_connNotified.has(key)) return;
    _connNotified.add(key);
    const where = url ? ` at ${url}` : '';
    const why = detail ? ` (${String(detail).replace(/\s+/g, ' ').trim().slice(0, 160)})` : '';
    try {
        toastr.error(
            `Couldn't connect to the ${contextLabel} endpoint${where}. Check the URL is correct and the server is running — we can't proceed until this is fixed.${why}`,
            `VectFox — can't reach ${contextLabel}`,
            { timeOut: 0, extendedTimeOut: 0 },
        );
    } catch (_) { /* toastr unavailable (e.g. unit tests) */ }
}

// ---------------------------------------------------------------------------
// Upstream rejection surfacing — the failures SillyTavern's proxy hides from us.
// ---------------------------------------------------------------------------
// ST's /api/backends/chat-completions/generate handler, on an upstream non-2xx,
// reads the provider's real error body, logs it to the SERVER console, and then
// replies with only `{ error: { message: <statusText> }, quota_error }` — and
// without calling response.status(), so Express sends it as HTTP **200**
// (src/endpoints/backends/chat-completions.js, the `else` branch after fetch).
//
// From the browser that looks like a model that answered with nothing: a 200
// whose choices[0].message.content is absent. Read as an empty reply, a wrong key,
// an unsupported parameter and a rejected prompt would each be the same silent
// per-window skip (issue #11), so postChatCompletion reads `error.message` first.
//
// We cannot recover the provider's actual sentence — ST forwards `statusText`
// only, which for a 400 is the literal string "Bad Request". So the toast says
// what we do know, and points at the one place the real reason exists.
const _upstreamNotified = new Set();

/**
 * What commonly makes a provider reject a request, and where its full error is. Every notice of a rejection names
 * these: this toast, and the end-of-run notice of a caller that sends a rejected request again (EventBase extraction).
 * @param {boolean} [isQuotaError] - ST's quota_error flag (429 + insufficient_quota)
 * @returns {string}
 */
export function describeUpstreamRejectionCauses(isQuotaError = false) {
    const why = isQuotaError
        ? 'Your provider reports the account is out of quota — check billing/credits.'
        : 'Common causes: a parameter this model does not accept (see "Use max_completion_tokens", '
          + '"Send temperature" and "Turn off model thinking" in Core → EventBase model), '
          + 'a wrong API key, or a prompt the provider refused.';
    return `${why} SillyTavern only forwards the status text to the browser — the provider's full error is in the `
        + `SillyTavern SERVER console ("Chat completion request error").`;
}

/**
 * Sticky, de-duped toast for "the provider rejected this request and ST only told
 * us the status text". Sticky because a rejection of the user's settings (a bad key,
 * a parameter the model does not accept) fails the same way on every later request
 * until they change it, and an auto-dismissing toast during a long background
 * extraction is exactly the silence we are trying to remove. A warning because the
 * caller carries on past it and the user must act: red means a run stopped. A
 * provider's own server error asks nothing of the user, so postChatCompletion logs
 * it without calling this. A provider also rejects a request now and then and takes
 * the same one a moment later, so a caller that sends it again turns this toast off
 * and reports only what still fails (postChatCompletion's shouldNotifyUpstreamRejection).
 *
 * De-dup key is context + model + detail, so a different model or a different
 * upstream status warns afresh while a run of 200 failing windows warns once.
 *
 * @param {string} contextLabel - The feature that sent the call, as postChatCompletion names it ('EventBase', 'StoryArc', …)
 * @param {string} model - the model id that was requested
 * @param {string} detail - upstream status text ST forwarded (e.g. 'Bad Request')
 * @param {boolean} [isQuotaError] - ST's quota_error flag (429 + insufficient_quota)
 */
export function notifyUpstreamRejection(contextLabel, model, detail, isQuotaError = false) {
    const key = `${contextLabel}|${model || ''}|${detail || ''}|${isQuotaError}`;
    if (_upstreamNotified.has(key)) return;
    _upstreamNotified.add(key);

    try {
        toastr.warning(
            `The provider rejected the ${contextLabel} request for model "${model}" (${detail}). `
            + describeUpstreamRejectionCauses(isQuotaError),
            `VectFox — ${contextLabel} request rejected`,
            { timeOut: 0, extendedTimeOut: 0 },
        );
    } catch (_) { /* toastr unavailable (e.g. unit tests) */ }
}

// ---------------------------------------------------------------------------
// Retrieval failure surfacing — sibling concern to model-config and connection.
// ---------------------------------------------------------------------------
// A retrieval path that catches its own errors and returns an empty result set is
// indistinguishable, from the user's seat, from a corpus with nothing relevant in
// it: no toast, no error, the message just sends without the memory it should have
// had. Retrieval callers still degrade gracefully (a failed lookup must never
// break a generation), but the degradation is announced.
const _retrievalNotified = new Set();

/**
 * De-duped error toast for "we could not retrieve from this source this turn". A failure on
 * its setup, such as a deleted embedding profile, fails the same way on every turn until the
 * user fixes it, so it gets the sticky configuration toast (notifyInvalidModel) instead.
 *
 * De-dup key is context + source + message, so a persistently-broken collection
 * warns once per session rather than on every single generation, while a
 * different collection or a different failure still gets through. Auto-dismissing
 * (unlike the model/connection toasts) because retrieval failures are often
 * transient — a restarted Qdrant or a slow embedder recovers on its own, and a
 * sticky toast per turn would be worse than the silence it replaces.
 *
 * @param {string} contextLabel - 'EventBase' | 'Chat memory' | …
 * @param {string} sourceName - human-readable collection / book name
 * @param {unknown} detail - the caught error (or a message string)
 */
export function notifyRetrievalFailure(contextLabel, sourceName, detail) {
    if (isInvalidModelConfigError(detail)) {
        notifyInvalidModel(detail.message);
        return;
    }
    const message = (typeof detail === 'string' ? detail : detail?.message || String(detail || 'unknown error'))
        .replace(/\s+/g, ' ')
        .trim();
    const key = `${contextLabel}|${sourceName}|${message}`;
    if (_retrievalNotified.has(key)) return;
    _retrievalNotified.add(key);
    try {
        toastr.error(
            `Couldn't search "${sourceName}" this turn, so none of its content was injected. `
            // 480: a run's end names each request still running and what to change for
            // each kind (describeRunEnd in src/shared/timed-run.js), and 320 clipped two kinds.
            + `The message still sent. Details: ${message.slice(0, 480)}`,
            `VectFox — ${contextLabel} retrieval failed`,
            { timeOut: 12000, extendedTimeOut: 4000 },
        );
    } catch (_) { /* toastr unavailable (e.g. unit tests) */ }
}

/**
 * Forget prior retrieval-failure notifications.
 * @internal Resets module state between tests.
 */
export function resetRetrievalFailureNotifications() {
    _retrievalNotified.clear();
}

/**
 * Yellow toast for a turn whose memory search failed, a query embedding included after
 * its retry, so the turn's memory is missing or incomplete. The player can regenerate,
 * so it is a warning, and it is not de-duped: every turn that loses memory says so.
 * A search that failed on its setup, which regenerating cannot fix, gets the sticky
 * configuration toast instead (eventbase-workflow.js).
 *
 * @param {string} detail - the failed search's error message
 * @param {boolean} hasInjectedMemory - whether the turn still injected what the other searches found
 */
export function notifyMemoryNotInjected(detail, hasInjectedMemory) {
    const message = String(detail || 'unknown error').replace(/\s+/g, ' ').trim();
    const outcome = hasInjectedMemory ? 'so this turn\'s memory is incomplete' : 'so no memory was injected this turn';
    // toastr is SillyTavern's page global, absent where no page is loaded.
    globalThis.toastr?.warning(
        `A memory search failed, ${outcome}. `
        + `Regenerate to try again. Details: ${message.slice(0, 320)}`,
        'VectFox — memory not injected correctly',
        { timeOut: 30000, extendedTimeOut: 10000 },
    );
}

// ---------------------------------------------------------------------------
// "Feature is on but set up so it cannot run" surfacing.
// ---------------------------------------------------------------------------
const _setupNotified = new Set();

/**
 * Sticky, de-duped warning for a feature switched on that cannot run as set up, while each turn
 * carries on without it: the user must act, and nothing broke. Once per message, since the same
 * setup fails the same way on every turn.
 *
 * @param {string} contextLabel - 'Agent Mode' | 'StoryArc'
 * @param {string} message - What is wrong and where to fix it
 */
export function notifySetupIncomplete(contextLabel, message) {
    const key = `${contextLabel}|${message}`;
    if (_setupNotified.has(key)) return;
    _setupNotified.add(key);
    // toastr is SillyTavern's page global, absent where no page is loaded.
    globalThis.toastr?.warning(message, `VectFox — ${contextLabel} not running`, { timeOut: 0, extendedTimeOut: 0 });
}

/**
 * Forget prior setup notifications.
 * @internal Resets module state between tests.
 */
export function resetSetupIncompleteNotifications() {
    _setupNotified.clear();
}
