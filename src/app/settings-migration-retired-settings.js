/**
 * ============================================================================
 * VECTFOX SETTINGS MIGRATION — settings nothing reads any more
 * ============================================================================
 * SETTINGS MIGRATION CONVENTION: see settings-migration-connection-setting-names.js.
 *
 * THIS MIGRATION deletes each key of RETIRED_SETTING_KEYS: a setting whose switch
 * was deleted or now saves elsewhere, so nothing reads it. SillyTavern saves every
 * key of `extension_settings.vectfox`, so it would stay in settings.json, and
 * released installs hold these. A setting that retires alone joins the list, with
 * what replaced it; a whole feature's settings have their own migration, as
 * ChunkBase's and semantic World Info's do. Each key is deleted where present;
 * re-running does nothing. Covered by tests/settings-migration-retired-settings.test.js.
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

/**
 * Delete the settings nothing reads any more. Idempotent: running again after they are gone is a no-op.
 *
 * @param {object} settings - extension_settings.vectfox
 * @returns {{ migrated: number, keys: string[] }} count + which keys were deleted this run
 */
export function migration_remove_retired_settings(settings) {
    if (!settings || typeof settings !== 'object') return { migrated: 0, keys: [] };

    const keys = RETIRED_SETTING_KEYS.filter(key => Object.prototype.hasOwnProperty.call(settings, key));
    for (const key of keys) delete settings[key];
    return { migrated: keys.length, keys };
}
