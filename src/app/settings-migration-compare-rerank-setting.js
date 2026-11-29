/**
 * ============================================================================
 * VECTFOX SETTINGS MIGRATION — Compare re-rank's unread setting removed
 * ============================================================================
 * SETTINGS MIGRATION CONVENTION: see settings-migration-connection-setting-names.js.
 *
 * THIS MIGRATION deletes `eventbase_compare_rerank`. The Action page's Compare
 * re-rank switch saves the `rerank` log domain (debug_domain.rerank), which the
 * comparison reads, so nothing reads that key; and SillyTavern saves every key of
 * `extension_settings.vectfox`, so it would stay in settings.json. Compare per
 * event's `eventbase_compare_rerank_verbose` is read, and stays. The key is deleted
 * where present; re-running does nothing. Covered by
 * tests/settings-migration-compare-rerank-setting.test.js.
 * ============================================================================
 */

/** The setting nothing reads. */
export const COMPARE_RERANK_SETTING_KEYS = Object.freeze([
    'eventbase_compare_rerank',
]);

/**
 * Delete the setting nothing reads. Idempotent: running again after it is gone is a no-op.
 *
 * @param {object} settings - extension_settings.vectfox
 * @returns {{ migrated: number, keys: string[] }} count + which keys were deleted this run
 */
export function migration_remove_compare_rerank_setting(settings) {
    if (!settings || typeof settings !== 'object') return { migrated: 0, keys: [] };

    const keys = COMPARE_RERANK_SETTING_KEYS.filter(key => Object.prototype.hasOwnProperty.call(settings, key));
    for (const key of keys) delete settings[key];
    return { migrated: keys.length, keys };
}
