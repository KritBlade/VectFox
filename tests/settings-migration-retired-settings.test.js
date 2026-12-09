/**
 * settings-migration-retired-settings.test.js — the settings nothing reads any more leave saved settings
 * (src/app/settings-migration-retired-settings.js):
 *   - every key of RETIRED_SETTING_KEYS is deleted, at the values released VectFox 3.6.17 saved, and each log domain
 *     of RETIRED_LOG_DOMAINS from `debug_domain`, and every other key is left: Compare per event's
 *     `eventbase_compare_rerank_verbose`, the `rerank` log domain Compare re-rank's switch saves, Insert batch size,
 *     EventBase's window and take-out batch sizes and Agent Mode's settings among them, so a key that only ends in a
 *     retired name stays
 *   - one saved alone is deleted alone
 *   - a second run is a no-op
 *   - settings without them, empty settings and a non-object are safe no-ops
 *
 * The migration is a pure in-memory key removal with no SillyTavern imports, so this file needs no module mocks.
 */
import { describe, it, expect } from 'vitest';
import {
    RETIRED_LOG_DOMAINS,
    RETIRED_SETTING_KEYS,
    migration_remove_retired_settings,
} from '../src/app/settings-migration-retired-settings.js';

const settingsThatStay = () => ({
    eventbase_compare_rerank_verbose: true,
    eventbase_native_rerank: true,
    debug_domain: { rerank: true },
    insert_batch_size: 10,
    eventbase_window_size: 2,
    eventbase_ghost_batch_size: 1,
    agentic_retrieval_timeout_ms: 30000,
    agent_provider: 'openrouter',
    vector_hedge_enabled: true,
    qdrant_host: 'localhost',
});

const savedWithTheKeys = () => ({
    // The retired keys, at the values released VectFox 3.6.17 saved with its defaults.
    eventbase_compare_rerank: true,
    vector_group_embedding_call: false,
    agentic_filters_enabled: true,
    agentic_retrieval_candidates_to_show: 12,
    chunking_strategy: 'per_message',
    batch_size: 4,
    chunk_size: 500,
    enabled_chats: true,
    summarize_timeout_ms: 30000,
    webllm_model: '',
    ...settingsThatStay(),
    // The Route rules switch's log domain, beside one that stays, as released VectFox 4.1.13 saved it.
    debug_domain: { ...settingsThatStay().debug_domain, story_arc: false },
});

describe('migration_remove_retired_settings', () => {
    it('deletes every retired key and leaves the rest', () => {
        const settings = savedWithTheKeys();
        const result = migration_remove_retired_settings(settings);

        expect(result).toEqual({
            migrated: 11,
            keys: [
                'eventbase_compare_rerank',
                'vector_group_embedding_call',
                'agentic_filters_enabled',
                'agentic_retrieval_candidates_to_show',
                'chunking_strategy',
                'batch_size',
                'chunk_size',
                'enabled_chats',
                'summarize_timeout_ms',
                'webllm_model',
                'debug_domain.story_arc',
            ],
        });
        expect(settings).toEqual(settingsThatStay());
    });

    it('deletes one saved alone, as true, false or null', () => {
        for (const key of RETIRED_SETTING_KEYS) {
            for (const value of [true, false, null]) {
                const settings = { [key]: value, qdrant_host: 'localhost' };
                expect(migration_remove_retired_settings(settings)).toEqual({ migrated: 1, keys: [key] });
                expect(settings).toEqual({ qdrant_host: 'localhost' });
            }
        }
        for (const name of RETIRED_LOG_DOMAINS) {
            for (const value of [true, false, null]) {
                const settings = { debug_domain: { [name]: value, agent: true }, qdrant_host: 'localhost' };
                expect(migration_remove_retired_settings(settings)).toEqual({ migrated: 1, keys: [`debug_domain.${name}`] });
                expect(settings).toEqual({ debug_domain: { agent: true }, qdrant_host: 'localhost' });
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
