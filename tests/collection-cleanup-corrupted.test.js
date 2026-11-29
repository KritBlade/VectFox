/**
 * Clean up corrupted (the Action page's button, cleanupCorruptedCollections in collection-loader.js): every collection
 * the discovery filter skips, a stacked backend prefix or one of SillyTavern's file_ attachments, is purged through
 * Similharity, and its registry entry goes with it, under the key discovery registers a plugin collection by
 * (buildRegistryKey). The other collections and their entries stay.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../../../extensions.js', () => ({
    extension_settings: { vectfox: { collections: {} } },
    getContext: vi.fn(() => ({ characterId: '0', name1: 'Wren', chatId: 'Harbor Night' })),
}));

vi.mock('../../../../../script.js', () => ({
    characters: [],
    getRequestHeaders: vi.fn(() => ({})),
    saveSettingsDebounced: vi.fn(),
    getCurrentChatId: vi.fn(() => 'Harbor Night'),
}));

vi.mock('../src/features/vector-backend/vector-api.js', () => ({
    getSavedHashes: vi.fn(),
    queryCollection: vi.fn(),
    purgeVectorIndex: vi.fn(),
}));

vi.mock('../src/sillytavern/log.js', () => ({
    log: { lifecycle: vi.fn(), verbose: vi.fn(), trace: vi.fn(), warn: vi.fn(), error: vi.fn(), enabled: () => false },
}));

// SillyTavern modules the feature barrels reach; nothing this test runs uses them. SECRET_KEYS is
// read when embedding/providers.js loads.
vi.mock('../../../../openai.js', () => ({}));
vi.mock('../../../../secrets.js', () => ({ SECRET_KEYS: {} }));
vi.mock('../../../../textgen-settings.js', () => ({}));

import { extension_settings } from '../../../../extensions.js';
import { cleanupCorruptedCollections, getCollectionRegistry } from '../src/features/collections/collection-loader.js';

const STACKED_ID = 'vectravf_eventbase_vectra_wren_harbor_keeper_1f0c2d9e';
const ATTACHMENT_ID = 'file_1764000000000';
const LIVE_ID = 'vf_eventbase_qdrant_wren_harbor_keeper_1f0c2d9e';

/** fetch stub: Similharity lists the given collections and purges whatever it is asked to. */
function mockPlugin(collections) {
    const purged = [];
    global.fetch = vi.fn(async (url, init) => {
        if (String(url).endsWith('/collections')) return { ok: true, json: async () => ({ success: true, collections }) };
        if (String(url).endsWith('/chunks/purge')) {
            purged.push(JSON.parse(init.body));
            return { ok: true, json: async () => ({ success: true }) };
        }
        throw new Error(`unexpected fetch in test: ${url}`);
    });
    return purged;
}

beforeEach(() => {
    extension_settings.vectfox = { collections: {} };
});

describe('Clean up corrupted', () => {
    it('purges each collection the discovery filter skips and drops its registry entry, leaving the others', async () => {
        extension_settings.vectfox.vectfox_collection_registry = [`standard:${STACKED_ID}`, `qdrant:${LIVE_ID}`];
        const purged = mockPlugin([
            { id: STACKED_ID, backend: 'standard', source: 'transformers', chunkCount: 3 },
            { id: ATTACHMENT_ID, backend: 'standard', source: 'transformers', chunkCount: 1 },
            { id: LIVE_ID, backend: 'qdrant', source: 'openrouter', chunkCount: 40 },
        ]);

        const result = await cleanupCorruptedCollections();

        expect(purged.map(body => body.collectionId)).toEqual([STACKED_ID, ATTACHMENT_ID]);
        expect(result.purged).toEqual([
            { key: `standard:${STACKED_ID}`, ok: true },
            { key: `standard:${ATTACHMENT_ID}`, ok: true },
        ]);
        expect(getCollectionRegistry()).toEqual([`qdrant:${LIVE_ID}`]);
    });
});
