/**
 * Discovery-outage guards — a transient backend outage must never delete locks.
 *
 * THE FAILURE CHAIN THESE PIN (issue #11 "my lorebook unlocked out of the blue"):
 *   Qdrant hiccup → plugin /collections returns a vectra-only list with
 *   success:true and qdrantScanned:false → discovery pruned every qdrant
 *   registry entry as "stale" → the next DB-browser refresh fed the shrunken
 *   list to cleanupOrphanedMeta → the qdrant collections' metadata (chat and
 *   character LOCKS, scope, names) was deleted and persisted. The
 *   collection reappeared on the next healthy scan, but its lock did not.
 *
 * Three guards, one contract: absence is only proof of deletion when the
 * backend was actually scanned. Unverifiable ≠ deleted.
 *   1. discoverViaPlugin honors qdrantScanned (false/undefined → keep qdrant keys)
 *   2. cleanupOrphanedMeta refuses the zero-survivor mass wipe
 *   3. fallback discovery keeps qdrant keys (unverifiable without the plugin)
 *      and keeps any entry whose probe errored (unreachable ≠ missing)
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../../../extensions.js', () => ({
    extension_settings: { vectfox: { collections: {} } },
    getContext: vi.fn(() => ({ characterId: '0', name1: 'TestPersona', chatId: 'chat-1' })),
}));

vi.mock('../../../../../script.js', () => ({
    characters: [],
    getRequestHeaders: vi.fn(() => ({})),
    saveSettingsDebounced: vi.fn(),
    getCurrentChatId: vi.fn(() => 'chat-1'),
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
import { saveSettingsDebounced } from '../../../../../script.js';
import { getSavedHashes } from '../src/features/vector-backend/vector-api.js';
import { log } from '../src/sillytavern/log.js';
import { discoverExistingCollections, getCollectionFilterReason, getCollectionRegistry, registerCollection } from '../src/features/collections/collection-loader.js';
import { resetPluginAvailableCache } from '../src/shared/similharity-plugin.js';
import { cleanupOrphanedMeta } from '../src/features/collections/collection-metadata.js';

const QDRANT_KEY = 'qdrant:vf_lorebook_qdrant_testpersona_worldlore_1750000000000';
const VECTRA_KEY = 'standard:transformers:vf_lorebook_testpersona_oldbook_1740000000000';
const SETTINGS = { vector_backend: 'qdrant' };

/** A live vectra collection the plugin scan always finds (so the scan is never empty). */
const VECTRA_LIVE = { id: 'vf_chat_testpersona_alpha_1760000000000', backend: 'standard', source: 'transformers', chunkCount: 12, model: '' };

function seedRegistry(keys) {
    extension_settings.vectfox.vectfox_collection_registry = [...keys];
}

/** fetch stub: /health ok, /collections returns the given payload (or rejects). */
function mockPluginFetch(collectionsPayload) {
    global.fetch = vi.fn(async (url) => {
        if (String(url).includes('/health')) {
            return { ok: true, json: async () => ({ status: 'ok', version: 'test' }) };
        }
        if (String(url).includes('/collections')) {
            return { ok: true, json: async () => collectionsPayload };
        }
        throw new Error(`unexpected fetch in test: ${url}`);
    });
}

beforeEach(() => {
    vi.clearAllMocks();
    extension_settings.vectfox = { collections: {}, vectfox_collection_registry: [] };
    resetPluginAvailableCache();
    delete global.fetch;
});

