/**
 * ============================================================================
 * VECTFOX SETTINGS MIGRATION — settings nothing reads any more
 * ============================================================================
 * SETTINGS MIGRATION CONVENTION: see settings-migration-connection-setting-names.js.
 *
 * THIS MIGRATION deletes each key of RETIRED_SETTING_KEYS, and each log domain of
 * RETIRED_LOG_DOMAINS from `debug_domain`: a setting whose switch was deleted or
 * now saves elsewhere, so nothing reads it. SillyTavern saves every key of
 * `extension_settings.vectfox`, so it would stay in settings.json, and released
 * installs hold these. A setting that retires alone joins its list, with what
 * replaced it; a whole feature's settings have their own migration, as ChunkBase's
 * and semantic World Info's do. Each is deleted where present; re-running does
 * nothing. Covered by tests/settings-migration-retired-settings.test.js.
 * ============================================================================
 */

/** The settings nothing reads any more, each with what replaced it. */
export const RETIRED_SETTING_KEYS = Object.freeze([
    // Compare re-rank's switch on the Action page saves the `rerank` log domain (debug_domain.rerank), which the
    // comparison reads. Compare per event's `eventbase_compare_rerank_verbose` is read, and stays.
    'eventbase_compare_rerank',
    // Group embedding calls' switch is gone: every batch goes in one request, and Insert batch size is the one control.
    'vector_group_embedding_call',
    // Agent Mode's planner writes queries only, beside the pre-search: it applies no filters and is shown no
    // candidates, so "Apply planner filters" and "Candidates to show" have no switch.
    'agentic_filters_enabled',
    'agentic_retrieval_candidates_to_show',
    // A chat has no chunking strategy, message batch or adaptive chunk size to choose: EventBase reads it in windows
    // of `eventbase_window_size` messages.
    'chunking_strategy',
    'batch_size',
    'chunk_size',
    // Whether a chat's collection is searched is its own switch in the collection registry (isCollectionEnabled).
    // SillyTavern's own Vector Storage keeps an `enabled_chats` of its own, which this never touches.
    'enabled_chats',
    // Summarize Before Store and its Summarization Timeout box are gone.
    'summarize_timeout_ms',
    // The WebLLM embedding provider is gone: no Provider option offers it.
    'webllm_model',
]);

/** The log domains of `debug_domain` nothing reads any more, each with what replaced it. */
export const RETIRED_LOG_DOMAINS = Object.freeze([
    // StoryArc's Route rules switch is gone: its turn's route logs at Lifecycle and Verbose, and its search text at
    // Trace, on the Action page's Verbosity.
    'story_arc',
]);

const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

/**
 * Delete the settings nothing reads any more. Idempotent: running again after they are gone is a no-op.
 *
 * @param {object} settings - extension_settings.vectfox
 * @returns {{ migrated: number, keys: string[] }} count + which were deleted this run, a log domain as
 *   `debug_domain.<name>`
 */
export function migration_remove_retired_settings(settings) {
    if (!settings || typeof settings !== 'object') return { migrated: 0, keys: [] };

    const keys = RETIRED_SETTING_KEYS.filter(key => hasOwn(settings, key));
    for (const key of keys) delete settings[key];
    const domains = settings.debug_domain && typeof settings.debug_domain === 'object' ? settings.debug_domain : {};
    const retiredDomains = RETIRED_LOG_DOMAINS.filter(name => hasOwn(domains, name));
    for (const name of retiredDomains) delete domains[name];
    const deleted = [...keys, ...retiredDomains.map(name => `debug_domain.${name}`)];
    return { migrated: deleted.length, keys: deleted };
}
