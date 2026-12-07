/**
 * ============================================================================
 * RETRIEVAL BUDGET
 * ============================================================================
 * What a single turn is allowed to SPEND on looking things up — milliseconds
 * for every retrieval path, plus the output-token caps for Agent Mode's planner
 * and for StoryArc's calls on its link model. Resolved from settings. Pure arithmetic
 * over settings + constants — no I/O, no host imports, no dependency on the
 * modules that consume it.
 *
 * Time and tokens live together because they are the same kind of knob with the
 * same failure mode: set too low, retrieval quietly returns nothing and the user
 * is told the extension is broken (issues #16 and #18 respectively). Keeping
 * every `agentic_retrieval_*` limit resolvable from one import is also what
 * stops the UI's clamp and the request's clamp from drifting apart.
 *
 * It lives in its own module for two reasons:
 *
 * 1. CONSUMERS IN SEVERAL FEATURES. The reply step (src/features/eventbase/eventbase-reply.js)
 *    gives each read's timed run (src/shared/timed-run.js) the budget as its time limit;
 *    src/features/embedding/embedding-latency-warning.js warns while APPROACHING it (its
 *    threshold is two thirds of the budget); the settings pages clamp to the same bounds.
 *    Putting the resolver in any one of them makes the others import that feature.
 *
 * 2. THE BUDGET IS NOT ONE NUMBER ANYMORE. Agent Mode runs a planner LLM call
 *    and a query fanout INSIDE the retrieval it is bounded by, each with its own
 *    user-configurable timeout. Those settings were clamped to 60s apiece in the
 *    UI while the retrieval wrapping them was hard-capped at 15s, so raising
 *    either knob past the cap did nothing and agent mode timed out on its own
 *    defaults (planner default 30s > budget 15s). Users read that as "the
 *    extension is broken and I can't change the threshold" — GitHub issue #16.
 *
 *    The fix is here: the EventBase budget ADDS the agent-mode timeouts the user
 *    configured, so the outer bound can never contradict the inner ones.
 * ============================================================================
 */

import {
    RETRIEVAL_TIMEOUT_DEFAULT_MS,
    RETRIEVAL_TIMEOUT_MIN_MS,
    RETRIEVAL_TIMEOUT_MAX_MS,
    AGENTIC_PLANNER_TIMEOUT_DEFAULT_MS,
    AGENTIC_QUERY_TIMEOUT_DEFAULT_MS,
    AGENTIC_TIMEOUT_MIN_MS,
    AGENTIC_TIMEOUT_MAX_MS,
    AGENTIC_MAX_TOKENS_DEFAULT,
    AGENTIC_MAX_TOKENS_MIN,
    AGENTIC_MAX_TOKENS_MAX,
    STORY_ARC_MAX_TOKENS_DEFAULT,
    STORY_ARC_MAX_TOKENS_MIN,
    STORY_ARC_MAX_TOKENS_MAX,
} from './constants.js';

/**
 * Read one numeric setting, falling back to `fallback` when it is absent,
 * non-numeric, or zero/negative, then clamp it into [min, max].
 *
 * Unit-agnostic on purpose — the same read/fallback/clamp shape serves both the
 * millisecond budgets and the token caps below.
 *
 * @param {*} raw - the settings value as stored (may be a string from an input)
 * @param {number} fallback
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
function _resolveBoundedSetting(raw, fallback, min, max) {
    const value = Number(raw);
    const chosen = Number.isFinite(value) && value > 0 ? value : fallback;
    return Math.max(min, Math.min(max, chosen));
}

/**
 * The base per-turn retrieval budget: how long any single retrieval path
 * (EventBase's search, the Summarizer and Ghosting reads) may run before the
 * turn proceeds without what it reads. LoreBase's pick takes it and one model
 * call's 30 s more (pickTimeLimitMs in src/features/lorebase/lorebase-reply.js).
 *
 * @param {object} [settings] - VectFox settings
 * @returns {number} milliseconds
 */
export function resolveRetrievalTimeoutMs(settings) {
    return _resolveBoundedSetting(
        settings?.retrieval_timeout_ms,
        RETRIEVAL_TIMEOUT_DEFAULT_MS,
        RETRIEVAL_TIMEOUT_MIN_MS,
        RETRIEVAL_TIMEOUT_MAX_MS,
    );
}

/**
 * Agent Mode: hard timeout for the planner LLM call.
 *
 * @param {object} [settings] - VectFox settings
 * @returns {number} milliseconds
 */
