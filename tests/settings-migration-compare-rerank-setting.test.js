/**
 * settings-migration-compare-rerank-setting.test.js — Compare re-rank's unread setting leaves saved settings
 * (src/app/settings-migration-compare-rerank-setting.js):
 *   - `eventbase_compare_rerank` is deleted, whatever its value, and every other key is left, Compare per event's
 *     `eventbase_compare_rerank_verbose` and the `rerank` log domain the switch saves included
 *   - a second run is a no-op
 *   - settings without it, empty settings and a non-object are safe no-ops
 *
 * The migration is a pure in-memory key removal with no SillyTavern imports, so this file needs no module mocks.
 */
import { describe, it, expect } from 'vitest';
import {
    COMPARE_RERANK_SETTING_KEYS,
    migration_remove_compare_rerank_setting,
} from '../src/app/settings-migration-compare-rerank-setting.js';

const savedWithTheKey = () => ({
    eventbase_compare_rerank: true,
    // Settings that stay: Compare per event's, the log domain Compare re-rank saves, and others beside them.
    eventbase_compare_rerank_verbose: true,
    eventbase_native_rerank: true,
    debug_domain: { rerank: true },
    qdrant_host: 'localhost',
});

describe('migration_remove_compare_rerank_setting', () => {
    it('deletes eventbase_compare_rerank and leaves the rest', () => {
        const settings = savedWithTheKey();
        const result = migration_remove_compare_rerank_setting(settings);

        expect(result).toEqual({ migrated: COMPARE_RERANK_SETTING_KEYS.length, keys: [...COMPARE_RERANK_SETTING_KEYS] });
        expect(settings).toEqual({
            eventbase_compare_rerank_verbose: true,
            eventbase_native_rerank: true,
            debug_domain: { rerank: true },
            qdrant_host: 'localhost',
        });
    });

    it('deletes it saved as false or null too', () => {
        for (const value of [false, null]) {
            const settings = { eventbase_compare_rerank: value };
            expect(migration_remove_compare_rerank_setting(settings).keys).toEqual(['eventbase_compare_rerank']);
            expect(settings).toEqual({});
        }
    });

    it('does nothing on a second run', () => {
        const settings = savedWithTheKey();
        migration_remove_compare_rerank_setting(settings);
        const after = structuredClone(settings);
        expect(migration_remove_compare_rerank_setting(settings)).toEqual({ migrated: 0, keys: [] });
        expect(settings).toEqual(after);
    });

    it('is a safe no-op on settings without it, empty settings and a non-object', () => {
        const settings = { qdrant_host: 'localhost' };
        expect(migration_remove_compare_rerank_setting(settings)).toEqual({ migrated: 0, keys: [] });
        expect(settings).toEqual({ qdrant_host: 'localhost' });
        expect(migration_remove_compare_rerank_setting({})).toEqual({ migrated: 0, keys: [] });
        expect(migration_remove_compare_rerank_setting(null)).toEqual({ migrated: 0, keys: [] });
        expect(migration_remove_compare_rerank_setting('settings')).toEqual({ migrated: 0, keys: [] });
    });
});
