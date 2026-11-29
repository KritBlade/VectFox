/**
 * settings-migration-retired-settings.test.js — the settings nothing reads any more leave saved settings
 * (src/app/settings-migration-retired-settings.js):
 *   - Compare re-rank's `eventbase_compare_rerank` and Group embedding calls' `vector_group_embedding_call` are
 *     deleted, whatever their values, and every other key is left: Compare per event's
 *     `eventbase_compare_rerank_verbose`, the `rerank` log domain Compare re-rank's switch saves, and Insert batch
 *     size among them
 *   - one saved alone is deleted alone
 *   - a second run is a no-op
 *   - settings without them, empty settings and a non-object are safe no-ops
 *
 * The migration is a pure in-memory key removal with no SillyTavern imports, so this file needs no module mocks.
 */
import { describe, it, expect } from 'vitest';
import {
    RETIRED_SETTING_KEYS,
    migration_remove_retired_settings,
} from '../src/app/settings-migration-retired-settings.js';

const savedWithTheKeys = () => ({
    eventbase_compare_rerank: true,
    vector_group_embedding_call: false,
    // Settings that stay: Compare per event's, the log domain Compare re-rank saves, Insert batch size, and others
    // beside them.
    eventbase_compare_rerank_verbose: true,
    eventbase_native_rerank: true,
    debug_domain: { rerank: true },
    insert_batch_size: 10,
    vector_hedge_enabled: true,
    qdrant_host: 'localhost',
});

describe('migration_remove_retired_settings', () => {
    it('deletes eventbase_compare_rerank and vector_group_embedding_call and leaves the rest', () => {
        const settings = savedWithTheKeys();
        const result = migration_remove_retired_settings(settings);

        expect(result).toEqual({ migrated: 2, keys: ['eventbase_compare_rerank', 'vector_group_embedding_call'] });
        expect(settings).toEqual({
            eventbase_compare_rerank_verbose: true,
            eventbase_native_rerank: true,
            debug_domain: { rerank: true },
            insert_batch_size: 10,
            vector_hedge_enabled: true,
            qdrant_host: 'localhost',
        });
    });

    it('deletes one saved alone, as true, false or null', () => {
        for (const key of RETIRED_SETTING_KEYS) {
            for (const value of [true, false, null]) {
                const settings = { [key]: value, qdrant_host: 'localhost' };
                expect(migration_remove_retired_settings(settings)).toEqual({ migrated: 1, keys: [key] });
                expect(settings).toEqual({ qdrant_host: 'localhost' });
            }
        }
    });

    it('does nothing on a second run', () => {
        const settings = savedWithTheKeys();
        migration_remove_retired_settings(settings);
        const after = structuredClone(settings);
        expect(migration_remove_retired_settings(settings)).toEqual({ migrated: 0, keys: [] });
        expect(settings).toEqual(after);
    });

    it('is a safe no-op on settings without them, empty settings and a non-object', () => {
        const settings = { qdrant_host: 'localhost' };
        expect(migration_remove_retired_settings(settings)).toEqual({ migrated: 0, keys: [] });
        expect(settings).toEqual({ qdrant_host: 'localhost' });
        expect(migration_remove_retired_settings({})).toEqual({ migrated: 0, keys: [] });
        expect(migration_remove_retired_settings(null)).toEqual({ migrated: 0, keys: [] });
        expect(migration_remove_retired_settings('settings')).toEqual({ migrated: 0, keys: [] });
    });
});