export function resolveAgenticPlannerTimeoutMs(settings) {
    return _resolveBoundedSetting(
        settings?.agentic_retrieval_timeout_ms,
        AGENTIC_PLANNER_TIMEOUT_DEFAULT_MS,
        AGENTIC_TIMEOUT_MIN_MS,
        AGENTIC_TIMEOUT_MAX_MS,
    );
}

/**
 * Agent Mode: hard timeout for each parallel fanout query.
 *
 * @param {object} [settings] - VectFox settings
 * @returns {number} milliseconds
 */
export function resolveAgenticQueryTimeoutMs(settings) {
    return _resolveBoundedSetting(
        settings?.agentic_retrieval_query_timeout_ms,
        AGENTIC_QUERY_TIMEOUT_DEFAULT_MS,
        AGENTIC_TIMEOUT_MIN_MS,
        AGENTIC_TIMEOUT_MAX_MS,
    );
}

/**
 * Agent Mode: output-token cap for the planner LLM call.
 *
 * The planner returns a small JSON object, so the default is ample for a model
 * that answers directly. A model that REASONS spends this same budget on its
 * thinking first, and a cap that runs out mid-thought yields truncated or empty
 * content — which fails JSON.parse and drops Agent Mode to pre-search with only
 * a log line to show for it (GitHub issue #18). Raising this is the fix for a
 * thinking planner; `should_disable_thinking` is only a request, and plenty of
 * models ignore it.
 *
 * @param {object} [settings] - VectFox settings
 * @returns {number} tokens
 */
export function resolveAgenticMaxTokens(settings) {
    return _resolveBoundedSetting(
        settings?.agentic_retrieval_max_tokens,
        AGENTIC_MAX_TOKENS_DEFAULT,
        AGENTIC_MAX_TOKENS_MIN,
        AGENTIC_MAX_TOKENS_MAX,
    );
}

/**
 * StoryArc: output-token cap for each call on the link model (links, the router, the thread pick and the block cut),
 * the StoryArc page's Max tokens. A thinking model spends this same budget on its reasoning first, so one that runs
 * out mid-thought returns no JSON and the call fails (GitHub issue #38).
 *
 * @param {object} [settings] - VectFox settings
 * @returns {number} tokens
 */
export function resolveStoryArcMaxTokens(settings) {
    return _resolveBoundedSetting(
        settings?.story_arc_max_tokens,
        STORY_ARC_MAX_TOKENS_DEFAULT,
        STORY_ARC_MAX_TOKENS_MIN,
        STORY_ARC_MAX_TOKENS_MAX,
    );
}

/**
 * Extra milliseconds Agent Mode or StoryArc mode adds to the EventBase retrieval
 * budget, on top of the base timeout.
 *
 * Agent Mode's planner runs alongside the ordinary pre-search and can outlast it,
 * and its query fanout follows. The base budget already covers the pre-search (it
 * IS an ordinary retrieval), so the extra is planner + fanout. The fanout runs in
 * parallel, so it costs one Search timeout regardless of how many queries the
 * planner emitted.
 *
 * StoryArc mode replaces the planner. Its router runs alongside the pre-search and
 * can outlast it, and its thread pick and block cut run after the recipe's
 * searches, so each costs one planner timeout, and those searches one per-query
 * timeout.
 *
 * Returns 0 unless one of them can actually run — the same gate as
 * retrieveEventsForTurn(). A user who leaves the timeouts cranked up but turns
 * both modes OFF gets the plain base budget back, not a silently inflated one.
 *
 * @param {object} [settings] - VectFox settings
 * @returns {number} milliseconds (0 when neither mode is active)
 */
export function retrievalModeExtraBudgetMs(settings) {
    if (settings?.vector_backend !== 'qdrant') return 0;
    if (settings.story_arc_mode_enabled) return 3 * resolveAgenticPlannerTimeoutMs(settings) + resolveAgenticQueryTimeoutMs(settings);
    if (settings.agentic_retrieval_enabled) return resolveAgenticPlannerTimeoutMs(settings) + resolveAgenticQueryTimeoutMs(settings);
    return 0;
}

/**
 * The budget for the EventBase retrieval path specifically — the only path that
 * can route through Agent Mode.
 *
 * @param {object} [settings] - VectFox settings
 * @returns {number} milliseconds
 */
export function resolveEventBaseRetrievalTimeoutMs(settings) {
    return resolveRetrievalTimeoutMs(settings) + retrievalModeExtraBudgetMs(settings);
}