// ---------------------------------------------------------------------------
// Guard 1 — plugin discovery honors qdrantScanned
// ---------------------------------------------------------------------------
describe('discoverViaPlugin × qdrantScanned', () => {
    it('keeps qdrant registry entries when the scan reports qdrantScanned:false', async () => {
        seedRegistry([QDRANT_KEY, VECTRA_KEY]);
        // Qdrant down: scan finds only the live vectra collection.
        mockPluginFetch({ success: true, qdrantScanned: false, collections: [VECTRA_LIVE] });

        await discoverExistingCollections(SETTINGS);

        const registry = getCollectionRegistry();
        expect(registry).toContain(QDRANT_KEY);                    // survived the outage
        expect(registry).not.toContain(VECTRA_KEY);                // vectra WAS scanned → genuinely stale → pruned
        expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('Qdrant was not scanned during discovery (not reachable)'));
    });

    it('says why Qdrant was not scanned, and tells the user when Qdrant gave no answer', async () => {
        const toastr = { error: vi.fn() };
        vi.stubGlobal('toastr', toastr);
        seedRegistry([QDRANT_KEY]);
        const qdrantError = 'Qdrant GET /collections failed: no answer from Qdrant at http://10.9.8.7:6333 (fetch failed: ECONNREFUSED)';
        mockPluginFetch({ success: true, qdrantScanned: false, qdrantError, collections: [VECTRA_LIVE] });

        await discoverExistingCollections(SETTINGS);

        expect(getCollectionRegistry()).toContain(QDRANT_KEY);
        expect(log.warn).toHaveBeenCalledWith(expect.stringContaining(`Qdrant was not scanned during discovery (${qdrantError})`));
        expect(toastr.error).toHaveBeenCalledWith(
            expect.stringContaining('no answer from Qdrant at http://10.9.8.7:6333 (fetch failed: ECONNREFUSED)'),
            'VectFox — can\'t reach Qdrant',
            expect.objectContaining({ timeOut: 0 }),
        );
        vi.unstubAllGlobals();
    });

    it('treats a missing qdrantScanned field (older plugin) as not-scanned', async () => {
        seedRegistry([QDRANT_KEY]);
        mockPluginFetch({ success: true, collections: [VECTRA_LIVE] }); // no qdrantScanned at all

        await discoverExistingCollections(SETTINGS);

        expect(getCollectionRegistry()).toContain(QDRANT_KEY);
    });

    it('still prunes a genuinely deleted qdrant collection when qdrantScanned:true', async () => {
        seedRegistry([QDRANT_KEY]);
        mockPluginFetch({ success: true, qdrantScanned: true, collections: [VECTRA_LIVE] });

        await discoverExistingCollections(SETTINGS);

        expect(getCollectionRegistry()).not.toContain(QDRANT_KEY);
    });
});

// ---------------------------------------------------------------------------
// Guard 1b — with "One shared collection" on, discovery never measures VectFox's collections against Qdrant's
// physical names (issue #30): they all live in vectfox_main, so only a plugin that lists its tenants can prune.
// ---------------------------------------------------------------------------
describe('discoverViaPlugin × the shared Qdrant collection', () => {
    const SHARED_SETTINGS = { vector_backend: 'qdrant', qdrant_multitenancy: true };
    const QDRANT_ID = QDRANT_KEY.slice('qdrant:'.length);
    const GONE_KEY = 'qdrant:vf_eventbase_qdrant_testpersona_deleted_chat';

    it('keeps every qdrant entry when the plugin lists the shared collection by its physical name only', async () => {
        seedRegistry([QDRANT_KEY]);
        // A plugin before 3.4.8: it reached Qdrant, but reports vectfox_main itself, not its tenants.
        mockPluginFetch({
            success: true,
            qdrantScanned: true,
            collections: [VECTRA_LIVE, { id: 'vectfox_main', backend: 'qdrant', source: 'custom', chunkCount: 300 }],
        });

        await discoverExistingCollections(SHARED_SETTINGS);

        expect(getCollectionRegistry()).toContain(QDRANT_KEY);
        expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('the tenants of the shared Qdrant collection were not listed'));
    });

    it('registers the tenants the plugin lists, and prunes an entry no tenant answers for', async () => {
        seedRegistry([QDRANT_KEY, GONE_KEY]);
        mockPluginFetch({
            success: true,
            qdrantScanned: true,
            qdrantTenantsScanned: true,
            collections: [VECTRA_LIVE, { id: QDRANT_ID, backend: 'qdrant', source: 'custom', chunkCount: 40, sharedCollection: 'vectfox_main' }],
        });

        await discoverExistingCollections(SHARED_SETTINGS);

        const registry = getCollectionRegistry();
        expect(registry).toContain(QDRANT_KEY);
        expect(registry).not.toContain(GONE_KEY);
        expect(registry).not.toContain('qdrant:vectfox_main');
    });
});

// ---------------------------------------------------------------------------
// Guard 2 — cleanupOrphanedMeta refuses the mass wipe
// ---------------------------------------------------------------------------
describe('cleanupOrphanedMeta outage refusal', () => {
    it('refuses to delete anything when discovery returned zero collections', () => {
        extension_settings.vectfox.collections = {
            [QDRANT_KEY]: { lockedToChatIds: ['chat-1'] },
            [VECTRA_KEY]: { lockedToCharacterIds: ['2'] },
        };

        const result = cleanupOrphanedMeta([]);

        expect(result.refused).toBe(true);
        expect(result.removed).toBe(0);
        // The locks — the irreplaceable part — are untouched.
        expect(extension_settings.vectfox.collections[QDRANT_KEY].lockedToChatIds).toEqual(['chat-1']);
        expect(extension_settings.vectfox.collections[VECTRA_KEY].lockedToCharacterIds).toEqual(['2']);
        expect(saveSettingsDebounced).not.toHaveBeenCalled();
        expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('refused'));
    });

    it('still prunes a real orphan when survivors exist, its chat lock index entries with it, and names it in the log', () => {
        extension_settings.vectfox.collections = {
            [QDRANT_KEY]: { lockedToChatIds: ['chat-1'] },
            'standard:vf_eventbase_gone_123': { name: 'deleted chat', lockedToChatIds: ['chat-1', 'chat-2'] },
        };
        extension_settings.vectfox.chat_lock_index = {
            'chat-1': [QDRANT_KEY, 'standard:vf_eventbase_gone_123'],
            'chat-2': ['standard:vf_eventbase_gone_123'],
        };

        const result = cleanupOrphanedMeta([QDRANT_KEY]);

        expect(result.refused).toBe(false);
        expect(result.removed).toBe(1);
        expect(result.orphanedIds).toEqual(['standard:vf_eventbase_gone_123']);
        expect(extension_settings.vectfox.collections[QDRANT_KEY]).toBeDefined();
        expect(extension_settings.vectfox.collections['standard:vf_eventbase_gone_123']).toBeUndefined();
        expect(extension_settings.vectfox.chat_lock_index).toEqual({ 'chat-1': [QDRANT_KEY] });
        expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('standard:vf_eventbase_gone_123'));
    });

    it('no-ops cleanly when nothing is orphaned', () => {
        extension_settings.vectfox.collections = { [QDRANT_KEY]: { lockedToChatIds: ['chat-1'] } };

        const result = cleanupOrphanedMeta([QDRANT_KEY]);

        expect(result).toEqual({ removed: 0, orphanedIds: [], refused: false });
        expect(saveSettingsDebounced).not.toHaveBeenCalled();
    });
});

// ---------------------------------------------------------------------------
// Guard 3 — fallback discovery (plugin unavailable)
// ---------------------------------------------------------------------------
describe('discoverViaFallback outage handling', () => {
    beforeEach(() => {
        // Plugin health check fails → discovery takes the fallback path.
        global.fetch = vi.fn(async () => { throw new Error('plugin not installed'); });
    });

    it('keeps qdrant entries without probing them — qdrant is unreachable without the plugin', async () => {
        seedRegistry([QDRANT_KEY]);

        await discoverExistingCollections(SETTINGS);

        expect(getCollectionRegistry()).toContain(QDRANT_KEY);
        // Never probed down the standard path — that probe would "find nothing" by construction.
        expect(getSavedHashes).not.toHaveBeenCalledWith(expect.stringContaining('worldlore'), expect.anything());
    });

    it('keeps a standard entry whose probe errored (unreachable ≠ deleted)', async () => {
        seedRegistry([VECTRA_KEY]);
        getSavedHashes.mockRejectedValue(new Error('ECONNREFUSED'));

        await discoverExistingCollections(SETTINGS);

        expect(getCollectionRegistry()).toContain(VECTRA_KEY);
        expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('Could not verify'));
    });

    it('still prunes a standard entry that verifiably has no data', async () => {
        seedRegistry([VECTRA_KEY]);
        getSavedHashes.mockResolvedValue([]); // probe succeeded, collection truly empty/absent

        await discoverExistingCollections(SETTINGS);

        expect(getCollectionRegistry()).not.toContain(VECTRA_KEY);
    });
});

// ---------------------------------------------------------------------------
// LoreBase's vectors (§4.2 of InternalProject/Vectfox/plans/executed/lorebook-multi-vector.md) are LoreBase's tab's to keep: a
// book's tenant and the account's own collection never enter the registry, so the Database Browser never lists them.
// ---------------------------------------------------------------------------
describe("LoreBase's vectors and the registry", () => {
    const BOOK_ID = 'vf_lorebase_qdrant_testpersona_harbor_atlas_1x2y';

    it("discovery skips every vf_lorebase_ collection, a book inside vectfox_main and the account's own alike", async () => {
        mockPluginFetch({
            success: true, qdrantScanned: true, qdrantTenantsScanned: true,
            collections: [VECTRA_LIVE, { id: BOOK_ID, backend: 'qdrant', source: 'openrouter', chunkCount: 40 },
                { id: 'vf_lorebase_testpersona', backend: 'qdrant', source: 'openrouter', chunkCount: 40 }],
        });

        await discoverExistingCollections(SETTINGS);

        expect(getCollectionRegistry().some(key => key.includes('vf_lorebase_'))).toBe(false);
        expect(getCollectionFilterReason(BOOK_ID)).toBe('lorebase-vectors');
    });

    it('never registers a book a LoreBase insert wrote to, and registers any other collection', () => {
        registerCollection(`qdrant:${BOOK_ID}`);
        registerCollection('qdrant:vf_eventbase_qdrant_testpersona_harbor_chat');

        expect(getCollectionRegistry()).toEqual(['qdrant:vf_eventbase_qdrant_testpersona_harbor_chat']);
    });
});
